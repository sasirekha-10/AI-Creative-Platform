
from datetime import datetime, timezone
from pathlib import Path
from io import BytesIO
import asyncio
import uuid

from PIL import Image
from sqlalchemy.orm import Session

from models import GenerationJob, Asset, APIUsage
from cloudflare_service import (
    generate_image,
    generate_image_with_reference
)


BASE_DIR = Path(__file__).resolve().parent
GENERATED_DIR = BASE_DIR / "generated"
GENERATED_DIR.mkdir(exist_ok=True)

VARIATION_COUNT = 3


def update_api_usage(
    db: Session,
    job_id: int,
    status: str,
    error_message: str = None
):
    """Update the API usage record for a generation job."""

    usage = db.query(APIUsage).filter(
        APIUsage.job_id == job_id
    ).first()

    if usage:
        usage.status = status
        usage.error_message = error_message


def prepare_reference_image(image_path: str) -> bytes:
    """Resize and convert a reference image for Cloudflare."""

    path = Path(image_path)

    if not path.exists():
        raise FileNotFoundError(
            f"Reference image not found: {path}"
        )

    with Image.open(path) as image:
        image = image.convert("RGB")
        image.thumbnail((511, 511))

        output = BytesIO()
        image.save(output, format="PNG")

        return output.getvalue()


def get_asset_image_path(asset: Asset) -> Path:
    """Resolve an asset's stored file path safely."""

    relative_path = asset.file_path.lstrip("/\\")
    image_path = (BASE_DIR / relative_path).resolve()

    if not image_path.is_relative_to(BASE_DIR.resolve()):
        raise ValueError("Invalid asset image path")

    if not image_path.exists():
        raise FileNotFoundError(
            f"Original image not found: {image_path}"
        )

    return image_path


async def generate_variations(
    prompt: str,
    reference_bytes: bytes = None
):
    """Generate three images with or without a reference."""

    images = []

    for _ in range(VARIATION_COUNT):

        if reference_bytes:
            image_bytes = await generate_image_with_reference(
                prompt=prompt,
                image_bytes=reference_bytes,
                image_name="reference.png",
                content_type="image/png"
            )
        else:
            image_bytes = await generate_image(prompt)

        if not image_bytes:
            raise RuntimeError(
                "Cloudflare returned an empty image"
            )

        images.append(image_bytes)

    return images


def save_generated_asset(
    db: Session,
    image_bytes: bytes,
    prompt: str,
    project_id: int,
    parent_asset_id: int = None,
    version: int = 1
):
    """Save a generated image as an Asset."""

    filename = f"{uuid.uuid4().hex}.png"
    image_path = GENERATED_DIR / filename

    with image_path.open("wb") as image_file:
        image_file.write(image_bytes)

    asset = Asset(
        filename=filename,
        file_path=f"/generated/{filename}",
        prompt=prompt,
        project_id=project_id,
        parent_asset_id=parent_asset_id,
        version=version,
        review_status="pending"
    )

    db.add(asset)

    return image_path, asset


def process_generation_job(
    job_id: int,
    reference_path: str = None,
    reference_asset_id: int = None
):
    """Process normal or reference-based three-image generation."""

    from database import SessionLocal

    db: Session = SessionLocal()
    saved_paths = []

    try:
        job = db.query(GenerationJob).filter(
            GenerationJob.id == job_id
        ).first()

        if not job:
            return

        job.status = "processing"
        job.error_message = None
        db.commit()

        reference_bytes = None

        if reference_path:
            reference_bytes = prepare_reference_image(
                reference_path
            )

        image_results = asyncio.run(
            generate_variations(
                job.prompt,
                reference_bytes
            )
        )

        for image_bytes in image_results:
            image_path, asset = save_generated_asset(
                db=db,
                image_bytes=image_bytes,
                prompt=job.prompt,
                project_id=job.project_id,
                parent_asset_id=reference_asset_id,
                version=1
            )

            saved_paths.append(image_path)

        job.result_path = f"/generated/{saved_paths[0].name}"
        job.status = "completed"
        job.completed_at = datetime.now(timezone.utc)

        # Usage tracking: successful generation
        update_api_usage(
            db=db,
            job_id=job_id,
            status="success"
        )

        db.commit()

    except Exception as error:
        db.rollback()

        for image_path in saved_paths:
            if image_path.exists():
                image_path.unlink()

        job = db.query(GenerationJob).filter(
            GenerationJob.id == job_id
        ).first()

        if job:
            job.status = "failed"
            job.error_message = str(error)
            job.completed_at = datetime.now(timezone.utc)

            # Usage tracking: failed generation
            update_api_usage(
                db=db,
                job_id=job_id,
                status="failed",
                error_message=str(error)
            )

            db.commit()

    finally:
        db.close()


def process_revision_job(
    job_id: int,
    parent_asset_id: int
):
    """Generate a revised image using the original asset as reference."""

    from database import SessionLocal

    db: Session = SessionLocal()
    saved_path = None

    try:
        job = db.query(GenerationJob).filter(
            GenerationJob.id == job_id
        ).first()

        if not job:
            return

        parent_asset = db.query(Asset).filter(
            Asset.id == parent_asset_id
        ).first()

        if not parent_asset:
            raise ValueError("Original image asset not found")

        job.status = "processing"
        job.error_message = None
        db.commit()

        # Load the original image
        original_path = get_asset_image_path(parent_asset)

        reference_bytes = prepare_reference_image(
            str(original_path)
        )

        # Preserve the original subject
        revision_prompt = (
            "Edit the provided reference image. "
            "Preserve the original main product, its identity, "
            "shape, design, and important details. "
            "Do not replace the main product with a different object. "
            "Apply only the requested visual changes: "
            f"{job.prompt}"
        )

        # Generate revised image using original reference
        image_bytes = asyncio.run(
            generate_image_with_reference(
                prompt=revision_prompt,
                image_bytes=reference_bytes,
                image_name="original_reference.png",
                content_type="image/png"
            )
        )

        if not image_bytes:
            raise RuntimeError(
                "Cloudflare returned an empty revised image"
            )

        # Save as a new version linked to the original
        new_version = (parent_asset.version or 1) + 1

        saved_path, revised_asset = save_generated_asset(
            db=db,
            image_bytes=image_bytes,
            prompt=job.prompt,
            project_id=parent_asset.project_id,
            parent_asset_id=parent_asset.id,
            version=new_version
        )

        job.result_path = revised_asset.file_path
        job.status = "completed"
        job.completed_at = datetime.now(timezone.utc)

        # Usage tracking: successful revision
        update_api_usage(
            db=db,
            job_id=job_id,
            status="success"
        )

        db.commit()

    except Exception as error:
        db.rollback()

        if saved_path and saved_path.exists():
            saved_path.unlink()

        job = db.query(GenerationJob).filter(
            GenerationJob.id == job_id
        ).first()

        if job:
            job.status = "failed"
            job.error_message = str(error)
            job.completed_at = datetime.now(timezone.utc)

            # Usage tracking: failed revision
            update_api_usage(
                db=db,
                job_id=job_id,
                status="failed",
                error_message=str(error)
            )

            db.commit()

    finally:
        db.close()
