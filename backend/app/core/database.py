import os
import re
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterable

DATABASE_URL = os.getenv("DATABASE_URL", "").strip()
DATABASE_PATH = Path(__file__).resolve().parents[2] / "comind_soon.db"


def _adapt_sql(sql: str) -> str:
    if not DATABASE_URL:
        adapted = re.sub(
            r"\bINSERT\s+OR\s+IGNORE\s+INTO\b",
            "INSERT INTO",
            sql,
            flags=re.IGNORECASE,
        )
        if adapted != sql and "ON CONFLICT" not in adapted.upper():
            adapted = re.sub(
                r"(;\s*)$",
                r" ON CONFLICT DO NOTHING\1",
                adapted.rstrip(),
            ) if adapted.rstrip().endswith(";") else adapted + " ON CONFLICT DO NOTHING"
        sql = adapted
        return sql
    sql = re.sub(r"\bINTEGER PRIMARY KEY AUTOINCREMENT\b", "SERIAL PRIMARY KEY", sql, flags=re.I)
    sql = re.sub(r"\bPRAGMA\s+foreign_keys\s*=\s*ON\s*;?", "", sql, flags=re.I)
    parts: list[str] = []
    in_quote = False
    for ch in sql:
        if ch == "'":
            in_quote = not in_quote
            parts.append(ch)
        elif ch == "?" and not in_quote:
            parts.append("%s")
        else:
            parts.append(ch)
    return "".join(parts)


class _PgCursorWrapper:
    def __init__(self, cursor: Any):
        self._cursor = cursor

    def execute(self, sql: str, params: Iterable[Any] = ()) -> "_PgCursorWrapper":
        self._cursor.execute(_adapt_sql(sql), tuple(params))
        return self

    def fetchone(self) -> Any:
        return self._cursor.fetchone()

    def __iter__(self):
        return iter(self.fetchall())

    def fetchall(self) -> list[Any]:
        return self._cursor.fetchall()

    @property
    def lastrowid(self) -> Any:
        return getattr(self._cursor, "lastrowid", None)


class _PgConnectionWrapper:
    def __init__(self, conn: Any):
        self._conn = conn

    def execute(self, sql: str, params: Iterable[Any] = ()) -> _PgCursorWrapper:
        stripped = sql.strip()
        m = re.match(r"^PRAGMA\s+table_info\((['\"]?)([a-zA-Z0-9_]+)\1\)\s*;?$", stripped, re.IGNORECASE)
        if m:
            table_name = m.group(2)
            cur = self._conn.cursor()
            cur.execute(
                """
                SELECT column_name AS name
                FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = %s
                ORDER BY ordinal_position
                """,
                (table_name,),
            )
            return _PgCursorWrapper(cur)
        cur = self._conn.cursor()
        cur.execute(_adapt_sql(sql), tuple(params))
        return _PgCursorWrapper(cur)

    def commit(self) -> None:
        self._conn.commit()

    def rollback(self) -> None:
        self._conn.rollback()

    def executescript(self, script: str) -> None:
        normalized = script.replace("INTEGER PRIMARY KEY AUTOINCREMENT", "BIGSERIAL PRIMARY KEY")
        statements = [s.strip() for s in normalized.split(";") if s.strip()]
        with self._conn.cursor() as cur:
            for stmt in statements:
                cur.execute(stmt)
        self._conn.commit()

    def close(self) -> None:
        self._conn.close()


def get_connection() -> Any:
    if DATABASE_URL:
        import psycopg
        from psycopg.rows import dict_row

        conn = psycopg.connect(DATABASE_URL, row_factory=dict_row)
        return _PgConnectionWrapper(conn)

    connection = sqlite3.connect(DATABASE_PATH)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    return connection


@contextmanager
def get_db():
    connection = get_connection()
    try:
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


def _get_columns(connection: Any, table_name: str) -> set[str]:
    if DATABASE_URL:
        rows = connection.execute(
            """
            SELECT column_name
            FROM information_schema.columns
            WHERE table_name = ?
            """,
            (table_name,),
        ).fetchall()
        return {row["column_name"] for row in rows}
    return {row["name"] for row in connection.execute(f"PRAGMA table_info({table_name})")}


def init_db() -> None:
    with get_db() as connection:
        connection.execute("""
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        """)

        columns = _get_columns(connection, "users")
        migrations = {
            "deletion_requested_at": "TEXT",
            "deletion_scheduled_for": "TEXT",
            "is_deleted": "INTEGER NOT NULL DEFAULT 0",
        }
        for column, declaration in migrations.items():
            if column not in columns:
                connection.execute(
                    f"ALTER TABLE users ADD COLUMN {column} {declaration}"
                )


def init_chat_access() -> None:
    with get_db() as connection:
        columns = _get_columns(connection, "users")
        if "is_admin" not in columns:
            connection.execute(
                "ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0"
            )

