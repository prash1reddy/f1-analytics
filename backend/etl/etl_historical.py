"""
etl_historical.py
=================
Loads historical F1 data from Ergast CSV files into Supabase (PostgreSQL).

Coverage:
  - Circuits, Constructors, Drivers, Seasons : all years
  - Races, Results, Pit Stops, Standings     : 1980–current
  - Lap Times                                : 2018–current only

Run from your project root with venv activated:
    python backend/etl/etl_historical.py

Requirements:
    pip install psycopg2-binary python-dotenv pandas tqdm

.env must contain:
    SUPABASE_HOST, SUPABASE_PORT, SUPABASE_USER, SUPABASE_PASSWORD, SUPABASE_DB
    DATA_DIR  (path to folder containing the Ergast CSVs)
"""

import os
import re
import pandas as pd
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

# Folder that contains your Ergast CSV files
DATA_DIR = os.getenv("DATA_DIR", r"C:\Users\Prashanth\Desktop\f1-analytics\data")

# Coverage filters
MIN_SEASON          = 1980   # Races, results, standings from this year
LAP_TIME_MIN_SEASON = 2018   # Lap times from this year only (storage budget)

# Batch size for bulk inserts — keeps memory usage low and shows progress
BATCH_SIZE = 500


# ── 1. HELPERS ─────────────────────────────────────────────────────────────────

def get_connection():
    """Return a psycopg2 connection to Supabase."""
    return psycopg2.connect(**SUPABASE_CONFIG)


def csv_path(filename: str) -> str:
    return os.path.join(DATA_DIR, filename)


def read_csv(filename: str) -> pd.DataFrame:
    """
    Read an Ergast CSV.
    - Treats '\\N' as NaN (Ergast's null sentinel)
    - Low-memory=False needed for lap_times.csv (mixed types across chunks)
    """
    path = csv_path(filename)
    df = pd.read_csv(path, na_values=r"\N", low_memory=False)
    print(f"  Loaded {filename}: {len(df):,} rows")
    return df


def to_interval(time_str) -> str | None:
    """
    Convert Ergast lap time strings to PostgreSQL INTERVAL format.

    Ergast formats seen:
      '1:23.456'   → lap time  (mm:ss.mmm)
      '26.898'     → pit stop duration (ss.mmm)
      NaN / None   → None

    PostgreSQL INTERVAL accepts: '00:01:23.456'
    """
    if pd.isna(time_str) or time_str is None:
        return None

    s = str(time_str).strip()

    # Already in mm:ss.mmm format
    if re.match(r'^\d+:\d+\.\d+$', s):
        parts = s.split(":")
        minutes = int(parts[0])
        seconds = float(parts[1])
        return f"00:{minutes:02d}:{seconds:06.3f}"

    # Pure seconds format: '26.898'
    if re.match(r'^\d+\.\d+$', s):
        total_sec = float(s)
        minutes = int(total_sec // 60)
        seconds = total_sec % 60
        return f"00:{minutes:02d}:{seconds:06.3f}"

    return None


def bulk_insert(conn, sql: str, rows: list, table_name: str):
    """
    Insert rows in batches with a progress bar.
    Uses execute_values for performance — much faster than executemany.
    ON CONFLICT DO NOTHING means re-running the script is safe.
    """
    if not rows:
        print(f"  ⚠ No rows to insert for {table_name}")
        return

    total = len(rows)
    inserted = 0

    with conn.cursor() as cur:
        for i in tqdm(range(0, total, BATCH_SIZE), desc=f"  {table_name}", unit="batch"):
            batch = rows[i : i + BATCH_SIZE]
            psycopg2.extras.execute_values(cur, sql, batch, page_size=BATCH_SIZE)
            inserted += len(batch)

    conn.commit()
    print(f"  ✓ {table_name}: {inserted:,} rows committed\n")


def val(row, col):
    """
    Safely extract a value from a pandas row.
    Returns None if the value is NaN or missing — never returns float('nan')
    which would cause psycopg2 to error on integer columns.
    """
    v = row.get(col)
    if v is None:
        return None
    try:
        if pd.isna(v):
            return None
    except (TypeError, ValueError):
        pass
    return v


# ── 2. ETL FUNCTIONS (one per table, in dependency order) ─────────────────────

def etl_circuits(conn):
    print("► circuits")
    df = read_csv("circuits.csv")

    sql = """
        INSERT INTO circuits (circuit_ref, name, location, country, lat, lng)
        VALUES %s
        ON CONFLICT (circuit_ref) DO NOTHING
    """
    rows = [
        (
            val(row, "circuitRef"),
            val(row, "name"),
            val(row, "location"),
            val(row, "country"),
            val(row, "lat"),
            val(row, "lng"),
            # 'alt' and 'url' deliberately excluded — not in our schema
        )
        for _, row in df.iterrows()
    ]
    bulk_insert(conn, sql, rows, "circuits")


def etl_constructors(conn):
    print("► constructors")
    df = read_csv("constructors.csv")

    sql = """
        INSERT INTO constructors (constructor_ref, name, nationality)
        VALUES %s
        ON CONFLICT (constructor_ref) DO NOTHING
    """
    rows = [
        (
            val(row, "constructorRef"),
            val(row, "name"),
            val(row, "nationality"),
        )
        for _, row in df.iterrows()
    ]
    bulk_insert(conn, sql, rows, "constructors")


def etl_drivers(conn):
    print("► drivers")
    df = read_csv("drivers.csv")

    sql = """
        INSERT INTO drivers (driver_ref, code, forename, surname, dob, nationality, permanent_number)
        VALUES %s
        ON CONFLICT (driver_ref) DO NOTHING
    """
    rows = []
    for _, row in df.iterrows():
        # 'number' in Ergast is the permanent number — can be \N for older drivers
        number = val(row, "number")
        if number is not None:
            try:
                number = int(number)
            except (ValueError, TypeError):
                number = None

        dob = val(row, "dob")

        rows.append((
            val(row, "driverRef"),
            val(row, "code"),
            val(row, "forename"),
            val(row, "surname"),
            dob,
            val(row, "nationality"),
            number,
        ))

    bulk_insert(conn, sql, rows, "drivers")


def etl_seasons(conn):
    print("► seasons")
    df = read_csv("seasons.csv")

    sql = """
        INSERT INTO seasons (year, url)
        VALUES %s
        ON CONFLICT (year) DO NOTHING
    """
    rows = [
        (
            int(val(row, "year")),
            val(row, "url"),
        )
        for _, row in df.iterrows()
    ]
    bulk_insert(conn, sql, rows, "seasons")


def etl_races(conn):
    print("► races")
    df = read_csv("races.csv")

    # Filter to MIN_SEASON only
    df = df[df["year"] >= MIN_SEASON].copy()
    print(f"  After year filter (>= {MIN_SEASON}): {len(df):,} rows")

    # Build circuit_ref → circuit_id lookup from our DB
    with conn.cursor() as cur:
        cur.execute("SELECT circuit_id, circuit_ref FROM circuits")
        circuit_map = {ref: cid for cid, ref in cur.fetchall()}

    # Build Ergast circuitId → circuit_ref from the CSV
    circuits_df = read_csv("circuits.csv")
    ergast_circuit_map = dict(zip(circuits_df["circuitId"], circuits_df["circuitRef"]))

    sql = """
        INSERT INTO races (year, round, circuit_id, name, date, time, status)
        VALUES %s
        ON CONFLICT (year, round) DO NOTHING
    """

    rows = []
    skipped = 0
    for _, row in df.iterrows():
        ergast_circuit_id = val(row, "circuitId")
        circuit_ref = ergast_circuit_map.get(ergast_circuit_id)
        circuit_id  = circuit_map.get(circuit_ref)

        if circuit_id is None:
            skipped += 1
            continue

        race_date = val(row, "date")
        # Determine status: if date is in the past, mark completed
        # ETL script sets all historical as 'completed'
        # The current-season ETL will handle 'scheduled'
        status = "completed"

        rows.append((
            int(val(row, "year")),
            int(val(row, "round")),
            circuit_id,
            val(row, "name"),
            race_date,
            val(row, "time"),
            status,
        ))

    if skipped:
        print(f"  ⚠ Skipped {skipped} races (circuit not found in DB)")

    bulk_insert(conn, sql, rows, "races")


def etl_results(conn):
    print("► results")
    df = read_csv("results.csv")

    # We need to filter to races >= MIN_SEASON
    # Join with races.csv to get year
    races_df = read_csv("races.csv")[["raceId", "year"]]
    df = df.merge(races_df, on="raceId", how="left")
    df = df[df["year"] >= MIN_SEASON].copy()
    print(f"  After year filter (>= {MIN_SEASON}): {len(df):,} rows")

    # Build lookup maps from our DB
    with conn.cursor() as cur:
        cur.execute("SELECT driver_id, driver_ref FROM drivers")
        driver_map = {ref: did for did, ref in cur.fetchall()}

        cur.execute("SELECT constructor_id, constructor_ref FROM constructors")
        constructor_map = {ref: cid for cid, ref in cur.fetchall()}

        cur.execute("SELECT race_id, year, round FROM races")
        # key: (year, round) → race_id
        race_map = {(y, r): rid for rid, y, r in cur.fetchall()}

    # Build Ergast ID → ref maps from CSVs
    drivers_df      = read_csv("drivers.csv")
    constructors_df = read_csv("constructors.csv")
    races_df2       = read_csv("races.csv")

    ergast_driver_map      = dict(zip(drivers_df["driverId"],           drivers_df["driverRef"]))
    ergast_constructor_map = dict(zip(constructors_df["constructorId"], constructors_df["constructorRef"]))
    ergast_race_map        = {
        row["raceId"]: (int(row["year"]), int(row["round"]))
        for _, row in races_df2.iterrows()
    }

    sql = """
        INSERT INTO results (
            race_id, driver_id, constructor_id,
            grid, position, position_text, points,
            laps, status, fastest_lap_rank, fastest_lap_time
        )
        VALUES %s
        ON CONFLICT (race_id, driver_id) DO NOTHING
    """

    rows = []
    skipped = 0
    status_df = read_csv("status.csv")
    status_map = dict(zip(status_df["statusId"], status_df["status"]))

    for _, row in df.iterrows():
        ergast_race_id = val(row, "raceId")
        year_round     = ergast_race_map.get(ergast_race_id)
        race_id        = race_map.get(year_round) if year_round else None

        driver_ref      = ergast_driver_map.get(val(row, "driverId"))
        constructor_ref = ergast_constructor_map.get(val(row, "constructorId"))

        driver_id      = driver_map.get(driver_ref)
        constructor_id = constructor_map.get(constructor_ref)

        if not all([race_id, driver_id, constructor_id]):
            skipped += 1
            continue

        # position: store as None for non-finishers
        position = val(row, "position")
        if position is not None:
            try:
                position = int(position)
            except (ValueError, TypeError):
                position = None

        grid = val(row, "grid")
        if grid is not None:
            try:
                grid = int(grid)
            except (ValueError, TypeError):
                grid = None

        points = val(row, "points")
        if points is None:
            points = 0

        laps = val(row, "laps")
        if laps is not None:
            try:
                laps = int(laps)
            except (ValueError, TypeError):
                laps = None

        fastest_lap_rank = val(row, "rank")
        if fastest_lap_rank is not None:
            try:
                fastest_lap_rank = int(fastest_lap_rank)
            except (ValueError, TypeError):
                fastest_lap_rank = None

        fastest_lap_time = to_interval(val(row, "fastestLapTime"))

        status_id  = val(row, "statusId")
        status_str = status_map.get(status_id, None) if status_id else None

        rows.append((
            race_id,
            driver_id,
            constructor_id,
            grid,
            position,
            val(row, "positionText"),
            float(points),
            laps,
            status_str,
            fastest_lap_rank,
            fastest_lap_time,
        ))

    if skipped:
        print(f"  ⚠ Skipped {skipped} results (lookup failed)")

    bulk_insert(conn, sql, rows, "results")


def etl_pit_stops(conn):
    print("► pit_stops")
    df = read_csv("pit_stops.csv")

    races_df = read_csv("races.csv")[["raceId", "year", "round"]]
    df = df.merge(races_df, on="raceId", how="left")
    df = df[df["year"] >= MIN_SEASON].copy()
    print(f"  After year filter (>= {MIN_SEASON}): {len(df):,} rows")

    with conn.cursor() as cur:
        cur.execute("SELECT driver_id, driver_ref FROM drivers")
        driver_map = {ref: did for did, ref in cur.fetchall()}

        cur.execute("SELECT race_id, year, round FROM races")
        race_map = {(y, r): rid for rid, y, r in cur.fetchall()}

    drivers_df = read_csv("drivers.csv")
    ergast_driver_map = dict(zip(drivers_df["driverId"], drivers_df["driverRef"]))

    races_df2 = read_csv("races.csv")
    ergast_race_map = {
        row["raceId"]: (int(row["year"]), int(row["round"]))
        for _, row in races_df2.iterrows()
    }

    sql = """
        INSERT INTO pit_stops (race_id, driver_id, stop, lap, duration)
        VALUES %s
        ON CONFLICT (race_id, driver_id, stop) DO NOTHING
    """

    rows = []
    skipped = 0
    for _, row in df.iterrows():
        year_round = ergast_race_map.get(val(row, "raceId"))
        race_id    = race_map.get(year_round) if year_round else None

        driver_ref = ergast_driver_map.get(val(row, "driverId"))
        driver_id  = driver_map.get(driver_ref)

        if not all([race_id, driver_id]):
            skipped += 1
            continue

        duration = to_interval(val(row, "duration"))

        rows.append((
            race_id,
            driver_id,
            int(val(row, "stop")),
            int(val(row, "lap")),
            duration,
        ))

    if skipped:
        print(f"  ⚠ Skipped {skipped} pit stops (lookup failed)")

    bulk_insert(conn, sql, rows, "pit_stops")


def etl_driver_standings(conn):
    print("► driver_standings")
    df = read_csv("driver_standings.csv")

    races_df = read_csv("races.csv")[["raceId", "year", "round"]]
    df = df.merge(races_df, on="raceId", how="left")
    df = df[df["year"] >= MIN_SEASON].copy()
    print(f"  After year filter (>= {MIN_SEASON}): {len(df):,} rows")

    with conn.cursor() as cur:
        cur.execute("SELECT driver_id, driver_ref FROM drivers")
        driver_map = {ref: did for did, ref in cur.fetchall()}

        cur.execute("SELECT race_id, year, round FROM races")
        race_map = {(y, r): rid for rid, y, r in cur.fetchall()}

    drivers_df = read_csv("drivers.csv")
    ergast_driver_map = dict(zip(drivers_df["driverId"], drivers_df["driverRef"]))

    races_df2 = read_csv("races.csv")
    ergast_race_map = {
        row["raceId"]: (int(row["year"]), int(row["round"]))
        for _, row in races_df2.iterrows()
    }

    sql = """
        INSERT INTO driver_standings (race_id, driver_id, points, position, wins)
        VALUES %s
        ON CONFLICT (race_id, driver_id) DO NOTHING
    """

    rows = []
    skipped = 0
    for _, row in df.iterrows():
        year_round = ergast_race_map.get(val(row, "raceId"))
        race_id    = race_map.get(year_round) if year_round else None
        driver_ref = ergast_driver_map.get(val(row, "driverId"))
        driver_id  = driver_map.get(driver_ref)

        if not all([race_id, driver_id]):
            skipped += 1
            continue

        rows.append((
            race_id,
            driver_id,
            float(val(row, "points") or 0),
            int(val(row, "position")),
            int(val(row, "wins") or 0),
        ))

    if skipped:
        print(f"  ⚠ Skipped {skipped} driver standings rows")

    bulk_insert(conn, sql, rows, "driver_standings")


def etl_constructor_standings(conn):
    print("► constructor_standings")
    df = read_csv("constructor_standings.csv")

    races_df = read_csv("races.csv")[["raceId", "year", "round"]]
    df = df.merge(races_df, on="raceId", how="left")
    df = df[df["year"] >= MIN_SEASON].copy()
    print(f"  After year filter (>= {MIN_SEASON}): {len(df):,} rows")

    with conn.cursor() as cur:
        cur.execute("SELECT constructor_id, constructor_ref FROM constructors")
        constructor_map = {ref: cid for cid, ref in cur.fetchall()}

        cur.execute("SELECT race_id, year, round FROM races")
        race_map = {(y, r): rid for rid, y, r in cur.fetchall()}

    constructors_df = read_csv("constructors.csv")
    ergast_constructor_map = dict(zip(constructors_df["constructorId"], constructors_df["constructorRef"]))

    races_df2 = read_csv("races.csv")
    ergast_race_map = {
        row["raceId"]: (int(row["year"]), int(row["round"]))
        for _, row in races_df2.iterrows()
    }

    sql = """
        INSERT INTO constructor_standings (race_id, constructor_id, points, position, wins)
        VALUES %s
        ON CONFLICT (race_id, constructor_id) DO NOTHING
    """

    rows = []
    skipped = 0
    for _, row in df.iterrows():
        year_round      = ergast_race_map.get(val(row, "raceId"))
        race_id         = race_map.get(year_round) if year_round else None
        constructor_ref = ergast_constructor_map.get(val(row, "constructorId"))
        constructor_id  = constructor_map.get(constructor_ref)

        if not all([race_id, constructor_id]):
            skipped += 1
            continue

        rows.append((
            race_id,
            constructor_id,
            float(val(row, "points") or 0),
            int(val(row, "position")),
            int(val(row, "wins") or 0),
        ))

    if skipped:
        print(f"  ⚠ Skipped {skipped} constructor standings rows")

    bulk_insert(conn, sql, rows, "constructor_standings")


def etl_driver_teams(conn):
    """
    Derived table — not in Ergast directly.
    Compute from results: unique (driver, constructor, year) combinations.
    For drivers who changed teams mid-season, we take the constructor
    they scored the most points with that year.
    """
    print("► driver_teams (derived from results)")

    df       = read_csv("results.csv")
    races_df = read_csv("races.csv")[["raceId", "year"]]
    df       = df.merge(races_df, on="raceId", how="left")
    df       = df[df["year"] >= MIN_SEASON].copy()

    # For each (driverId, year), pick the constructorId with most appearances
    grouped = (
        df.groupby(["driverId", "year", "constructorId"])
        .size()
        .reset_index(name="count")
    )
    # Keep the constructor with the highest appearance count per driver per year
    idx = grouped.groupby(["driverId", "year"])["count"].idxmax()
    driver_teams_df = grouped.loc[idx][["driverId", "year", "constructorId"]]
    print(f"  Derived {len(driver_teams_df):,} driver-team-season rows")

    with conn.cursor() as cur:
        cur.execute("SELECT driver_id, driver_ref FROM drivers")
        driver_map = {ref: did for did, ref in cur.fetchall()}

        cur.execute("SELECT constructor_id, constructor_ref FROM constructors")
        constructor_map = {ref: cid for cid, ref in cur.fetchall()}

    drivers_df      = read_csv("drivers.csv")
    constructors_df = read_csv("constructors.csv")
    ergast_driver_map      = dict(zip(drivers_df["driverId"],           drivers_df["driverRef"]))
    ergast_constructor_map = dict(zip(constructors_df["constructorId"], constructors_df["constructorRef"]))

    sql = """
        INSERT INTO driver_teams (driver_id, constructor_id, year)
        VALUES %s
        ON CONFLICT (driver_id, year) DO NOTHING
    """

    rows = []
    skipped = 0
    for _, row in driver_teams_df.iterrows():
        driver_ref      = ergast_driver_map.get(row["driverId"])
        constructor_ref = ergast_constructor_map.get(row["constructorId"])
        driver_id       = driver_map.get(driver_ref)
        constructor_id  = constructor_map.get(constructor_ref)

        if not all([driver_id, constructor_id]):
            skipped += 1
            continue

        rows.append((driver_id, constructor_id, int(row["year"])))

    if skipped:
        print(f"  ⚠ Skipped {skipped} driver_team rows")

    bulk_insert(conn, sql, rows, "driver_teams")


def etl_lap_times(conn):
    """
    Largest table. 2018+ only. Processed in year-based chunks to keep
    memory usage low and give granular progress reporting.
    """
    print("► lap_times (2018–current only — this will take several minutes)")

    # lap_times.csv is large — read in chunks
    races_df = read_csv("races.csv")[["raceId", "year", "round"]]

    # Filter race IDs to 2018+ only upfront
    valid_race_ids = set(
        races_df[races_df["year"] >= LAP_TIME_MIN_SEASON]["raceId"].tolist()
    )
    print(f"  Valid race IDs (>= {LAP_TIME_MIN_SEASON}): {len(valid_race_ids)}")

    with conn.cursor() as cur:
        cur.execute("SELECT driver_id, driver_ref FROM drivers")
        driver_map = {ref: did for did, ref in cur.fetchall()}

        cur.execute("SELECT race_id, year, round FROM races")
        race_map = {(y, r): rid for rid, y, r in cur.fetchall()}

    drivers_df = read_csv("drivers.csv")
    ergast_driver_map = dict(zip(drivers_df["driverId"], drivers_df["driverRef"]))

    ergast_race_map = {
        row["raceId"]: (int(row["year"]), int(row["round"]))
        for _, row in races_df.iterrows()
    }

    sql = """
        INSERT INTO lap_times (race_id, driver_id, lap, position, time)
        VALUES %s
        ON CONFLICT (race_id, driver_id, lap) DO NOTHING
    """

    chunk_size = 50_000
    total_inserted = 0
    total_skipped  = 0

    print(f"  Reading lap_times.csv in chunks of {chunk_size:,}...")

    for chunk_num, chunk in enumerate(
        pd.read_csv(
            csv_path("lap_times.csv"),
            na_values=r"\N",
            low_memory=False,
            chunksize=chunk_size,
        )
    ):
        # Filter to valid race IDs only — critical for storage budget
        chunk = chunk[chunk["raceId"].isin(valid_race_ids)]

        if chunk.empty:
            continue

        rows = []
        for _, row in chunk.iterrows():
            ergast_race_id = val(row, "raceId")
            year_round     = ergast_race_map.get(ergast_race_id)
            race_id        = race_map.get(year_round) if year_round else None
            driver_ref     = ergast_driver_map.get(val(row, "driverId"))
            driver_id      = driver_map.get(driver_ref)

            if not all([race_id, driver_id]):
                total_skipped += 1
                continue

            lap_time = to_interval(val(row, "time"))
            if lap_time is None:
                total_skipped += 1
                continue

            position = val(row, "position")
            if position is not None:
                try:
                    position = int(position)
                except (ValueError, TypeError):
                    position = None

            rows.append((
                race_id,
                driver_id,
                int(val(row, "lap")),
                position,
                lap_time,
            ))

        if rows:
            with conn.cursor() as cur:
                psycopg2.extras.execute_values(cur, sql, rows, page_size=BATCH_SIZE)
            conn.commit()
            total_inserted += len(rows)
            print(f"  Chunk {chunk_num + 1}: committed {len(rows):,} rows "
                  f"(total so far: {total_inserted:,})")

    print(f"  ✓ lap_times: {total_inserted:,} rows total | {total_skipped:,} skipped\n")


# ── 3. CLEANUP SEED DATA ───────────────────────────────────────────────────────

def cleanup_seed_data(conn):
    """
    Remove the test seed data inserted during migration.sql before loading real data.
    This prevents unique constraint conflicts.
    """
    print("► Cleaning up seed data from migration.sql...")
    with conn.cursor() as cur:
        # Delete in reverse dependency order
        cur.execute("DELETE FROM constructor_standings WHERE race_id IN (SELECT race_id FROM races WHERE year = 2023 AND round = 14)")
        cur.execute("DELETE FROM driver_standings     WHERE race_id IN (SELECT race_id FROM races WHERE year = 2023 AND round = 14)")
        cur.execute("DELETE FROM lap_times            WHERE race_id IN (SELECT race_id FROM races WHERE year = 2023 AND round = 14)")
        cur.execute("DELETE FROM pit_stops            WHERE race_id IN (SELECT race_id FROM races WHERE year = 2023 AND round = 14)")
        cur.execute("DELETE FROM results              WHERE race_id IN (SELECT race_id FROM races WHERE year = 2023 AND round = 14)")
        cur.execute("DELETE FROM driver_teams         WHERE year = 2023")
        cur.execute("DELETE FROM races                WHERE year = 2023 AND round = 14")
        cur.execute("DELETE FROM seasons              WHERE year = 2023")
        cur.execute("DELETE FROM drivers              WHERE driver_ref IN ('hamilton','verstappen','leclerc')")
        cur.execute("DELETE FROM constructors         WHERE constructor_ref IN ('mercedes','red_bull','ferrari')")
        cur.execute("DELETE FROM circuits             WHERE circuit_ref IN ('monza','silverstone','suzuka')")
    conn.commit()
    print("  ✓ Seed data removed\n")


# ── 4. POST-LOAD VERIFICATION ──────────────────────────────────────────────────

def verify(conn):
    print("=" * 60)
    print("VERIFICATION — Row counts per table")
    print("=" * 60)

    tables = [
        "circuits", "constructors", "drivers", "seasons",
        "races", "results", "pit_stops",
        "driver_standings", "constructor_standings",
        "driver_teams", "lap_times",
    ]

    with conn.cursor() as cur:
        for table in tables:
            cur.execute(f"SELECT COUNT(*) FROM {table}")
            count = cur.fetchone()[0]
            print(f"  {table:<30} {count:>10,} rows")

    print()

    # Storage usage
    print("STORAGE USAGE")
    print("=" * 60)
    with conn.cursor() as cur:
        cur.execute("""
            SELECT
                relname                                       AS table_name,
                pg_size_pretty(pg_total_relation_size(relid)) AS total_size
            FROM pg_catalog.pg_statio_user_tables
            ORDER BY pg_total_relation_size(relid) DESC
            LIMIT 15
        """)
        for table_name, total_size in cur.fetchall():
            print(f"  {table_name:<35} {total_size}")

    print()
    print("✅ ETL complete. Your Supabase database is ready.")


# ── 5. MAIN ────────────────────────────────────────────────────────────────────

def main():
    print("=" * 60)
    print("F1 Analytics — Historical ETL")
    print(f"Source: {DATA_DIR}")
    print(f"Target: {SUPABASE_CONFIG['host']}")
    print(f"Season filter: >= {MIN_SEASON}")
    print(f"Lap times filter: >= {LAP_TIME_MIN_SEASON}")
    print("=" * 60)
    print()

    # Validate env
    if not SUPABASE_CONFIG["host"]:
        raise EnvironmentError(
            "SUPABASE_HOST not set. Check your .env file."
        )

    if not os.path.isdir(DATA_DIR):
        raise FileNotFoundError(
            f"DATA_DIR not found: {DATA_DIR}\n"
            "Update DATA_DIR in your .env or at the top of this script."
        )

    conn = get_connection()
    print("✓ Connected to Supabase\n")

    try:
        # Step 0: remove seed data to avoid conflicts
        cleanup_seed_data(conn)

        # Steps 1–11: load in dependency order
        etl_circuits(conn)
        etl_constructors(conn)
        etl_drivers(conn)
        etl_seasons(conn)
        etl_races(conn)
        etl_results(conn)
        etl_pit_stops(conn)
        etl_driver_standings(conn)
        etl_constructor_standings(conn)
        etl_driver_teams(conn)
        etl_lap_times(conn)   # ← always last, largest table

        verify(conn)

    except Exception as e:
        conn.rollback()
        print(f"\n❌ ETL failed: {e}")
        raise

    finally:
        conn.close()


if __name__ == "__main__":
    main()
