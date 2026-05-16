"""
routers/qualifying.py
=====================
GET /seasons/{year}/qualifying-vs-race

Returns grid position vs finish position for every driver in a season.
Powers the scatter plot visualization — drivers consistently below the
diagonal (grid > finish position) are race-day overperformers.
"""

from fastapi import APIRouter, Depends, HTTPException
from api.dependencies import get_db
from api.models import (
    QualifyingVsRaceResponse, DriverQualifyingProfile, QualifyingRaceEntry
)

router = APIRouter(prefix="/seasons", tags=["Qualifying"])


@router.get("/{year}/qualifying-vs-race", response_model=QualifyingVsRaceResponse)
def get_qualifying_vs_race(year: int, db=Depends(get_db)):
    """
    Returns grid vs finish position for all drivers in a season.
    Only includes races where both grid and position are known
    (excludes pit lane starts with grid=0 and DNFs with position=NULL).
    """
    if year < 1980 or year > 2030:
        raise HTTPException(status_code=400, detail=f"Year {year} out of range")

    sql = """
        SELECT
            r.round,
            r.name                              AS race_name,
            d.driver_id,
            d.code                              AS driver_code,
            d.forename || ' ' || d.surname      AS driver_name,
            c.name                              AS constructor_name,
            res.grid,
            res.position,
            res.status
        FROM results res
        JOIN races        r  ON r.race_id       = res.race_id
        JOIN drivers      d  ON d.driver_id     = res.driver_id
        JOIN constructors c  ON c.constructor_id = res.constructor_id
        WHERE r.year   = %s
          AND r.status = 'completed'
        ORDER BY d.driver_id, r.round ASC
    """

    with db.cursor() as cur:
        cur.execute(sql, (year,))
        rows = cur.fetchall()

    if not rows:
        raise HTTPException(status_code=404, detail=f"No results found for {year}")

    # Group by driver_id
    drivers_data: dict[int, dict] = {}

    for row in rows:
        (rnd, race_name, driver_id, code, name,
         constructor, grid, position, status) = row

        if driver_id not in drivers_data:
            drivers_data[driver_id] = {
                "driver_code": code,
                "driver_name": name,
                "constructor_name": constructor,
                "races": [],
            }

        # Update constructor to latest (handles mid-season team changes)
        drivers_data[driver_id]["constructor_name"] = constructor

        # Compute delta: positive = gained positions
        delta = None
        if grid and grid > 0 and position:
            delta = grid - position

        drivers_data[driver_id]["races"].append(
            QualifyingRaceEntry(
                round=rnd,
                race_name=race_name,
                grid=grid if grid and grid > 0 else None,
                position=position,
                delta=delta,
            )
        )

    # Build response with averages
    profiles = []
    for driver_id, d in drivers_data.items():
        races = d["races"]
        # Only count races with valid grid AND position for averages
        valid = [r for r in races if r.grid and r.grid > 0 and r.position]
        grids = [r.grid for r in valid]
        finishes = [r.position for r in valid]
        deltas = [r.delta for r in valid if r.delta is not None]

        profiles.append(DriverQualifyingProfile(
            driver_code=d["driver_code"],
            driver_name=d["driver_name"],
            constructor_name=d["constructor_name"],
            races=races,
            avg_grid=round(sum(grids) / len(grids), 2) if grids else None,
            avg_finish=round(sum(finishes) / len(finishes), 2) if finishes else None,
            avg_delta=round(sum(deltas) / len(deltas), 2) if deltas else None,
            total_races=len(races),
        ))

    # Sort by avg_finish (best finishers first)
    profiles.sort(key=lambda p: p.avg_finish if p.avg_finish else 99)

    return QualifyingVsRaceResponse(
        year=year,
        drivers=profiles,
        total=len(profiles),
    )
