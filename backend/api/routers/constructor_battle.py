"""
routers/constructor_battle.py
=============================
GET /seasons/{year}/constructors           — list teams in a season
GET /seasons/{year}/constructor-battle     — head-to-head between two teams
"""

from fastapi import APIRouter, Depends, HTTPException, Query
from typing import Optional
from api.dependencies import get_db
from api.models import (
    ConstructorsInSeasonResponse, ConstructorInSeason,
    ConstructorBattleResponse, ConstructorMeta,
    ConstructorRaceComparison, DriverRaceContribution,
    ConstructorBattleSummary,
)

router = APIRouter(prefix="/seasons", tags=["Constructors"])


@router.get("/{year}/constructors", response_model=ConstructorsInSeasonResponse)
def get_constructors_in_season(year: int, db=Depends(get_db)):
    """List all constructors that competed in a season (derived from results)."""
    if year < 1980 or year > 2030:
        raise HTTPException(status_code=400, detail=f"Year {year} out of range")

    sql = """
        SELECT DISTINCT c.constructor_ref, c.name
        FROM results res
        JOIN races r ON r.race_id = res.race_id
        JOIN constructors c ON c.constructor_id = res.constructor_id
        WHERE r.year = %s
        ORDER BY c.name
    """
    with db.cursor() as cur:
        cur.execute(sql, (year,))
        rows = cur.fetchall()

    if not rows:
        raise HTTPException(status_code=404, detail=f"No constructors found for {year}")

    items = [ConstructorInSeason(constructor_ref=r[0], name=r[1]) for r in rows]
    return ConstructorsInSeasonResponse(year=year, constructors=items, total=len(items))


@router.get("/{year}/constructor-battle", response_model=ConstructorBattleResponse)
def constructor_battle(
    year: int,
    team1: str = Query(..., description="Constructor ref e.g. 'red_bull'"),
    team2: str = Query(..., description="Constructor ref e.g. 'ferrari'"),
    db=Depends(get_db),
):
    """Per-race constructor comparison for two teams in a season."""
    if year < 1980 or year > 2030:
        raise HTTPException(status_code=400, detail=f"Year {year} out of range")
    team1, team2 = team1.lower().strip(), team2.lower().strip()
    if team1 == team2:
        raise HTTPException(status_code=400, detail="team1 and team2 must be different")

    sql = """
        SELECT
            r.round,
            r.name           AS race_name,
            c.constructor_ref,
            c.name           AS constructor_name,
            d.code           AS driver_code,
            d.forename || ' ' || d.surname AS driver_name,
            res.position,
            res.points
        FROM results res
        JOIN races        r  ON r.race_id       = res.race_id
        JOIN constructors c  ON c.constructor_id = res.constructor_id
        JOIN drivers      d  ON d.driver_id     = res.driver_id
        WHERE r.year   = %s
          AND r.status = 'completed'
          AND c.constructor_ref IN (%s, %s)
        ORDER BY r.round ASC, res.position ASC NULLS LAST
    """
    with db.cursor() as cur:
        cur.execute(sql, (year, team1, team2))
        rows = cur.fetchall()

    if not rows:
        raise HTTPException(
            status_code=404,
            detail=f"No results for {team1} or {team2} in {year}."
        )

    # Collect constructor names
    team_names = {}
    # Pivot: { round: { constructor_ref: { race_name, drivers: [...] } } }
    rounds: dict[int, dict] = {}

    for rnd, race_name, cref, cname, dcode, dname, pos, pts in rows:
        team_names[cref] = cname
        if rnd not in rounds:
            rounds[rnd] = {"race_name": race_name}
        if cref not in rounds[rnd]:
            rounds[rnd][cref] = []
        rounds[rnd][cref].append(
            DriverRaceContribution(
                driver_code=dcode, driver_name=dname,
                position=pos, points=float(pts or 0),
            )
        )

    if team1 not in team_names:
        raise HTTPException(status_code=404, detail=f"Team '{team1}' not found in {year}")
    if team2 not in team_names:
        raise HTTPException(status_code=404, detail=f"Team '{team2}' not found in {year}")

    # Build per-race comparison
    race_comparisons = []
    t1_cum, t2_cum = 0.0, 0.0
    t1_wins_count, t2_wins_count = 0, 0
    t1_podiums, t2_podiums = 0, 0

    for rnd in sorted(rounds.keys()):
        rd = rounds[rnd]
        t1_drivers = rd.get(team1, [])
        t2_drivers = rd.get(team2, [])
        t1_pts = sum(d.points for d in t1_drivers)
        t2_pts = sum(d.points for d in t2_drivers)
        t1_cum += t1_pts
        t2_cum += t2_pts

        if t1_pts > t2_pts:
            t1_wins_count += 1
        elif t2_pts > t1_pts:
            t2_wins_count += 1

        t1_podiums += sum(1 for d in t1_drivers if d.position and d.position <= 3)
        t2_podiums += sum(1 for d in t2_drivers if d.position and d.position <= 3)

        race_comparisons.append(ConstructorRaceComparison(
            round=rnd, race_name=rd["race_name"],
            t1_points=round(t1_pts, 2), t2_points=round(t2_pts, 2),
            t1_cumulative=round(t1_cum, 2), t2_cumulative=round(t2_cum, 2),
            t1_drivers=t1_drivers, t2_drivers=t2_drivers,
        ))

    summary = ConstructorBattleSummary(
        races_completed=len(race_comparisons),
        t1_points_total=round(t1_cum, 2), t2_points_total=round(t2_cum, 2),
        t1_wins=t1_wins_count, t2_wins=t2_wins_count,
        t1_podiums=t1_podiums, t2_podiums=t2_podiums,
        points_gap=round(abs(t1_cum - t2_cum), 2),
    )

    return ConstructorBattleResponse(
        year=year,
        team1=ConstructorMeta(constructor_ref=team1, name=team_names[team1]),
        team2=ConstructorMeta(constructor_ref=team2, name=team_names[team2]),
        races=race_comparisons,
        summary=summary,
    )
