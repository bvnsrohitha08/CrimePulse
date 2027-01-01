# 🚨 CrimePulse — Intelligent Crime Analytics & Prediction

CrimePulse is an end-to-end machine learning-powered web application designed for historical crime pattern forecasting, explainable predictions, statistical crime analysis, and interactive geospatial visualization.

The platform transforms historical Indian crime records into meaningful insights through machine learning, interactive dashboards, statistical analysis, and data-driven visualizations.

## 🌐 Live Application

**Explore CrimePulse:** [https://crime-pulse.vercel.app](https://crime-pulse.vercel.app)

[![Live Demo](https://img.shields.io/badge/Live_Demo-CrimePulse-success?style=for-the-badge&logo=vercel)](https://crime-pulse.vercel.app)

---

## ✨ Key Features

### 1. 🎯 Smart Crime Prediction

- Predicts the dominant crime category for the following year using historical district-level crime records.
- Provides intelligent state, district, and year selection.
- Supports 35 historical Indian states and union territories.
- Displays probability distributions across six major crime categories.
- Allows authenticated users to save and revisit their prediction history.

### 2. 🧠 Explainable AI (XAI)

- Explains the factors influencing machine learning predictions.
- Visualizes global feature importance using Random Forest split frequency.
- Provides local sensitivity analysis for individual predictions.
- Helps users understand model behavior beyond classification results.

### 3. ⚠️ Historical Anomaly Detection

- Identifies unusual changes in historical crime patterns.
- Uses the Interquartile Range (IQR) statistical method.
- Highlights significant year-over-year crime fluctuations.
- Provides interactive historical anomaly visualizations.

### 4. 📊 Crime Correlation Analysis

- Examines relationships between different crime categories.
- Supports Pearson and Spearman correlation methods.
- Displays interactive correlation matrices.
- Helps identify positive and negative statistical relationships within historical crime records.

### 5. 🔄 What-If Simulation

- Allows users to modify crime-related input values.
- Generates alternative predictions based on hypothetical scenarios.
- Compares original and simulated prediction probabilities.
- Provides warnings for inputs outside historical data ranges.
- Performs simulations without modifying saved prediction records.

### 6. 📄 Automated Report Generation

- Generates downloadable crime analysis reports.
- Supports PDF and Excel (XLSX) formats.
- Presents analytical results in structured, shareable formats.
- Performs report generation directly within the browser.

### 7. 🗺️ Interactive Geographical Heatmap

- Visualizes historical crime distribution across Indian states and union territories.
- Provides year and crime category filters.
- Includes interactive tooltips, color legends, and map zoom controls.
- Uses historical administrative boundaries aligned with the dataset period.
- Supports geographical comparison of reported crime counts.

---

## 📈 Additional Capabilities

- Secure user registration and login.
- Personalized analysis history.
- Historical crime trend visualization.
- Crime category distribution charts.
- Regional crime comparisons.
- Multidimensional historical data analysis.
- Machine learning model evaluation.
- Responsive user interface.
- Protected application routes.
- Centralized error handling.

---

## 🛠️ Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | React 19, Vite, Tailwind CSS |
| Data Visualization | Recharts, Interactive Geospatial Maps |
| UI Icons | Lucide React |
| Backend | Node.js, Express.js |
| Machine Learning API | Python, FastAPI |
| Machine Learning | Custom Pure-Python Random Forest |
| Data Processing | Pandas, NumPy |
| Model Serialization | Joblib |
| Database | MongoDB Atlas, Mongoose |
| Authentication | JWT, Bcrypt |
| Report Generation | jsPDF, ExcelJS |
| Frontend Deployment | Vercel |
| Backend Deployment | Render |
| ML Service Deployment | Vercel |
| Version Control | Git, GitHub |

---

## 🏗️ System Architecture

CrimePulse follows a decoupled, three-service architecture that separates the user interface, application logic, and machine learning operations.

```mermaid
flowchart TD
    U[User] --> F[React Frontend - Vercel]
    F -->|HTTPS REST API + JWT| B[Express API Gateway - Render]
    B -->|Authenticated ML Requests| M[FastAPI ML Service - Vercel]
    B -->|User Accounts and Analysis Records| D[(MongoDB Atlas)]
    M --> R[Custom Random Forest Model]
    M --> H[Historical Crime Dataset]
    R --> M
    H --> M
```

### React Frontend — frontend/

- Built using React 19, Vite, and Tailwind CSS.
- Provides interactive dashboards, predictions, statistical analysis, and geospatial visualizations.
- Communicates exclusively with the Express API gateway.
- Handles authentication state, protected routes, and report generation.

### Express API Gateway — backend/

- Node.js and Express REST API.
- Manages authentication, authorization, input validation, and database operations.
- Connects securely to MongoDB Atlas.
- Acts as an authenticated gateway between the frontend and ML service.
- Implements rate limiting, CORS restrictions, and centralized error handling.

### Python ML Microservice — ml-service/

- Inference-only FastAPI microservice.
- Uses a custom pure-Python Random Forest classifier.
- Performs crime prediction, explainability, statistical analysis, and simulation.
- Implements thread-safe lazy initialization for model and analytics resources.
- Protects analytical endpoints using server-to-server API key authentication.

---

## ☁️ Cloud Deployment

CrimePulse uses cloud-hosted services without requiring Docker for its current deployment.

| Service | Hosting Platform | Deployment URL |
|---|---|---|
| React Frontend | Vercel | [Live Application](https://crime-pulse.vercel.app) |
| Express Backend | Render | [Backend Health](https://crimepulse-backend-78r5.onrender.com/api/health) |
| FastAPI ML Service | Vercel | [ML Service Health](https://crimepulse-ml.vercel.app/health) |
| Database | MongoDB Atlas | Managed Cloud Database |

### Deployment Highlights

- Vercel Hobby hosting for the frontend and ML service.
- Render Free hosting for the Express backend.
- MongoDB Atlas M0 cloud database.
- Environment-based configuration.
- HTTPS communication between services.
- Server-side protection of credentials and API keys.
- Independent service deployment.

**Note:** Free-tier hosting may introduce cold-start delays after periods of inactivity.

---

## 🤖 Machine Learning Model

CrimePulse uses a custom Random Forest classifier implemented in pure Python to forecast the dominant crime category for the following year.

### Model Configuration

| Parameter | Value |
|---|---|
| Algorithm | Random Forest Classifier |
| Number of Estimators | 300 |
| Maximum Tree Depth | 15 |
| Minimum Samples Split | 5 |
| Class Weighting | Balanced |
| Random Seed | 42 |
| Input Features | 15 |
| Target Classes | 6 |
| Prediction Type | Multiclass Classification |

### Model Evaluation

| Evaluation Metric | Result |
|---|---|
| Test Accuracy | 82.73% |
| Macro F1-Score | 0.640 |
| Training Samples | 5,561 |
| Testing Samples | 2,206 |
| Training Input Years | 2001–2008 |
| Testing Input Years | 2009–2011 |

The model uses a chronological training and testing split to evaluate its ability to classify subsequent historical crime patterns.

The trained model is serialized using Joblib and loaded during inference. Model retraining is not required to run the application.

### Model Limitations

- Performance varies across crime categories.
- Minority crime categories may have lower classification performance.
- Model confidence scores are not calibrated real-world crime probabilities.
- Predictions are restricted to the historical context supported by the dataset.

---

## 📚 Dataset Overview

CrimePulse uses historical district-wise Indian crime records originating from the National Crime Records Bureau (NCRB).

| Dataset Attribute | Details |
|---|---|
| Country | India |
| Historical Period | 2001–2012 |
| Original Records | 9,017 |
| Processed District-Level Records | 8,609 |
| Original Dataset Columns | 33 |
| Historical States and Union Territories | 35 |
| Unique State-District Combinations | 828 |

### Dataset Sources

- National Crime Records Bureau (NCRB): https://ncrb.gov.in/
- Open Government Data Platform India: https://www.data.gov.in/
- Geospatial Boundary Data: https://github.com/datameet/maps

Historical geographical boundaries are adapted from DataMeet administrative boundary data. See `THIRD_PARTY_LICENSES.md` for attribution and applicable third-party licensing information.

The dataset represents historical administrative boundaries and reported crime counts. It does not represent current crime conditions or population-adjusted crime rates.

---

## 📂 Project Structure

```text
CrimePulse/
│
├── frontend/
│   ├── src/
│   ├── public/
│   ├── package.json
│   └── vercel.json
│
├── backend/
│   ├── src/
│   ├── package.json
│   └── .env.example
│
├── ml-service/
│   ├── api/
│   │   ├── services/
│   │   ├── tests/
│   │   ├── main.py
│   │   └── requirements.txt
│   │
│   ├── crime-prediction/
│   │   ├── data/
│   │   ├── model/
│   │   └── tests/
│   │
│   ├── main.py
│   ├── requirements.txt
│   └── vercel.json
│
├── start-crimepulse.ps1
├── stop-crimepulse.ps1
├── check-crimepulse.ps1
├── render.yaml
├── THIRD_PARTY_LICENSES.md
├── package.json
└── README.md
```

---

## ⚙️ Prerequisites

To run CrimePulse locally, install:

- Node.js 22 LTS recommended.
- npm.
- Python 3.14 recommended.
- Git.
- MongoDB Atlas account with a configured database.
- Windows PowerShell for the automated startup scripts.

Docker is not required for local development using the native-process setup.

---

## 🚀 Getting Started

### 1. Clone the Repository

```bash
git clone https://github.com/bvnsrohitha08/CrimePulse.git
cd CrimePulse
```

### 2. Configure the Backend

From the project root:

```powershell
cd backend
Copy-Item .env.example .env
npm ci
```

Configure `backend/.env`:

```env
PORT=5000
NODE_ENV=development

MONGODB_URI=your_mongodb_atlas_connection_string

ML_SERVICE_URL=http://127.0.0.1:8000
ML_SERVICE_TIMEOUT_MS=90000

JWT_SECRET=your_secure_jwt_secret
JWT_EXPIRES_IN=1h

ML_API_KEY=your_local_ml_api_key

CORS_ORIGINS=http://localhost:3000
```

Never commit actual database credentials, JWT secrets, or API keys.

### 3. Configure the Python ML Environment

From the project root:

```powershell
cd ml-service

python -m venv crime-prediction/.venv

.\crime-prediction\.venv\Scripts\python.exe -m pip install -r api/requirements.txt
```

### 4. Configure the Frontend

From the project root:

```powershell
cd frontend
Copy-Item .env.example .env
npm ci
```

Configure `frontend/.env`:

```env
VITE_API_BASE_URL=http://localhost:5000/api
```

---

## ⚡ Start All Services with One Command

After completing the initial configuration, run the following command from the project root:

```powershell
npm start
```

Alternatively:

```powershell
.\start-crimepulse.ps1
```

The automated startup script:

- Verifies environment configuration.
- Detects the Python virtual environment.
- Checks required ports.
- Reuses existing healthy CrimePulse services.
- Starts missing services in separate PowerShell windows.
- Verifies ML model and database readiness.
- Automatically opens the frontend in the default browser.

### Local Service URLs

| Service | URL |
|---|---|
| React Frontend | http://localhost:3000 |
| Express Backend | http://127.0.0.1:5000 |
| FastAPI ML Service | http://127.0.0.1:8000 |
| Local ML API Documentation | http://127.0.0.1:8000/docs |

### Server Management

| Action | npm Command | PowerShell Command |
|---|---|---|
| Start All Services | `npm start` | `.\start-crimepulse.ps1` |
| Check Service Status | `npm run status` | `.\check-crimepulse.ps1` |
| Stop All Services | `npm stop` | `.\stop-crimepulse.ps1` |

---

## 🔧 Manual Service Startup

Alternatively, start each service in a separate terminal.

### Terminal 1 — FastAPI ML Service

From the project root:

```powershell
cd ml-service

$env:ENVIRONMENT="development"
$env:ML_API_KEY="your_local_ml_api_key"

.\crime-prediction\.venv\Scripts\python.exe -m uvicorn api.main:app --host 127.0.0.1 --port 8000 --workers 1
```

The ML API key must match the value configured in `backend/.env` when local API key authentication is enabled.

### Terminal 2 — Express Backend

From the project root:

```powershell
cd backend
npm run dev
```

### Terminal 3 — React Frontend

From the project root:

```powershell
cd frontend
npm run dev
```

Open http://localhost:3000 in your browser.

---

## 🩺 Service Health Checks

### ML Service

```http
GET /health
```

Expected response:

```json
{
  "status": "ok",
  "service": "crimepulse-ml",
  "model_loaded": true
}
```

### Express Backend

```http
GET /api/health
```

Expected response:

```json
{
  "status": "ok",
  "service": "crimepulse-backend"
}
```

### Database Connectivity

```http
GET /api/health/db
```

Expected response:

```json
{
  "status": "ok",
  "database": "connected"
}
```

---

## 🧪 Testing & Quality Assurance

CrimePulse includes independent automated test suites covering frontend functionality, backend security, machine learning inference, and service integration.

### Frontend

```bash
cd frontend
npm test
npm run lint
npm run build
```

### Backend

```bash
cd backend
npm test
```

For live integration testing, configure a dedicated isolated test database and start the required services before running:

```bash
npm run test:e2e
```

Never run automated integration tests against the production database.

### Python ML Service

From `ml-service/`:

```powershell
.\crime-prediction\.venv\Scripts\python.exe -m unittest api/tests/test_api.py
```

### Model Inference Tests

From `ml-service/crime-prediction/`:

```powershell
.\.venv\Scripts\python.exe -m unittest tests/test_predictor.py
```

### Verification Coverage

- Authentication and authorization.
- User-specific analysis history.
- Machine learning prediction.
- Explainable AI.
- Historical anomaly detection.
- Correlation analysis.
- What-if simulation.
- PDF and Excel report generation.
- Geographical heatmap.
- Database connectivity.
- CORS enforcement.
- Cloud service health and ML endpoint verification.

---

## 🔐 Security Architecture

CrimePulse implements multiple security measures across its application layers:

- Bcrypt password hashing.
- JWT-based authentication.
- Protected API endpoints and frontend routes.
- Server-side ownership enforcement.
- Restricted CORS configuration.
- API rate limiting.
- Request validation.
- Environment-based secret management.
- API key authentication between Express and FastAPI.
- Restricted database user privileges.
- Production error response sanitization.
- Disabled interactive ML API documentation in production.

### Token Storage

JWT tokens are stored in browser localStorage. Token management is centralized to support future migration to HttpOnly cookies.

As with any localStorage-based authentication implementation, preventing cross-site scripting vulnerabilities remains important.

### Data Privacy

User accounts and saved prediction records are stored in MongoDB Atlas. Protected analysis operations derive user ownership from verified authentication tokens rather than client-supplied user identifiers.

---

## ⚖️ Responsible AI & Ethical Disclaimer

CrimePulse is designed exclusively for academic research, machine learning experimentation, and historical crime pattern analysis.

- Predictions are statistical classifications, not guarantees of future crime events.
- Model confidence scores do not represent the real-world probability of a crime occurring.
- Historical reported crime counts may reflect differences in reporting practices, administrative boundaries, and data quality.
- Correlation does not establish causation.
- What-if simulations are hypothetical analytical scenarios, not causal forecasts.
- Geographical heatmaps visualize historical reported crime counts, not current safety levels or population-adjusted risk.
- The platform must not be used for individual profiling, discriminatory decision-making, or as the sole basis for law enforcement actions.

---

## 🎯 Project Objectives

- Apply machine learning to historical crime datasets.
- Make statistical predictions more interpretable through Explainable AI.
- Simplify complex historical crime data using interactive visualizations.
- Enable geographical and temporal crime pattern exploration.
- Demonstrate secure full-stack machine learning application development.
- Deliver an accessible cloud-hosted academic analytics platform.

---

## 📜 License & Attribution

See the repository's `LICENSE` file for the application source code license.

Historical datasets, geographical boundaries, and third-party resources remain subject to their respective licensing and attribution requirements.

Additional attribution details are available in `THIRD_PARTY_LICENSES.md`.

---

## 👩‍💻 Developer

**Venkata Naga Sai Rohitha**

B.Tech — Computer Science and Engineering

GitHub: [bvnsrohitha08](https://github.com/bvnsrohitha08)

---

⭐ If you find CrimePulse useful, consider starring the repository!

**CrimePulse — Transforming Historical Crime Data into Meaningful Insights.**
