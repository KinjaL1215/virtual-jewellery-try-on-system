from fastapi import FastAPI

app = FastAPI(
    title="Virtual Jewellery Try-On System",
    description="Backend APIs for jewellery product management",
    version="1.0.0"
)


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

