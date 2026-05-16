"""
routers/results.py
==================
GET /races/{race_id}/results    — full classification for one race
"""

from fastapi import APIRouter, Depends, HTTPException
from api.dependencies import get_db
from api.models import ResultsResponse, RaceResult

router = APIRouter(prefix="/races", tags=["Results"])


@router.get("/{race_id}/results", response_model=ResultsResponse)
def get_race_results(race_id: int, db=Depends(get_db)):
    """
    Returns the full race classification for a given race_id.

    race_id comes from GET /seasons/{year}/races — the frontend
    first fetches the race list, then fetches results for the
    selected race. This two-step pattern avoids over-fetching.

    Sorted by position ASC (classified finishers first),
    then DNFs at the bottom (position IS NULL).
    """
    # First verify the race exists and is completed
    # Returning results for a 'scheduled' race makes no sense
    with db.cursor() as cur:
        cur.execute("""
            SELECT
                r.race_id,
                r.name,
                r.year,
                r.round,
                c.name   AS circuit_name,
                r.date,
                r.status
            FROM races r
            JOIN circuits c ON c.circuit_id = r.circuit_id
            WHERE r.race_id = %s
        """, (race_id,))
        race_row = cur.fetchone()

    if not race_row:
        raise HTTPException(status_code=404, detail=f"Race {race_id} not found")

    r_id, r_name, r_year, r_round, r_circuit, r_date, r_status = race_row

    if r_status != "completed":
        raise HTTPException(
            status_code=409,   # 409 Conflict — race exists but isn't done
            detail=f"Race '{r_name}' has not been completed yet (status: {r_status})"
        )

    # Fetch results with driver and constructor names
    results_sql = """
        SELECT
            res.position,
            res.position_text,
            d.code              AS driver_code,
            d.forename || ' ' || d.surname  AS driver_name,
            c.name              AS constructor_name,
            res.grid,
            res.points,
            res.laps,
            res.status,
            res.fastest_lap_rank,
            res.fastest_lap_time
        FROM results res
        JOIN drivers      d ON d.driver_id      = res.driver_id
        JOIN constructors c ON c.constructor_id = res.constructor_id
        WHERE res.race_id = %s
        ORDER BY
            res.position ASC NULLS LAST,   -- finishers first, DNFs at bottom
            res.laps DESC                  -- among DNFs, more laps = higher rank
    """

    with db.cursor() as cur:
        cur.execute(results_sql, (race_id,))
        rows = cur.fetchall()

    if not rows:
        raise HTTPException(
            status_code=404,
            detail=f"No results found for race {race_id}"
        )

    results = [
        RaceResult(
            position=row[0],
            position_text=row[1],
            driver_code=row[2],
            driver_name=row[3],
            constructor_name=row[4],
            grid=row[5],
            points=row[6],
            laps=row[7],
            status=row[8],
            fastest_lap_rank=row[9],
            fastest_lap_time=row[10],
        )
        for row in rows
    ]

    return ResultsResponse(
        race_id=r_id,
        race_name=r_name,
        year=r_year,
        round=r_round,
        circuit=r_circuit,
        date=r_date,
        results=results,
        total=len(results),
    )