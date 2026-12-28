import os
import sys
from pathlib import Path
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

# Ensure ml-service root is on sys.path
ML_SERVICE_DIR = Path(__file__).resolve().parent.parent
if str(ML_SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(ML_SERVICE_DIR))

from api.routes.crime import router as crime_router
from api.routes.analytics import router as analytics_router
from api.security import is_production_env
from api.services.crime_service import crime_service
from api.services.analytics_service import analytics_service


def get_allowed_origins() -> list[str]:
    """
    Builds an explicit CORS allowlist from environment configuration.
    FastAPI is an internal microservice; browser access is not required in production.
    Unrestricted wildcard origins ('*') are explicitly rejected.
    """
    raw_origins = os.getenv("CORS_ORIGINS") or os.getenv("CORS_ORIGIN") or ""
    configured = [
        origin.strip().rstrip("/")
        for origin in raw_origins.split(",")
        if origin.strip() and origin.strip() != "*"
    ]

    if is_production_env():
        return configured

    dev_defaults = [
        "http://localhost:5000",
        "http://127.0.0.1:5000",
    ]
    return list(dict.fromkeys(configured + dev_defaults))


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Lifespan handler: loads ML model artifacts and historical analytics dataset ONCE upon service startup."""
    print("Initializing CrimePulse ML Service Lifespan...")
    if is_production_env() and not os.getenv("ML_API_KEY", "").strip():
        print("⚠️ WARNING: ML_API_KEY is not configured in production; protected endpoints will fail safely (503).")
    crime_service.initialize()
    analytics_service.initialize()
    yield
    print("Shutting down CrimePulse ML Service...")

_is_prod = is_production_env()

app = FastAPI(
    title="CrimePulse ML Microservice",
    description="Inference and historical crime analytics REST API powered by historical district-wise crime data and Random Forest classification.",
    version="1.0.0",
    lifespan=lifespan,
    docs_url=None if _is_prod else "/docs",
    redoc_url=None if _is_prod else "/redoc",
    openapi_url=None if _is_prod else "/openapi.json",
)

allowed_origins = get_allowed_origins()

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type", "Accept", "X-API-Key"],
)

app.include_router(crime_router)
app.include_router(analytics_router)

