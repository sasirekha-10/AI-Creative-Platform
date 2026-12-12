
import os
import base64
from io import BytesIO

import httpx
from PIL import Image
from dotenv import load_dotenv

load_dotenv()

ACCOUNT_ID = os.getenv("CLOUDFLARE_ACCOUNT_ID")
API_TOKEN = os.getenv("CLOUDFLARE_API_TOKEN")

# Existing text-to-image model
MODEL = "@cf/black-forest-labs/flux-1-schnell"

# Image-to-image model
REFERENCE_MODEL = "@cf/black-forest-labs/flux-2-klein-4b"


def get_headers():
    if not ACCOUNT_ID or not API_TOKEN:
        raise ValueError("Cloudflare credentials missing in .env")

    return {
        "Authorization": f"Bearer {API_TOKEN}"
    }


def decode_image_response(response):
    response.raise_for_status()

    content_type = response.headers.get("content-type", "")

    if "application/json" in content_type:
        result = response.json()

        if result.get("success") is False:
            raise RuntimeError(
                f"Cloudflare error: {result.get('errors')}"
            )

        image_data = result.get("result", {}).get("image")

        if not image_data:
            raise RuntimeError(
                "No image returned by Cloudflare"
            )

        return base64.b64decode(image_data)

    return response.content


def resize_reference_image(image_bytes: bytes):
    """Resize reference image to meet Cloudflare's input limit."""

    try:
        image = Image.open(BytesIO(image_bytes))
        image = image.convert("RGB")

        # Keep aspect ratio and make both dimensions <= 512
        image.thumbnail((512, 512))

        output = BytesIO()
        image.save(output, format="PNG")

        return output.getvalue()

    except Exception as error:
        raise ValueError(
            f"Unable to process reference image: {error}"
        )


async def generate_image(prompt: str):
    """Generate a new image using FLUX.1 Schnell."""

    url = (
        f"https://api.cloudflare.com/client/v4/accounts/"
        f"{ACCOUNT_ID}/ai/run/{MODEL}"
    )

    headers = get_headers()

    payload = {
        "prompt": prompt
    }

    async with httpx.AsyncClient(timeout=180.0) as client:
        response = await client.post(
            url,
            headers=headers,
            json=payload
        )

    return decode_image_response(response)


async def generate_image_with_reference(
    prompt: str,
    image_bytes: bytes,
    image_name: str = "reference.png",
    content_type: str = "image/png"
):
    """Generate or edit an image using an original reference image."""

    if not image_bytes:
        raise ValueError("Reference image is empty")

    url = (
        f"https://api.cloudflare.com/client/v4/accounts/"
        f"{ACCOUNT_ID}/ai/run/{REFERENCE_MODEL}"
    )

    headers = get_headers()

    # Cloudflare requires reference images smaller than 512x512
    processed_image = resize_reference_image(image_bytes)

    data = {
        "prompt": prompt,
        "width": "1024",
        "height": "1024"
    }

    files = {
        "input_image_0": (
            image_name,
            processed_image,
            "image/png"
        )
    }

    async with httpx.AsyncClient(timeout=240.0) as client:
        response = await client.post(
            url,
            headers=headers,
            data=data,
            files=files
        )

    return decode_image_response(response)
