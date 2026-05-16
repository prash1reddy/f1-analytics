"""
routers/health.py
=================
GET /health — API and database liveness check.

Always the first endpoint you build. Reasons:
  1. Confirms your app starts and routes correctly
  2. Confirms DB connection works end-to-end
  3. Used by deployment platforms (Railway, Render) to check if app is alive
  4. Interviewers expect to see this — it signals production awareness
"""

from fastapi import APIRouter, Depends
from api.dependencies import get_db
from api.models import HealthResponse

router = APIRouter(tags=["Health"])


@router.get("/health", response_model=HealthResponse)
def health_check(db=Depends(get_db)):
    """
    Returns API status and database connectivity.
    HTTP 200 = everything working.
    HTTP 503 = DB connection pool exhausted (see dependencies.py).
    """
    db_status = "error"
    try:
        with db.cursor() as cur:
            cur.execute("SELECT 1")
            cur.fetchone()
        db_status = "connected"
    except Exception:
        db_status = "error"

    return HealthResponse(
        status="ok" if db_status == "connected" else "degraded",
        database=db_status,
        version="1.0.0",
    )