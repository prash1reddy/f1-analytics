"""
models.py
=========
Pydantic response schemas for all API endpoints.

WHY THIS FILE EXISTS:
  Without explicit response models, FastAPI serializes whatever your DB
  returns — raw tuples, dicts with unexpected keys, datetime objects that
  JSON can't serialize, etc. This causes silent bugs and ugly API responses.

  Pydantic models give you:
  1. Automatic validation — wrong types raise 422, not 500
  2. Automatic serialization — datetime → ISO string, Decimal → float
  3. Self-documenting API — FastAPI generates OpenAPI docs from these
  4. A contract between your backend and frontend — changes are explicit

NAMING CONVENTION:
  Models are named after what they represent, not after endpoints.
  A `RaceResult` model can be reused across multiple endpoints.
"""

from datetime import date, time
from decimal import Decimal
from typing import Optional
from pydantic import BaseModel, field_validator


# ── HEALTH ────────────────────────────────────────────────────────────────────

class HealthResponse(BaseModel):
    status: str          # 'ok' or 'degraded'
    database: str        # 'connected' or 'error'
    version: str         # API version string


# ── SEASONS ───────────────────────────────────────────────────────────────────

class Season(BaseModel):
    year: int
    url: Optional[str] = None

class SeasonsResponse(BaseModel):
    seasons: list[Season]
    total: int


# ── RACES ─────────────────────────────────────────────────────────────────────

class Race(BaseModel):
    race_id:    int
    year:       int
    round:      int
    name:       str
    date:       date
    circuit:    str        # circuit name (joined)
    country:    str        # circuit country (joined)
    status:     str        # 'completed' or 'scheduled'

class RacesResponse(BaseModel):
    year:   int
    races:  list[Race]
    total:  int


# ── RESULTS ───────────────────────────────────────────────────────────────────

class RaceResult(BaseModel):
    position:         Optional[int]    # NULL for DNF
    position_text:    Optional[str]    # '1', 'R', 'D'
    driver_code:      Optional[str]    # 'HAM', 'VER'
    driver_name:      str
    constructor_name: str
    grid:             Optional[int]
    points:           float
    laps:             Optional[int]
    status:           Optional[str]    # 'Finished', '+1 Lap', 'Engine'
    fastest_lap_rank: Optional[int]    # 1 = fastest lap holder
    fastest_lap_time: Optional[str]   # formatted as 'M:SS.mmm'

    @field_validator("points", mode="before")
    @classmethod
    def coerce_decimal(cls, v):
        """Decimal from psycopg2 → float for JSON serialization."""
        if isinstance(v, Decimal):
            return float(v)
        return v

    @field_validator("fastest_lap_time", mode="before")
    @classmethod
    def format_interval(cls, v):
        """
        PostgreSQL INTERVAL arrives as timedelta from psycopg2.
        Convert to 'M:SS.mmm' string for the frontend.
        e.g. timedelta(seconds=83, microseconds=456000) → '1:23.456'
        """
        if v is None:
            return None
        # psycopg2 returns INTERVAL as datetime.timedelta
        total_seconds = v.total_seconds()
        minutes = int(total_seconds // 60)
        seconds = total_seconds % 60
        return f"{minutes}:{seconds:06.3f}"

class ResultsResponse(BaseModel):
    race_id:      int
    race_name:    str
    year:         int
    round:        int
    circuit:      str
    date:         date
    results:      list[RaceResult]
    total:        int


# ── STANDINGS ─────────────────────────────────────────────────────────────────

class DriverStanding(BaseModel):
    position:         Optional[int]
    driver_code:      Optional[str]
    driver_name:      str
    constructor_name: str
    points:           float
    wins:             int

    @field_validator("points", mode="before")
    @classmethod
    def coerce_decimal(cls, v):
        if isinstance(v, Decimal):
            return float(v)
        return v

class ConstructorStanding(BaseModel):
    position:         int
    constructor_name: str
    points:           float
    wins:             int

    @field_validator("points", mode="before")
    @classmethod
    def coerce_decimal(cls, v):
        if isinstance(v, Decimal):
            return float(v)
        return v

class StandingsResponse(BaseModel):
    year:                  int
    after_round:           int           # standings after this round number
    after_race:            str           # race name for context
    driver_standings:      list[DriverStanding]
    constructor_standings: list[ConstructorStanding]


# ── STRATEGY ─────────────────────────────────────────────────────────────────

class Stint(BaseModel):
    stint_number:       int            # 1-indexed
    start_lap:          int            # first lap of this stint
    end_lap:            int            # last lap of this stint
    laps:               int            # stint length (end_lap - start_lap + 1)
    pit_stop_duration:  Optional[str]  # formatted 'S.mmm' — the stop that ENDED the PREVIOUS stint
                                       # Stint 1 has None (started from grid)

    @field_validator("pit_stop_duration", mode="before")
    @classmethod
    def format_interval(cls, v):
        """Convert psycopg2 timedelta → seconds string for the frontend."""
        if v is None:
            return None
        try:
            total = v.total_seconds()
            return f"{total:.3f}"
        except AttributeError:
            return str(v)

class DriverStrategy(BaseModel):
    driver_code:       Optional[str]   # 'HAM', 'VER'
    driver_name:       str
    constructor_name:  str
    finish_position:   Optional[int]   # None = DNF
    finish_status:     Optional[str]   # 'Finished', 'Engine', etc.
    laps_completed:    Optional[int]
    total_stops:       int
    stints:            list[Stint]

class StrategyResponse(BaseModel):
    race_id:       int
    race_name:     str
    year:          int
    round:         int
    circuit:       str
    date:          date
    total_laps:    int               # max laps completed by any driver (race distance)
    strategies:    list[DriverStrategy]
    total_drivers: int


# ── QUALIFYING VS RACE ───────────────────────────────────────────────────────

class QualifyingRaceEntry(BaseModel):
    round:      int
    race_name:  str
    grid:       Optional[int]
    position:   Optional[int]       # None = DNF
    delta:      Optional[int]       # grid - position (positive = gained)

class DriverQualifyingProfile(BaseModel):
    driver_code:       Optional[str]
    driver_name:       str
    constructor_name:  str
    races:             list[QualifyingRaceEntry]
    avg_grid:          Optional[float]
    avg_finish:        Optional[float]
    avg_delta:         Optional[float]   # positive = overperformer
    total_races:       int

class QualifyingVsRaceResponse(BaseModel):
    year:    int
    drivers: list[DriverQualifyingProfile]
    total:   int


# ── CONSTRUCTOR BATTLE ───────────────────────────────────────────────────────

class ConstructorInSeason(BaseModel):
    constructor_ref:  str
    name:             str

class ConstructorsInSeasonResponse(BaseModel):
    year:          int
    constructors:  list[ConstructorInSeason]
    total:         int

class DriverRaceContribution(BaseModel):
    driver_code:  Optional[str]
    driver_name:  str
    position:     Optional[int]
    points:       float

    @field_validator("points", mode="before")
    @classmethod
    def coerce_decimal(cls, v):
        if isinstance(v, Decimal):
            return float(v)
        return v

class ConstructorRaceComparison(BaseModel):
    round:          int
    race_name:      str
    t1_points:      float        # combined points this race
    t2_points:      float
    t1_cumulative:  float        # cumulative points after this round
    t2_cumulative:  float
    t1_drivers:     list[DriverRaceContribution]
    t2_drivers:     list[DriverRaceContribution]

class ConstructorMeta(BaseModel):
    constructor_ref:  str
    name:             str

class ConstructorBattleSummary(BaseModel):
    races_completed:   int
    t1_points_total:   float
    t2_points_total:   float
    t1_wins:           int       # races where team scored more points
    t2_wins:           int
    t1_podiums:        int       # total podium finishes by team's drivers
    t2_podiums:        int
    points_gap:        float

class ConstructorBattleResponse(BaseModel):
    year:      int
    team1:     ConstructorMeta
    team2:     ConstructorMeta
    races:     list[ConstructorRaceComparison]
    summary:   ConstructorBattleSummary