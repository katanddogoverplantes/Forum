import sqlite3

import uuid
import re
import mimetypes
from pathlib import Path

from urllib.parse import quote



from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File

from fastapi.responses import FileResponse, StreamingResponse

from pydantic import BaseModel, Field



from app.core.database import get_db

from app.api.routes.auth import current_user



router = APIRouter(prefix="/api/forum", tags=["Forum"])





DEFAULT_CATEGORIES = [

    ("games", "Игры", "Обсуждения, обзоры и игровые впечатления"),

    ("gaming-news", "Новости игровой индустрии", "Анонсы, события и обновления"),

    ("technology", "Технологии", "Оборудование и программное обеспечение"),

    ("development", "Разработка", "Создание игр и программирование"),

    ("guides", "Гайды и помощь", "Советы и инструкции"),

    ("community", "Сообщество", "Общение и свободные темы"),

]





def init_forum():

    with get_db() as db:

        db.executescript("""

            CREATE TABLE IF NOT EXISTS forum_categories (

                id INTEGER PRIMARY KEY AUTOINCREMENT,

                slug TEXT NOT NULL UNIQUE,

                name TEXT NOT NULL,

                description TEXT NOT NULL DEFAULT '',

                sort_order INTEGER NOT NULL DEFAULT 0,

                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP

            );



            CREATE TABLE IF NOT EXISTS forum_topics (

                id INTEGER PRIMARY KEY AUTOINCREMENT,

                category_id INTEGER NOT NULL,

                author_id INTEGER NOT NULL,

                title TEXT NOT NULL,

                content TEXT NOT NULL,

                views INTEGER NOT NULL DEFAULT 0,

                is_pinned INTEGER NOT NULL DEFAULT 0,

                is_locked INTEGER NOT NULL DEFAULT 0,

                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

                FOREIGN KEY(category_id)

                    REFERENCES forum_categories(id),

                FOREIGN KEY(author_id)

                    REFERENCES users(id)

            );



            CREATE TABLE IF NOT EXISTS forum_posts (

                id INTEGER PRIMARY KEY AUTOINCREMENT,

                topic_id INTEGER NOT NULL,

                author_id INTEGER NOT NULL,

                content TEXT NOT NULL,

                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

                edited_at TEXT,

                FOREIGN KEY(topic_id)

                    REFERENCES forum_topics(id) ON DELETE CASCADE,

                FOREIGN KEY(author_id)

                    REFERENCES users(id)

            );



            CREATE INDEX IF NOT EXISTS idx_forum_topics_category

            ON forum_topics(category_id, created_at);



            CREATE INDEX IF NOT EXISTS idx_forum_topics_author

            ON forum_topics(author_id);



            CREATE INDEX IF NOT EXISTS idx_forum_posts_topic

            ON forum_posts(topic_id, id);



            CREATE INDEX IF NOT EXISTS idx_forum_posts_author

            ON forum_posts(author_id);



            CREATE TABLE IF NOT EXISTS forum_post_votes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                post_id INTEGER NOT NULL,
                user_id INTEGER NOT NULL,
                vote INTEGER NOT NULL CHECK(vote IN (-1, 1)),
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(post_id, user_id),
                FOREIGN KEY(post_id) REFERENCES forum_posts(id) ON DELETE CASCADE,
                FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_forum_post_votes_post
            ON forum_post_votes(post_id);

            CREATE TABLE IF NOT EXISTS forum_attachments (

                id INTEGER PRIMARY KEY AUTOINCREMENT,

                topic_id INTEGER,

                post_id INTEGER,

                uploader_id INTEGER NOT NULL,

                original_name TEXT NOT NULL,

                stored_name TEXT NOT NULL UNIQUE,

                content_type TEXT NOT NULL,

                file_size INTEGER NOT NULL,

                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

                FOREIGN KEY(topic_id) REFERENCES forum_topics(id) ON DELETE CASCADE,

                FOREIGN KEY(post_id) REFERENCES forum_posts(id) ON DELETE CASCADE,

                FOREIGN KEY(uploader_id) REFERENCES users(id),

                CHECK (

                    (topic_id IS NOT NULL AND post_id IS NULL)

                    OR

                    (topic_id IS NULL AND post_id IS NOT NULL)

                )

            );



            CREATE INDEX IF NOT EXISTS idx_forum_attachments_topic

            ON forum_attachments(topic_id);



            CREATE INDEX IF NOT EXISTS idx_forum_attachments_post

            ON forum_attachments(post_id);

        """)



        post_columns = {
            row["name"]
            for row in db.execute("PRAGMA table_info(forum_posts)").fetchall()
        }

        if "parent_post_id" not in post_columns:
            db.execute(
                "ALTER TABLE forum_posts ADD COLUMN parent_post_id INTEGER"
            )

        topic_columns = {
            row["name"] for row in db.execute("PRAGMA table_info(forum_topics)").fetchall()
        }
        if "edited_at" not in topic_columns:
            db.execute("ALTER TABLE forum_topics ADD COLUMN edited_at TEXT")

        db.execute("""
            CREATE TABLE IF NOT EXISTS forum_topic_views (
                topic_id INTEGER NOT NULL REFERENCES forum_topics(id) ON DELETE CASCADE,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                view_date TEXT NOT NULL,
                viewed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY(topic_id, user_id, view_date)
            )
        """)

        db.execute("""
            CREATE INDEX IF NOT EXISTS idx_forum_posts_parent
            ON forum_posts(parent_post_id)
        """)

        for order, (slug, name, description) in enumerate(DEFAULT_CATEGORIES):

            db.execute("""

                INSERT OR IGNORE INTO forum_categories

                (slug, name, description, sort_order)

                VALUES (?, ?, ?, ?)

            """, (slug, name, description, order))





class TopicCreate(BaseModel):

    category_id: int

    title: str = Field(min_length=5, max_length=140)

    content: str = Field(min_length=10, max_length=20000)





class PostCreate(BaseModel):

    content: str = Field(min_length=1, max_length=10000)
    parent_post_id: int | None = Field(default=None, ge=1)





class TopicUpdate(BaseModel):

    title: str = Field(min_length=5, max_length=140)

    content: str = Field(min_length=10, max_length=20000)





class PostUpdate(BaseModel):

    content: str = Field(min_length=1, max_length=10000)





MAX_FILE_SIZE = 15 * 1024 * 1024

MAX_ATTACHMENTS = 5

UPLOAD_DIR = Path(__file__).resolve().parents[3] / "uploads" / "forum"
from app.storage_r2 import (
    delete_attachment_from_r2,
    get_attachment_object,
    is_r2_configured,
    upload_attachment_to_r2,
)



ALLOWED_EXTENSIONS = {
    ".jpg",
    ".jpeg",
    ".png",
    ".gif",
    ".webp",
    ".pdf",
    ".txt",
    ".doc",
    ".docx",
    ".xls",
    ".xlsx",
    ".ppt",
    ".pptx",
    ".zip",
    ".mp3",
    ".wav",
    ".ogg",
    ".mp4",
    ".webm",
    ".mov",
    ".odt",
    ".ods",
    ".odp",
}



def attachment_data(row):

    item = dict(row)

    item["download_url"] = f"/api/forum/attachments/{item['id']}/download"

    return item



def get_attachments(db, topic_id=None, post_id=None):

    if topic_id is not None:

        rows = db.execute(

            "SELECT * FROM forum_attachments WHERE topic_id=? ORDER BY id",

            (topic_id,)

        ).fetchall()

    else:

        rows = db.execute(

            "SELECT * FROM forum_attachments WHERE post_id=? ORDER BY id",

            (post_id,)

        ).fetchall()

    return [attachment_data(row) for row in rows]



# _viamucus_safe_get_attachments_wrapper
_viamucus_original_get_attachments = get_attachments

def get_attachments(db, *args, **kwargs):
    try:
        return _viamucus_original_get_attachments(db, *args, **kwargs)
    except Exception as exc:
        if "closed database" not in str(exc).lower():
            raise
        resource = get_db()
        fresh_db = next(resource)
        try:
            return _viamucus_original_get_attachments(fresh_db, *args, **kwargs)
        finally:
            resource.close()


def remove_attachment_files(db, column, entity_id):

    if column not in ("topic_id", "post_id"):

        raise ValueError("Invalid attachment owner column")

    rows = db.execute(

        f"SELECT stored_name FROM forum_attachments WHERE {column}=?",

        (entity_id,)

    ).fetchall()

    for row in rows:

        try:

            delete_attachment_from_r2(row["stored_name"]) if str(row["stored_name"] or "").startswith("r2:") else (UPLOAD_DIR / row["stored_name"]).unlink(missing_ok=True)

        except OSError:

            pass




def _vm_inserted_id(db, cursor, table_name: str):
    last_id = getattr(cursor, "lastrowid", None)
    if last_id is not None:
        return last_id
    try:
        row = db.execute(f"SELECT id FROM {table_name} ORDER BY id DESC LIMIT 1").fetchone()
        if row is not None:
            return row["id"] if isinstance(row, dict) or hasattr(row, "__getitem__") else row[0]
    except Exception:
        pass
    return None



def _vm_scalar_int(row, default: int = 0) -> int:
    if row is None:
        return default
    if isinstance(row, dict):
        for k in ("cnt", "count", "scalar"):
            if k in row and row[k] is not None:
                return int(row[k])
        vals = list(row.values())
        return int(vals[0]) if vals and vals[0] is not None else default
    try:
        val = row[0]
        return int(val) if val is not None else default
    except Exception:
        return default


def get_topic(db, topic_id):

    topic = db.execute("""

        SELECT

            t.*,

            u.username AS author,

            COALESCE(u.display_name, '') AS display_name,

            c.name AS category,

            c.slug AS category_slug,

            (SELECT COUNT(*) FROM forum_posts p

             WHERE p.topic_id=t.id) AS replies

        FROM forum_topics t

        JOIN users u ON u.id=t.author_id

        JOIN forum_categories c ON c.id=t.category_id

        WHERE t.id=?

    """, (topic_id,)).fetchone()



    if not topic:

        return None

    result = dict(topic)

    result["attachments"] = get_attachments(db, topic_id=topic_id)

    return result





@router.get("/categories")

def categories(user: dict = Depends(current_user)):

    with get_db() as db:

        rows = db.execute("""

            SELECT

                c.*,

                COUNT(t.id) AS topic_count

            FROM forum_categories c

            LEFT JOIN forum_topics t ON t.category_id=c.id

            GROUP BY c.id

            ORDER BY c.sort_order, c.id

        """).fetchall()



    return [dict(row) for row in rows]





@router.get("/topics")

def topics(

    category_id: int | None = None,

    q: str = Query(default="", max_length=150),

    limit: int = Query(default=30, ge=1, le=100),

    offset: int = Query(default=0, ge=0),

    user: dict = Depends(current_user),

):

    conditions = []

    params = []



    if category_id is not None:

        conditions.append("t.category_id=?")

        params.append(category_id)



    if q.strip():

        conditions.append("(t.title LIKE ? OR t.content LIKE ?)")

        term = "%" + q.strip() + "%"

        params.extend([term, term])



    where = "WHERE " + " AND ".join(conditions) if conditions else ""



    with get_db() as db:

        rows = db.execute(f"""

            SELECT

                t.id,

                t.category_id,

                t.author_id,

                t.title,

                t.content,

                t.views,

                t.is_pinned,

                t.is_locked,

                t.created_at,

                t.updated_at,

                t.edited_at,

                u.username AS author,

                c.name AS category,

                c.slug AS category_slug,

                (SELECT COUNT(*) FROM forum_posts p

                 WHERE p.topic_id=t.id) AS replies

            FROM forum_topics t

            JOIN users u ON u.id=t.author_id

            JOIN forum_categories c ON c.id=t.category_id

            {where}

            ORDER BY t.is_pinned DESC, t.created_at DESC, t.id DESC

            LIMIT ? OFFSET ?

        """, (*params, limit, offset)).fetchall()



        total = db.execute(f"""

            SELECT COUNT(*) AS total

            FROM forum_topics t

            {where}

        """, params).fetchone()["total"]



    return {

        "items": [dict(row) for row in rows],

        "total": total,

        "limit": limit,

        "offset": offset,

    }





@router.post("/topics", status_code=201)

def create_topic(

    data: TopicCreate,

    user: dict = Depends(current_user),

):

    with get_db() as db:

        category = db.execute(

            "SELECT id FROM forum_categories WHERE id=?",

            (data.category_id,)

        ).fetchone()



        if category is None:

            raise HTTPException(404, "Категория не найдена")



        cursor = db.execute("""

            INSERT INTO forum_topics

            (category_id, author_id, title, content)

            VALUES (?, ?, ?, ?)

        """, (

            data.category_id,

            user["id"],

            data.title.strip(),

            data.content.strip(),

        ))



        topic_id = _vm_inserted_id(db, cursor, 'forum_topics')
        topic = get_topic(db, topic_id) if topic_id is not None else None



    return topic





@router.get("/topics/{topic_id}")
def topic_detail(
    topic_id: int,
    user: dict = Depends(current_user),
):
    with get_db() as db:
        topic = get_topic(db, topic_id)
        if topic is None:
            raise HTTPException(404, "Тема не найдена")

        viewed = db.execute(
            """INSERT OR IGNORE INTO forum_topic_views(topic_id, user_id, view_date)
               VALUES (?, ?, date('now'))""",
            (topic_id, user["id"]),
        )
        if getattr(viewed, 'rowcount', 0):
            db.execute(
                "UPDATE forum_topics SET views=views+1 WHERE id=?",
                (topic_id,),
            )
        return get_topic(db, topic_id)


@router.patch("/topics/{topic_id}")

def update_topic(

    topic_id: int,

    data: TopicUpdate,

    user: dict = Depends(current_user),

):

    with get_db() as db:

        topic = db.execute(

            "SELECT author_id, title, content FROM forum_topics WHERE id=?",

            (topic_id,)

        ).fetchone()



        if topic is None:

            raise HTTPException(404, "Тема не найдена")



        if topic["author_id"] != user["id"] and not user.get("is_admin"):

            raise HTTPException(403, "Недостаточно прав")



        next_title = data.title.strip()
        next_content = data.content.strip()
        if next_title != topic["title"] or next_content != topic["content"]:
            db.execute("""
                UPDATE forum_topics
                SET title=?, content=?, updated_at=CURRENT_TIMESTAMP, edited_at=CURRENT_TIMESTAMP
                WHERE id=?
            """, (next_title, next_content, topic_id))



        result = get_topic(db, topic_id)



    return result





@router.delete("/topics/{topic_id}")

def delete_topic(

    topic_id: int,

    user: dict = Depends(current_user),

):

    with get_db() as db:

        topic = db.execute(

            "SELECT author_id FROM forum_topics WHERE id=?",

            (topic_id,)

        ).fetchone()



        if topic is None:

            raise HTTPException(404, "Тема не найдена")



        if topic["author_id"] != user["id"] and not user.get("is_admin"):

            raise HTTPException(403, "Недостаточно прав")



        remove_attachment_files(db, "topic_id", topic_id)

        post_rows = db.execute(

            "SELECT id FROM forum_posts WHERE topic_id=?",

            (topic_id,)

        ).fetchall()

        for post_row in post_rows:

            remove_attachment_files(db, "post_id", post_row["id"])

        db.execute("DELETE FROM forum_topics WHERE id=?", (topic_id,))



    return {"status": "deleted", "topic_id": topic_id}





@router.get("/topics/{topic_id}/posts")

def get_posts(

    topic_id: int,

    limit: int = Query(default=100, ge=1, le=200),

    offset: int = Query(default=0, ge=0),

    user: dict = Depends(current_user),

):

    with get_db() as db:

        topic = db.execute(

            "SELECT id FROM forum_topics WHERE id=?",

            (topic_id,)

        ).fetchone()



        if topic is None:

            raise HTTPException(404, "Тема не найдена")



        rows = db.execute("""

            SELECT

                p.id,

                p.topic_id,

                p.parent_post_id,

                p.author_id,

                p.content,

                p.created_at,

                p.edited_at,

                u.username AS author,

                COALESCE(u.display_name, '') AS display_name,

                (SELECT COUNT(*) FROM forum_post_votes v
                 WHERE v.post_id=p.id AND v.vote=1) AS likes,

                (SELECT COUNT(*) FROM forum_post_votes v
                 WHERE v.post_id=p.id AND v.vote=-1) AS dislikes,

                (SELECT v.vote FROM forum_post_votes v
                 WHERE v.post_id=p.id AND v.user_id=?) AS my_vote
            FROM forum_posts p

            JOIN users u ON u.id=p.author_id

            WHERE p.topic_id=?

            ORDER BY p.id ASC

            LIMIT ? OFFSET ?

        """, (user["id"], topic_id, limit, offset)).fetchall()



        total = db.execute(

            "SELECT COUNT(*) AS total FROM forum_posts WHERE topic_id=?",

            (topic_id,)

        ).fetchone()["total"]



    return {

        "items": [

            {**dict(row), "attachments": get_attachments(db, post_id=row["id"])}

            for row in rows

        ],

        "total": total,

    }





@router.put("/posts/{post_id}/vote")
def vote_forum_post(
    post_id: int,
    data: dict,
    user: dict = Depends(current_user),
):
    vote = data.get("vote")

    if vote not in (None, 1, -1):
        raise HTTPException(400, "Голос должен быть 1, -1 или null")

    with get_db() as db:
        post = db.execute(
            "SELECT id FROM forum_posts WHERE id=?",
            (post_id,)
        ).fetchone()

        if post is None:
            raise HTTPException(404, "Комментарий не найден")

        if vote is None:
            db.execute(
                "DELETE FROM forum_post_votes WHERE post_id=? AND user_id=?",
                (post_id, user["id"])
            )
        else:
            db.execute("""
                INSERT INTO forum_post_votes (post_id, user_id, vote)
                VALUES (?, ?, ?)
                ON CONFLICT(post_id, user_id)
                DO UPDATE SET vote=excluded.vote,
                              created_at=CURRENT_TIMESTAMP
            """, (post_id, user["id"], vote))

        counts = db.execute("""
            SELECT
                SUM(CASE WHEN vote=1 THEN 1 ELSE 0 END) AS likes,
                SUM(CASE WHEN vote=-1 THEN 1 ELSE 0 END) AS dislikes
            FROM forum_post_votes
            WHERE post_id=?
        """, (post_id,)).fetchone()

        own_vote = db.execute(
            "SELECT vote FROM forum_post_votes WHERE post_id=? AND user_id=?",
            (post_id, user["id"])
        ).fetchone()

    return {
        "post_id": post_id,
        "likes": counts["likes"] or 0,
        "dislikes": counts["dislikes"] or 0,
        "my_vote": own_vote["vote"] if own_vote else None,
    }


@router.post("/topics/{topic_id}/posts", status_code=201)

def create_post(

    topic_id: int,

    data: PostCreate,

    user: dict = Depends(current_user),

):

    with get_db() as db:

        topic = db.execute(

            "SELECT id, is_locked FROM forum_topics WHERE id=?",

            (topic_id,)

        ).fetchone()



        if topic is None:

            raise HTTPException(404, "Тема не найдена")



        if topic["is_locked"]:

            raise HTTPException(403, "Тема закрыта для ответов")



        
        if data.parent_post_id is not None:
            parent = db.execute(
                "SELECT id FROM forum_posts WHERE id=? AND topic_id=?",
                (data.parent_post_id, topic_id)
            ).fetchone()

            if parent is None:
                raise HTTPException(400, "Родительский комментарий не найден в этой теме")

        cursor = db.execute("""

            INSERT INTO forum_posts (topic_id, author_id, content, parent_post_id)
            VALUES (?, ?, ?, ?)
        """, (topic_id, user["id"], data.content.strip(), data.parent_post_id))
        # Уведомления пользователям, упомянутым через @username
        mentioned = set(re.findall(
            r"(?<![A-Za-z0-9_])@([A-Za-z0-9_]{3,32})",
            data.content
        ))

        for mentioned_username in mentioned:
            mentioned_user = db.execute(
                "SELECT id, username FROM users WHERE username = ?",
                (mentioned_username,)
            ).fetchone()

            if mentioned_user is None or mentioned_user["id"] == user["id"]:
                continue

            db.execute(
                """
                INSERT INTO notifications(user_id, title, body, topic_id, post_id)
                VALUES (?, ?, ?, ?, ?)
                """,
                (
                    mentioned_user["id"],
                    "Вас упомянули на форуме",
                    f"Пользователь @{user['username']} упомянул вас в обсуждении.",
                    topic_id,
                    _vm_inserted_id(db, cursor, 'forum_posts'),
                )
            )



        db.execute(

            "UPDATE forum_topics SET updated_at=CURRENT_TIMESTAMP WHERE id=?",

            (topic_id,)

        )



        post = db.execute("""

            SELECT

                p.*,

                u.username AS author,

                COALESCE(u.display_name, '') AS display_name

            FROM forum_posts p

            JOIN users u ON u.id=p.author_id

            WHERE p.id=?

        """, (_vm_inserted_id(db, cursor, 'forum_posts'),)).fetchone()



    return dict(post) if post is not None else {'id': post_id, 'topic_id': topic_id, 'content': data.content.strip()}





@router.patch("/posts/{post_id}")

def update_post(

    post_id: int,

    data: PostUpdate,

    user: dict = Depends(current_user),

):

    with get_db() as db:

        post = db.execute(

            "SELECT author_id, content FROM forum_posts WHERE id=?",

            (post_id,)

        ).fetchone()



        if post is None:

            raise HTTPException(404, "Ответ не найден")



        if post["author_id"] != user["id"] and not user.get("is_admin"):

            raise HTTPException(403, "Недостаточно прав")



        next_content = data.content.strip()
        if next_content != post["content"]:
            db.execute("""
                UPDATE forum_posts
                SET content=?, edited_at=CURRENT_TIMESTAMP
                WHERE id=?
            """, (next_content, post_id))



        result = db.execute("""

            SELECT p.*, u.username AS author,

                   COALESCE(u.display_name, '') AS display_name

            FROM forum_posts p

            JOIN users u ON u.id=p.author_id

            WHERE p.id=?

        """, (post_id,)).fetchone()



    return dict(result)





@router.delete("/posts/{post_id}")

def delete_post(

    post_id: int,

    user: dict = Depends(current_user),

):

    with get_db() as db:

        post = db.execute(

            "SELECT author_id, topic_id, parent_post_id FROM forum_posts WHERE id=?",

            (post_id,)

        ).fetchone()



        if post is None:

            raise HTTPException(404, "Ответ не найден")



        if post["author_id"] != user["id"] and not user.get("is_admin"):

            raise HTTPException(403, "Недостаточно прав")



        db.execute("UPDATE forum_posts SET parent_post_id=? WHERE parent_post_id=?", (post["parent_post_id"], post_id))

        remove_attachment_files(db, "post_id", post_id)

        db.execute("DELETE FROM forum_posts WHERE id=?", (post_id,))

        topic_id = post["topic_id"]



    return {"status": "deleted", "post_id": post_id, "topic_id": topic_id}





# ---------------------------------------------------------

# Загрузка, скачивание и удаление вложений форума

# ---------------------------------------------------------



def check_upload_access(db, entity_type, entity_id, user):

    if entity_type == "topic":

        entity = db.execute(

            "SELECT id, author_id FROM forum_topics WHERE id=?",

            (entity_id,)

        ).fetchone()

        column = "topic_id"

    else:

        entity = db.execute(

            "SELECT id, author_id FROM forum_posts WHERE id=?",

            (entity_id,)

        ).fetchone()

        column = "post_id"



    if entity is None:

        raise HTTPException(404, "Публикация не найдена")



    if entity["author_id"] != user["id"] and not user.get("is_admin"):

        raise HTTPException(403, "Прикреплять файлы может автор публикации или администратор")



    count = db.execute(

        f"SELECT COUNT(*) AS total FROM forum_attachments WHERE {column}=?",

        (entity_id,)

    ).fetchone()["total"]



    if count >= MAX_ATTACHMENTS:

        raise HTTPException(400, f"Можно прикрепить не более {MAX_ATTACHMENTS} файлов")



    return column



async def save_forum_attachment(file, entity_type, entity_id, user):

    original_name = Path(file.filename or "file").name

    suffix = Path(original_name).suffix.lower()



    if suffix not in ALLOWED_EXTENSIONS:

        raise HTTPException(415, "Этот тип файла запрещён")



    content = await file.read(MAX_FILE_SIZE + 1)

    if not content:

        raise HTTPException(400, "Файл пуст")

    if len(content) > MAX_FILE_SIZE:

        raise HTTPException(413, "Максимальный размер файла — 15 МБ")



    content_type = file.content_type or "application/octet-stream"

    stored_name = f"{uuid.uuid4().hex}{suffix}"



    if is_r2_configured():
        stored_name = upload_attachment_to_r2(content, content_type, suffix)
    else:
        UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
        destination = UPLOAD_DIR / stored_name
        destination.write_bytes(content)



    try:

        with get_db() as db:

            column = check_upload_access(db, entity_type, entity_id, user)

            if entity_type == "topic":

                db.execute("""

                    INSERT INTO forum_attachments

                    (topic_id, uploader_id, original_name, stored_name, content_type, file_size)

                    VALUES (?, ?, ?, ?, ?, ?)

                """, (entity_id, user["id"], original_name, stored_name, content_type, len(content)))

            else:

                db.execute("""

                    INSERT INTO forum_attachments

                    (post_id, uploader_id, original_name, stored_name, content_type, file_size)

                    VALUES (?, ?, ?, ?, ?, ?)

                """, (entity_id, user["id"], original_name, stored_name, content_type, len(content)))



            row = db.execute(

                "SELECT * FROM forum_attachments WHERE stored_name=?",

                (stored_name,)

            ).fetchone()

            return attachment_data(row)

    except Exception:

        destination.unlink(missing_ok=True)

        raise



@router.get("/topics/{topic_id}/attachments")
def list_topic_attachments(
    topic_id: int,
    user: dict = Depends(current_user),
):
    """Return topic attachments without incrementing the topic view counter."""
    with get_db() as db:
        topic = db.execute(
            "SELECT id FROM forum_topics WHERE id=?",
            (topic_id,),
        ).fetchone()
        if topic is None:
            raise HTTPException(404, "Topic not found")
        return get_attachments(db, topic_id=topic_id)

@router.post("/topics/{topic_id}/attachments", status_code=201)

async def upload_topic_attachment(

    topic_id: int,

    file: UploadFile = File(...),

    user: dict = Depends(current_user),

):

    return await save_forum_attachment(file, "topic", topic_id, user)



@router.post("/posts/{post_id}/attachments", status_code=201)

async def upload_post_attachment(

    post_id: int,

    file: UploadFile = File(...),

    user: dict = Depends(current_user),

):

    return await save_forum_attachment(file, "post", post_id, user)



@router.get("/attachments/{attachment_id}/download")

def download_forum_attachment(

    attachment_id: int,

    user: dict = Depends(current_user),

):

    with get_db() as db:

        row = db.execute("""

            SELECT a.*, t.id AS parent_topic_id, p.topic_id AS post_topic_id

            FROM forum_attachments a

            LEFT JOIN forum_topics t ON t.id=a.topic_id

            LEFT JOIN forum_posts p ON p.id=a.post_id

            WHERE a.id=?

        """, (attachment_id,)).fetchone()



        if row is None:

            raise HTTPException(404, "Файл не найден")



        stored_name = row["stored_name"] or ""
        media_type = (
            row["content_type"]
            if row["content_type"] and row["content_type"] != "application/octet-stream"
            else mimetypes.guess_type(row["original_name"])[0] or "application/octet-stream"
        )
        safe_name = quote(str(row["original_name"]), safe="")
        disposition = (
            f"inline; filename*=UTF-8''{safe_name}"
            if media_type.startswith(("image/", "video/", "audio/"))
            else f"attachment; filename*=UTF-8''{safe_name}"
        )
        if stored_name.startswith("r2:"):
            r2_obj = get_attachment_object(stored_name)
            if r2_obj is None:
                raise HTTPException(404, "???? ??????????? ?? ???????")
            body = r2_obj["Body"]
            return StreamingResponse(
                body.iter_chunks(),
                media_type=media_type,
                headers={
                    "X-Content-Type-Options": "nosniff",
                    "Content-Disposition": disposition,
                },
            )
        path = UPLOAD_DIR / stored_name
        if not path.is_file():
            raise HTTPException(404, "???? ??????????? ?? ???????")
        return FileResponse(
            path,
            media_type=media_type,
            filename=row["original_name"],
            headers={
                "X-Content-Type-Options": "nosniff",
                "Content-Disposition": disposition,
            },
        )



@router.delete("/attachments/{attachment_id}")

def delete_forum_attachment(

    attachment_id: int,

    user: dict = Depends(current_user),

):

    with get_db() as db:

        row = db.execute("""

            SELECT a.*, t.author_id AS topic_author, p.author_id AS post_author

            FROM forum_attachments a

            LEFT JOIN forum_topics t ON t.id=a.topic_id

            LEFT JOIN forum_posts p ON p.id=a.post_id

            WHERE a.id=?

        """, (attachment_id,)).fetchone()



        if row is None:

            raise HTTPException(404, "Файл не найден")



        parent_author = row["topic_author"] if row["topic_id"] is not None else row["post_author"]

        allowed = (

            row["uploader_id"] == user["id"]

            or parent_author == user["id"]

            or user.get("is_admin")

        )

        if not allowed:

            raise HTTPException(403, "Недостаточно прав")



        delete_attachment_from_r2(row["stored_name"]) if str(row["stored_name"] or "").startswith("r2:") else (UPLOAD_DIR / row["stored_name"]).unlink(missing_ok=True)

        db.execute("DELETE FROM forum_attachments WHERE id=?", (attachment_id,))



    return {"status": "deleted", "attachment_id": attachment_id}


# VIAMUCUS_TOPIC_ATTACHMENTS_RESPONSE
_viamucus_original_get_topic = get_topic

def get_topic(db, topic_id):
    result = _viamucus_original_get_topic(db, topic_id)

    if result is None:
        return result

    try:
        result["attachments"] = get_attachments(db, topic_id=topic_id)
    except Exception as exc:
        if "closed database" not in str(exc).lower():
            raise

        resource = get_db()
        fresh_db = next(resource) if hasattr(resource, "__next__") else resource

        try:
            result["attachments"] = get_attachments(
                fresh_db,
                topic_id=topic_id
            )
        finally:
            if hasattr(resource, "close"):
                resource.close()
            elif hasattr(fresh_db, "close"):
                fresh_db.close()

    return result
# VIAMUCUS_CLOSED_DB_RECOVERY_FINAL
_viamucus_previous_get_attachments_final = get_attachments

def get_attachments(db, topic_id=None, post_id=None):
    """Получение вложений через отдельное открытое SQLite-соединение."""
    if topic_id is None and post_id is None:
        return []

    with get_db() as active_db:
        if topic_id is not None:
            rows = active_db.execute(
                "SELECT * FROM forum_attachments WHERE topic_id=? ORDER BY id",
                (topic_id,),
            ).fetchall()
        else:
            rows = active_db.execute(
                "SELECT * FROM forum_attachments WHERE post_id=? ORDER BY id",
                (post_id,),
            ).fetchall()

        return [dict(row) for row in rows]




# VIAMUCUS_HASHTAGS_BACKEND_V1
import re as _vm_tag_re
import unicodedata as _vm_tag_unicode


class ForumTagsUpdate(BaseModel):
    tags: list[str]
    mark_edited: bool = True


class ForumTagReportInput(BaseModel):
    reason: str = Field(default="Неподходящий хештег", max_length=250)


class ForumTagModerationInput(BaseModel):
    is_blocked: bool


def _vm_normalize_tag(raw):
    if not isinstance(raw, str):
        raise HTTPException(400, "Некорректный хештег")

    name = _vm_tag_unicode.normalize("NFKC", raw).strip()
    if name.startswith("#"):
        name = name[1:]

    if not name or len(name) < 2 or len(name) > 30:
        raise HTTPException(400, "Хештег должен содержать от 2 до 30 символов")

    if not name[0].isalpha() or not _vm_tag_re.fullmatch(r"[\w]+", name, flags=_vm_tag_re.UNICODE):
        raise HTTPException(400, "Разрешены только буквы, цифры и символ подчёркивания")

    normalized = name.casefold()
    words = _vm_tag_re.findall(r"[\w]+", normalized)

    blocked_words = (
        "хуй", "пизд", "бля", "еба", "ебл", "сука",
        "мудак", "гандон", "залуп", "шлюх", "мраз",
        "fuck", "shit", "bitch", "cunt", "nazi"
    )

    if any(word.startswith(bad) for word in words for bad in blocked_words):
        raise HTTPException(400, "Этот хештег запрещён правилами VIAMUCUS")

    if _vm_tag_re.search(r"(.)\1{4,}", normalized):
        raise HTTPException(400, "Хештег похож на спам")

    return name, normalized


def _vm_topic_tags(db, topic_id):
    rows = db.execute("""
        SELECT
            t.id,
            t.name,
            t.created_by,
            (SELECT COUNT(*) FROM forum_topic_tags x WHERE x.tag_id=t.id) AS usage_count
        FROM forum_tags t
        JOIN forum_topic_tags r ON r.tag_id=t.id
        WHERE r.topic_id=? AND t.is_blocked=0
        ORDER BY LOWER(t.name)
    """, (topic_id,)).fetchall()
    return [dict(row) for row in rows]


# Создание таблиц выполняется вместе с обычной инициализацией форума.
_viamucus_original_init_forum_hashtags = init_forum

def init_forum():
    _viamucus_original_init_forum_hashtags()
    with get_db() as db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS forum_tags (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                normalized_name TEXT NOT NULL UNIQUE,
                created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                is_blocked INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS forum_topic_tags (
                topic_id INTEGER NOT NULL REFERENCES forum_topics(id) ON DELETE CASCADE,
                tag_id INTEGER NOT NULL REFERENCES forum_tags(id) ON DELETE CASCADE,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY(topic_id, tag_id)
            );

            CREATE TABLE IF NOT EXISTS forum_tag_reports (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tag_id INTEGER NOT NULL REFERENCES forum_tags(id) ON DELETE CASCADE,
                reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                reason TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'open',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(tag_id, reporter_id)
            );

            CREATE INDEX IF NOT EXISTS idx_forum_topic_tags_tag
                ON forum_topic_tags(tag_id);

            CREATE INDEX IF NOT EXISTS idx_forum_tags_normalized
                ON forum_tags(normalized_name);

            CREATE INDEX IF NOT EXISTS idx_forum_tag_reports_status
                ON forum_tag_reports(status);
        """)


@router.get("/tags")
def get_forum_tags(q: str = "", limit: int = 15, user: dict = Depends(current_user)):
    query = _vm_tag_unicode.normalize("NFKC", q).strip().casefold()
    limit = max(1, min(limit, 5000))

    with get_db() as db:
        rows = db.execute("""
            SELECT
                t.id, t.name, t.created_by,
                COUNT(r.topic_id) AS usage_count
            FROM forum_tags t
            JOIN forum_topic_tags r ON r.tag_id=t.id
            WHERE t.is_blocked=0
              AND (?='' OR t.normalized_name LIKE ?)
            GROUP BY t.id
            ORDER BY usage_count DESC, LOWER(t.name)
            LIMIT ?
        """, (query, f"%{query}%", limit)).fetchall()

        return [dict(row) for row in rows]


@router.get("/tags/popular")
def get_popular_forum_tags(limit: int = 12, user: dict = Depends(current_user)):
    limit = max(1, min(limit, 30))
    with get_db() as db:
        rows = db.execute("""
            SELECT
                t.id, t.name, t.created_by,
                COUNT(r.topic_id) AS usage_count
            FROM forum_tags t
            JOIN forum_topic_tags r ON r.tag_id=t.id
            WHERE t.is_blocked=0
            GROUP BY t.id
            ORDER BY usage_count DESC, LOWER(t.name)
            LIMIT ?
        """, (limit,)).fetchall()
        return [dict(row) for row in rows]


@router.get("/tags/topics")
def get_topic_tags_bulk(topic_ids: str = "", user: dict = Depends(current_user)):
    ids = []
    for value in topic_ids.split(","):
        value = value.strip()
        if value.isdigit():
            number = int(value)
            if number not in ids:
                ids.append(number)

    if len(ids) > 100:
        raise HTTPException(400, "Слишком много тем в запросе")

    result = {str(topic_id): [] for topic_id in ids}
    if not ids:
        return result

    placeholders = ",".join("?" for _ in ids)
    with get_db() as db:
        rows = db.execute(f"""
            SELECT
                r.topic_id,
                t.id, t.name, t.created_by,
                (SELECT COUNT(*) FROM forum_topic_tags x WHERE x.tag_id=t.id) AS usage_count
            FROM forum_topic_tags r
            JOIN forum_tags t ON t.id=r.tag_id
            WHERE r.topic_id IN ({placeholders}) AND t.is_blocked=0
            ORDER BY LOWER(t.name)
        """, ids).fetchall()

        for row in rows:
            item = dict(row)
            result[str(item.pop("topic_id"))].append(item)

    return result


@router.put("/topics/{topic_id}/tags")
def set_forum_topic_tags(
    topic_id: int,
    data: ForumTagsUpdate,
    user: dict = Depends(current_user),
):
    if len(data.tags) > 8:
        raise HTTPException(400, "Можно добавить не более 8 хештегов к публикации")

    with get_db() as db:
        topic = db.execute(
            "SELECT author_id, created_at, edited_at FROM forum_topics WHERE id=?",
            (topic_id,)
        ).fetchone()

        if topic is None:
            raise HTTPException(404, "Тема не найдена")

        if topic["author_id"] != user["id"] and not user.get("is_admin"):
            raise HTTPException(403, "Недостаточно прав для изменения хештегов")

        old_tags = [
            row["normalized_name"]
            for row in db.execute("""
                SELECT t.normalized_name
                FROM forum_topic_tags r JOIN forum_tags t ON t.id=r.tag_id
                WHERE r.topic_id=? ORDER BY t.normalized_name
            """, (topic_id,)).fetchall()
        ]

        cleaned = []
        seen = set()

        for raw in data.tags:
            name, normalized = _vm_normalize_tag(raw)
            if normalized not in seen:
                cleaned.append((name, normalized))
                seen.add(normalized)

        for name, normalized in cleaned:
            tag = db.execute(
                "SELECT id, is_blocked FROM forum_tags WHERE normalized_name=?",
                (normalized,)
            ).fetchone()

            if tag is not None and tag["is_blocked"]:
                raise HTTPException(400, f"Хештег #{name} заблокирован")

            if tag is None:
                row = db.execute("""
                    SELECT COUNT(*) AS cnt FROM forum_tags
                    WHERE created_by=? AND NULLIF(BTRIM(created_at::text), '')::timestamptz >= (CURRENT_TIMESTAMP - INTERVAL '1 day')
                """, (user["id"],)).fetchone()
                if isinstance(row, dict):
                    created_count = int(row.get("cnt", next(iter(row.values()), 0)))
                else:
                    created_count = int(row[0]) if row else 0

                if created_count >= 12:
                    raise HTTPException(
                        429,
                        "Достигнут лимит создания новых хештегов: 12 за 24 часа"
                    )

                db.execute("""
                    INSERT OR IGNORE INTO forum_tags
                        (name, normalized_name, created_by)
                    VALUES (?, ?, ?)
                """, (name, normalized, user["id"]))

        db.execute("DELETE FROM forum_topic_tags WHERE topic_id=?", (topic_id,))

        for _, normalized in cleaned:
            tag = db.execute(
                "SELECT id, is_blocked FROM forum_tags WHERE normalized_name=?",
                (normalized,)
            ).fetchone()

            if tag is None or tag["is_blocked"]:
                raise HTTPException(400, "Один из хештегов недоступен")

            db.execute("""
                INSERT OR IGNORE INTO forum_topic_tags(topic_id, tag_id)
                VALUES (?, ?)
            """, (topic_id, tag["id"]))

        new_tags = sorted(normalized for _, normalized in cleaned)
        tags_changed = old_tags != new_tags
        created_recently = db.execute(
            "SELECT (?::timestamptz) >= (CURRENT_TIMESTAMP - INTERVAL '2 minutes')",
            (str(topic["created_at"]),),
        ).fetchone()
        is_initial_tag_assignment = bool(
            not data.mark_edited and not topic["edited_at"] and created_recently
        )
        if tags_changed and not is_initial_tag_assignment:
            db.execute(
                """UPDATE forum_topics
                   SET edited_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP
                   WHERE id=?""",
                (topic_id,),
            )

        topic_times = db.execute(
            "SELECT edited_at, updated_at FROM forum_topics WHERE id=?",
            (topic_id,),
        ).fetchone()
        return {
            "tags": _vm_topic_tags(db, topic_id),
            "edited_at": topic_times["edited_at"],
            "updated_at": topic_times["updated_at"],
        }


@router.get("/tags/{tag_name}/topics")
def get_topics_by_tag(
    tag_name: str,
    category_id: int | None = None,
    q: str = "",
    limit: int = 100,
    offset: int = 0,
    user: dict = Depends(current_user),
):
    _, normalized = _vm_normalize_tag(tag_name)
    limit = max(1, min(limit, 100))
    offset = max(0, offset)

    where = [
        "EXISTS (SELECT 1 FROM forum_topic_tags r "
        "JOIN forum_tags tg ON tg.id=r.tag_id "
        "WHERE r.topic_id=t.id AND tg.normalized_name=? AND tg.is_blocked=0)"
    ]
    params = [normalized]

    if category_id is not None:
        where.append("t.category_id=?")
        params.append(category_id)

    if q.strip():
        where.append("(t.title LIKE ? OR t.content LIKE ?)")
        search = f"%{q.strip()}%"
        params.extend([search, search])

    where_sql = " AND ".join(where)

    with get_db() as db:
        total = db.execute(
            f"SELECT COUNT(*) FROM forum_topics t WHERE {where_sql}",
            params
        ).fetchone()

        rows = db.execute(f"""
            SELECT
                t.*,
                u.username AS author,
                COALESCE(u.display_name, '') AS display_name,
                c.name AS category,
                c.slug AS category_slug,
                (SELECT COUNT(*) FROM forum_posts p WHERE p.topic_id=t.id) AS replies
            FROM forum_topics t
            JOIN users u ON u.id=t.author_id
            JOIN forum_categories c ON c.id=t.category_id
            WHERE {where_sql}
            ORDER BY t.is_pinned DESC, t.updated_at DESC, t.id DESC
            LIMIT ? OFFSET ?
        """, params + [limit, offset]).fetchall()

        return {
            "items": [dict(row) for row in rows],
            "total": total,
            "limit": limit,
            "offset": offset,
        }


@router.post("/tags/{tag_id}/report", status_code=201)
def report_forum_tag(
    tag_id: int,
    data: ForumTagReportInput,
    user: dict = Depends(current_user),
):
    with get_db() as db:
        tag = db.execute(
            "SELECT id FROM forum_tags WHERE id=? AND is_blocked=0",
            (tag_id,)
        ).fetchone()

        if tag is None:
            raise HTTPException(404, "Хештег не найден")

        db.execute("""
            INSERT INTO forum_tag_reports(tag_id, reporter_id, reason)
            VALUES (?, ?, ?)
            ON CONFLICT(tag_id, reporter_id)
            DO UPDATE SET reason=excluded.reason, status='open',
                          created_at=CURRENT_TIMESTAMP
        """, (tag_id, user["id"], data.reason.strip()))

    return {"ok": True, "message": "Жалоба отправлена"}


@router.get("/tags/reports")
def get_forum_tag_reports(user: dict = Depends(current_user)):
    if not user.get("is_admin"):
        raise HTTPException(403, "Требуются права администратора")

    with get_db() as db:
        rows = db.execute("""
            SELECT
                r.id, r.tag_id, t.name AS tag,
                r.reporter_id, u.username AS reporter,
                r.reason, r.status, r.created_at
            FROM forum_tag_reports r
            JOIN forum_tags t ON t.id=r.tag_id
            JOIN users u ON u.id=r.reporter_id
            WHERE r.status='open'
            ORDER BY r.created_at ASC
        """).fetchall()

        return [dict(row) for row in rows]


@router.patch("/tags/{tag_id}/moderation")
def moderate_forum_tag(
    tag_id: int,
    data: ForumTagModerationInput,
    user: dict = Depends(current_user),
):
    if not user.get("is_admin"):
        raise HTTPException(403, "Требуются права администратора")

    with get_db() as db:
        result = db.execute(
            "UPDATE forum_tags SET is_blocked=? WHERE id=?",
            (1 if data.is_blocked else 0, tag_id)
        )

        if getattr(result, 'rowcount', 1) == 0:
            raise HTTPException(404, "Хештег не найден")

        db.execute(
            "UPDATE forum_tag_reports SET status='reviewed' WHERE tag_id=? AND status='open'",
            (tag_id,)
        )

    return {"ok": True, "is_blocked": data.is_blocked}



def _extract_col_name(row, fallback_idx: int) -> str | None:
    if isinstance(row, dict):
        return row.get("column_name") or row.get("name")
    mapping = getattr(row, "_mapping", None)
    if mapping is not None:
        return mapping.get("column_name") or mapping.get("name")
    try:
        return row[fallback_idx]
    except Exception:
        return getattr(row, "column_name", None) or getattr(row, "name", None)

def _row_col_name(row, index: int, key: str):
    if isinstance(row, dict):
        return row.get(key)
    mapping = getattr(row, "_mapping", None)
    if mapping is not None and key in mapping:
        return mapping[key]
    try:
        return row[index]
    except Exception:
        return getattr(row, key, None)


def _get_users_columns(db) -> set[str]:
    bind = getattr(db, "get_bind", lambda: None)()
    dialect = (getattr(getattr(bind, "dialect", None), "name", "") or "").lower()
    if not dialect:
        import os
        if "postgres" in (os.getenv("DATABASE_URL") or "").lower():
            dialect = "postgresql"

    if dialect == "postgresql":
        rows = db.execute(
            "SELECT column_name FROM information_schema.columns "
            "WHERE table_schema = 'public' AND table_name = 'users'"
        ).fetchall()
        cols = {_row_col_name(r, 0, "column_name") for r in rows}
        return {c for c in cols if c}

    try:
        rows = db.execute("PRAGMA table_info(users)").fetchall()
        cols = {_row_col_name(r, 1, "name") for r in rows}
        return {c for c in cols if c}
    except Exception:
        rows = db.execute(
            "SELECT column_name FROM information_schema.columns "
            "WHERE table_schema = 'public' AND table_name = 'users'"
        ).fetchall()
        cols = {_row_col_name(r, 0, "column_name") for r in rows}
        return {c for c in cols if c}


# VIAMUCUS_DIRECTORY_USERS_V1
def _first_val(row, default=0):
    if row is None:
        return default
    if isinstance(row, dict):
        return next(iter(row.values()), default)
    mapping = getattr(row, "_mapping", None)
    if mapping is not None:
        return next(iter(mapping.values()), default)
    try:
        return row[0]
    except Exception:
        return default

@router.get("/directory/users")

def get_forum_user_directory(
    q: str = "",
    limit: int = 200,
    offset: int = 0,
    user: dict = Depends(current_user),
):
    limit = max(1, min(limit, 500))
    offset = max(0, offset)

    with get_db() as db:
        columns = _get_users_columns(db)

        if not {"id", "username"}.issubset(columns):
            raise HTTPException(500, "Неизвестная структура таблицы пользователей")

        display_expr = (
            "COALESCE(u.display_name, '') AS display_name"
            if "display_name" in columns
            else "'' AS display_name"
        )
        avatar_expr = (
            "COALESCE(u.avatar_url, '') AS avatar_url"
            if "avatar_url" in columns
            else "'' AS avatar_url"
        )

        visibility_clause = """
            (
                up.user_id IS NULL
                OR up.profile_visibility='everyone'
                OR u.id=?
                OR (up.profile_visibility='friends' AND EXISTS (
                    SELECT 1 FROM friend_requests fr
                    WHERE fr.status='accepted'
                      AND ((fr.sender_id=? AND fr.receiver_id=u.id)
                        OR (fr.receiver_id=? AND fr.sender_id=u.id))
                ))
            )
        """
        where_parts = [
            "COALESCE(u.is_deleted, 0)=0 AND u.deletion_scheduled_for IS NULL",
            visibility_clause,
            """
            NOT EXISTS (
                SELECT 1 FROM user_blocks ub
                WHERE (ub.user_id=? AND ub.blocked_user_id=u.id)
                   OR (ub.user_id=u.id AND ub.blocked_user_id=?)
            )
        """]
        params = [user["id"], user["id"], user["id"], user["id"], user["id"]]

        term = q.strip()
        if term:
            pattern = f"%{term}%"
            conditions = ["u.username LIKE ?"]
            params.append(pattern)

            if "display_name" in columns:
                conditions.append("u.display_name LIKE ?")
                params.append(pattern)

            where_parts.append("(" + " OR ".join(conditions) + ")")

        where = " WHERE " + " AND ".join(where_parts)
        from_clause = "FROM users u LEFT JOIN user_privacy up ON up.user_id=u.id"

        total = _first_val(db.execute(
            "SELECT COUNT(*) " + from_clause + where,
            params,
        ).fetchone())

        rows = db.execute(
            f"""
            SELECT u.id, u.username, {display_expr}, {avatar_expr}
            {from_clause}
            {where}
            ORDER BY u.id DESC
            LIMIT ? OFFSET ?
            """,
            params + [limit, offset],
        ).fetchall()

        return {
            "items": [dict(row) for row in rows],
            "total": total,
            "limit": limit,
            "offset": offset,
        }



# VIAMUCUS_TOPIC_SLUG_API_V6
def _viamucus_topic_slugify(value):
    import unicodedata

    transliteration = {
        0x430:"a", 0x431:"b", 0x432:"v", 0x433:"g", 0x434:"d",
        0x435:"e", 0x451:"yo", 0x436:"zh", 0x437:"z", 0x438:"i",
        0x439:"y", 0x43a:"k", 0x43b:"l", 0x43c:"m", 0x43d:"n",
        0x43e:"o", 0x43f:"p", 0x440:"r", 0x441:"s", 0x442:"t",
        0x443:"u", 0x444:"f", 0x445:"kh", 0x446:"ts", 0x447:"ch",
        0x448:"sh", 0x449:"shch", 0x44a:"", 0x44b:"y", 0x44c:"",
        0x44d:"e", 0x44e:"yu", 0x44f:"ya",
        0x4d9:"ae", 0x4e9:"oe", 0x4af:"ue", 0x4b1:"u",
        0x49b:"q", 0x493:"gh", 0x4a3:"ng", 0x4bb:"h", 0x456:"i",
    }

    result = []
    normalized = unicodedata.normalize("NFC", str(value).casefold())

    for character in normalized:
        code = ord(character)
        if code in transliteration:
            result.append(transliteration[code])
        elif (97 <= code <= 122) or (48 <= code <= 57):
            result.append(character)
        else:
            result.append("-")

    slug = "".join(result)
    while "--" in slug:
        slug = slug.replace("--", "-")

    return slug.strip("-")[:100].rstrip("-") or "publication"


@router.get("/topics/by-slug/{slug}")
def get_topic_by_slug(
    slug: str,
    user: dict = Depends(current_user),
):
    requested_slug = slug.strip().lower()

    with get_db() as db:
        rows = db.execute("""
            SELECT id, title
            FROM forum_topics
            ORDER BY id DESC
        """).fetchall()

        match = None
        for row in rows:
            if _viamucus_topic_slugify(row["title"]) == requested_slug:
                match = row
                break

        if match is None:
            raise HTTPException(404, "Publication not found")

        topic = get_topic(db, match["id"])
        if topic is None:
            raise HTTPException(404, "Publication not found")

        return topic
