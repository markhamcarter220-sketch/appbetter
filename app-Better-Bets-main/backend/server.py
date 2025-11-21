# backend/server.py

from fastapi import FastAPI, APIRouter
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv
from pydantic import BaseModel, Field
from typing import Optional
from pathlib import Path
from datetime import datetime, timezone
import logging
import uuid
import os

# =========================
# ENV + CONFIG
# =========================

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

MONGO_URI = os.getenv("MONGO_URI", "")
MONGO_DB_NAME = os.getenv("MONGO_DB_NAME", "betterbets")
CORS_ORIGINS = os.getenv("CORS_ORIGINS", "*").split(",")

app = FastAPI(title="Better Bets Backend", version="0.1.0")
router = APIRouter(prefix="/api")

# Mongo client (optional)
mongo_client: Optional[AsyncIOMotorClient] = None
mongo_db = None

# =========================
# MODELS
# =========================


class HealthResponse(BaseModel):
    status: str = "ok"
    service: str = "better-bets-backend"
    version: str = "0.1.0"
    timestamp: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc)
    )


class DbHealthResponse(HealthResponse):
    mongo_ok: bool = False
    mongo_error: Optional[str] = None


class EchoRequest(BaseModel):
    message: str


class EchoResponse(BaseModel):
    id: str
    message: str
    received_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc)
    )


# =========================
# STARTUP / SHUTDOWN
# =========================


@app.on_event("startup")
async def startup_db_client():
    """
    Connect to MongoDB if MONGO_URI is set.
    This runs automatically when the backend starts.
    """
    global mongo_client, mongo_db

    if not MONGO_URI:
        logger.warning("MONGO_URI is not set; skipping Mongo connection.")
        return

    try:
        mongo_client = AsyncIOMotorClient(MONGO_URI)
        mongo_db = mongo_client[MONGO_DB_NAME]
        logger.info("Connected to MongoDB at %s (db=%s)", MONGO_URI, MONGO_DB_NAME)
    except Exception as e:
        logger.error("Failed to connect to MongoDB: %s", e)
        mongo_client = None
        mongo_db = None


@app.on_event("shutdown")
async def shutdown_db_client():
    """
    Cleanly close the MongoDB client when the app shuts down.
    """
    global mongo_client

    if mongo_client:
        mongo_client.close()
        logger.info("MongoDB client closed.")


# =========================
# ROUTES
# =========================


@router.get("/health", response_model=HealthResponse)
async def health_check() -> HealthResponse:
    """
    Simple health check for uptime monitors and front-end pings.
    """
    return HealthResponse()


@router.get("/db-health", response_model=DbHealthResponse)
async def db_health() -> DbHealthResponse:
    """
    Check whether MongoDB is reachable. Safe to call even if MONGO_URI is missing.
    """
    if mongo_client is None:
        return DbHealthResponse(
            status="degraded",
            mongo_ok=False,
            mongo_error="mongo_client_not_initialized",
        )

    try:
        await mongo_client.admin.command("ping")
        return DbHealthResponse(mongo_ok=True)
    except Exception as e:
        return DbHealthResponse(
            status="degraded",
            mongo_ok=False,
            mongo_error=str(e),
        )


@router.post("/debug/echo", response_model=EchoResponse)
async def debug_echo(payload: EchoRequest) -> EchoResponse:
    """
    Generic echo endpoint so you can quickly test that
    frontend -> backend wiring works.
    """
    return EchoResponse(
        id=str(uuid.uuid4()),
        message=payload.message,
    )


# Mount router under /api
app.include_router(router)

# =========================
# CORS + LOGGING
# =========================

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in CORS_ORIGINS if o.strip()],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger(__name__)


# Optional local dev entrypoint
if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "server:app",
        host="0.0.0.0",
        port=int(os.getenv("PORT", "8000")),
        reload=True,
    )
