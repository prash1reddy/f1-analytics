# F1 Analytics Platform

## Setup
1. Clone the repo
2. Create venv: `python -m venv venv`
3. Activate: `venv\Scripts\activate`
4. Install: `pip install -r requirements.txt`
5. Copy `.env.example` to `.env` and fill in Supabase credentials

## Run API
uvicorn api.main:app --reload --port 8000

## ETL
python backend/etl/etl_historical.py   # one-time historical load
python backend/etl/etl_current.py --year 2025 --full  # current season