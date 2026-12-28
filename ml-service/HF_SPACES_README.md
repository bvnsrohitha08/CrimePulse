---
title: CrimePulse ML Service
emoji: 📊
colorFrom: blue
colorTo: indigo
sdk: docker
app_port: 7860
pinned: false
---

# CrimePulse ML Microservice (Hugging Face Spaces)

FastAPI inference and historical NCRB (2001–2012) crime analytics backend for **CrimePulse**.

## Deployment Notes
1. Copy the contents of `ml-service/` into your Hugging Face Space repository (renaming this file to `README.md` at the Space root).
2. Track `*.joblib` with **Git LFS** before pushing (`rf_model.joblib` is `33.72 MB`, exceeding the standard 10 MB Git blob threshold on Hugging Face).
3. Configure Space Secrets under **Settings → Variables and secrets**:
   - `ML_API_KEY` *(Secret)*: Strong 64-character random shared secret matching Render's `ML_API_KEY`.
   - `ENVIRONMENT` *(Variable)*: `production`
4. Only `GET /health` is publicly accessible. All prediction, explainability, simulation, and analytics endpoints require `X-API-Key` and Swagger `/docs` is disabled in production.
