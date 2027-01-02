import os
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import settings
from app.core.database import init_db, init_chat_access

from app.api.routes.auth import router as auth_router
from app.api.routes.admin import router as admin_router
from app.api.routes.forum import router as forum_router, init_forum
from app.api.routes.dm import router as dm_router, init_dm
from app.api.routes.extended import router as extended_router, init_extended


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    init_chat_access()
    init_extended()
    init_dm()
    init_forum()
    yield


app = FastAPI(
    title=settings.APP_NAME,
    description="Social platform API",
    version=settings.APP_VERSION,
    debug=settings.DEBUG,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "null",
        "https://viamucus.pages.dev",
        "https://forum-nr7.pages.dev",
        "https://my-frontend.katanddog18.workers.dev",
        "https://frontend.katanddog18.workers.dev",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
        "capacitor://localhost",
        "http://localhost",
    ],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Core API
app.include_router(auth_router)
app.include_router(admin_router)

# Social and platform features
app.include_router(extended_router)
app.include_router(dm_router)
app.include_router(forum_router)


@app.get("/")
def root():
    return {
        "message": settings.APP_NAME,
        "status": "running",
        "version": settings.APP_VERSION,
    }


@app.get("/api/health")
def health_check():
    return {"status": "ok", "service": "backend"}


@app.get("/api/database/health")
def database_health():
    from app.core.database import get_db

    with get_db() as connection:
        connection.execute("SELECT 1").fetchone()

    return {
        "status": "ok",
        "database": "postgres" if os.getenv("DATABASE_URL") else "sqlite",
    }

from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request, exc):
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})
