from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from api.routers import health, seasons, standings, results, comparison, strategy, qualifying, constructor_battle

app = FastAPI(
    title="F1 Analytics API",
    description="Formula 1 analytics platform.",
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["GET"],
    allow_headers=["*"],
)

app.include_router(health.router)
app.include_router(seasons.router)
app.include_router(standings.router)
app.include_router(results.router)
app.include_router(comparison.router)
app.include_router(strategy.router)
app.include_router(qualifying.router)
app.include_router(constructor_battle.router)

@app.get("/", include_in_schema=False)
def root():
    return {"message": "F1 Analytics API", "docs": "/docs", "health": "/health"}