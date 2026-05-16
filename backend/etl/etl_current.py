"""
etl_current.py
==============
Fetches and loads current season F1 data into Supabase.

Data sources:
  - Jolpica API (api.jolpi.ca) : race results, standings, driver/constructor info
    Ergast-compatible API, actively maintained, covers 2025+
  - OpenF1 API (api.openf1.org): lap times, pit stops (2023+)

Run after each race weekend:
    python backend/etl/etl_current.py

Run for a full season backfill (e.g., all of 2025):
    python backend/etl/etl_current.py --year 2025 --full

Requirements:
    pip install psycopg2-binary python-dotenv requests tqdm

Rate limits:
  - Jolpica: 4 req/s (be conservative, we use 0.3s delay)
  - OpenF1: 3 req/s, 30 req/min (we use 0.4s delay)
"""

import os
import time
import argparse
from datetime import date
import requests
import psycopg2
import psycopg2.extras
from dotenv import load_dotenv
from tqdm import tqdm

# ── 0. CONFIG ──────────────────────────────────────────────────────────────────

load_dotenv()

SUPABASE_CONFIG = {
    "host":     os.getenv("SUPABASE_HOST"),
    "port":     int(os.getenv("SUPABASE_PORT", 5432)),
    "user":     os.getenv("SUPABASE_USER"),
    "password": os.getenv("SUPABASE_PASSWORD"),
    "dbname":   os.getenv("SUPABASE_DB", "postgres"),
}

JOLPICA_BASE = "https://api.jolpi.ca/ergast/f1"
OPENF1_BASE  = "https://api.openf1.org/v1"

# Polite delays — stay well within rate limits
JOLPICA_DELAY = 0.35   # seconds between Jolpica requests
OPENF1_DELAY  = 0.45   # seconds between OpenF1 requests


# ── 1. HELPERS ─────────────────────────────────────────────────────────────────

def get_connection():
    return psycopg2.connect(**SUPABASE_CONFIG)


def jolpica_get(path: str, params: dict = None) -> dict:
    """
    GET from Jolpica API with retry on 429 (rate limit) or 5xx errors.
    Jolpica mirrors the Ergast API format exactly.
    """
    url = f"{JOLPICA_BASE}{path}.json"
    params = params or {}
    params.setdefault("limit", 100)

    for attempt in range(3):
        try:
            resp = requests.get(url, params=params, timeout=15)
            if resp.status_code == 429:
                wait = 10 * (attempt + 1)
                print(f"  Rate limited. Waiting {wait}s...")
                time.sleep(wait)
                continue
            resp.raise_for_status()
            time.sleep(JOLPICA_DELAY)
            return resp.json()
        except requests.RequestException as e:
            print(f"  Request failed (attempt {attempt + 1}): {e}")
            time.sleep(5)

    raise RuntimeError(f"Failed to fetch {url} after 3 attempts")


def openf1_get(endpoint: str, params: dict = None) -> list:
    """
    GET from OpenF1 API. Returns a list of records.
    """
    url = f"{OPENF1_BASE}/{endpoint}"
    params = params or {}

    for attempt in range(3):
        try:
            resp = requests.get(url, params=params, timeout=20)
            if resp.status_code == 429:
                wait = 15 * (attempt + 1)
                print(f"  OpenF1 rate limited. Waiting {wait}s...")
                time.sleep(wait)
                continue
            resp.raise_for_status()
            time.sleep(OPENF1_DELAY)
            return resp.json()
        except requests.RequestException as e:
            print(f"  OpenF1 request failed (attempt {attempt + 1}): {e}")
            time.sleep(5)

    raise RuntimeError(f"Failed to fetch {url} after 3 attempts")


def to_interval(time_str) -> str | None:
    """
    Convert 'M:SS.mmm' or 'SS.mmm' strings to PostgreSQL INTERVAL format.
    Same logic as etl_historical.py.
    """
    import re
    if not time_str:
        return None
    s = str(time_str).strip()

    if re.match(r'^\d+:\d+\.\d+$', s):
        parts = s.split(":")
        minutes = int(parts[0])
        seconds = float(parts[1])
        return f"00:{minutes:02d}:{seconds:06.3f}"

    if re.match(r'^\d+\.\d+$', s):
        total_sec = float(s)
        minutes = int(total_sec // 60)
        seconds = total_sec % 60
        return f"00:{minutes:02d}:{seconds:06.3f}"

    return None


def get_db_maps(conn) -> dict:
    """
    Load all lookup maps from DB in one shot.
    Returns dict of dicts: driver_ref→id, constructor_ref→id, etc.
    """
    with conn.cursor() as cur:
        cur.execute("SELECT driver_id, driver_ref FROM drivers")
        driver_map = {ref: did for did, ref in cur.fetchall()}

        cur.execute("SELECT constructor_id, constructor_ref FROM constructors")
        constructor_map = {ref: cid for cid, ref in cur.fetchall()}

        cur.execute("SELECT circuit_id, circuit_ref FROM circuits")
        circuit_map = {ref: cid for cid, ref in cur.fetchall()}

        cur.execute("SELECT race_id, year, round FROM races")
        race_map = {(y, r): rid for rid, y, r in cur.fetchall()}

    return {
        "driver":      driver_map,
        "constructor": constructor_map,
        "circuit":     circuit_map,
        "race":        race_map,
    }


# ── 2. JOLPICA ETL FUNCTIONS ───────────────────────────────────────────────────

def sync_season(conn, year: int):
    """Insert season row if not exists."""
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO seasons (year) VALUES (%s) ON CONFLICT (year) DO NOTHING",
            (year,)
        )
    conn.commit()
    print(f"  ✓ Season {year} ensured")


def sync_circuits(conn, year: int):
    """Fetch circuits from Jolpica for a season and upsert."""
    print(f"  Fetching circuits for {year}...")
    data = jolpica_get(f"/{year}/circuits")
    circuits = data["MRData"]["CircuitTable"]["Circuits"]

    sql = """
        INSERT INTO circuits (circuit_ref, name, location, country, lat, lng)
        VALUES %s
        ON CONFLICT (circuit_ref) DO NOTHING
    """
    rows = []
    for c in circuits:
        rows.append((
            c["circuitId"],
            c["circuitName"],
            c["Location"]["locality"],
            c["Location"]["country"],
            float(c["Location"]["lat"]),
            float(c["Location"]["long"]),
        ))

    with conn.cursor() as cur:
        psycopg2.extras.execute_values(cur, sql, rows)
    conn.commit()
    print(f"  ✓ {len(rows)} circuits upserted")


def sync_drivers(conn, year: int):
    """Fetch drivers from Jolpica for a season and upsert."""
    print(f"  Fetching drivers for {year}...")
    data = jolpica_get(f"/{year}/drivers")
    drivers = data["MRData"]["DriverTable"]["Drivers"]

    sql = """
        INSERT INTO drivers (driver_ref, code, forename, surname, dob, nationality, permanent_number)
        VALUES %s
        ON CONFLICT (driver_ref) DO UPDATE SET
            code             = EXCLUDED.code,
            permanent_number = EXCLUDED.permanent_number
    """
    # Note: DO UPDATE here because driver codes/numbers can change
    rows = []
    for d in drivers:
        number = d.get("permanentNumber")
        if number:
            try:
                number = int(number)
            except ValueError:
                number = None

        rows.append((
            d["driverId"],
            d.get("code"),
            d["givenName"],
            d["familyName"],
            d.get("dateOfBirth"),
            d.get("nationality"),
            number,
        ))

    with conn.cursor() as cur:
        psycopg2.extras.execute_values(cur, sql, rows)
    conn.commit()
    print(f"  ✓ {len(rows)} drivers upserted")


def sync_constructors(conn, year: int):
    """Fetch constructors for a season and upsert."""
    print(f"  Fetching constructors for {year}...")
    data = jolpica_get(f"/{year}/constructors")
    constructors = data["MRData"]["ConstructorTable"]["Constructors"]

    sql = """
        INSERT INTO constructors (constructor_ref, name, nationality)
        VALUES %s
        ON CONFLICT (constructor_ref) DO NOTHING
    """
    rows = [
        (c["constructorId"], c["name"], c.get("nationality"))
        for c in constructors
    ]

    with conn.cursor() as cur:
        psycopg2.extras.execute_values(cur, sql, rows)
    conn.commit()
    print(f"  ✓ {len(rows)} constructors upserted")


def sync_races(conn, year: int, maps: dict) -> list:
    """
    Fetch race schedule for a season and upsert.
    Returns list of (round, race_id, race_name) for completed races.
    """
    print(f"  Fetching race schedule for {year}...")
    data = jolpica_get(f"/{year}/races")
    races = data["MRData"]["RaceTable"]["Races"]

    today = date.today()
    completed_races = []

    sql = """
        INSERT INTO races (year, round, circuit_id, name, date, time, status)
        VALUES %s
        ON CONFLICT (year, round) DO UPDATE SET
            status = EXCLUDED.status,
            time   = EXCLUDED.time
    """

    rows = []
    for r in races:
        circuit_ref = r["Circuit"]["circuitId"]
        circuit_id  = maps["circuit"].get(circuit_ref)

        if circuit_id is None:
            # Circuit not in DB yet (new circuit) — insert it
            with conn.cursor() as cur:
                cur.execute("""
                    INSERT INTO circuits (circuit_ref, name, location, country, lat, lng)
                    VALUES (%s, %s, %s, %s, %s, %s)
                    ON CONFLICT (circuit_ref) DO NOTHING
                    RETURNING circuit_id
                """, (
                    circuit_ref,
                    r["Circuit"]["circuitName"],
                    r["Circuit"]["Location"]["locality"],
                    r["Circuit"]["Location"]["country"],
                    float(r["Circuit"]["Location"]["lat"]),
                    float(r["Circuit"]["Location"]["long"]),
                ))
                result = cur.fetchone()
                if result:
                    circuit_id = result[0]
                    maps["circuit"][circuit_ref] = circuit_id
            conn.commit()

        race_date  = r["date"]
        race_time  = r.get("time", "").replace("Z", "") or None
        is_past    = date.fromisoformat(race_date) < today
        status     = "completed" if is_past else "scheduled"

        rows.append((
            int(r["season"]),
            int(r["round"]),
            circuit_id,
            r["raceName"],
            race_date,
            race_time,
            status,
        ))

        if is_past:
            completed_races.append({
                "round":      int(r["round"]),
                "name":       r["raceName"],
                "race_date":  race_date,
            })

    with conn.cursor() as cur:
        psycopg2.extras.execute_values(cur, sql, rows)
    conn.commit()

    # Refresh race map after insert
    with conn.cursor() as cur:
        cur.execute("SELECT race_id, year, round FROM races WHERE year = %s", (year,))
        for rid, y, r in cur.fetchall():
            maps["race"][(y, r)] = rid

    print(f"  ✓ {len(rows)} races upserted | {len(completed_races)} completed")
    return completed_races


def sync_results(conn, year: int, round_num: int, maps: dict):
    """Fetch race results from Jolpica and upsert into results table."""
    data = jolpica_get(f"/{year}/{round_num}/results")
    races_data = data["MRData"]["RaceTable"]["Races"]

    if not races_data:
        print(f"    No results found for {year} R{round_num}")
        return

    race_results = races_data[0]["Results"]
    race_id = maps["race"].get((year, round_num))

    if not race_id:
        print(f"    Race not found in DB: {year} R{round_num}")
        return

    sql = """
        INSERT INTO results (
            race_id, driver_id, constructor_id,
            grid, position, position_text, points,
            laps, status, fastest_lap_rank, fastest_lap_time
        )
        VALUES %s
        ON CONFLICT (race_id, driver_id) DO UPDATE SET
            position         = EXCLUDED.position,
            position_text    = EXCLUDED.position_text,
            points           = EXCLUDED.points,
            laps             = EXCLUDED.laps,
            status           = EXCLUDED.status,
            fastest_lap_rank = EXCLUDED.fastest_lap_rank,
            fastest_lap_time = EXCLUDED.fastest_lap_time
    """

    rows = []
    for r in race_results:
        driver_id      = maps["driver"].get(r["Driver"]["driverId"])
        constructor_id = maps["constructor"].get(r["Constructor"]["constructorId"])

        if not driver_id or not constructor_id:
            print(f"    ⚠ Skipping result — unmapped driver/constructor: "
                  f"{r['Driver']['driverId']} / {r['Constructor']['constructorId']}")
            continue

        position = r.get("position")
        if position:
            try:
                position = int(position)
            except ValueError:
                position = None

        fastest_lap      = r.get("FastestLap", {})
        fastest_lap_rank = fastest_lap.get("rank")
        if fastest_lap_rank:
            try:
                fastest_lap_rank = int(fastest_lap_rank)
            except ValueError:
                fastest_lap_rank = None

        fastest_lap_time = to_interval(
            fastest_lap.get("Time", {}).get("time") if fastest_lap else None
        )

        grid_raw = r.get("grid", 0)
        try:
            grid = int(grid_raw)
        except (ValueError, TypeError):
            grid = 0

        laps_raw = r.get("laps", 0)
        try:
            laps = int(laps_raw)
        except (ValueError, TypeError):
            laps = 0

        rows.append((
            race_id,
            driver_id,
            constructor_id,
            grid,
            position,
            r.get("positionText"),
            float(r.get("points", 0)),
            laps,
            r.get("status"),
            fastest_lap_rank,
            fastest_lap_time,
        ))

    with conn.cursor() as cur:
        psycopg2.extras.execute_values(cur, sql, rows)
    conn.commit()


def sync_driver_standings(conn, year: int, round_num: int, maps: dict):
    """Fetch and upsert driver standings after a specific round."""
    data = jolpica_get(f"/{year}/{round_num}/driverStandings")
    standings_list = data["MRData"]["StandingsTable"]["StandingsLists"]

    if not standings_list:
        return

    standings = standings_list[0]["DriverStandings"]
    race_id   = maps["race"].get((year, round_num))

    if not race_id:
        return

    sql = """
        INSERT INTO driver_standings (race_id, driver_id, points, position, wins)
        VALUES %s
        ON CONFLICT (race_id, driver_id) DO UPDATE SET
            points   = EXCLUDED.points,
            position = EXCLUDED.position,
            wins     = EXCLUDED.wins
    """

    rows = []
    for s in standings:
        driver_id = maps["driver"].get(s["Driver"]["driverId"])
        if not driver_id:
            continue

        # Jolpica uses 'positionText' not 'position'
        # positionText is always a string: '1', '2', etc.
        # NEW — stores invalid positions as NULL
        pos_raw = s.get("positionText") or s.get("position")
        try:
            position = int(pos_raw) if pos_raw and pos_raw != "0" else None
        except (ValueError, TypeError):
            position = None

        rows.append((
            race_id,
            driver_id,
            float(s.get("points", 0)),
            position,
            int(s.get("wins", 0)),
        ))

    with conn.cursor() as cur:
        psycopg2.extras.execute_values(cur, sql, rows)
    conn.commit()


def sync_constructor_standings(conn, year: int, round_num: int, maps: dict):
    """Fetch and upsert constructor standings after a specific round."""
    data = jolpica_get(f"/{year}/{round_num}/constructorStandings")
    standings_list = data["MRData"]["StandingsTable"]["StandingsLists"]

    if not standings_list:
        return

    standings = standings_list[0]["ConstructorStandings"]
    race_id   = maps["race"].get((year, round_num))

    if not race_id:
        return

    sql = """
        INSERT INTO constructor_standings (race_id, constructor_id, points, position, wins)
        VALUES %s
        ON CONFLICT (race_id, constructor_id) DO UPDATE SET
            points   = EXCLUDED.points,
            position = EXCLUDED.position,
            wins     = EXCLUDED.wins
    """

    rows = []
    for s in standings:
        constructor_id = maps["constructor"].get(s["Constructor"]["constructorId"])
        if not constructor_id:
            continue

        pos_raw = s.get("positionText") or s.get("position", "0")
        try:
            position = int(pos_raw)
        except (ValueError, TypeError):
            position = 0

        rows.append((
            race_id,
            constructor_id,
            float(s.get("points", 0)),
            position,
            int(s.get("wins", 0)),
        ))

    with conn.cursor() as cur:
        psycopg2.extras.execute_values(cur, sql, rows)
    conn.commit()


def sync_driver_teams(conn, year: int, maps: dict):
    """
    Derive driver-team mappings for the season from results.
    Overwrites existing entries for the year.
    """
    with conn.cursor() as cur:
        # Delete existing year entries — re-derive cleanly
        cur.execute("DELETE FROM driver_teams WHERE year = %s", (year,))

        # Derive from results: most common constructor per driver this season
        cur.execute("""
            INSERT INTO driver_teams (driver_id, constructor_id, year)
            SELECT DISTINCT ON (r.driver_id)
                r.driver_id,
                r.constructor_id,
                ra.year
            FROM results r
            JOIN races ra ON ra.race_id = r.race_id
            WHERE ra.year = %s
            GROUP BY r.driver_id, r.constructor_id, ra.year
            ORDER BY r.driver_id, COUNT(*) DESC
        """, (year,))

    conn.commit()
    print(f"  ✓ driver_teams re-derived for {year}")


# ── 3. OPENF1 ETL FUNCTIONS ────────────────────────────────────────────────────

def build_openf1_session_map(year: int, completed_races: list) -> dict:
    """
    Fetch ALL race sessions for a year from OpenF1 in ONE API call.
    Returns dict: round_num -> session_key

    OpenF1 does NOT support round_number as a filter.
    We fetch all Race sessions for the year, then match by date
    against the races we already know from Jolpica.

    completed_races: list of dicts with keys 'round', 'race_date' (YYYY-MM-DD)
    """
    print(f"  Fetching OpenF1 session map for {year}...")

    sessions = openf1_get("sessions", {
        "year":         year,
        "session_name": "Race",
    })

    if not sessions:
        print(f"  No OpenF1 race sessions found for {year}")
        return {}

    # date_start looks like '2025-03-16T05:00:00+00:00' — extract date portion
    openf1_date_map = {}
    for s in sessions:
        date_start = s.get("date_start", "")
        if date_start:
            session_date = date_start[:10]
            openf1_date_map[session_date] = s["session_key"]

    # Match Jolpica race dates to OpenF1 session keys
    round_to_session = {}
    unmatched = []
    for race in completed_races:
        race_date   = race["race_date"]
        session_key = openf1_date_map.get(race_date)
        if session_key:
            round_to_session[race["round"]] = session_key
        else:
            unmatched.append(f"R{race['round']} ({race_date})")

    print(f"  Matched {len(round_to_session)}/{len(completed_races)} sessions to OpenF1")
    if unmatched:
        print(f"  Unmatched (date mismatch, will skip lap/pit data): {', '.join(unmatched)}")

    return round_to_session


def sync_lap_times_openf1(conn, year: int, round_num: int, session_key: int, maps: dict):
    """
    Fetch lap times from OpenF1 for a race session.
    session_key is pre-resolved by build_openf1_session_map — no per-round lookup.
    """
    if not session_key:
        return

    print(f"    Fetching lap times from OpenF1 (session {session_key})...")
    laps = openf1_get("laps", {"session_key": session_key})

    if not laps:
        print(f"    No lap data found for session {session_key}")
        return

    race_id = maps["race"].get((year, round_num))
    if not race_id:
        return

    # OpenF1 uses driver_number, not driver_ref
    # Build driver_number → driver_id map for this session
    drivers_session = openf1_get("drivers", {"session_key": session_key})
    number_to_ref   = {
        str(d["driver_number"]): d.get("name_acronym", "").lower()
        for d in drivers_session
    }

    # Map name_acronym → driver_id using our drivers table
    # OpenF1 acronym matches our 'code' column (HAM, VER, etc.)
    with conn.cursor() as cur:
        cur.execute("SELECT driver_id, code FROM drivers WHERE code IS NOT NULL")
        code_to_id = {code.upper(): did for did, code in cur.fetchall()}

    sql = """
        INSERT INTO lap_times (race_id, driver_id, lap, position, time)
        VALUES %s
        ON CONFLICT (race_id, driver_id, lap) DO NOTHING
    """

    rows = []
    skipped = 0
    for lap in laps:
        driver_num  = str(lap.get("driver_number", ""))
        acronym     = number_to_ref.get(driver_num, "").upper()
        driver_id   = code_to_id.get(acronym)

        if not driver_id:
            skipped += 1
            continue

        lap_time = to_interval(lap.get("lap_duration"))
        if lap_time is None:
            # OpenF1 stores lap_duration as seconds float e.g. 83.456
            duration = lap.get("lap_duration")
            if duration:
                try:
                    total_sec = float(duration)
                    minutes   = int(total_sec // 60)
                    seconds   = total_sec % 60
                    lap_time  = f"00:{minutes:02d}:{seconds:06.3f}"
                except (ValueError, TypeError):
                    skipped += 1
                    continue
            else:
                skipped += 1
                continue

        rows.append((
            race_id,
            driver_id,
            int(lap["lap_number"]),
            None,    # OpenF1 doesn't provide track position per lap cleanly
            lap_time,
        ))

    if rows:
        with conn.cursor() as cur:
            psycopg2.extras.execute_values(cur, sql, rows, page_size=500)
        conn.commit()
        print(f"    ✓ {len(rows)} lap times | {skipped} skipped")
    else:
        print(f"    ⚠ No lap times inserted (all skipped)")


def sync_pit_stops_openf1(conn, year: int, round_num: int, session_key: int, maps: dict):
    """
    Fetch pit stops from OpenF1 for a race session.
    session_key is pre-resolved by build_openf1_session_map.
    """
    if not session_key:
        return

    print(f"    Fetching pit stops from OpenF1 (session {session_key})...")
    pits = openf1_get("pit", {"session_key": session_key})

    if not pits:
        return

    race_id = maps["race"].get((year, round_num))
    if not race_id:
        return

    # Build driver_number → driver_id map
    drivers_session = openf1_get("drivers", {"session_key": session_key})
    number_to_ref   = {
        str(d["driver_number"]): d.get("name_acronym", "").upper()
        for d in drivers_session
    }
    with conn.cursor() as cur:
        cur.execute("SELECT driver_id, code FROM drivers WHERE code IS NOT NULL")
        code_to_id = {code.upper(): did for did, code in cur.fetchall()}

    sql = """
        INSERT INTO pit_stops (race_id, driver_id, stop, lap, duration)
        VALUES %s
        ON CONFLICT (race_id, driver_id, stop) DO NOTHING
    """

    # OpenF1 doesn't provide stop number — derive it by ordering per driver
    from collections import defaultdict
    driver_stop_count = defaultdict(int)

    rows = []
    skipped = 0
    # Sort by lap number to ensure stop numbering is correct
    for pit in sorted(pits, key=lambda x: x.get("lap_number", 0)):
        driver_num = str(pit.get("driver_number", ""))
        acronym    = number_to_ref.get(driver_num, "")
        driver_id  = code_to_id.get(acronym)

        if not driver_id:
            skipped += 1
            continue

        driver_stop_count[driver_id] += 1
        stop_num = driver_stop_count[driver_id]

        duration = None
        pit_duration = pit.get("pit_duration")
        if pit_duration:
            try:
                total_sec = float(pit_duration)
                minutes   = int(total_sec // 60)
                seconds   = total_sec % 60
                duration  = f"00:{minutes:02d}:{seconds:06.3f}"
            except (ValueError, TypeError):
                pass

        rows.append((
            race_id,
            driver_id,
            stop_num,
            int(pit.get("lap_number", 0)),
            duration,
        ))

    if rows:
        with conn.cursor() as cur:
            psycopg2.extras.execute_values(cur, sql, rows)
        conn.commit()
        print(f"    ✓ {len(rows)} pit stops | {skipped} skipped")


# ── 4. MAIN ORCHESTRATION ──────────────────────────────────────────────────────

def sync_year(conn, year: int):
    """
    Full sync for a given year.
    Fetches all races, results, standings, lap times, pit stops.
    """
    print(f"\n{'='*60}")
    print(f"Syncing year: {year}")
    print(f"{'='*60}")

    # Reference data first
    sync_season(conn, year)
    sync_circuits(conn, year)
    sync_drivers(conn, year)
    sync_constructors(conn, year)

    # Refresh maps after reference data is loaded
    maps = get_db_maps(conn)

    # Race schedule — returns list of completed races
    completed_races = sync_races(conn, year, maps)

    # Refresh maps again after races inserted
    maps = get_db_maps(conn)

    if not completed_races:
        print(f"  No completed races found for {year}")
        return

    # Per-race data
    # Build OpenF1 session map ONCE for the whole year — single API call
    openf1_session_map = {}
    if year >= 2023:
        openf1_session_map = build_openf1_session_map(year, completed_races)

    for race_info in tqdm(completed_races, desc=f"  Races ({year})"):
        round_num = race_info["round"]
        name      = race_info["name"]
        print(f"\n  → Round {round_num}: {name}")

        # Results and standings from Jolpica
        sync_results(conn, year, round_num, maps)
        sync_driver_standings(conn, year, round_num, maps)
        sync_constructor_standings(conn, year, round_num, maps)

        # Lap times and pit stops from OpenF1 (2023+ only)
        if year >= 2023:
            session_key = openf1_session_map.get(round_num)
            sync_lap_times_openf1(conn, year, round_num, session_key, maps)
            sync_pit_stops_openf1(conn, year, round_num, session_key, maps)

        # Small pause between races to be polite to APIs
        time.sleep(1)

    # Derive driver teams from results
    sync_driver_teams(conn, year, maps)

    print(f"\n✅ Year {year} sync complete")


def verify(conn, year: int):
    """Print row counts for the synced year."""
    print(f"\n{'='*60}")
    print(f"VERIFICATION — {year}")
    print(f"{'='*60}")
    with conn.cursor() as cur:
        cur.execute("SELECT COUNT(*) FROM races WHERE year = %s", (year,))
        print(f"  Races:                 {cur.fetchone()[0]:>6}")

        cur.execute("""
            SELECT COUNT(*) FROM results r
            JOIN races ra ON ra.race_id = r.race_id
            WHERE ra.year = %s
        """, (year,))
        print(f"  Results:               {cur.fetchone()[0]:>6}")

        cur.execute("""
            SELECT COUNT(*) FROM lap_times lt
            JOIN races ra ON ra.race_id = lt.race_id
            WHERE ra.year = %s
        """, (year,))
        print(f"  Lap times:             {cur.fetchone()[0]:>6}")

        cur.execute("""
            SELECT COUNT(*) FROM pit_stops ps
            JOIN races ra ON ra.race_id = ps.race_id
            WHERE ra.year = %s
        """, (year,))
        print(f"  Pit stops:             {cur.fetchone()[0]:>6}")

        cur.execute("""
            SELECT COUNT(*) FROM driver_standings ds
            JOIN races ra ON ra.race_id = ds.race_id
            WHERE ra.year = %s
        """, (year,))
        print(f"  Driver standings rows: {cur.fetchone()[0]:>6}")

    # Final standings
    print(f"\n  Final {year} Driver Championship:")
    with conn.cursor() as cur:
        cur.execute("""
            SELECT ds.position,
                   d.forename || ' ' || d.surname AS driver,
                   ds.points
            FROM driver_standings ds
            JOIN drivers d ON d.driver_id = ds.driver_id
            WHERE ds.race_id = (
                SELECT race_id FROM races
                WHERE year = %s
                ORDER BY round DESC LIMIT 1
            )
            ORDER BY ds.position
            LIMIT 5
        """, (year,))
        for pos, driver, pts in cur.fetchall():
            print(f"    P{pos:<3} {driver:<25} {pts} pts")


def main():
    parser = argparse.ArgumentParser(description="F1 Analytics — Current Season ETL")
    parser.add_argument("--year",  type=int, default=date.today().year,
                        help="Season year to sync (default: current year)")
    parser.add_argument("--full",  action="store_true",
                        help="Sync all completed races in the year (default: latest race only)")
    args = parser.parse_args()

    year = args.year

    print("=" * 60)
    print(f"F1 Analytics — Current Season ETL")
    print(f"Year: {year} | Mode: {'full season' if args.full else 'latest race'}")
    print("=" * 60)

    if not SUPABASE_CONFIG["host"]:
        raise EnvironmentError("SUPABASE_HOST not set. Check your .env file.")

    conn = get_connection()
    print("✓ Connected to Supabase\n")

    try:
        sync_year(conn, year)
        verify(conn, year)
    except Exception as e:
        conn.rollback()
        print(f"\n❌ ETL failed: {e}")
        raise
    finally:
        conn.close()


if __name__ == "__main__":
    main()