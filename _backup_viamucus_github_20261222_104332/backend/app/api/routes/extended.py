import sqlite3
from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from app.core.database import get_db, DATABASE_PATH
from app.api.routes.auth import current_user

router = APIRouter(tags=["COMIND SOON Extended Features"])

def init_extended():
    with get_db() as db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS notifications (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          body TEXT NOT NULL DEFAULT '',
          is_read INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS reports (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          reporter_id INTEGER NOT NULL REFERENCES users(id),
          target_user_id INTEGER REFERENCES users(id),
          message_id INTEGER,
          reason TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'open',
          moderator_id INTEGER REFERENCES users(id),
          resolution TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS user_blocks (
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          blocked_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          reason TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY(user_id, blocked_user_id)
        );
        CREATE TABLE IF NOT EXISTS user_privacy (
          user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          profile_visibility TEXT NOT NULL DEFAULT 'everyone'
            CHECK(profile_visibility IN ('everyone', 'friends', 'nobody')),
          show_status INTEGER NOT NULL DEFAULT 1 CHECK(show_status IN (0, 1)),
          allow_friend_requests INTEGER NOT NULL DEFAULT 1
            CHECK(allow_friend_requests IN (0, 1)),
          friends_visibility TEXT NOT NULL DEFAULT 'everyone'
            CHECK(friends_visibility IN ('everyone', 'friends', 'nobody')),
          allow_direct_messages TEXT NOT NULL DEFAULT 'friends'
            CHECK(allow_direct_messages IN ('everyone', 'friends')),
          discoverable_in_search INTEGER NOT NULL DEFAULT 1
            CHECK(discoverable_in_search IN (0, 1)),
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_notifications_user
          ON notifications(user_id,is_read);
        CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status);
        """)
        privacy_columns = {
            r["name"] for r in db.execute("PRAGMA table_info(user_privacy)")
        }

        for name, declaration in [
            ("friends_visibility", "TEXT NOT NULL DEFAULT 'everyone' CHECK(friends_visibility IN ('everyone','friends','nobody'))"),
            ("allow_direct_messages", "TEXT NOT NULL DEFAULT 'friends' CHECK(allow_direct_messages IN ('everyone','friends'))"),
            ("discoverable_in_search", "INTEGER NOT NULL DEFAULT 1 CHECK(discoverable_in_search IN (0,1))"),
        ]:
            if name not in privacy_columns:
                db.execute(
                    f"ALTER TABLE user_privacy ADD COLUMN {name} {declaration}"
                )

        notification_columns = {
            row["name"] for row in db.execute("PRAGMA table_info(notifications)")
        }

        if "topic_id" not in notification_columns:
            db.execute("ALTER TABLE notifications ADD COLUMN topic_id INTEGER")

        if "post_id" not in notification_columns:
            db.execute("ALTER TABLE notifications ADD COLUMN post_id INTEGER")
        db.execute("""
            CREATE TABLE IF NOT EXISTS friend_requests (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                receiver_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                status TEXT NOT NULL DEFAULT 'pending'
                    CHECK(status IN ('pending', 'accepted', 'rejected')),
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                CHECK(sender_id <> receiver_id),
                UNIQUE(sender_id, receiver_id)
            )
        """)
        db.execute("""
            CREATE INDEX IF NOT EXISTS idx_friend_requests_receiver
            ON friend_requests(receiver_id, status)
        """)
        columns = {r["name"] for r in db.execute("PRAGMA table_info(users)")}
        for name, declaration in [
            ("display_name", "TEXT NOT NULL DEFAULT ''"),
            ("avatar_url", "TEXT NOT NULL DEFAULT ''"),
            ("bio", "TEXT NOT NULL DEFAULT ''"),
            ("status", "TEXT NOT NULL DEFAULT 'online'"),
            ("is_admin", "INTEGER NOT NULL DEFAULT 0"),
        ]:
            if name not in columns:
                db.execute(f"ALTER TABLE users ADD COLUMN {name} {declaration}")


class ProfileUpdate(BaseModel):
    display_name: str = Field(default="", max_length=60)
    bio: str = Field(default="", max_length=500)
    avatar_url: str = Field(default="", max_length=500000)
    status: str = Field(default="online", pattern="^(online|away|busy|offline)$")




class PrivacySettingsUpdate(BaseModel):
    profile_visibility: str | None = Field(default=None, pattern="^(everyone|friends|nobody)$")
    show_status: bool | None = None
    allow_friend_requests: bool | None = None
    friends_visibility: str | None = Field(default=None, pattern="^(everyone|friends|nobody)$")
    allow_direct_messages: str | None = Field(default=None, pattern="^(everyone|friends)$")
    discoverable_in_search: bool | None = None


class PrivacyBlockCreate(BaseModel):
    username: str = Field(min_length=3, max_length=32, pattern=r"^[a-zA-Z0-9_]+$")
    reason: str = Field(default="", max_length=500)


class MessageUpdate(BaseModel):
    content: str = Field(min_length=1, max_length=4000)

class ReportCreate(BaseModel):
    target_user_id: int | None = None
    message_id: int | None = None
    reason: str = Field(min_length=5, max_length=1000)

class ReportResolve(BaseModel):
    status: str = Field(pattern="^(resolved|rejected)$")
    resolution: str = Field(min_length=2, max_length=1000)

class BlockCreate(BaseModel):
    reason: str = Field(default="", max_length=500)





def _ensure_privacy_row(db, user_id: int):
    db.execute(
        "INSERT OR IGNORE INTO user_privacy(user_id) VALUES(?)",
        (user_id,),
    )
    row = db.execute(
        "SELECT profile_visibility, show_status, allow_friend_requests, "
        "friends_visibility, allow_direct_messages, discoverable_in_search, updated_at "
        "FROM user_privacy WHERE user_id=?",
        (user_id,),
    ).fetchone()
    return {
        "profile_visibility": row["profile_visibility"],
        "show_status": bool(row["show_status"]),
        "allow_friend_requests": bool(row["allow_friend_requests"]),
        "friends_visibility": row["friends_visibility"],
        "allow_direct_messages": row["allow_direct_messages"],
        "discoverable_in_search": bool(row["discoverable_in_search"]),
        "updated_at": row["updated_at"],
    }


def _are_friends(db, first_id: int, second_id: int) -> bool:
    return db.execute("""
        SELECT 1 FROM friend_requests
        WHERE status='accepted'
          AND ((sender_id=? AND receiver_id=?)
            OR (sender_id=? AND receiver_id=?))
        LIMIT 1
    """, (first_id, second_id, second_id, first_id)).fetchone() is not None


def notify(db, uid, title, body=""):
    db.execute(
        "INSERT INTO notifications(user_id,title,body) VALUES(?,?,?)",
        (uid, title[:200], body[:1000])
    )


@router.get("/api/privacy/settings")
def get_privacy_settings(user=Depends(current_user)):
    with get_db() as db:
        return _ensure_privacy_row(db, user["id"])


@router.patch("/api/privacy/settings")
def update_privacy_settings(
    data: PrivacySettingsUpdate,
    user=Depends(current_user),
):
    updates = data.dict(exclude_unset=True)
    if not updates:
        with get_db() as db:
            return _ensure_privacy_row(db, user["id"])

    if any(value is None for value in updates.values()):
        raise HTTPException(422, "Настройки не могут иметь пустое значение")

    allowed = {
        "profile_visibility", "show_status", "allow_friend_requests",
        "friends_visibility", "allow_direct_messages", "discoverable_in_search",
    }
    if not set(updates).issubset(allowed):
        raise HTTPException(422, "Недопустимый параметр настройки")

    assignments = []
    values = []
    for key, value in updates.items():
        assignments.append(f"{key}=?")
        values.append(int(value) if key in {"show_status", "allow_friend_requests", "discoverable_in_search"} else value)

    assignments.append("updated_at=CURRENT_TIMESTAMP")
    values.append(user["id"])

    with get_db() as db:
        _ensure_privacy_row(db, user["id"])
        db.execute(
            f"UPDATE user_privacy SET {', '.join(assignments)} WHERE user_id=?",
            values,
        )
        return _ensure_privacy_row(db, user["id"])


@router.get("/api/privacy/blocked")
def get_privacy_blocked_users(user=Depends(current_user)):
    with get_db() as db:
        rows = db.execute("""
            SELECT u.id, u.username, u.display_name, u.avatar_url,
                   b.reason, b.created_at
            FROM user_blocks b
            JOIN users u ON u.id=b.blocked_user_id
            WHERE b.user_id=?
            ORDER BY b.created_at DESC, u.username COLLATE NOCASE
        """, (user["id"],)).fetchall()
        return [dict(row) for row in rows]


@router.post("/api/privacy/blocked", status_code=201)
def add_privacy_block(data: PrivacyBlockCreate, user=Depends(current_user)):
    with get_db() as db:
        target = db.execute(
            "SELECT id FROM users WHERE username=? COLLATE NOCASE",
            (data.username.strip(),),
        ).fetchone()

        if target is None:
            raise HTTPException(404, "Пользователь не найден")

        target_id = target["id"]

        if target_id == user["id"]:
            raise HTTPException(422, "Нельзя заблокировать собственный аккаунт")

        db.execute(
            "INSERT OR IGNORE INTO user_blocks(user_id, blocked_user_id, reason) VALUES(?,?,?)",
            (user["id"], target_id, data.reason.strip()),
        )

        return {"status": "blocked", "user_id": target_id}


@router.delete("/api/privacy/blocked/{target_id}")
def remove_privacy_block(target_id: int, user=Depends(current_user)):
    with get_db() as db:
        cursor = db.execute(
            "DELETE FROM user_blocks WHERE user_id=? AND blocked_user_id=?",
            (user["id"], target_id),
        )

        if not cursor.rowcount:
            raise HTTPException(404, "Пользователь не найден в списке блокировки")

        return {"status": "unblocked", "user_id": target_id}


@router.get("/api/profile/me")
def get_profile(user=Depends(current_user)):
    with get_db() as db:
        return dict(db.execute(
            "SELECT id,username,email,display_name,avatar_url,bio,status,created_at FROM users WHERE id=?",
            (user["id"],)
        ).fetchone())

@router.get("/api/profile/{username}")
def get_public_profile(username: str, user=Depends(current_user)):
    with get_db() as db:
        row = db.execute("""
            SELECT id, username, display_name, avatar_url,
                   bio, status, created_at
            FROM users
            WHERE username = ? COLLATE NOCASE
        """, (username,)).fetchone()

        if row is None:
            raise HTTPException(404, "Пользователь не найден")

        privacy = _ensure_privacy_row(db, row["id"])
        is_owner = row["id"] == user["id"]
        if not is_owner:
            if privacy["profile_visibility"] == "nobody":
                raise HTTPException(404, "Пользователь не найден")
            if privacy["profile_visibility"] == "friends" and not _are_friends(
                db, user["id"], row["id"]
            ):
                raise HTTPException(404, "Пользователь не найден")

            blocked = db.execute("""
                SELECT 1 FROM user_blocks
                WHERE (user_id=? AND blocked_user_id=?)
                   OR (user_id=? AND blocked_user_id=?)
                LIMIT 1
            """, (user["id"], row["id"], row["id"], user["id"])).fetchone()

            if blocked:
                raise HTTPException(404, "Пользователь не найден")

        result = dict(row)
        if not privacy["show_status"] and not is_owner:
            result["status"] = None
        return result


@router.get("/api/profile/{username}/friends")
def get_public_profile_friends(username: str, user=Depends(current_user)):
    with get_db() as db:
        target = db.execute(
            "SELECT id FROM users WHERE username=? COLLATE NOCASE",
            (username,),
        ).fetchone()

        if target is None:
            raise HTTPException(404, "Пользователь не найден")

        target_id = target["id"]
        privacy = _ensure_privacy_row(db, target_id)
        is_owner = target_id == user["id"]
        is_friend = _are_friends(db, user["id"], target_id)

        can_view = (
            is_owner
            or privacy["friends_visibility"] == "everyone"
            or (privacy["friends_visibility"] == "friends" and is_friend)
        )

        if not can_view:
            return {"items": [], "visible": False}

        rows = db.execute("""
            SELECT u.id, u.username, u.display_name, u.avatar_url,
                   CASE WHEN COALESCE(up.show_status, 1)=1 THEN u.status ELSE NULL END AS status
            FROM friend_requests fr
            JOIN users u ON u.id=CASE
                WHEN fr.sender_id=? THEN fr.receiver_id ELSE fr.sender_id END
            LEFT JOIN user_privacy up ON up.user_id=u.id
            WHERE (fr.sender_id=? OR fr.receiver_id=?)
              AND fr.status='accepted'
            ORDER BY u.username COLLATE NOCASE
        """, (target_id, target_id, target_id)).fetchall()

        return {"items": [dict(row) for row in rows], "visible": True}


@router.patch("/api/profile/me")
def update_profile(data: ProfileUpdate, user=Depends(current_user)):
    avatar = data.avatar_url.strip()
    if avatar and not (avatar.startswith("https://") or avatar.startswith("data:image/png;base64,") or avatar.startswith("data:image/jpeg;base64,") or avatar.startswith("data:image/webp;base64,")):
        raise HTTPException(422, "Аватар должен быть HTTPS URL или PNG/JPEG/WebP data URL")
    if avatar.startswith("data:image/") and len(avatar) > 400000:
        raise HTTPException(413, "Аватар слишком большой")
    with get_db() as db:
        db.execute(
            "UPDATE users SET display_name=?,bio=?,avatar_url=?,status=? WHERE id=?",
            (data.display_name.strip(),data.bio.strip(),avatar,data.status,user["id"])
        )
        return dict(db.execute(
            "SELECT id,username,email,display_name,avatar_url,bio,status,created_at FROM users WHERE id=?",
            (user["id"],)
        ).fetchone())








@router.get("/api/notifications")
def notifications(user=Depends(current_user), limit: int=Query(50,ge=1,le=100)):
    with get_db() as db:
        rows = [dict(r) for r in db.execute(
            "SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT ?",
            (user["id"], limit),
        )]

        status_row = db.execute(
            "SELECT status FROM users WHERE id=?",
            (user["id"],),
        ).fetchone()

        do_not_disturb = (
            status_row is not None
            and status_row["status"] == "busy"
        )

        unread = 0 if do_not_disturb else sum(
            not r["is_read"] for r in rows
        )

        return {"items": rows, "unread": unread}

@router.post("/api/notifications/{nid}/read")
def read_notification(nid: int, user=Depends(current_user)):
    with get_db() as db:
        cur=db.execute("UPDATE notifications SET is_read=1 WHERE id=? AND user_id=?",(nid,user["id"]))
        if not cur.rowcount: raise HTTPException(404,"Уведомление не найдено")
        return {"status":"read"}

@router.post("/api/notifications/read-all")
def read_all(user=Depends(current_user)):
    with get_db() as db:
        db.execute("UPDATE notifications SET is_read=1 WHERE user_id=?",(user["id"],))
        return {"status":"all_read"}

@router.get("/api/search")
def search(q: str = Query(min_length=2, max_length=100), user=Depends(current_user)):
    with get_db() as db:
        pattern = "%" + q.strip() + "%"
        rows = db.execute("""
            SELECT u.id, u.username, u.display_name, u.avatar_url
            FROM users u
            LEFT JOIN user_privacy up ON up.user_id=u.id
            WHERE (
                u.id=?
                OR (
                    COALESCE(up.discoverable_in_search, 1)=1
                    AND (
                        COALESCE(up.profile_visibility, 'everyone')='everyone'
                        OR (up.profile_visibility='friends' AND EXISTS (
                            SELECT 1 FROM friend_requests fr
                            WHERE fr.status='accepted'
                              AND ((fr.sender_id=? AND fr.receiver_id=u.id)
                                OR (fr.receiver_id=? AND fr.sender_id=u.id))
                        ))
                    )
                )
            )
              AND (u.username LIKE ? OR u.display_name LIKE ?)
            ORDER BY u.username
            LIMIT 20
        """, (user["id"], user["id"], user["id"], pattern, pattern)).fetchall()
        return {"users": [dict(row) for row in rows], "communities": [], "messages": []}


@router.post("/api/reports",status_code=201)
def create_report(data: ReportCreate, user=Depends(current_user)):
    if data.target_user_id is None and data.message_id is None:
        raise HTTPException(422,"Укажите пользователя или сообщение")
    with get_db() as db:
        if data.target_user_id == user["id"]:
            raise HTTPException(422,"Нельзя пожаловаться на себя")
        if data.target_user_id is not None and not db.execute("SELECT 1 FROM users WHERE id=?",(data.target_user_id,)).fetchone():
            raise HTTPException(404,"Пользователь не найден")
        if data.message_id is not None and not db.execute("SELECT 1 FROM messages WHERE id=?",(data.message_id,)).fetchone():
            raise HTTPException(404,"Сообщение не найдено")
        cur=db.execute("INSERT INTO reports(reporter_id,target_user_id,message_id,reason) VALUES(?,?,?,?)",(user["id"],data.target_user_id,data.message_id,data.reason.strip()))
        return {"id":cur.lastrowid,"status":"open"}

@router.get("/api/moderation/reports")
def list_reports(user=Depends(current_user)):
    with get_db() as db:
        if not user.get("is_admin"):
            raise HTTPException(403,"Требуется администратор платформы")
        return [dict(r) for r in db.execute("SELECT * FROM reports ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END,id DESC LIMIT 200")]

@router.post("/api/moderation/reports/{rid}/resolve")
def resolve_report(rid: int, data: ReportResolve, user=Depends(current_user)):
    with get_db() as db:
        if not user.get("is_admin"):
            raise HTTPException(403,"Требуется администратор платформы")
        cur=db.execute("UPDATE reports SET status=?,resolution=?,moderator_id=? WHERE id=? AND status='open'",(data.status,data.resolution,user["id"],rid))
        if not cur.rowcount: raise HTTPException(404,"Открытая жалоба не найдена")
        report=db.execute("SELECT * FROM reports WHERE id=?",(rid,)).fetchone()
        notify(db, report["reporter_id"], "Жалоба рассмотрена", data.resolution)
        log_action(db,user["id"],None,report["target_user_id"],"report_"+data.status,data.resolution)
        return {"status":data.status}

@router.post("/api/moderation/users/{target}/block")
def block_user(target: int, data: BlockCreate, user=Depends(current_user)):
    with get_db() as db:
        if target == user["id"]:
            raise HTTPException(422, "?????? ????????????? ????")
        if not db.execute("SELECT 1 FROM users WHERE id=?", (target,)).fetchone():
            raise HTTPException(404, "???????????? ?? ??????")
        if not user.get("is_admin"):
            raise HTTPException(403, "????????? ????? ??????????????")
        db.execute(
            "INSERT OR IGNORE INTO user_blocks(user_id,blocked_user_id,reason) VALUES(?,?,?)",
            (user["id"], target, data.reason)
        )
        notify(db, target, "??????????? ???????", data.reason)
        return {"status": "blocked", "user_id": target}





@router.get("/api/health/features")
def feature_health():
    return {
        "status": "ok",
        "features": [
            "profiles", "friends", "direct_messages",
            "notifications", "search", "reports"
        ]
    }






















# ---------------------- Friends API ----------------------

class FriendRequestCreate(BaseModel):
    username: str = Field(min_length=3, max_length=32, pattern=r"^[a-zA-Z0-9_]+$")


class FriendRequestAction(BaseModel):
    action: str = Field(pattern=r"^(accept|reject)$")


@router.get("/api/friends")
def get_friends(user=Depends(current_user)):
    with get_db() as db:
        uid = user["id"]

        friends = [dict(row) for row in db.execute("""
            SELECT u.id, u.username, u.display_name, u.avatar_url,
                   CASE WHEN COALESCE(up.show_status, 1)=1 THEN u.status ELSE NULL END AS status
            FROM friend_requests fr
            JOIN users u ON u.id = CASE
                WHEN fr.sender_id = ? THEN fr.receiver_id
                ELSE fr.sender_id
            END
            LEFT JOIN user_privacy up ON up.user_id=u.id
            WHERE (fr.sender_id = ? OR fr.receiver_id = ?)
              AND fr.status = 'accepted'
            ORDER BY u.username COLLATE NOCASE
        """, (uid, uid, uid))]

        incoming = [dict(row) for row in db.execute("""
            SELECT fr.id AS request_id, u.id, u.username,
                   u.display_name, u.avatar_url,
                   CASE WHEN COALESCE(up.show_status, 1)=1 THEN u.status ELSE NULL END AS status
            FROM friend_requests fr
            JOIN users u ON u.id = fr.sender_id
            LEFT JOIN user_privacy up ON up.user_id=u.id
            WHERE fr.receiver_id = ? AND fr.status = 'pending'
            ORDER BY fr.id DESC
        """, (uid,))]

        outgoing = [dict(row) for row in db.execute("""
            SELECT fr.id AS request_id, u.id, u.username,
                   u.display_name, u.avatar_url,
                   CASE WHEN COALESCE(up.show_status, 1)=1 THEN u.status ELSE NULL END AS status
            FROM friend_requests fr
            JOIN users u ON u.id = fr.receiver_id
            LEFT JOIN user_privacy up ON up.user_id=u.id
            WHERE fr.sender_id = ? AND fr.status = 'pending'
            ORDER BY fr.id DESC
        """, (uid,))]

        return {"friends": friends, "incoming": incoming, "outgoing": outgoing}


@router.post("/api/friends/requests", status_code=201)
def create_friend_request(data: FriendRequestCreate, user=Depends(current_user)):
    with get_db() as db:
        target = db.execute(
            "SELECT id, username FROM users WHERE username = ? COLLATE NOCASE",
            (data.username.strip(),),
        ).fetchone()

        if target is None:
            raise HTTPException(404, "Пользователь не найден")
        if target["id"] == user["id"]:
            raise HTTPException(400, "Нельзя добавить самого себя")

        sender_id = user["id"]
        receiver_id = target["id"]

        if db.execute("""
            SELECT 1 FROM user_blocks
            WHERE (user_id=? AND blocked_user_id=?)
               OR (user_id=? AND blocked_user_id=?)
            LIMIT 1
        """, (sender_id, receiver_id, receiver_id, sender_id)).fetchone():
            raise HTTPException(403, "Нельзя отправить запрос этому пользователю")

        accepted = db.execute("""
            SELECT id FROM friend_requests
            WHERE status = 'accepted'
              AND ((sender_id = ? AND receiver_id = ?)
                OR (sender_id = ? AND receiver_id = ?))
            LIMIT 1
        """, (sender_id, receiver_id, receiver_id, sender_id)).fetchone()

        if accepted:
            return {"status": "already_friends", "username": target["username"]}

        reverse = db.execute("""
            SELECT id, status FROM friend_requests
            WHERE sender_id = ? AND receiver_id = ?
        """, (receiver_id, sender_id)).fetchone()

        if reverse and reverse["status"] == "pending":
            db.execute("""
                UPDATE friend_requests
                SET status = 'accepted', updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            """, (reverse["id"],))
            return {"status": "accepted", "username": target["username"]}

        existing = db.execute("""
            SELECT id, status FROM friend_requests
            WHERE sender_id = ? AND receiver_id = ?
        """, (sender_id, receiver_id)).fetchone()

        if existing and existing["status"] == "pending":
            return {"status": "already_pending", "username": target["username"]}

        recipient_privacy = db.execute(
            "SELECT allow_friend_requests FROM user_privacy WHERE user_id=?",
            (receiver_id,),
        ).fetchone()
        if recipient_privacy is not None and not recipient_privacy["allow_friend_requests"]:
            raise HTTPException(403, "Пользователь отключил запросы в друзья")

        if existing:
            db.execute("""
                UPDATE friend_requests
                SET status = 'pending', updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            """, (existing["id"],))
        else:
            db.execute("""
                INSERT INTO friend_requests(sender_id, receiver_id, status)
                VALUES (?, ?, 'pending')
            """, (sender_id, receiver_id))

        return {"status": "pending", "username": target["username"]}


@router.patch("/api/friends/requests/{request_id}")
def respond_friend_request(
    request_id: int,
    data: FriendRequestAction,
    user=Depends(current_user),
):
    with get_db() as db:
        request = db.execute("""
            SELECT id, sender_id, receiver_id, status
            FROM friend_requests WHERE id = ?
        """, (request_id,)).fetchone()

        if request is None:
            raise HTTPException(404, "Запрос дружбы не найден")
        if request["receiver_id"] != user["id"]:
            raise HTTPException(403, "Можно отвечать только на входящие запросы")
        if request["status"] != "pending":
            raise HTTPException(409, "Запрос уже обработан")

        status = "accepted" if data.action == "accept" else "rejected"
        db.execute("""
            UPDATE friend_requests
            SET status = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        """, (status, request_id))

        return {"status": status, "request_id": request_id}


@router.delete("/api/friends/{friend_id}")
def remove_friend(friend_id: int, user=Depends(current_user)):
    with get_db() as db:
        cur = db.execute("""
            DELETE FROM friend_requests
            WHERE status = 'accepted'
              AND ((sender_id = ? AND receiver_id = ?)
                OR (sender_id = ? AND receiver_id = ?))
        """, (user["id"], friend_id, friend_id, user["id"]))

        if not cur.rowcount:
            raise HTTPException(404, "Друг не найден")

        return {"status": "removed", "friend_id": friend_id}


@router.delete("/api/friends/requests/{request_id}")
def cancel_friend_request(request_id: int, user=Depends(current_user)):
    with get_db() as db:
        row = db.execute("""
            SELECT id FROM friend_requests
            WHERE id=? AND sender_id=? AND status='pending'
        """, (request_id, user["id"])).fetchone()

        if row is None:
            raise HTTPException(404, "Исходящий запрос не найден или уже обработан")

        db.execute("DELETE FROM friend_requests WHERE id=?", (request_id,))
        return {"status": "cancelled", "request_id": request_id}


# ---------------------- COMMUNITY INVITATIONS ----------------------










