"""
routers/standings.py
====================
GET /seasons/{year}/standings               — final standings for a season
GET /seasons/{year}/standings?after_round=N — standings after a specific round
"""

from fastapi import APIRouter, Depends, HTTPException, Query
from api.dependencies import get_db
from api.models import StandingsResponse, DriverStanding, ConstructorStanding

router = APIRouter(prefix="/seasons", tags=["Standings"])


@router.get("/{year}/standings", response_model=StandingsResponse)
def get_standings(
    year: int,
    after_round: int | None = Query(
        default=None,
        description="Return standings after this round number. Defaults to latest completed round.",
        ge=1,
        le=30,
    ),
    db=Depends(get_db),
):
    """
    Returns driver and constructor championship standings for a season.

    Default: standings after the latest completed round (final standings).
    With ?after_round=N: standings at that point in the season.

    The second use case (after_round) powers the standings trend chart —
    the frontend calls this once per round to build the full season arc.

    WHY WE PRE-STORE STANDINGS:
    Computing standings from scratch requires summing points across all
    previous rounds. For a 24-round season trend chart, that's 24 separate
    aggregation queries. Pre-stored standings make this a single fast lookup.
    """
    if year < 1980 or year > 2030:
        raise HTTPException(status_code=400, detail=f"Year {year} out of range")

    # Resolve which round to use
    with db.cursor() as cur:
        if after_round:
            # Verify the round exists and is completed
            cur.execute("""
                SELECT race_id, round, name
                FROM races
                WHERE year = %s AND round = %s AND status = 'completed'
            """, (year, after_round))
            race_row = cur.fetchone()
            if not race_row:
                raise HTTPException(
                    status_code=404,
                    detail=f"Round {after_round} not found or not completed for season {year}"
                )
            race_id, round_num, race_name = race_row
        else:
            # Latest completed round
            cur.execute("""
                SELECT race_id, round, name
                FROM races
                WHERE year = %s AND status = 'completed'
                ORDER BY round DESC
                LIMIT 1
            """, (year,))
            race_row = cur.fetchone()
            if not race_row:
                raise HTTPException(
                    status_code=404,
                    detail=f"No completed races found for season {year}"
                )
            race_id, round_num, race_name = race_row

    # Driver standings
    # JOIN through driver_teams to get constructor name for each driver
    # This is why we built driver_teams — avoids a complex subquery here
    driver_sql = """
        SELECT
            ds.position,
            d.code              AS driver_code,
            d.forename || ' ' || d.surname  AS driver_name,
            c.name              AS constructor_name,
            ds.points,
            ds.wins
        FROM driver_standings ds
        JOIN drivers      d  ON d.driver_id      = ds.driver_id
        LEFT JOIN driver_teams dt ON dt.driver_id = ds.driver_id
                                 AND dt.year      = %s
        LEFT JOIN constructors c  ON c.constructor_id = dt.constructor_id
        WHERE ds.race_id = %s
        ORDER BY ds.position ASC NULLS LAST, ds.points DESC
    """

    # Constructor standings
    constructor_sql = """
        SELECT
            cs.position,
            c.name   AS constructor_name,
            cs.points,
            cs.wins
        FROM constructor_standings cs
        JOIN constructors c ON c.constructor_id = cs.constructor_id
        WHERE cs.race_id = %s
        ORDER BY cs.position ASC
    """

    with db.cursor() as cur:
        cur.execute(driver_sql, (year, race_id))
        driver_rows = cur.fetchall()

        cur.execute(constructor_sql, (race_id,))
        constructor_rows = cur.fetchall()

    if not driver_rows:
        raise HTTPException(
            status_code=404,
            detail=f"No standings data found for {year} after round {round_num}"
        )

    driver_standings = [
        DriverStanding(
            position=row[0],
            driver_code=row[1],
            driver_name=row[2],
            constructor_name=row[3] or "Unknown",
            points=row[4],
            wins=row[5],
        )
        for row in driver_rows
    ]

    constructor_standings = [
        ConstructorStanding(
            position=row[0],
            constructor_name=row[1],
            points=row[2],
            wins=row[3],
        )
        for row in constructor_rows
    ]

    return StandingsResponse(
        year=year,
        after_round=round_num,
        after_race=race_name,
        driver_standings=driver_standings,
        constructor_standings=constructor_standings,
    )