
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.api.ear import router as ear_router
from app.api.necklace import router as necklace_router
from app.api.ring import router as ring_router

app = FastAPI(
    title="Virtual Jewellery Try-On System",
    description="Backend APIs for jewellery product management and virtual try-on",
    version="1.0.0"
)

# Allow your React frontend to communicate with FastAPI
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173"
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Generated jewellery images folder
BACKEND_DIR = Path(__file__).resolve().parent.parent
GENERATED_DIR = BACKEND_DIR / "generated"
GENERATED_DIR.mkdir(parents=True, exist_ok=True)

# Serve processed necklace PNG images
app.mount(
    "/generated",
    StaticFiles(directory=GENERATED_DIR),
    name="generated"
)

# Register jewellery processing APIs
app.include_router(ear_router)
app.include_router(necklace_router)
app.include_router(ring_router)


@app.get("/")
def home():
    return {
        "message": "Virtual Jewellery Try-On Backend is Running!"
    }


@app.get("/test-db")
def test_database():
    from sqlalchemy import text
    from app.database.database import engine

    with engine.connect() as connection:
        db_name = connection.execute(
            text("SELECT current_database()")
        ).scalar()

    return {
        "status": "success",
        "database": db_name,
        "message": "PostgreSQL Connected Successfully"
    }
