"""
dependencies.py
===============
Shared FastAPI dependencies.

The DB connection is the most important architectural decision in your API.
Two wrong approaches most beginners take:

  WRONG 1: Create a new connection per request
    → 20 concurrent users = 20 connections = exceeds Supabase free tier limit

  WRONG 2: One global connection for the whole app
    → Connection drops, entire app stops responding

  CORRECT: Connection pool via psycopg2
    → Reuses connections, handles drops, respects Supabase's 2-connection limit

The `get_db` function is a FastAPI dependency — injected into route handlers
via `Depends(get_db)`. FastAPI calls it before the handler and handles cleanup.
"""

import os
import psycopg2
import psycopg2.pool
from dotenv import load_dotenv
from fastapi import HTTPException

load_dotenv()

# Connection pool — min 1, max 2 connections
# Supabase free tier allows 2 concurrent DB connections.
# Do NOT raise maxconn above 2 on the free tier.
_pool: psycopg2.pool.SimpleConnectionPool | None = None


def get_pool() -> psycopg2.pool.SimpleConnectionPool:
    """
    Lazy-initialise the connection pool on first call.
    This avoids connecting at import time (important for testing).
    """
    global _pool
    if _pool is None or _pool.closed:
        _pool = psycopg2.pool.SimpleConnectionPool(
            minconn=1,
            maxconn=2,   # Supabase free tier hard limit
            host=os.getenv("SUPABASE_HOST"),
            port=int(os.getenv("SUPABASE_PORT", 5432)),
            user=os.getenv("SUPABASE_USER"),
            password=os.getenv("SUPABASE_PASSWORD"),
            dbname=os.getenv("SUPABASE_DB", "postgres"),
            # Keep connections alive — prevents Supabase idle timeout drops
            keepalives=1,
            keepalives_idle=30,
            keepalives_interval=10,
            keepalives_count=5,
        )
    return _pool


def get_db():
    """
    FastAPI dependency: yields a DB connection from the pool.

    Usage in a route:
        @router.get("/example")
        def example(db = Depends(get_db)):
            with db.cursor() as cur:
                cur.execute("SELECT 1")

    The `finally` block guarantees the connection is returned to the pool
    even if the route handler raises an exception.
    """
    pool = get_pool()
    conn = None
    try:
        conn = pool.getconn()
        yield conn
    except psycopg2.pool.PoolError:
        # All connections are in use — return 503 instead of crashing
        raise HTTPException(
            status_code=503,
            detail="Database connection pool exhausted. Try again shortly."
        )
    finally:
        if conn:
            pool.putconn(conn)