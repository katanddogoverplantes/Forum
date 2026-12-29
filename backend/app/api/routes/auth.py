import sqlite3
import secrets

import jwt
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, EmailStr, Field
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.database import get_db
from app.core.security import (
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password,
)
from app.schemas.auth import (
    LoginRequest,
    RegisterRequest,
    TokenResponse,
    UserResponse,
)

router = APIRouter(prefix="/api/auth", tags=["Authentication"])
bearer = HTTPBearer(auto_error=False)


class AccountDeletionRequest(BaseModel):
    password: str = Field(min_length=1, max_length=128)
    confirmation: str = Field(min_length=1, max_length=32)


class AccountDeletionCancel(BaseModel):
    password: str = Field(min_length=1, max_length=128)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class ChangeEmailRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_email: EmailStr


def process_expired_account_deletions() -> None:
    """Anonymize accounts after their 30-day recovery period (SQLite-safe)."""
    try:
        with get_db() as db:
            dialect = getattr(getattr(db, "bind", None), "dialect", None)
            dialect_name = getattr(dialect, "name", "")
            if "postgres" in str(dialect_name).lower():
                return

            expired = db.execute(
                """
                SELECT id FROM users
                WHERE COALESCE(is_deleted, 0)=0
                  AND deletion_scheduled_for IS NOT NULL
                  AND datetime(deletion_scheduled_for) <= datetime('now')
                """
            ).fetchall()

            if not expired:
                return

            tables = {
                row["name"] for row in db.execute(
                    "SELECT name FROM sqlite_master WHERE type='table'"
                )
            }

            for row in expired:
                user_id = int(row["id"])

                if "friend_requests" in tables:
                    db.execute(
                        "DELETE FROM friend_requests WHERE sender_id=? OR receiver_id=?",
                        (user_id, user_id),
                    )
                if "user_blocks" in tables:
                    db.execute(
                        "DELETE FROM user_blocks WHERE user_id=? OR blocked_user_id=?",
                        (user_id, user_id),
                    )
                if "user_privacy" in tables:
                    db.execute("DELETE FROM user_privacy WHERE user_id=?", (user_id,))
                if "notifications" in tables:
                    db.execute("DELETE FROM notifications WHERE user_id=?", (user_id,))
                if "dm_conversations" in tables:
                    db.execute(
                        "DELETE FROM dm_conversations WHERE user_low_id=? OR user_high_id=?",
                        (user_id, user_id),
                    )
                if "forum_tag_reports" in tables:
                    db.execute(
                        "DELETE FROM forum_tag_reports WHERE reporter_id=?",
                        (user_id,),
                    )
                if "forum_tags" in tables:
                    db.execute(
                        "UPDATE forum_tags SET created_by=NULL WHERE created_by=?",
                        (user_id,),
                    )

                db.execute(
                    """
                    UPDATE users
                    SET username=?, email=?, password_hash=?,
                        display_name='????????? ????????????',
                        avatar_url='', bio='', status='offline',
                        is_admin=0, is_deleted=1,
                        deletion_requested_at=NULL,
                        deletion_scheduled_for=NULL
                    WHERE id=?
                    """,
                    (
                        f"deleted-user-{user_id}",
                        f"deleted-{user_id}@invalid.local",
                        hash_password(secrets.token_urlsafe(48)),
                        user_id,
                    ),
                )
    except Exception:
        return


def _verify_account_password(db, user_id: int, password: str):
    row = db.execute(
        "SELECT password_hash FROM users WHERE id=? AND COALESCE(is_deleted, 0)=0",
        (user_id,),
    ).fetchone()
    if row is None or not verify_password(password, row["password_hash"]):
        raise HTTPException(
            status_code=403,
            detail="Не удалось подтвердить личность. Проверьте пароль.",
        )


def current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
):
    if credentials is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Требуется авторизация",
            headers={"WWW-Authenticate": "Bearer"},
        )

    try:
        payload = decode_access_token(credentials.credentials)
        user_id = int(payload["sub"])
    except (jwt.InvalidTokenError, KeyError, TypeError, ValueError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Недействительный или просроченный токен",
            headers={"WWW-Authenticate": "Bearer"},
        )

    process_expired_account_deletions()
    with get_db() as connection:
        user = connection.execute(
            """
            SELECT id, username, email, created_at,
                   COALESCE(is_admin, 0) AS is_admin,
                   COALESCE(is_deleted, 0) AS is_deleted,
                   deletion_requested_at, deletion_scheduled_for
            FROM users WHERE id = ?
            """,
            (user_id,),
        ).fetchone()

    if user is None or user["is_deleted"]:
        raise HTTPException(status_code=401, detail="Учётная запись больше недоступна")

    return dict(user)


@router.post("/register", response_model=UserResponse, status_code=201)
def register(data: RegisterRequest):
    email_norm = data.email.strip().lower()
    username_norm = data.username.strip()
    with get_db() as connection:
        try:
            cursor = connection.execute(
                """
                INSERT INTO users (username, email, password_hash)
                VALUES (?, ?, ?)
                """,
                (username_norm, email_norm, hash_password(data.password)),
            )
        except Exception as exc:
            msg = str(exc).lower()
            if "unique" in msg or "duplicate" in msg or "already exists" in msg:
                raise HTTPException(
                    status_code=409,
                    detail="???????????? ? ????? email ??? ?????? ??? ??????????",
                ) from exc
            raise

        user = None
        last_id = getattr(cursor, "lastrowid", None)
        if last_id is not None:
            user = connection.execute(
                "SELECT id, username, email, created_at, COALESCE(is_admin, 0) AS is_admin FROM users WHERE id = ?",
                (last_id,),
            ).fetchone()

        if user is None:
            user = connection.execute(
                "SELECT id, username, email, created_at, COALESCE(is_admin, 0) AS is_admin FROM users WHERE email = ? OR username = ? ORDER BY id DESC LIMIT 1",
                (email_norm, username_norm),
            ).fetchone()

        if user is not None:
            if isinstance(user, dict):
                row_data = user
            else:
                mapping = getattr(user, "_mapping", None)
                row_data = dict(mapping) if mapping is not None else dict(user)
            return {
                "id": row_data.get("id", last_id or 0),
                "username": row_data.get("username", username_norm),
                "email": row_data.get("email", email_norm),
                "created_at": row_data.get("created_at"),
                "is_admin": bool(row_data.get("is_admin", False)),
            }

        return {
            "id": last_id or 0,
            "username": username_norm,
            "email": email_norm,
            "created_at": None,
            "is_admin": False,
        }

@router.post("/login", response_model=TokenResponse)
def login(data: LoginRequest):
    process_expired_account_deletions()
    with get_db() as connection:
        user = connection.execute(
            """
            SELECT id, email, password_hash
            FROM users
            WHERE email = ? AND COALESCE(is_deleted, 0)=0
            """,
            (str(data.email).lower(),),
        ).fetchone()

    if user is None or not verify_password(data.password, user["password_hash"]):
        raise HTTPException(
            status_code=401,
            detail="Неверный email или пароль",
        )

    return {
        "access_token": create_access_token(user["id"]),
        "token_type": "bearer",
    }


@router.get("/deletion-status")
def account_deletion_status(user: dict = Depends(current_user)):
    with get_db() as db:
        row = db.execute(
            "SELECT deletion_requested_at, deletion_scheduled_for FROM users WHERE id=?",
            (user["id"],),
        ).fetchone()
    pending = bool(row and row["deletion_scheduled_for"])
    return {
        "pending": pending,
        "requested_at": row["deletion_requested_at"] if row else None,
        "scheduled_for": row["deletion_scheduled_for"] if row else None,
        "recovery_days": 30 if pending else 0,
    }


@router.post("/deletion-request")
def request_account_deletion(
    data: AccountDeletionRequest,
    user: dict = Depends(current_user),
):
    if data.confirmation.strip().upper() != "УДАЛИТЬ":
        raise HTTPException(status_code=422, detail='Для подтверждения введите слово "УДАЛИТЬ".')

    with get_db() as db:
        _verify_account_password(db, user["id"], data.password)
        row = db.execute(
            "SELECT deletion_scheduled_for FROM users WHERE id=?",
            (user["id"],),
        ).fetchone()
        if row and row["deletion_scheduled_for"]:
            return {
                "status": "already_pending",
                "scheduled_for": row["deletion_scheduled_for"],
            }

        db.execute(
            """
            UPDATE users
            SET deletion_requested_at=CURRENT_TIMESTAMP,
                deletion_scheduled_for=datetime('now', '+30 days')
            WHERE id=?
            """,
            (user["id"],),
        )
        scheduled = db.execute(
            "SELECT deletion_scheduled_for FROM users WHERE id=?",
            (user["id"],),
        ).fetchone()["deletion_scheduled_for"]

        if db.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='notifications'"
        ).fetchone():
            db.execute(
                "INSERT INTO notifications(user_id, title, body) VALUES (?, ?, ?)",
                (
                    user["id"],
                    "Запрос на удаление профиля",
                    "Удаление запланировано на " + scheduled +
                    ". В течение 30 дней вы можете отменить запрос в настройках профиля после подтверждения пароля.",
                ),
            )

    return {"status": "scheduled", "scheduled_for": scheduled, "recovery_days": 30}


@router.post("/deletion-cancel")
def cancel_account_deletion(
    data: AccountDeletionCancel,
    user: dict = Depends(current_user),
):
    with get_db() as db:
        _verify_account_password(db, user["id"], data.password)
        row = db.execute(
            "SELECT deletion_scheduled_for FROM users WHERE id=?",
            (user["id"],),
        ).fetchone()
        if not row or not row["deletion_scheduled_for"]:
            raise HTTPException(status_code=409, detail="???????????? ? ????? email ??? ?????? ??? ??????????")

        db.execute(
            """
            UPDATE users
            SET deletion_requested_at=NULL, deletion_scheduled_for=NULL
            WHERE id=?
            """,
            (user["id"],),
        )
        if db.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='notifications'"
        ).fetchone():
            db.execute(
                "INSERT INTO notifications(user_id, title, body) VALUES (?, ?, ?)",
                (
                    user["id"],
                    "Удаление профиля отменено",
                    "Запрос на удаление отменён после подтверждения личности. Профиль продолжает работать.",
                ),
            )

    return {"status": "cancelled"}


@router.post("/change-password")
def change_password(
    data: ChangePasswordRequest,
    user: dict = Depends(current_user),
):
    if data.current_password == data.new_password:
        raise HTTPException(status_code=422, detail="Новый пароль должен отличаться от текущего.")

    with get_db() as db:
        _verify_account_password(db, user["id"], data.current_password)
        db.execute(
            "UPDATE users SET password_hash=? WHERE id=? AND COALESCE(is_deleted, 0)=0",
            (hash_password(data.new_password), user["id"]),
        )

    return {"status": "updated"}


@router.post("/change-email")
def change_email(
    data: ChangeEmailRequest,
    user: dict = Depends(current_user),
):
    new_email = str(data.new_email).strip().lower()

    with get_db() as db:
        _verify_account_password(db, user["id"], data.current_password)
        existing = db.execute(
            "SELECT id FROM users WHERE lower(email)=? AND id<>? AND COALESCE(is_deleted, 0)=0 LIMIT 1",
            (new_email, user["id"]),
        ).fetchone()
        if existing:
            raise HTTPException(status_code=409, detail="???????????? ? ????? email ??? ?????? ??? ??????????")

        db.execute(
            "UPDATE users SET email=? WHERE id=? AND COALESCE(is_deleted, 0)=0",
            (new_email, user["id"]),
        )

    return {"status": "updated", "email": new_email}


@router.get("/me", response_model=UserResponse)
def me(user: dict = Depends(current_user)):
    return user
