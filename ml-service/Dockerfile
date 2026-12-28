# CrimePulse ML Microservice — Hugging Face Spaces (Docker SDK)
# Cloud-built Linux container serving FastAPI + PureRandomForestClassifier on port 7860.
# No secrets are embedded in this image; configure ML_API_KEY via Hugging Face Space Secrets.

FROM python:3.14-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    ENVIRONMENT=production \
    PYTHONPATH=/app:/app/crime-prediction

# Create non-root user (UID 1000 required by Hugging Face Spaces)
RUN useradd -m -u 1000 user

WORKDIR /app

# Install pinned, OSV-audited Python dependencies
COPY --chown=user:user api/requirements.txt /app/api/requirements.txt
RUN pip install --no-cache-dir -r /app/api/requirements.txt

# Copy ML API, predictor modules, trained model artifacts, and original NCRB CSV
COPY --chown=user:user api/ /app/api/
COPY --chown=user:user crime-prediction/src/ /app/crime-prediction/src/
COPY --chown=user:user crime-prediction/data/crime_dataset_india.csv /app/crime-prediction/data/crime_dataset_india.csv
COPY --chown=user:user crime-prediction/model/reproduced/ /app/crime-prediction/model/reproduced/

USER user

EXPOSE 7860

# Single Uvicorn worker prevents duplicating the ~495 MB Random Forest model in memory
CMD ["uvicorn", "api.main:app", "--host", "0.0.0.0", "--port", "7860", "--workers", "1"]
