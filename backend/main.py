
from pathlib import Path
import shutil
import uuid
from datetime import datetime, timezone

from fastapi import (
    FastAPI,
    Depends,
    HTTPException,
    UploadFile,
    File,
    Form,
    BackgroundTasks
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, EmailStr
from sqlalchemy.orm import Session
from sqlalchemy import func

from database import Base, engine, get_db, SessionLocal
from models import (
    User,
    Project,
    Asset,
    GenerationJob,
    APIUsage
)
from auth import hash_password, verify_password, create_access_token
from ai_service import enhance_prompt
from tasks import (
    process_generation_job,
    process_revision_job
)


# --------------------------------------------------
# DIRECTORIES
# --------------------------------------------------

BASE_DIR = Path(__file__).resolve().parent

UPLOAD_DIR = BASE_DIR / "uploads"
GENERATED_DIR = BASE_DIR / "generated"

UPLOAD_DIR.mkdir(exist_ok=True)
GENERATED_DIR.mkdir(exist_ok=True)


# --------------------------------------------------
# DATABASE
# --------------------------------------------------

Base.metadata.create_all(bind=engine)


# --------------------------------------------------
# FASTAPI APPLICATION
# --------------------------------------------------

app = FastAPI(
    title="Creativa AI",
    description="AI-powered creative media generation and workflow platform",
    version="1.3.0"
)


# --------------------------------------------------
# CORS
# --------------------------------------------------

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"]
)


# --------------------------------------------------
# STATIC FILES
# --------------------------------------------------

app.mount(
    "/uploads",
    StaticFiles(directory=str(UPLOAD_DIR)),
    name="uploads"
)

app.mount(
    "/generated",
    StaticFiles(directory=str(GENERATED_DIR)),
    name="generated"
)


# --------------------------------------------------
# REQUEST MODELS
# --------------------------------------------------

class RegisterRequest(BaseModel):
    name: str
    email: EmailStr
    password: str


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class ProjectRequest(BaseModel):
    name: str
    description: str = ""


class PromptRequest(BaseModel):
    prompt: str


class ReviewRequest(BaseModel):
    status: str
    comment: str = ""


# --------------------------------------------------
# API USAGE LOGGER
# --------------------------------------------------

def log_api_usage(
    db: Session,
    job_id: int,
    model: str = "@cf/black-forest-labs/flux-1-schnell"
):
    usage = APIUsage(
        job_id=job_id,
        provider="Cloudflare",
        model=model,
        endpoint="Image Generation",
        request_count=1,
        status="queued"
    )

    db.add(usage)
    db.commit()


# --------------------------------------------------
# HOME
# --------------------------------------------------

@app.get("/")
def home():
    return {
        "message": "Welcome to Creativa AI",
        "status": "running",
        "documentation": "/docs"
    }


# --------------------------------------------------
# HEALTH CHECK
# --------------------------------------------------

@app.get("/health")
def health():
    return {
        "status": "healthy"
    }


# --------------------------------------------------
# USER REGISTRATION
# --------------------------------------------------

@app.post("/api/register")
def register(
    data: RegisterRequest,
    db: Session = Depends(get_db)
):

    existing = db.query(User).filter(
        User.email == data.email
    ).first()

    if existing:
        raise HTTPException(
            status_code=400,
            detail="Email already registered"
        )

    user = User(
        name=data.name,
        email=data.email,
        hashed_password=hash_password(data.password)
    )

    db.add(user)
    db.commit()
    db.refresh(user)

    return {
        "message": "Registration successful",
        "user_id": user.id,
        "name": user.name
    }


# --------------------------------------------------
# USER LOGIN
# --------------------------------------------------

@app.post("/api/login")
def login(
    data: LoginRequest,
    db: Session = Depends(get_db)
):

    user = db.query(User).filter(
        User.email == data.email
    ).first()

    if not user or not verify_password(
        data.password,
        user.hashed_password
    ):
        raise HTTPException(
            status_code=401,
            detail="Invalid email or password"
        )

    token = create_access_token({
        "sub": str(user.id)
    })

    return {
        "message": "Login successful",
        "access_token": token,
        "token_type": "bearer",
        "user_id": user.id
    }


# --------------------------------------------------
# CREATE PROJECT
# --------------------------------------------------

@app.post("/api/projects")
def create_project(
    data: ProjectRequest,
    owner_id: int,
    db: Session = Depends(get_db)
):

    owner = db.query(User).filter(
        User.id == owner_id
    ).first()

    if not owner:
        raise HTTPException(
            status_code=404,
            detail="User not found"
        )

    project = Project(
        name=data.name,
        description=data.description,
        owner_id=owner_id
    )

    db.add(project)
    db.commit()
    db.refresh(project)

    return project


# --------------------------------------------------
# LIST PROJECTS
# --------------------------------------------------

@app.get("/api/projects")
def list_projects(
    owner_id: int,
    db: Session = Depends(get_db)
):

    return db.query(Project).filter(
        Project.owner_id == owner_id
    ).all()


# --------------------------------------------------
# UPLOAD ASSET
# --------------------------------------------------

@app.post("/api/projects/{project_id}/upload")
def upload_asset(
    project_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db)
):

    project = db.query(Project).filter(
        Project.id == project_id
    ).first()

    if not project:
        raise HTTPException(
            status_code=404,
            detail="Project not found"
        )

    allowed = {
        ".png",
        ".jpg",
        ".jpeg",
        ".webp",
        ".pdf"
    }

    extension = Path(
        file.filename or ""
    ).suffix.lower()

    if extension not in allowed:
        raise HTTPException(
            status_code=400,
            detail="Unsupported file type"
        )

    filename = f"{uuid.uuid4().hex}{extension}"
    file_path = UPLOAD_DIR / filename

    try:
        with file_path.open("wb") as buffer:
            shutil.copyfileobj(file.file, buffer)

        asset = Asset(
            filename=file.filename or filename,
            file_path=f"/uploads/{filename}",
            project_id=project_id
        )

        db.add(asset)
        db.commit()
        db.refresh(asset)

        return {
            "message": "Asset uploaded successfully",
            "asset_id": asset.id,
            "file_url": asset.file_path
        }

    except Exception:
        db.rollback()

        if file_path.exists():
            file_path.unlink()

        raise HTTPException(
            status_code=500,
            detail="Asset upload failed"
        )


# --------------------------------------------------
# LIST PROJECT ASSETS
# --------------------------------------------------

@app.get("/api/projects/{project_id}/assets")
def list_assets(
    project_id: int,
    db: Session = Depends(get_db)
):

    project = db.query(Project).filter(
        Project.id == project_id
    ).first()

    if not project:
        raise HTTPException(
            status_code=404,
            detail="Project not found"
        )

    return db.query(Asset).filter(
        Asset.project_id == project_id
    ).order_by(Asset.created_at.desc()).all()


# --------------------------------------------------
# AI PROMPT ENHANCEMENT
# --------------------------------------------------

@app.post("/api/ai/enhance-prompt")
def prompt_enhancement(
    data: PromptRequest
):

    try:
        enhanced = enhance_prompt(data.prompt)

        return {
            "original_prompt": data.prompt,
            "enhanced_prompt": enhanced
        }

    except Exception as error:
        raise HTTPException(
            status_code=502,
            detail=str(error)
        )


# --------------------------------------------------
# NORMAL MULTIPLE IMAGE GENERATION
# --------------------------------------------------

@app.post("/api/projects/{project_id}/generate")
def create_generation_job(
    project_id: int,
    data: PromptRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db)
):

    project = db.query(Project).filter(
        Project.id == project_id
    ).first()

    if not project:
        raise HTTPException(
            status_code=404,
            detail="Project not found"
        )

    job = GenerationJob(
        prompt=data.prompt,
        status="queued",
        project_id=project_id
    )

    db.add(job)
    db.commit()
    db.refresh(job)

    try:
        log_api_usage(db, job.id)
    except Exception:
        db.rollback()

    background_tasks.add_task(
        process_generation_job,
        job.id
    )

    return {
        "message": "Generation job queued",
        "job_id": job.id,
        "status": job.status
    }


# --------------------------------------------------
# REFERENCE IMAGE UPLOAD AND GENERATION
# --------------------------------------------------

@app.post("/api/projects/{project_id}/generate-with-reference")
def generate_with_reference(
    project_id: int,
    background_tasks: BackgroundTasks,
    prompt: str = Form(...),
    file: UploadFile = File(...),
    db: Session = Depends(get_db)
):

    project = db.query(Project).filter(
        Project.id == project_id
    ).first()

    if not project:
        raise HTTPException(
            status_code=404,
            detail="Project not found"
        )

    allowed = {
        ".png",
        ".jpg",
        ".jpeg",
        ".webp"
    }

    extension = Path(
        file.filename or ""
    ).suffix.lower()

    if extension not in allowed:
        raise HTTPException(
            status_code=400,
            detail="Unsupported reference image type"
        )

    try:
        from PIL import Image

        file.file.seek(0)

        with Image.open(file.file) as image:
            image.verify()

        file.file.seek(0)

    except Exception:
        raise HTTPException(
            status_code=400,
            detail="Invalid image file"
        )

    filename = f"{uuid.uuid4().hex}{extension}"
    reference_path = UPLOAD_DIR / filename

    try:
        with reference_path.open("wb") as buffer:
            shutil.copyfileobj(file.file, buffer)

        reference_asset = Asset(
            filename=file.filename or filename,
            file_path=f"/uploads/{filename}",
            prompt=prompt,
            project_id=project_id,
            review_status="pending"
        )

        db.add(reference_asset)
        db.commit()
        db.refresh(reference_asset)

        job = GenerationJob(
            prompt=prompt,
            status="queued",
            project_id=project_id
        )

        db.add(job)
        db.commit()
        db.refresh(job)

        try:
            log_api_usage(db, job.id)
        except Exception:
            db.rollback()

        background_tasks.add_task(
            process_generation_job,
            job.id,
            str(reference_path),
            reference_asset.id
        )

        return {
            "message": "Reference-based generation job queued",
            "job_id": job.id,
            "reference_asset_id": reference_asset.id,
            "status": job.status
        }

    except Exception:
        db.rollback()

        if reference_path.exists():
            reference_path.unlink()

        raise HTTPException(
            status_code=500,
            detail="Reference upload or job creation failed"
        )


# --------------------------------------------------
# GENERATION JOB STATUS
# --------------------------------------------------

@app.get("/api/jobs/{job_id}")
def get_job_status(
    job_id: int,
    db: Session = Depends(get_db)
):

    job = db.query(GenerationJob).filter(
        GenerationJob.id == job_id
    ).first()

    if not job:
        raise HTTPException(
            status_code=404,
            detail="Job not found"
        )

    return job


# --------------------------------------------------
# REQUEST AN IMAGE REVISION
# --------------------------------------------------

@app.post("/api/assets/{asset_id}/revise")
def revise_asset(
    asset_id: int,
    data: PromptRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db)
):

    parent_asset = db.query(Asset).filter(
        Asset.id == asset_id
    ).first()

    if not parent_asset:
        raise HTTPException(
            status_code=404,
            detail="Original asset not found"
        )

    if not data.prompt.strip():
        raise HTTPException(
            status_code=400,
            detail="Revision prompt cannot be empty"
        )

    job = GenerationJob(
        prompt=data.prompt,
        status="queued",
        project_id=parent_asset.project_id
    )

    db.add(job)
    db.commit()
    db.refresh(job)

    try:
        log_api_usage(
            db,
            job.id,
            model="@cf/black-forest-labs/flux-2-klein-4b"
        )
    except Exception:
        db.rollback()

    background_tasks.add_task(
        process_revision_job,
        job.id,
        parent_asset.id
    )

    return {
        "message": "Image revision job queued",
        "job_id": job.id,
        "parent_asset_id": parent_asset.id,
        "status": job.status
    }


# --------------------------------------------------
# GET COMPLETE ASSET VERSION HISTORY
# --------------------------------------------------

@app.get("/api/assets/{asset_id}/versions")
def get_asset_versions(
    asset_id: int,
    db: Session = Depends(get_db)
):

    selected_asset = db.query(Asset).filter(
        Asset.id == asset_id
    ).first()

    if not selected_asset:
        raise HTTPException(
            status_code=404,
            detail="Asset not found"
        )

    root_asset = selected_asset

    while root_asset.parent_asset_id is not None:
        parent = db.query(Asset).filter(
            Asset.id == root_asset.parent_asset_id
        ).first()

        if not parent:
            break

        root_asset = parent

    all_assets = db.query(Asset).filter(
        Asset.project_id == root_asset.project_id
    ).order_by(Asset.created_at.asc()).all()

    version_ids = {root_asset.id}
    changed = True

    while changed:
        changed = False

        for asset in all_assets:
            if (
                asset.parent_asset_id in version_ids
                and asset.id not in version_ids
            ):
                version_ids.add(asset.id)
                changed = True

    versions = [
        asset for asset in all_assets
        if asset.id in version_ids
    ]

    return {
        "original_asset_id": root_asset.id,
        "total_versions": len(versions),
        "versions": versions
    }


# --------------------------------------------------
# ASSET REVIEW AND APPROVAL
# --------------------------------------------------

@app.post("/api/assets/{asset_id}/review")
def review_asset(
    asset_id: int,
    data: ReviewRequest,
    db: Session = Depends(get_db)
):

    if data.status not in {
        "approved",
        "rejected",
        "revision"
    }:
        raise HTTPException(
            status_code=400,
            detail="Invalid review status"
        )

    asset = db.query(Asset).filter(
        Asset.id == asset_id
    ).first()

    if not asset:
        raise HTTPException(
            status_code=404,
            detail="Asset not found"
        )

    asset.review_status = data.status
    asset.review_comment = data.comment

    db.commit()

    return {
        "message": "Review updated",
        "asset_id": asset.id,
        "status": asset.review_status,
        "comment": asset.review_comment
    }


# --------------------------------------------------
# ADMIN DASHBOARD
# --------------------------------------------------

@app.get("/api/admin/dashboard")
def admin_dashboard(
    db: Session = Depends(get_db)
):

    total_users = db.query(User).count()

    total_projects = db.query(Project).count()

    total_generated_images = db.query(Asset).filter(
        Asset.file_path.like("/generated/%")
    ).count()

    total_jobs = db.query(GenerationJob).count()

    completed_jobs = db.query(GenerationJob).filter(
        func.lower(GenerationJob.status).in_(
            ["completed", "complete", "success", "succeeded"]
        )
    ).count()

    failed_jobs = db.query(GenerationJob).filter(
        func.lower(GenerationJob.status).in_(
            ["failed", "error"]
        )
    ).count()

    queued_jobs = db.query(GenerationJob).filter(
        func.lower(GenerationJob.status).in_(
            ["queued", "pending"]
        )
    ).count()

    # API usage overview
    total_api_requests = db.query(
        func.coalesce(
            func.sum(APIUsage.request_count), 0
        )
    ).scalar()

    successful_api_requests = db.query(
        func.coalesce(
            func.sum(APIUsage.request_count), 0
        )
    ).filter(
        func.lower(APIUsage.status).in_(
            ["success", "completed"]
        )
    ).scalar()

    failed_api_requests = db.query(
        func.coalesce(
            func.sum(APIUsage.request_count), 0
        )
    ).filter(
        func.lower(APIUsage.status).in_(
            ["failed", "error"]
        )
    ).scalar()

    queued_api_requests = db.query(
        func.coalesce(
            func.sum(APIUsage.request_count), 0
        )
    ).filter(
        func.lower(APIUsage.status) == "queued"
    ).scalar()

    recent_jobs = db.query(
        GenerationJob
    ).order_by(
        GenerationJob.created_at.desc()
    ).limit(10).all()

    recent_activity = []

    for job in recent_jobs:
        project = db.query(Project).filter(
            Project.id == job.project_id
        ).first()

        recent_activity.append({
            "job_id": job.id,
            "prompt": job.prompt,
            "status": job.status,
            "project_id": job.project_id,
            "project_name": project.name if project else "Unknown",
            "created_at": job.created_at,
            "completed_at": job.completed_at,
            "error_message": job.error_message
        })

    return {
        "dashboard": {
            "total_users": total_users,
            "total_projects": total_projects,
            "total_generated_images": total_generated_images,
            "total_generation_jobs": total_jobs,
            "completed_jobs": completed_jobs,
            "failed_jobs": failed_jobs,
            "queued_jobs": queued_jobs
        },
        "api_usage": {
            "provider": "Cloudflare",
            "total_requests": int(total_api_requests or 0),
            "successful_requests": int(successful_api_requests or 0),
            "failed_requests": int(failed_api_requests or 0),
            "queued_requests": int(queued_api_requests or 0),
            "note": "Counts recorded generation requests. Actual provider call outcomes require task-level logging."
        },
        "recent_activity": recent_activity
    }
