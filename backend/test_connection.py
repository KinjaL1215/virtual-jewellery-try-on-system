from sqlalchemy import text
from app.database.database import engine

try:
    with engine.connect() as connection:
        result = connection.execute(text("SELECT current_database()"))
        print("Connected Database:", result.scalar())

    print("PostgreSQL Connected Successfully!")

except Exception as e:
    print("Database Connection Failed:", e)
