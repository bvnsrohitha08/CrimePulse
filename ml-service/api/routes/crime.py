from fastapi import APIRouter, Depends, HTTPException, status
from api.schemas import (
    PredictionRequest,
    PredictionResponse,
    PredictionExplanationResponse,
    SimulationRequest,
    SimulationResponse,
    HealthResponse,
    ModelInfoResponse,
    ErrorResponse
)
from api.security import verify_internal_api_key
from api.services.crime_service import crime_service

router = APIRouter()

@router.get(
    "/health",
    response_model=HealthResponse,
    summary="Service Health Status",
    description="Returns API service health and confirms whether ML model artifacts are loaded."
)
def get_health():
    return crime_service.get_health()


@router.get(
    "/model-info",
    response_model=ModelInfoResponse,
    dependencies=[Depends(verify_internal_api_key)],
    summary="Model Metadata Information",
    description="Returns metadata, hyperparameter configuration, and target classes of the loaded Random Forest model."
)
def get_model_info():
    try:
        return crime_service.get_model_info()
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"error": "MODEL_UNAVAILABLE", "message": str(e)}
        )


@router.post(
    "/predict-crime",
    response_model=PredictionResponse,
    dependencies=[Depends(verify_internal_api_key)],
    responses={
        400: {"model": ErrorResponse, "description": "Unseen State or District error"},
        401: {"model": ErrorResponse, "description": "Missing or invalid X-API-Key header"},
        404: {"model": ErrorResponse, "description": "Historical record not found for specified state/district/year"},
        422: {"description": "Pydantic validation error"}
    },
    summary="Predict Next Year Dominant Crime",
    description="Accepts state, district, and year, queries historical district-wise crime data, constructs 15 model features, and predicts next year dominant crime category."
)
def predict_crime(payload: PredictionRequest):
    result = crime_service.predict(payload.state, payload.district, payload.year)
    
    if result.get("status") == "error":
        error_type = result.get("error_type")
        msg = result.get("message")
        
        if error_type == "UNSEEN_STATE":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"error": "UNSEEN_STATE", "message": "The provided state is not available in the model data."}
            )
        elif error_type == "UNSEEN_DISTRICT":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"error": "UNSEEN_DISTRICT", "message": "The provided district is not available in the model data."}
            )
        elif error_type == "RECORD_NOT_FOUND":
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"error": "RECORD_NOT_FOUND", "message": "No historical record was found for the provided state, district and year."}
            )
        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"error": error_type or "BAD_REQUEST", "message": msg or "Invalid request parameters."}
            )
            
    return result


@router.post(
    "/simulate-crime",
    response_model=SimulationResponse,
    dependencies=[Depends(verify_internal_api_key)],
    responses={
        400: {"model": ErrorResponse, "description": "Invalid scenario input or unseen state/district"},
        401: {"model": ErrorResponse, "description": "Missing or invalid X-API-Key header"},
        404: {"model": ErrorResponse, "description": "Historical record not found for specified state/district/year"},
        422: {"description": "Pydantic validation error"}
    },
    summary="What-if Crime Scenario Simulation",
    description="Evaluates hypothetical non-negative integer crime counts against the existing trained Random Forest model while recalculating all dependent crime ratios consistently. Read-only."
)
def simulate_crime(payload: SimulationRequest):
    result = crime_service.simulate_scenario(
        payload.state,
        payload.district,
        payload.year,
        payload.scenario_counts,
    )

    if result.get("status") == "error":
        error_type = result.get("error_type")
        msg = result.get("message")

        if error_type == "UNSEEN_STATE":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"error": "UNSEEN_STATE", "message": "The provided state is not available in the model data."}
            )
        elif error_type == "UNSEEN_DISTRICT":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"error": "UNSEEN_DISTRICT", "message": "The provided district is not available in the model data."}
            )
        elif error_type == "RECORD_NOT_FOUND":
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"error": "RECORD_NOT_FOUND", "message": "No historical record was found for the provided state, district and year."}
            )
        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"error": error_type or "BAD_REQUEST", "message": msg or "Invalid simulation parameters."}
            )

    return result


@router.post(
    "/explain-prediction",
    response_model=PredictionExplanationResponse,
    dependencies=[Depends(verify_internal_api_key)],
    responses={
        400: {"model": ErrorResponse, "description": "Unseen State or District error"},
        401: {"model": ErrorResponse, "description": "Missing or invalid X-API-Key header"},
        404: {"model": ErrorResponse, "description": "Historical record not found for specified state/district/year"},
        422: {"description": "Pydantic validation error"}
    },
    summary="Explain Individual Crime Prediction (Input Sensitivity)",
    description="Runs read-only local input sensitivity analysis by perturbing each historical crime count individually, recalculating ratios consistently, and comparing predicted-class probability against baseline."
)
def explain_prediction(payload: PredictionRequest):
    result = crime_service.explain_prediction(payload.state, payload.district, payload.year)

    if result.get("status") == "error":
        error_type = result.get("error_type")
        msg = result.get("message")

        if error_type == "UNSEEN_STATE":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"error": "UNSEEN_STATE", "message": "The provided state is not available in the model data."}
            )
        elif error_type == "UNSEEN_DISTRICT":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"error": "UNSEEN_DISTRICT", "message": "The provided district is not available in the model data."}
            )
        elif error_type == "RECORD_NOT_FOUND":
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"error": "RECORD_NOT_FOUND", "message": "No historical record was found for the provided state, district and year."}
            )
        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"error": error_type or "BAD_REQUEST", "message": msg or "Invalid request parameters."}
            )

    return result


@router.post(
    "/simulate-crime",
    response_model=SimulationResponse,
    dependencies=[Depends(verify_internal_api_key)],
    responses={
        400: {"model": ErrorResponse, "description": "Invalid scenario input or unseen state/district"},
        401: {"model": ErrorResponse, "description": "Missing or invalid X-API-Key header"},
        404: {"model": ErrorResponse, "description": "Historical record not found for specified state/district/year"},
        422: {"description": "Pydantic validation error"}
    },
    summary="What-if Crime Scenario Simulation",
    description="Evaluates hypothetical non-negative integer crime counts against the existing trained Random Forest model while recalculating all dependent crime ratios consistently. Read-only."
)
def simulate_crime(payload: SimulationRequest):
    result = crime_service.simulate_scenario(
        payload.state,
        payload.district,
        payload.year,
        payload.scenario_counts,
    )

    if result.get("status") == "error":
        error_type = result.get("error_type")
        msg = result.get("message")

        if error_type == "UNSEEN_STATE":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"error": "UNSEEN_STATE", "message": "The provided state is not available in the model data."}
            )
        elif error_type == "UNSEEN_DISTRICT":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"error": "UNSEEN_DISTRICT", "message": "The provided district is not available in the model data."}
            )
        elif error_type == "RECORD_NOT_FOUND":
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"error": "RECORD_NOT_FOUND", "message": "No historical record was found for the provided state, district and year."}
            )
        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"error": error_type or "BAD_REQUEST", "message": msg or "Invalid simulation parameters."}
            )

    return result
