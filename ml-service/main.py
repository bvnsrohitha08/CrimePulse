"""
Vercel Serverless ASGI Entrypoint for CrimePulse FastAPI ML Service.
Preserves custom PureRandomForestClassifier / PureLabelEncoder import paths
and reuses the existing api.main FastAPI application.
"""

import sys
from pathlib import Path

ML_SERVICE_ROOT = Path(__file__).resolve().parent
CRIME_PREDICTION_DIR = ML_SERVICE_ROOT / "crime-prediction"

for p in (str(ML_SERVICE_ROOT), str(CRIME_PREDICTION_DIR)):
    if p not in sys.path:
        sys.path.insert(0, p)

from api.main import app  # noqa: E402, F401
