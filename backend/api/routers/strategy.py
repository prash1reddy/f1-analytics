"""
routers/strategy.py
===================
GET /races/{race_id}/strategy    — pit stop timeline and stint breakdown

Returns per-driver stint data for building a strategy visualization:
  - Each driver's stints (lap ranges between pit stops)
  - Pit stop durations at each stop
  - Sorted by finishing position (classified first, DNFs at bottom)

Data coverage:
  - Pit stops available from 2011 onward (Ergast started collecting them)
  - Races before 2011 will return drivers with a single stint (no pit data)

Stint computation:
  Stint 1: lap 1 → first pit stop lap
  Stint N: previous pit stop lap + 1 → next pit stop lap
  Final:   last pit stop lap + 1 → driver's total laps completed
"""

from fastapi import APIRouter, Depends, HTTPException
from api.dependencies import get_db
from api.models import StrategyResponse, DriverStrategy, Stint

router = APIRouter(prefix="/races", tags=["Strategy"])


@router.get("/{race_id}/strategy", response_model=StrategyResponse)
def get_race_strategy(race_id: int, db=Depends(get_db)):
    """
    Returns pit stop strategy breakdown for every driver in a given race.
    Used by the frontend strategy timeline visualization.
    """
    # ── Step 1: verify the race exists and is completed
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
            status_code=409,
            detail=f"Race '{r_name}' has not been completed yet (status: {r_status})"
        )

    # ── Step 2: fetch results (all drivers) — we need finish position and laps
    results_sql = """
        SELECT
            d.driver_id,
            d.code              AS driver_code,
            d.forename || ' ' || d.surname  AS driver_name,
            con.name            AS constructor_name,
            res.position,
            res.status,
            res.laps
        FROM results res
        JOIN drivers      d   ON d.driver_id      = res.driver_id
        JOIN constructors con ON con.constructor_id = res.constructor_id
        WHERE res.race_id = %s
        ORDER BY
            res.position ASC NULLS LAST,
            res.laps DESC
    """

    with db.cursor() as cur:
        cur.execute(results_sql, (race_id,))
        result_rows = cur.fetchall()

    if not result_rows:
        raise HTTPException(
            status_code=404,
            detail=f"No results found for race {race_id}"
        )

    # Total race laps = max laps completed by any driver
    total_laps = max(row[6] or 0 for row in result_rows)
    if total_laps == 0:
        total_laps = 1  # safety — avoid division by zero in frontend

    # ── Step 3: fetch ALL pit stops for this race in one query
    pit_sql = """
        SELECT
            ps.driver_id,
            ps.stop,
            ps.lap,
            ps.duration
        FROM pit_stops ps
        WHERE ps.race_id = %s
        ORDER BY ps.driver_id, ps.stop ASC
    """

    with db.cursor() as cur:
        cur.execute(pit_sql, (race_id,))
        pit_rows = cur.fetchall()

    # Group pit stops by driver_id
    # { driver_id: [(stop_num, lap, duration), ...] }
    pit_stops_by_driver: dict[int, list] = {}
    for row in pit_rows:
        driver_id, stop_num, lap, duration = row
        if driver_id not in pit_stops_by_driver:
            pit_stops_by_driver[driver_id] = []
        pit_stops_by_driver[driver_id].append((stop_num, lap, duration))

    # ── Step 4: compute stints for each driver
    strategies = []

    for result_row in result_rows:
        driver_id, driver_code, driver_name, constructor_name, \
            position, status, laps_completed = result_row

        driver_laps = laps_completed or total_laps
        stops = pit_stops_by_driver.get(driver_id, [])
        stops.sort(key=lambda s: s[0])  # sort by stop number

        stints = []

        if not stops:
            # No pit stops — entire race is one stint
            # This happens for pre-2011 races or DNS/very early DNFs
            stints.append(Stint(
                stint_number=1,
                start_lap=1,
                end_lap=driver_laps,
                laps=driver_laps,
                pit_stop_duration=None,
            ))
        else:
            # Build stint boundaries from pit stop laps
            for i, (stop_num, pit_lap, duration) in enumerate(stops):
                if i == 0:
                    # Stint 1: lap 1 → pit lap
                    start = 1
                else:
                    # Stint N: previous pit lap + 1 → this pit lap
                    start = stops[i - 1][1] + 1

                # The pit stop duration at the END of this stint
                stints.append(Stint(
                    stint_number=i + 1,
                    start_lap=start,
                    end_lap=pit_lap,
                    laps=max(pit_lap - start + 1, 1),
                    pit_stop_duration=duration,  # Pydantic validator converts timedelta→string
                ))

            # Final stint: after last pit stop → end of race
            last_pit_lap = stops[-1][1]
            if last_pit_lap < driver_laps:
                stints.append(Stint(
                    stint_number=len(stops) + 1,
                    start_lap=last_pit_lap + 1,
                    end_lap=driver_laps,
                    laps=driver_laps - last_pit_lap,
                    pit_stop_duration=None,  # no stop at the end
                ))

        strategies.append(DriverStrategy(
            driver_code=driver_code,
            driver_name=driver_name,
            constructor_name=constructor_name,
            finish_position=position,
            finish_status=status,
            laps_completed=laps_completed,
            total_stops=len(stops),
            stints=stints,
        ))

    return StrategyResponse(
        race_id=r_id,
        race_name=r_name,
        year=r_year,
        round=r_round,
        circuit=r_circuit,
        date=r_date,
        total_laps=total_laps,
        strategies=strategies,
        total_drivers=len(strategies),
    )
