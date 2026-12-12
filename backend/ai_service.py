
import os
from dotenv import load_dotenv
from google import genai

load_dotenv()

API_KEY = os.getenv("GEMINI_API_KEY")

client = genai.Client(api_key=API_KEY) if API_KEY else None


def enhance_prompt(prompt: str) -> str:
    if not client:
        return (
            f"{prompt}. Professional quality, detailed composition, "
            "balanced lighting and visually appealing design."
        )

    response = client.models.generate_content(
        model="gemini-3.5-flash",
        contents=(
            "Improve this creative image-generation prompt. "
            "Preserve the original idea and add useful visual details: "
            + prompt
        )
    )

    return response.text


def generate_image(prompt: str, output_path: str):
    raise NotImplementedError(
        "Image generation provider will be connected separately."
    )
