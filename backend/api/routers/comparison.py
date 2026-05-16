"""
routers/comparison.py
=====================
GET /seasons/{year}/head-to-head
  ?driver1=hamilton&driver2=verstappen

Returns per-race comparison data for two drivers in a season.
Four metrics per race:
  1. points        — cumulative points at each round
  2. position      — finishing position each race
  3. grid_delta    — positions gained/lost (grid - finish, positive = gained)
  4. dnf           — whether each driver retired

Query design note:
  We do ONE query joining results + races + drivers and pivot in Python.
  Two separate queries (one per driver) would be simpler to write but
  creates an N+1 pattern and makes gap calculations harder.
  One query, Python pivot = clean, fast, interview-worthy.
"""

from fastapi import APIRouter, Depends, HTTPException, Query
from typing import Optional
from pydantic import BaseModel
from api.dependencies import get_db

router = APIRouter(prefix="/seasons", tags=["Comparison"])


# ── Response models ───────────────────────────────────────────

class DriverMeta(BaseModel):
    driver_ref:   str
    code:         Optional[str]
    name:         str
    constructor:  str

class RaceComparison(BaseModel):
    round:          int
    race_name:      str
    circuit:        str

    d1_position:    Optional[int]    # None = DNF
    d2_position:    Optional[int]
    d1_points:      float            # points THIS race (not cumulative)
    d2_points:      float
    d1_cumulative:  float            # cumulative points after this round
    d2_cumulative:  float
    d1_grid:        Optional[int]
    d2_grid:        Optional[int]
    d1_grid_delta:  Optional[int]    # positive = gained positions
    d2_grid_delta:  Optional[int]
    d1_status:      Optional[str]    # 'Finished', 'Engine', etc.
    d2_status:      Optional[str]
    d1_dnf:         bool
    d2_dnf:         bool

class HeadToHeadSummary(BaseModel):
    races_completed:    int
    d1_wins:            int          # races where d1 finished ahead of d2
    d2_wins:            int
    d1_points_total:    float
    d2_points_total:    float
    d1_avg_position:    Optional[float]
    d2_avg_position:    Optional[float]
    d1_avg_grid_delta:  Optional[float]
    d2_avg_grid_delta:  Optional[float]
    d1_dnf_count:       int
    d2_dnf_count:       int
    d1_best_finish:     Optional[int]
    d2_best_finish:     Optional[int]

class HeadToHeadResponse(BaseModel):
    year:       int
    driver1:    DriverMeta
    driver2:    DriverMeta
    races:      list[RaceComparison]
    summary:    HeadToHeadSummary


# ── Helper ────────────────────────────────────────────────────

def _is_dnf(status: Optional[str], position: Optional[int]) -> bool:
    """
    A driver DNF'd if they have no classified position OR
    their status isn't 'Finished' or a lapped variant.
    Ergast statuses for finishers: 'Finished', '+1 Lap', '+2 Laps', etc.
    """
    if position is None:
        return True
    if status and status.startswith('+') :
        return False   # lapped but classified
    if status == 'Finished':
        return False
    return True


# ── Route ─────────────────────────────────────────────────────

@router.get("/{year}/head-to-head", response_model=HeadToHeadResponse)
def head_to_head(
    year:    int,
    driver1: str = Query(..., description="Driver ref slug, e.g. 'hamilton'"),
    driver2: str = Query(..., description="Driver ref slug, e.g. 'verstappen'"),
    db = Depends(get_db),
):
    """
    Returns per-race head-to-head comparison for two drivers in a season.

    driver1 and driver2 are driver_ref slugs (e.g. 'hamilton', 'verstappen').
    Get valid slugs from GET /seasons/{year}/drivers (to be added) or
    use the driver_ref values from the drivers table.
    """
    if year < 1980 or year > 2030:
        raise HTTPException(status_code=400, detail=f"Year {year} out of range")

    driver1 = driver1.lower().strip()
    driver2 = driver2.lower().strip()

    if driver1 == driver2:
        raise HTTPException(status_code=400, detail="driver1 and driver2 must be different")

    # ── Fetch both drivers' race results for the season in one query
    sql = """
        SELECT
            r.round,
            r.name                              AS race_name,
            ci.name                             AS circuit,
            d.driver_ref,
            d.code,
            d.forename || ' ' || d.surname      AS driver_name,
            c.name                              AS constructor_name,
            res.position,
            res.grid,
            res.points,
            res.status
        FROM results res
        JOIN races       r   ON r.race_id       = res.race_id
        JOIN circuits    ci  ON ci.circuit_id   = r.circuit_id
        JOIN drivers     d   ON d.driver_id     = res.driver_id
        JOIN constructors c  ON c.constructor_id = res.constructor_id
        WHERE r.year     = %s
          AND r.status   = 'completed'
          AND d.driver_ref IN (%s, %s)
        ORDER BY r.round ASC
    """

    with db.cursor() as cur:
        cur.execute(sql, (year, driver1, driver2))
        rows = cur.fetchall()

    if not rows:
        raise HTTPException(
            status_code=404,
            detail=f"No results found for {driver1} or {driver2} in {year}. "
                   f"Check driver refs are correct (e.g. 'hamilton', 'verstappen')."
        )

    # ── Pivot rows into per-round dict
    # Structure: { round: { driver_ref: {...data} } }
    rounds: dict[int, dict] = {}
    driver_meta: dict[str, dict] = {}

    for row in rows:
        (rnd, race_name, circuit, driver_ref, code,
         driver_name, constructor, position, grid, points, status) = row

        if driver_ref not in driver_meta:
            driver_meta[driver_ref] = {
                "driver_ref":  driver_ref,
                "code":        code,
                "name":        driver_name,
                "constructor": constructor,
            }

        if rnd not in rounds:
            rounds[rnd] = {"race_name": race_name, "circuit": circuit}

        rounds[rnd][driver_ref] = {
            "position": position,
            "grid":     grid,
            "points":   float(points or 0),
            "status":   status,
        }

    # Verify both drivers have at least some data
    found_drivers = set(driver_meta.keys())
    if driver1 not in found_drivers:
        raise HTTPException(status_code=404, detail=f"Driver '{driver1}' not found in {year} season")
    if driver2 not in found_drivers:
        raise HTTPException(status_code=404, detail=f"Driver '{driver2}' not found in {year} season")

    # ── Build per-race comparison with cumulative points
    race_comparisons = []
    d1_cumulative = 0.0
    d2_cumulative = 0.0

    for rnd in sorted(rounds.keys()):
        rnd_data = rounds[rnd]
        d1 = rnd_data.get(driver1, {})
        d2 = rnd_data.get(driver2, {})

        d1_pos    = d1.get("position")
        d2_pos    = d2.get("position")
        d1_grid   = d1.get("grid")
        d2_grid   = d2.get("grid")
        d1_pts    = d1.get("points", 0.0)
        d2_pts    = d2.get("points", 0.0)
        d1_status = d1.get("status")
        d2_status = d2.get("status")

        d1_cumulative += d1_pts
        d2_cumulative += d2_pts

        # Grid delta: positive = gained positions (started 5th, finished 2nd = +3)
        d1_delta = (d1_grid - d1_pos) if (d1_grid and d1_pos) else None
        d2_delta = (d2_grid - d2_pos) if (d2_grid and d2_pos) else None

        race_comparisons.append(RaceComparison(
            round         = rnd,
            race_name     = rnd_data["race_name"],
            circuit       = rnd_data["circuit"],
            d1_position   = d1_pos,
            d2_position   = d2_pos,
            d1_points     = d1_pts,
            d2_points     = d2_pts,
            d1_cumulative = round(d1_cumulative, 2),
            d2_cumulative = round(d2_cumulative, 2),
            d1_grid       = d1_grid,
            d2_grid       = d2_grid,
            d1_grid_delta = d1_delta,
            d2_grid_delta = d2_delta,
            d1_status     = d1_status,
            d2_status     = d2_status,
            d1_dnf        = _is_dnf(d1_status, d1_pos),
            d2_dnf        = _is_dnf(d2_status, d2_pos),
        ))

    # ── Summary stats
    completed = [r for r in race_comparisons if not r.d1_dnf or not r.d2_dnf]
    both_fin  = [r for r in race_comparisons if r.d1_position and r.d2_position]

    d1_wins = sum(1 for r in both_fin if r.d1_position < r.d2_position)
    d2_wins = sum(1 for r in both_fin if r.d2_position < r.d1_position)

    d1_positions = [r.d1_position for r in race_comparisons if r.d1_position]
    d2_positions = [r.d2_position for r in race_comparisons if r.d2_position]
    d1_deltas    = [r.d1_grid_delta for r in race_comparisons if r.d1_grid_delta is not None]
    d2_deltas    = [r.d2_grid_delta for r in race_comparisons if r.d2_grid_delta is not None]

    summary = HeadToHeadSummary(
        races_completed   = len(race_comparisons),
        d1_wins           = d1_wins,
        d2_wins           = d2_wins,
        d1_points_total   = round(d1_cumulative, 2),
        d2_points_total   = round(d2_cumulative, 2),
        d1_avg_position   = round(sum(d1_positions)/len(d1_positions), 2) if d1_positions else None,
        d2_avg_position   = round(sum(d2_positions)/len(d2_positions), 2) if d2_positions else None,
        d1_avg_grid_delta = round(sum(d1_deltas)/len(d1_deltas), 2) if d1_deltas else None,
        d2_avg_grid_delta = round(sum(d2_deltas)/len(d2_deltas), 2) if d2_deltas else None,
        d1_dnf_count      = sum(1 for r in race_comparisons if r.d1_dnf),
        d2_dnf_count      = sum(1 for r in race_comparisons if r.d2_dnf),
        d1_best_finish    = min(d1_positions) if d1_positions else None,
        d2_best_finish    = min(d2_positions) if d2_positions else None,
    )

    return HeadToHeadResponse(
        year    = year,
        driver1 = DriverMeta(**driver_meta[driver1]),
        driver2 = DriverMeta(**driver_meta[driver2]),
        races   = race_comparisons,
        summary = summary,
    )


# ── Supporting endpoint: list drivers in a season ─────────────
# Needed by the frontend driver selector dropdown

class DriverInSeason(BaseModel):
    driver_ref:  str
    code:        Optional[str]
    name:        str
    constructor: str

class DriversInSeasonResponse(BaseModel):
    year:    int
    drivers: list[DriverInSeason]
    total:   int

@router.get("/{year}/drivers", response_model=DriversInSeasonResponse)
def get_drivers_in_season(year: int, db=Depends(get_db)):
    """
    Returns all drivers who competed in a given season.
    Used to populate the driver selector dropdowns in the frontend.
    Derived from results — only includes drivers who actually started a race.
    """
    if year < 1980 or year > 2030:
        raise HTTPException(status_code=400, detail=f"Year {year} out of range")

    sql = """
        SELECT DISTINCT ON (d.driver_id)
            d.driver_ref,
            d.code,
            d.forename || ' ' || d.surname  AS driver_name,
            c.name                          AS constructor_name
        FROM results res
        JOIN races        r  ON r.race_id       = res.race_id
        JOIN drivers      d  ON d.driver_id     = res.driver_id
        JOIN constructors c  ON c.constructor_id = res.constructor_id
        WHERE r.year = %s
        ORDER BY d.driver_id, r.round DESC
    """

    with db.cursor() as cur:
        cur.execute(sql, (year,))
        rows = cur.fetchall()

    if not rows:
        raise HTTPException(status_code=404, detail=f"No drivers found for {year}")

    drivers = [
        DriverInSeason(
            driver_ref  = row[0],
            code        = row[1],
            name        = row[2],
            constructor = row[3],
        )
        for row in rows
    ]

    # Sort by driver code alphabetically for the frontend dropdown
    drivers.sort(key=lambda d: d.code or d.name)

    return DriversInSeasonResponse(year=year, drivers=drivers, total=len(drivers))