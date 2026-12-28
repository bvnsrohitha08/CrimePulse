import hmac
import os
from typing import Optional
from fastapi import Header, HTTPException, status

_UNCONFIGURED_DEV_WARNED = False


def is_production_env() -> bool:
    """Returns True when the ML service is configured to run in production mode."""
    env_val = (
        os.getenv("ENVIRONMENT")
        or os.getenv("APP_ENV")
        or os.getenv("NODE_ENV")
        or "development"
    )
    return env_val.strip().lower() == "production"


def verify_internal_api_key(
    x_api_key: Optional[str] = Header(default=None, alias="X-API-Key")
) -> None:
    """
    Validates shared-secret internal authentication between Express and FastAPI
    using constant-time comparison (hmac.compare_digest).

    - When ML_API_KEY is configured: X-API-Key header must match exactly.
    - When ML_API_KEY is missing in production: fails safely with HTTP 503.
    - When ML_API_KEY is missing in local development: permits local requests
      with a one-time console notice (never logs any secret value).
    """
    global _UNCONFIGURED_DEV_WARNED

    expected_key = os.getenv("ML_API_KEY", "").strip()

    if not expected_key:
        if is_production_env():
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail={
                    "error": "ML_AUTH_MISCONFIGURED",
                    "message": "Internal ML service authentication is not configured."
                }
            )
        if not _UNCONFIGURED_DEV_WARNED:
            print(
                "⚠️ ML_API_KEY is not set. Allowing unauthenticated local development requests."
            )
            _UNCONFIGURED_DEV_WARNED = True
        return

    if not x_api_key or not isinstance(x_api_key, str):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={
                "error": "UNAUTHORIZED",
                "message": "Missing internal authentication header."
            }
        )

    provided_key = x_api_key.strip()
    if not hmac.compare_digest(provided_key.encode("utf-8"), expected_key.encode("utf-8")):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={
                "error": "UNAUTHORIZED",
                "message": "Invalid internal authentication credentials."
            }
        )
