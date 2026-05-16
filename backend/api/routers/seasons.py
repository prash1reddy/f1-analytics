"""
routers/seasons.py
==================
GET /seasons                    — list all available seasons
GET /seasons/{year}/races       — all races in a season
"""

from fastapi import APIRouter, Depends, HTTPException, Query
from api.dependencies import get_db
from api.models import SeasonsResponse, Season, RacesResponse, Race

router = APIRouter(prefix="/seasons", tags=["Seasons"])


@router.get("", response_model=SeasonsResponse)
def list_seasons(db=Depends(get_db)):
    """
    Returns all seasons in the database, newest first.
    Used by the frontend season selector dropdown.
    """
    sql = """
        SELECT year, url
        FROM seasons
        ORDER BY year DESC
    """
    with db.cursor() as cur:
        cur.execute(sql)
        rows = cur.fetchall()

    seasons = [Season(year=row[0], url=row[1]) for row in rows]
    return SeasonsResponse(seasons=seasons, total=len(seasons))


@router.get("/{year}/races", response_model=RacesResponse)
def get_races_by_season(
    year: int,
    status: str | None = Query(
        default=None,
        description="Filter by status: 'completed' or 'scheduled'"
    ),
    db=Depends(get_db),
):
    """
    Returns all races for a given season year.

    Optional filter: ?status=completed or ?status=scheduled
    This powers both the race calendar view and the race selector
    for the results/comparison dashboards.

    JOIN with circuits gives us name and country without a second query.
    """
    # Validate year range — no point hitting the DB with obviously bad input
    if year < 1980 or year > 2030:
        raise HTTPException(
            status_code=400,
            detail=f"Year {year} is out of supported range (1980–2030)"
        )

    # Validate status filter if provided
    if status and status not in ("completed", "scheduled"):
        raise HTTPException(
            status_code=400,
            detail="status must be 'completed' or 'scheduled'"
        )

    sql = """
        SELECT
            r.race_id,
            r.year,
            r.round,
            r.name,
            r.date,
            c.name        AS circuit_name,
            c.country,
            r.status
        FROM races r
        JOIN circuits c ON c.circuit_id = r.circuit_id
        WHERE r.year = %s
        {status_filter}
        ORDER BY r.round ASC
    """

    params = [year]
    status_filter = ""
    if status:
        status_filter = "AND r.status = %s"
        params.append(status)

    sql = sql.format(status_filter=status_filter)

    with db.cursor() as cur:
        cur.execute(sql, params)
        rows = cur.fetchall()

    if not rows:
        raise HTTPException(
            status_code=404,
            detail=f"No races found for season {year}"
        )

    races = [
        Race(
            race_id=row[0],
            year=row[1],
            round=row[2],
            name=row[3],
            date=row[4],
            circuit=row[5],
            country=row[6],
            status=row[7],
        )
        for row in rows
    ]

    return RacesResponse(year=year, races=races, total=len(races))