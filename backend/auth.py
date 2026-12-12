
from datetime import datetime, timedelta, timezone
from jose import JWTError, jwt
from pwdlib import PasswordHash
import os
from dotenv import load_dotenv


load_dotenv()


# Authentication configuration
SECRET_KEY = os.getenv(
    "SECRET_KEY",
    "creativa-development-secret-change-later"
)

ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60

password_hash = PasswordHash.recommended()


def hash_password(password: str) -> str:
    """Securely hash a user's password."""

    if not isinstance(password, str) or not password.strip():
        raise ValueError("Password cannot be empty")

    return password_hash.hash(password)


def verify_password(password: str, hashed_password: str) -> bool:
    """Verify a password against its stored hash."""

    if not isinstance(password, str) or not isinstance(hashed_password, str):
        return False

    try:
        return password_hash.verify(password, hashed_password)
    except (ValueError, TypeError):
        return False


def create_access_token(data: dict):
    """Create a JWT access token with an expiration time."""

    if not isinstance(data, dict):
        raise ValueError("Token data must be a dictionary")

    to_encode = data.copy()

    expire = datetime.now(timezone.utc) + timedelta(
        minutes=ACCESS_TOKEN_EXPIRE_MINUTES
    )

    issued_at = datetime.now(timezone.utc)

    to_encode.update({
        "exp": expire,
        "iat": issued_at,
    })

    return jwt.encode(
        to_encode,
        SECRET_KEY,
        algorithm=ALGORITHM
    )


def verify_token(token: str):
    """Verify a JWT token and return its payload."""

    if not isinstance(token, str) or not token.strip():
        return None

    try:
        payload = jwt.decode(
            token,
            SECRET_KEY,
            algorithms=[ALGORITHM],
            options={
                "require_exp": True,
                "require_iat": True,
            }
        )

        # Ensure the token belongs to a user
        if not payload.get("sub"):
            return None

        return payload

    except (JWTError, ValueError, TypeError):
        return None
