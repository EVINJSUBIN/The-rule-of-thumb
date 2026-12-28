"""
The Rule of Thumb - Python Sidecar Engine
Zero-dependency, pure Python JSON-RPC processor.
Communicates with Tauri via stdin/stdout and command line arguments.
NO Flask, NO HTTP server, NO open ports.
"""

import sys
import os
import re
import json
import subprocess
import urllib.request
import sqlite3
from datetime import datetime,timedelta

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import logic
# Root project directory
BASE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DATA_DIR = os.path.join(BASE_DIR, "data")
DOCS_DIR = os.path.join(DATA_DIR, "docs")

os.makedirs(DATA_DIR, exist_ok=True)
os.makedirs(DOCS_DIR, exist_ok=True)
url = "https://devdocs.io/docs.json"
# -------------------------------------------------------------
# Core Domain Logic (Maintained from your Hour 1 Coding Session)
# -------------------------------------------------------------

def handle_read(filename):
    """
    Reads a file relative to BASE_DIR.
    """
    if not filename:
        return {"error": "Missing filename parameter"}
    
    file_path = os.path.join(BASE_DIR, filename)
    if not os.path.exists(file_path):
        return {"error": f"File '{filename}' not found"}
    
    try:
        with open(file_path, "r", encoding="utf-8") as f:
            content = f.read()
        return {"filename": filename, "content": content}
    except Exception as e:
        return {"error": str(e)}


def handle_write(file_path, content):
    """
    Writes content to a file, auto-creating parent directories.
    """
    if not file_path:
        return {"error": "Missing file_path parameter"}
    if content is None:
        return {"error": "Missing content parameter"}
    
    full_path = os.path.join(BASE_DIR, file_path)
    try:
        os.makedirs(os.path.dirname(full_path), exist_ok=True)
        with open(full_path, "w", encoding="utf-8") as f:
            f.write(content)
        return {"status": "ok", "message": f"Data successfully written into '{file_path}'"}
    except Exception as e:
        return {"error": str(e)}


def handle_list(subpath=""):
    """
    Lists workspace files relative to BASE_DIR, skipping VCS & cache noise.
    """
    full_path = os.path.join(BASE_DIR, subpath if subpath else "")
    if not os.path.isdir(full_path):
        return {"error": f"Path '{full_path}' does not exist or is not a directory"}
    
    try:
        file_list = []
        ignored = {".git", "__pycache__", ".venv", "node_modules", "target"}
        for root, dirs, files in os.walk(full_path):
            dirs[:] = [d for d in dirs if d not in ignored]
            for name in files:
                abs_path = os.path.join(root, name)
                rel_path = os.path.relpath(abs_path, BASE_DIR)
                file_list.append(rel_path)
        return {"filepaths": file_list}
    except Exception as e:
        return {"error": str(e)}


def handle_docs_installed():
    """
    Returns list of installed offline docsets in data/docs/
    """
    try:
        installed = [d for d in os.listdir(DOCS_DIR) if os.path.isdir(os.path.join(DOCS_DIR, d))]
        return {"installed": installed}
    except Exception as e:
        return {"error": str(e)}


# -------------------------------------------------------------
# TODO BLOCK 1: Offline Docs — Fetch & Download from DevDocs CDN
# YOUR TASK: Write these two functions using only stdlib (no pip)
# -------------------------------------------------------------

def handle_docs_available():
    try:
        req = urllib.request.Request(
            url,
            headers={"User-Agent": "TheRuleOfThumb/0.1.0"}
        )
        with urllib.request.urlopen(req, timeout=15) as response:
            raw = response.read().decode("utf-8")
            all_docs = json.loads(raw)

        cleaned = []
        for doc in all_docs:
            cleaned.append({
                "name": doc.get("name"),
                "slug": doc.get("slug"),
                "type": doc.get("type"),
                "links": doc.get("links"),
                "release": doc.get("release"),
                "db_size": doc.get("db_size"),
                "attribution": doc.get("attribution")
            })
        return {"docs": cleaned}
    except Exception as e:
        return {"error": str(e)}

def handle_docs_download(slug):
    if not slug or not str(slug).strip():
        return {"error": "Missing slug"}
    slug = str(slug).strip()
    try:
        docs_dir = os.path.join(DOCS_DIR, slug)
        os.makedirs(docs_dir, exist_ok=True)

        headers = {"User-Agent": "TheRuleOfThumb/0.1.0"}
        
        # 1. Download index.json
        index_url = f"https://documents.devdocs.io/{slug}/index.json"
        req_index = urllib.request.Request(index_url, headers=headers)
        with urllib.request.urlopen(req_index, timeout=30) as resp:
            index_data = resp.read()
        with open(os.path.join(docs_dir, "index.json"), "wb") as f:
            f.write(index_data)

        # 2. Download db.json
        db_url = f"https://documents.devdocs.io/{slug}/db.json"
        req_db = urllib.request.Request(db_url, headers=headers)
        with urllib.request.urlopen(req_db, timeout=60) as resp:
            db_data = resp.read()
        with open(os.path.join(docs_dir, "db.json"), "wb") as f:
            f.write(db_data)

        return {"status": "ok", "slug": slug, "path": docs_dir}
    except Exception as e:
        return {"error": str(e)}


# -------------------------------------------------------------
# TODO BLOCK 2: AI Audit Logging & Stats (SQLite)
# YOUR TASK: Write these two functions to track AI usage
# -------------------------------------------------------------

# Database path (same as database.py uses)
DB_PATH = os.path.join(DATA_DIR, "ruleofthumb.db")


def handle_audit_log(tool_name, action, notes):
    """
    Logs an AI interaction into the ai_logs SQLite table.
    Called every time an LLM/MCP tool is used on this project.
    """
    if not tool_name:
        return {"error": "Missing tool_name"}

    try:
        conn = sqlite3.connect(DB_PATH)
        cursor = conn.cursor()
        cursor.execute(
            "INSERT INTO ai_logs (tool_name, action, notes) VALUES (?, ?, ?)",
            (tool_name, action or "", notes or "")
        )
        conn.commit()
        last_id = cursor.lastrowid
        conn.close()
        return {"status": "ok", "id": last_id}
    except Exception as e:
        return {"error": str(e)}


def handle_audit_stats():
    """
    Returns summary statistics: total AI requests + total coding seconds.
    Powers the dashboard stats cards.
    """
    try:
        conn = sqlite3.connect(DB_PATH)
        cursor = conn.cursor()
        
        cursor.execute("SELECT COUNT(*) FROM ai_logs")
        ai_count = cursor.fetchone()[0]

        cursor.execute("SELECT COALESCE(SUM(duration_seconds), 0) FROM coding_sessions")
        coding_seconds = cursor.fetchone()[0]

        cursor.execute("SELECT id, timestamp, tool_name, action, notes FROM ai_logs ORDER BY id DESC LIMIT 10")
        recent_logs = []
        for row in cursor.fetchall():
            recent_logs.append({
                "id": row[0],
                "timestamp": row[1],
                "tool_name": row[2],
                "action": row[3],
                "notes": row[4]
            })

        conn.close()
        return {
            "total_ai_requests": ai_count,
            "total_coding_seconds": coding_seconds,
            "total_coding_hours": round(coding_seconds / 3600, 2),
            "recent_logs": recent_logs
        }
    except Exception as e:
        return {"error": str(e)}


_INDEX_CACHE = {}

def handle_docs_search(slug, query, type_name=""):
    """
    Searches index.json of an installed docset for a query string.
    An empty query returns one type at a time so large sets stay usable.
    Uses in-memory cache to make repeated searches instantaneous.
    """
    if not slug:
        return {"error": "Missing slug"}
    query = "" if query is None else str(query)
    type_name = "" if type_name is None else str(type_name)

    slug_variants = [slug, slug.replace("-", "~"), slug.replace("~", "-")]
    data = None
    matched_slug = slug

    for s in slug_variants:
        if s in _INDEX_CACHE:
            data = _INDEX_CACHE[s]
            matched_slug = s
            break
        p = os.path.join(DOCS_DIR, s, "index.json")
        if os.path.exists(p):
            try:
                with open(p, "r", encoding="utf-8") as f:
                    data = json.load(f)
                _INDEX_CACHE[s] = data
                matched_slug = s
                break
            except Exception:
                pass

    if not data:
        return {"error": f"Docset '{slug}' not found locally. Please download it first."}

    try:
        entries = data.get("entries", [])
        types = data.get("types") or []
        q = query.lower().strip()
        active_type = type_name
        matches = []
        if q:
            for item in entries:
                name = item.get("name", "")
                path = item.get("path", "")
                if q in name.lower() or q in path.lower():
                    matches.append({
                        "name": name,
                        "path": path,
                        "type": item.get("type", ""),
                    })
                    if len(matches) >= 120:
                        break
            active_type = ""
        else:
            if not active_type and types:
                active_type = types[0].get("name", "")
            for item in entries:
                if active_type and item.get("type") != active_type:
                    continue
                matches.append({
                    "name": item.get("name", ""),
                    "path": item.get("path", ""),
                    "type": item.get("type", ""),
                })
        return {
            "slug": slug,
            "query": query,
            "total": len(entries),
            "types": types,
            "active_type": active_type,
            "results": matches,
        }
    except Exception as e:
        return {"error": str(e)}


def handle_docs_get(slug, doc_path):
    """
    Retrieves full rendered HTML content for a specific doc page.
    Queries SQLite doc_pages first for sub-millisecond retrieval (< 1ms),
    falling back to db.json and auto-caching.
    """
    if not slug or not doc_path:
        return {"error": "Missing slug or doc_path"}

    clean_path = doc_path.split("#")[0]
    slug_variants = [slug, slug.replace("-", "~"), slug.replace("~", "-")]

    # 1. Fast Path: Check SQLite doc_pages cache (< 1ms)
    try:
        conn = sqlite3.connect(DB_PATH, timeout=5.0)
        conn.row_factory = sqlite3.Row
        cursor = conn.cursor()
        for s in slug_variants:
            row = cursor.execute(
                "SELECT html FROM doc_pages WHERE slug = ? AND (path = ? OR path = ? OR path = ?)",
                (s, clean_path, doc_path, clean_path + ".html")
            ).fetchone()
            if row and row["html"]:
                conn.close()
                return {"slug": slug, "path": doc_path, "html": row["html"]}
        conn.close()
    except Exception:
        pass

    # 2. Disk fallback: Load db.json and cache in SQLite
    target_path = None
    for s in slug_variants:
        p = os.path.join(DOCS_DIR, s, "db.json")
        if os.path.exists(p):
            target_path = p
            break

    if not target_path:
        return {"error": f"Docset '{slug}' not found locally."}

    try:
        with open(target_path, "r", encoding="utf-8") as f:
            db_data = json.load(f)

        html = None
        for key in (clean_path, doc_path, clean_path.rstrip("/"), clean_path + ".html"):
            if key and key in db_data:
                html = db_data[key]
                break
        if html is None:
            lower = {str(key).lower(): value for key, value in db_data.items()}
            html = lower.get(clean_path.lower())
        if isinstance(html, dict):
            html = html.get("content") or html.get("html") or ""
        if not isinstance(html, str) or not html:
            return {"error": f"Article '{doc_path}' not found in docset '{slug}'"}

        # Cache in SQLite for instant future hits
        try:
            conn = sqlite3.connect(DB_PATH, timeout=5.0)
            conn.execute(
                "INSERT OR REPLACE INTO doc_pages (slug, path, html) VALUES (?, ?, ?)",
                (slug, doc_path, html)
            )
            conn.commit()
            conn.close()
        except Exception:
            pass

        return {"slug": slug, "path": doc_path, "html": html}
    except Exception as e:
        return {"error": str(e)}

def handle_session_record(duration_seconds, project_name="Project 1"):
    try:
        duration_seconds = int(duration_seconds)
    except (TypeError, ValueError):
        return {"error": "duration_seconds must be an integer"}
    if duration_seconds < 0:
        return {"error": "duration_seconds must be zero or greater"}

    end_time = datetime.now()
    start_time = end_time - timedelta(seconds=duration_seconds)

    conn = sqlite3.connect(DB_PATH)
    try:
        cursor = conn.cursor()
        cursor.execute(
            """
            INSERT INTO coding_sessions
                (start_time, end_time, duration_seconds, project_name)
            VALUES (?, ?, ?, ?)
            """,
            (
                start_time.strftime("%Y-%m-%d %H:%M:%S"),
                end_time.strftime("%Y-%m-%d %H:%M:%S"),
                duration_seconds,
                project_name,
            )
        )
        conn.commit()
        return {
            "status": "ok",
            "id": cursor.lastrowid,
            "duration_seconds": duration_seconds,
            "project_name": project_name,
            "message": "Coding session logged successfully"
        }
    except Exception as e:
        return {"error": str(e)}
    finally:
        conn.close()


def ensure_schema():
    conn = sqlite3.connect(DB_PATH)
    try:
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS ai_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
                tool_name TEXT NOT NULL,
                action TEXT,
                notes TEXT
            );
            CREATE TABLE IF NOT EXISTS coding_sessions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                start_time DATETIME DEFAULT CURRENT_TIMESTAMP,
                end_time DATETIME,
                duration_seconds INTEGER DEFAULT 0,
                project_name TEXT
            );
            CREATE TABLE IF NOT EXISTS typing_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
                key_count INTEGER NOT NULL,
                source TEXT
            );
            CREATE TABLE IF NOT EXISTS error_reports (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
                raw_text TEXT NOT NULL,
                match_json TEXT
            );
            CREATE TABLE IF NOT EXISTS projects (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
                name TEXT NOT NULL,
                tags TEXT,
                slugs TEXT
            );
            CREATE TABLE IF NOT EXISTS tasks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
                title TEXT NOT NULL,
                detail TEXT,
                source TEXT,
                status TEXT DEFAULT 'open'
            );
        """)
        conn.commit()
    finally:
        conn.close()


def _call_your_logic(fn, *args):
    try:
        return {"logic": "ready", "result": fn(*args)}
    except NotImplementedError:
        return {"logic": "pending", "file": "backend/logic.py", "function": fn.__name__}


def handle_sessions_list():
    ensure_schema()
    try:
        conn = sqlite3.connect(DB_PATH)
        cursor = conn.cursor()
        cursor.execute(
            """
            SELECT id, start_time, end_time, duration_seconds, project_name
            FROM coding_sessions
            ORDER BY id DESC
            LIMIT 30
            """
        )
        rows = []
        for row in cursor.fetchall():
            rows.append({
                "id": row[0],
                "start_time": row[1],
                "end_time": row[2],
                "duration_seconds": row[3],
                "project_name": row[4],
            })
        cursor.execute("SELECT COALESCE(SUM(duration_seconds), 0) FROM coding_sessions")
        total = cursor.fetchone()[0]
        conn.close()
        return {"sessions": rows, "total_coding_seconds": total}
    except Exception as e:
        return {"error": str(e)}


def handle_telemetry_record(key_count, source="typing"):
    ensure_schema()
    try:
        key_count = int(key_count)
    except (TypeError, ValueError):
        return {"error": "key_count must be an integer"}
    if key_count <= 0:
        return {"status": "ok", "stored": 0}
    conn = sqlite3.connect(DB_PATH)
    try:
        cursor = conn.cursor()
        cursor.execute(
            "INSERT INTO typing_events (timestamp, key_count, source) VALUES (?, ?, ?)",
            (datetime.now().strftime("%Y-%m-%d %H:%M:%S"), key_count, source or "typing"),
        )
        conn.commit()
        cursor.execute("SELECT COALESCE(SUM(key_count), 0) FROM typing_events")
        total = cursor.fetchone()[0]
        return {"status": "ok", "stored": key_count, "total_keystrokes": total}
    except Exception as e:
        return {"error": str(e)}
    finally:
        conn.close()


def handle_telemetry_stats():
    ensure_schema()
    try:
        conn = sqlite3.connect(DB_PATH)
        cursor = conn.cursor()
        cursor.execute("SELECT COALESCE(SUM(key_count), 0) FROM typing_events")
        total = cursor.fetchone()[0]
        conn.close()
        judged = _call_your_logic(logic.typing_seconds_from_keystrokes, total)
        return {"total_keystrokes": total, "typing_time": judged}
    except Exception as e:
        return {"error": str(e)}


def handle_errors_analyze(error_text):
    ensure_schema()
    if not error_text or not str(error_text).strip():
        return {"error": "Paste an error first"}
    error_text = str(error_text)
    installed = []
    try:
        installed = [d for d in os.listdir(DOCS_DIR) if os.path.isdir(os.path.join(DOCS_DIR, d))]
    except Exception:
        installed = []
    judged = _call_your_logic(logic.match_error_to_docs, error_text, installed)
    conn = sqlite3.connect(DB_PATH)
    try:
        cursor = conn.cursor()
        cursor.execute(
            "INSERT INTO error_reports (timestamp, raw_text, match_json) VALUES (?, ?, ?)",
            (datetime.now().strftime("%Y-%m-%d %H:%M:%S"), error_text, json.dumps(judged)),
        )
        conn.commit()
        return {"status": "ok", "id": cursor.lastrowid, "match": judged}
    except Exception as e:
        return {"error": str(e)}
    finally:
        conn.close()


def handle_errors_list():
    ensure_schema()
    try:
        conn = sqlite3.connect(DB_PATH)
        cursor = conn.cursor()
        cursor.execute(
            "SELECT id, timestamp, raw_text, match_json FROM error_reports ORDER BY id DESC LIMIT 20"
        )
        rows = []
        for row in cursor.fetchall():
            rows.append({
                "id": row[0],
                "timestamp": row[1],
                "raw_text": row[2],
                "match": json.loads(row[3]) if row[3] else None,
            })
        conn.close()
        return {"errors": rows}
    except Exception as e:
        return {"error": str(e)}


def handle_tasks_add(title, detail="", source="you"):
    ensure_schema()
    if not title or not str(title).strip():
        return {"error": "Missing title"}
    conn = sqlite3.connect(DB_PATH)
    try:
        cursor = conn.cursor()
        cursor.execute(
            "INSERT INTO tasks (timestamp, title, detail, source, status) VALUES (?, ?, ?, ?, 'open')",
            (datetime.now().strftime("%Y-%m-%d %H:%M:%S"), str(title).strip(), detail or "", source or "you"),
        )
        conn.commit()
        return {"status": "ok", "id": cursor.lastrowid}
    except Exception as e:
        return {"error": str(e)}
    finally:
        conn.close()


def handle_tasks_list():
    ensure_schema()
    try:
        conn = sqlite3.connect(DB_PATH)
        cursor = conn.cursor()
        cursor.execute(
            "SELECT id, timestamp, title, detail, source, status FROM tasks ORDER BY id DESC LIMIT 40"
        )
        rows = []
        for row in cursor.fetchall():
            rows.append({
                "id": row[0],
                "timestamp": row[1],
                "title": row[2],
                "detail": row[3],
                "source": row[4],
                "status": row[5],
            })
        conn.close()
        return {"tasks": rows}
    except Exception as e:
        return {"error": str(e)}


def handle_tasks_update(task_id, status):
    ensure_schema()
    if status not in ("open", "done"):
        return {"error": "status must be open or done"}
    try:
        task_id = int(task_id)
    except (TypeError, ValueError):
        return {"error": "task_id must be an integer"}
    conn = sqlite3.connect(DB_PATH)
    try:
        cursor = conn.cursor()
        cursor.execute("UPDATE tasks SET status = ? WHERE id = ?", (status, task_id))
        conn.commit()
        return {"status": "ok", "updated": cursor.rowcount}
    except Exception as e:
        return {"error": str(e)}
    finally:
        conn.close()


DOC_TAGS = {
    "python": "python~3.13",
    "javascript": "javascript",
    "typescript": "typescript",
    "rust": "rust",
    "go": "go",
    "sqlite": "sqlite",
    "html": "html",
    "css": "css",
    "react": "react",
    "node": "node",
}


def handle_projects_list():
    ensure_schema()
    try:
        conn = sqlite3.connect(DB_PATH)
        cursor = conn.cursor()
        cursor.execute("SELECT id, timestamp, name, tags, slugs FROM projects ORDER BY id DESC")
        rows = []
        for row in cursor.fetchall():
            rows.append({
                "id": row[0],
                "timestamp": row[1],
                "name": row[2],
                "tags": json.loads(row[3]) if row[3] else [],
                "slugs": json.loads(row[4]) if row[4] else [],
                "folder": project_folder_name(row[2]).replace("\\", "/"),
            })
        conn.close()
        return {"projects": rows}
    except Exception as e:
        return {"error": str(e)}


def project_folder_name(name):
    safe = re.sub(r"[^A-Za-z0-9._-]+", "-", str(name).strip()).strip("-") or "project"
    return os.path.join("projects", safe)


def _project_root(folder):
    folder = "" if folder is None else str(folder)
    root = os.path.abspath(os.path.join(BASE_DIR, folder))
    base = os.path.abspath(BASE_DIR)
    if root != base and not root.startswith(base + os.sep):
        return None
    if not os.path.isdir(root):
        return None
    return root


def _safe_repo_path(path):
    path = str(path or "").replace("\\", "/").strip()
    if not path or path.startswith("/") or ".." in path.split("/") or ":" in path:
        return None
    return path


def _run_git(root, args):
    return subprocess.run(
        ["git", *args],
        cwd=root,
        capture_output=True,
        text=True,
        timeout=30,
    )


def handle_git_status(folder):
    root = _project_root(folder)
    if not root:
        return {"error": "Project folder is not on disk"}
    try:
        proc = _run_git(root, ["status", "--short", "--branch"])
        text = (proc.stdout or proc.stderr or "").strip()
        return {"status": "ok", "folder": folder, "text": text or "Clean"}
    except Exception as e:
        return {"error": str(e)}


def handle_git(folder, action, path="", message=""):
    root = _project_root(folder)
    if not root:
        return {"error": "Project folder is not on disk"}
    action = str(action or "").strip()
    if action not in {"status", "diff", "add", "commit", "pull", "push", "branch"}:
        return {"error": "That git action is not available"}
    try:
        if action in {"status", "branch"}:
            proc = _run_git(root, ["status", "--porcelain=v1", "-b"])
            lines = (proc.stdout or "").splitlines()
            head = lines[0][3:] if lines and lines[0].startswith("## ") else ""
            branch = head.split("...")[0].strip() or head.strip()
            ahead = re.search(r"ahead (\d+)", head)
            behind = re.search(r"behind (\d+)", head)
            remote = _run_git(root, ["remote"])
            remote_name = (remote.stdout or "").splitlines()
            files = []
            for line in lines[1:]:
                if len(line) < 4:
                    continue
                files.append({"code": line[:2], "path": line[3:]})
            return {
                "status": "ok",
                "branch": branch,
                "ahead": int(ahead.group(1)) if ahead else 0,
                "behind": int(behind.group(1)) if behind else 0,
                "remote": remote_name[0] if remote_name else "",
                "files": files,
            }
        rel = _safe_repo_path(path) if action in {"diff", "add"} else ""
        if action in {"diff", "add"} and not rel:
            return {"error": "Pick a file inside the project"}
        if action == "diff":
            cached = _run_git(root, ["diff", "--cached", "--", rel])
            work = _run_git(root, ["diff", "--", rel])
            text = ((cached.stdout or "") + (work.stdout or "")).strip()
            return {"status": "ok", "diff": (text or "No changes in this file.")[:20000]}
        if action == "add":
            proc = _run_git(root, ["add", "--", rel])
            if proc.returncode != 0:
                return {"error": (proc.stderr or proc.stdout or "Could not stage that file.").strip()}
            return {"status": "ok", "text": "Staged."}
        if action == "commit":
            msg = str(message or "").strip()
            if not msg or len(msg) > 500:
                return {"error": "Write a commit message"}
            proc = _run_git(root, ["commit", "-m", msg])
            text = (proc.stdout or proc.stderr or "").strip()
            if proc.returncode != 0:
                return {"error": text or "Commit did not run"}
            return {"status": "ok", "text": text[:500]}
        remote = _run_git(root, ["remote"])
        if not (remote.stdout or "").strip():
            return {"error": "This project has no remote. Pull and push need one already set up."}
        proc = _run_git(root, ["pull"] if action == "pull" else ["push"])
        text = (proc.stdout or proc.stderr or "").strip()
        if proc.returncode != 0:
            return {"error": text or "Git could not reach the remote"}
        return {"status": "ok", "text": text[:500] or "Done."}
    except Exception as e:
        return {"error": str(e)}


def handle_projects_add(name, tags):
    ensure_schema()
    if not name or not str(name).strip():
        return {"error": "Name the project"}
    if isinstance(tags, str):
        tag_list = [part.strip().lower() for part in tags.split(",") if part.strip()]
    elif isinstance(tags, list):
        tag_list = [str(part).strip().lower() for part in tags if str(part).strip()]
    else:
        tag_list = []
    slugs = []
    for tag in tag_list:
        slug = DOC_TAGS.get(tag, tag)
        if slug not in slugs:
            slugs.append(slug)
    conn = sqlite3.connect(DB_PATH)
    try:
        cursor = conn.cursor()
        cursor.execute(
            "INSERT INTO projects (timestamp, name, tags, slugs) VALUES (?, ?, ?, ?)",
            (
                datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                str(name).strip(),
                json.dumps(tag_list),
                json.dumps(slugs),
            ),
        )
        conn.commit()
        folder = project_folder_name(name)
        full = os.path.join(BASE_DIR, folder)
        os.makedirs(full, exist_ok=True)
        readme = os.path.join(full, "README.md")
        if not os.path.exists(readme):
            with open(readme, "w", encoding="utf-8") as handle:
                handle.write("# " + str(name).strip() + "\n")
        if not os.path.isdir(os.path.join(full, ".git")):
            subprocess.run(["git", "init"], cwd=full, capture_output=True, text=True, timeout=8)
        return {
            "status": "ok",
            "id": cursor.lastrowid,
            "name": str(name).strip(),
            "tags": tag_list,
            "slugs": slugs,
            "folder": folder.replace("\\", "/"),
        }
    except Exception as e:
        return {"error": str(e)}
    finally:
        conn.close()


def handle_rule_status():
    ensure_schema()
    try:
        conn = sqlite3.connect(DB_PATH)
        cursor = conn.cursor()
        cursor.execute("SELECT COUNT(*) FROM ai_logs")
        ai_count = cursor.fetchone()[0]
        cursor.execute("SELECT COALESCE(SUM(duration_seconds), 0) FROM coding_sessions")
        coding_seconds = cursor.fetchone()[0]
        cursor.execute("SELECT COALESCE(SUM(key_count), 0) FROM typing_events")
        keystroke_count = cursor.fetchone()[0]
        conn.close()
        judged = _call_your_logic(
            logic.rule_of_thumb_decision, ai_count, coding_seconds, keystroke_count
        )
        return {
            "ai_count": ai_count,
            "coding_seconds": coding_seconds,
            "keystroke_count": keystroke_count,
            "decision": judged,
        }
    except Exception as e:
        return {"error": str(e)}


def handle_hackclub_get_config():
    """
    Returns stored Hack Club connection profile, stats, and token status.
    """
    ensure_schema()
    try:
        conn = sqlite3.connect(DB_PATH)
        conn.row_factory = sqlite3.Row
        cursor = conn.cursor()
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS hackclub_config (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );
        """)
        rows = cursor.execute("SELECT key, value FROM hackclub_config").fetchall()
        config = {r["key"]: r["value"] for r in rows}
        conn.close()

        profile = {}
        if "profile" in config:
            try:
                profile = json.loads(config["profile"])
            except Exception:
                pass

        return {
            "connected": bool(config.get("username") or config.get("slack_id")),
            "username": config.get("username", ""),
            "slack_id": config.get("slack_id", ""),
            "grant_goal_hours": float(config.get("grant_goal_hours", "40.0")),
            "profile": profile,
            "last_synced": config.get("last_synced", ""),
        }
    except Exception as e:
        return {"error": str(e)}


def handle_hackclub_connect(username="", slack_id="", api_key=""):
    """
    Connects user to Hack Club, fetches Scrapbook profile & grant statistics.
    """
    ensure_schema()
    username = (username or "").strip().lstrip("@")
    slack_id = (slack_id or "").strip()
    api_key = (api_key or "").strip()

    if not username and not slack_id:
        return {"error": "Please provide a Hack Club username or Slack ID"}

    profile_data = {
        "username": username,
        "slack_id": slack_id,
        "streak_count": 0,
        "posts_count": 0,
        "avatar": "",
        "display_name": username,
        "hours_logged": None,
    }

    if username:
        try:
            req = urllib.request.Request(
                f"https://scrapbook.hackclub.com/api/users/{username}",
                headers={"User-Agent": "TheRuleOfThumb/0.1.0"}
            )
            with urllib.request.urlopen(req, timeout=6) as resp:
                scrap_json = json.loads(resp.read().decode("utf-8"))
                if scrap_json and isinstance(scrap_json, dict):
                    profile_data["avatar"] = scrap_json.get("avatar") or scrap_json.get("avatarUrl") or ""
                    profile_data["display_name"] = scrap_json.get("displayName") or scrap_json.get("username") or username
                    profile_data["streak_count"] = scrap_json.get("streakCount") or scrap_json.get("streak") or 0
                    posts = scrap_json.get("posts") or scrap_json.get("scrapbook") or []
                    profile_data["posts_count"] = len(posts) if isinstance(posts, list) else 0
                    profile_data["slack_id"] = scrap_json.get("slackId") or scrap_json.get("slackID") or slack_id
        except Exception:
            pass
        try:
            req = urllib.request.Request(
                f"https://hackatime.hackclub.com/api/v1/users/{username}/stats?features=languages",
                headers={"User-Agent": "TheRuleOfThumb/0.1.0"},
            )
            with urllib.request.urlopen(req, timeout=8) as resp:
                stats = json.loads(resp.read().decode("utf-8"))
                data = stats.get("data") if isinstance(stats, dict) else None
                seconds = None
                if isinstance(data, dict):
                    seconds = data.get("total_seconds")
                    profile_data["human_readable_total"] = data.get("human_readable_total") or ""
                elif isinstance(stats, dict):
                    seconds = stats.get("total_seconds")
                if isinstance(seconds, (int, float)):
                    profile_data["hours_logged"] = round(seconds / 3600, 2)
        except Exception:
            pass

    try:
        conn = sqlite3.connect(DB_PATH)
        cursor = conn.cursor()
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS hackclub_config (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );
        """)
        now_str = datetime.utcnow().isoformat()
        cursor.execute("INSERT OR REPLACE INTO hackclub_config (key, value, updated_at) VALUES ('username', ?, ?)", (username, now_str))
        cursor.execute("INSERT OR REPLACE INTO hackclub_config (key, value, updated_at) VALUES ('slack_id', ?, ?)", (slack_id, now_str))
        cursor.execute("INSERT OR REPLACE INTO hackclub_config (key, value, updated_at) VALUES ('api_key', ?, ?)", (api_key, now_str))
        cursor.execute("INSERT OR REPLACE INTO hackclub_config (key, value, updated_at) VALUES ('profile', ?, ?)", (json.dumps(profile_data), now_str))
        cursor.execute("INSERT OR REPLACE INTO hackclub_config (key, value, updated_at) VALUES ('last_synced', ?, ?)", (now_str, now_str))
        conn.commit()
        conn.close()

        return {
            "status": "ok",
            "connected": True,
            "username": username,
            "profile": profile_data,
            "message": f"Connected to Hack Club as @{username}!"
        }
    except Exception as e:
        return {"error": str(e)}


def handle_cloud_theme_get():
    """
    Returns active cloud theme if configured.
    """
    ensure_schema()
    try:
        conn = sqlite3.connect(DB_PATH)
        conn.row_factory = sqlite3.Row
        cursor = conn.cursor()
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS cloud_themes (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                data_json TEXT NOT NULL,
                is_active INTEGER DEFAULT 0,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );
        """)
        row = cursor.execute("SELECT id, name, data_json FROM cloud_themes WHERE is_active = 1 LIMIT 1").fetchone()
        conn.close()
        if row:
            return {"active": True, "id": row["id"], "name": row["name"], "theme": json.loads(row["data_json"])}
        return {"active": False}
    except Exception as e:
        return {"error": str(e)}


def handle_cloud_theme_set(theme_id, name, theme_data):
    """
    Saves a cloud-pushed theme and sets it as active.
    """
    ensure_schema()
    try:
        if not theme_id or not theme_data:
            return {"error": "Missing theme_id or theme_data"}
        conn = sqlite3.connect(DB_PATH)
        cursor = conn.cursor()
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS cloud_themes (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                data_json TEXT NOT NULL,
                is_active INTEGER DEFAULT 0,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );
        """)
        cursor.execute("UPDATE cloud_themes SET is_active = 0")
        cursor.execute(
            "INSERT OR REPLACE INTO cloud_themes (id, name, data_json, is_active, updated_at) VALUES (?, ?, ?, 1, CURRENT_TIMESTAMP)",
            (theme_id, name or theme_id, json.dumps(theme_data))
        )
        conn.commit()
        conn.close()
        return {"status": "ok", "theme_id": theme_id, "name": name}
    except Exception as e:
        return {"error": str(e)}


# -------------------------------------------------------------
# Dispatcher / CLI Entry Point
# -------------------------------------------------------------

def handle_file_summary(path, token=""):
    if not path:
        return {"error": "Missing path"}
    full = os.path.abspath(os.path.join(BASE_DIR, str(path)))
    base = os.path.abspath(BASE_DIR)
    if full != base and not full.startswith(base + os.sep):
        return {"error": "That file is outside the workspace"}
    if not os.path.isfile(full):
        return {"error": "File not found"}
    try:
        with open(full, "r", encoding="utf-8", errors="replace") as handle:
            content = handle.read(12000)
    except OSError as exc:
        return {"error": str(exc)}
    lines = content.splitlines()
    heads = []
    for line in lines:
        stripped = line.strip()
        if stripped.startswith(("def ", "class ", "fn ", "function ", "export function ", "export const ", "pub fn ", "impl ")):
            heads.append(stripped[:160])
        if len(heads) >= 12:
            break
    name = os.path.basename(full)
    bullets = "\n".join("- " + item for item in heads) or "- No functions or classes stood out in the first part of the file."
    markdown = (
        "# " + name + "\n\n"
        + "This file is " + str(len(lines)) + " lines in this read. The notes below come from the file itself.\n\n"
        + "## What is in it\n\n" + bullets + "\n\n"
        + "## What to do\n\n"
        + "Read the matching page in Docs, then type the change in your editor. This summary does not rewrite the file.\n"
    )
    source = "offline"
    token = "" if token is None else str(token).strip()
    if token and len(content.strip()) > 0:
        try:
            body = json.dumps({
                "model": "gpt-4o-mini",
                "messages": [
                    {"role": "system", "content": "Explain this source file in plain English Markdown. Do not rewrite the file and do not invent behavior that is not in the text."},
                    {"role": "user", "content": content[:8000]},
                ],
            }).encode("utf-8")
            req = urllib.request.Request(
                "https://api.openai.com/v1/chat/completions",
                data=body,
                headers={"Authorization": "Bearer " + token, "Content-Type": "application/json", "User-Agent": "TheRuleOfThumb/0.1.0"},
            )
            with urllib.request.urlopen(req, timeout=25) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
            text = payload["choices"][0]["message"]["content"]
            if isinstance(text, str) and text.strip():
                markdown = text.strip()
                source = "model"
        except Exception as exc:
            markdown += "\n\nThe model did not answer (" + str(exc)[:180] + "). The notes above are from the file.\n"
    return {"status": "ok", "path": path, "markdown": markdown, "source": source}


def handle_vscode_pulse(folder):
    folder = "" if folder is None else str(folder)
    root = os.path.abspath(os.path.join(BASE_DIR, folder))
    base = os.path.abspath(BASE_DIR)
    if root != base and not root.startswith(base + os.sep):
        return {"error": "That folder is outside the workspace"}
    if not os.path.isdir(root):
        return {"error": "Project folder is not on disk"}
    vscode = False
    try:
        proc = subprocess.run(["tasklist", "/FI", "IMAGENAME eq Code.exe"], capture_output=True, text=True, timeout=6)
        vscode = "Code.exe" in (proc.stdout or "")
    except Exception:
        vscode = False
    newest = 0
    now = datetime.now().timestamp()
    for dirpath, dirs, files in os.walk(root):
        dirs[:] = [name for name in dirs if name not in {".git", "node_modules", "target", "__pycache__"}]
        for name in files:
            try:
                newest = max(newest, os.path.getmtime(os.path.join(dirpath, name)))
            except OSError:
                continue
    fresh = newest > 0 and (now - newest) < 180
    return {"status": "ok", "vscode": vscode, "active": bool(vscode and fresh), "folder": folder}


def process_command(cmd, payload):
    if cmd == "read":
        return handle_read(payload.get("filename"))
    elif cmd == "write":
        return handle_write(payload.get("file_path"), payload.get("content"))
    elif cmd == "list":
        return handle_list(payload.get("subpath", ""))
    elif cmd == "docs_installed":
        return handle_docs_installed()
    # --- TODO: These will work once you implement the functions above ---
    elif cmd == "docs_available":
        return handle_docs_available()
    elif cmd == "docs_download":
        return handle_docs_download(payload.get("slug"))
    elif cmd == "docs_search":
        return handle_docs_search(payload.get("slug"), payload.get("query"), payload.get("type_name") or payload.get("type") or "")
    elif cmd == "docs_get":
        return handle_docs_get(payload.get("slug"), payload.get("doc_path") or payload.get("docPath"))
    elif cmd == "audit_log":
        return handle_audit_log(
            payload.get("tool_name"),
            payload.get("action"),
            payload.get("notes")
        )
    elif cmd == "audit_stats":
        return handle_audit_stats()
    elif cmd == "session_record":
        return handle_session_record(
            payload.get("duration_seconds"),
            payload.get("project_name","Project 1")
        )
    elif cmd == "sessions_list":
        return handle_sessions_list()
    elif cmd == "telemetry_record":
        return handle_telemetry_record(payload.get("key_count"), payload.get("source"))
    elif cmd == "telemetry_stats":
        return handle_telemetry_stats()
    elif cmd == "errors_analyze":
        return handle_errors_analyze(payload.get("error_text"))
    elif cmd == "errors_list":
        return handle_errors_list()
    elif cmd == "tasks_add":
        return handle_tasks_add(
            payload.get("title"),
            payload.get("detail"),
            payload.get("source"),
        )
    elif cmd == "tasks_list":
        return handle_tasks_list()
    elif cmd == "tasks_update":
        return handle_tasks_update(payload.get("task_id"), payload.get("status"))
    elif cmd == "rule_status":
        return handle_rule_status()
    elif cmd == "projects_list":
        return handle_projects_list()
    elif cmd == "projects_add":
        return handle_projects_add(payload.get("name"), payload.get("tags"))
    elif cmd == "git_status":
        return handle_git_status(payload.get("folder") or "")
    elif cmd == "git":
        return handle_git(
            payload.get("folder") or "",
            payload.get("action") or "",
            payload.get("path") or "",
            payload.get("message") or "",
        )
    elif cmd == "file_summary":
        return handle_file_summary(payload.get("path") or payload.get("filename"), payload.get("token") or "")
    elif cmd == "vscode_pulse":
        return handle_vscode_pulse(payload.get("folder") or "")
    elif cmd == "hackclub_get_config":
        return handle_hackclub_get_config()
    elif cmd == "hackclub_connect":
        return handle_hackclub_connect(
            payload.get("username") or "",
            payload.get("slack_id") or "",
            payload.get("api_key") or ""
        )
    elif cmd == "cloud_theme_get":
        return handle_cloud_theme_get()
    elif cmd == "cloud_theme_set":
        return handle_cloud_theme_set(
            payload.get("theme_id") or payload.get("id") or "custom",
            payload.get("name") or "Cloud Theme",
            payload.get("theme_data") or payload.get("theme") or {}
        )
    else:
        return {"error": f"Unknown command: '{cmd}'"}


def main():
    """
    Can run in two modes:
    1. Single-shot CLI mode:
       - python sidecar.py read <filename>
       - python sidecar.py write <file_path> <content>
       - python sidecar.py list [subpath]
       - Or python sidecar.py <cmd> '<json_payload>'
    2. Interactive line-by-line stdio mode for long-running Tauri process
    """
    if len(sys.argv) >= 2:
        cmd = sys.argv[1]
        payload = {}
        if len(sys.argv) >= 3:
            raw_arg = " ".join(sys.argv[2:])
            try:
                payload = json.loads(raw_arg)
            except Exception:
                if cmd == "read":
                    payload = {"filename": sys.argv[2]}
                elif cmd == "write" and len(sys.argv) >= 4:
                    payload = {"file_path": sys.argv[2], "content": sys.argv[3]}
                elif cmd == "list":
                    payload = {"subpath": sys.argv[2]}
                elif cmd == "docs_download":
                    payload = {"slug": sys.argv[2]}
                elif cmd == "docs_search" and len(sys.argv) >= 4:
                    payload = {"slug": sys.argv[2], "query": sys.argv[3]}
                elif cmd == "docs_get" and len(sys.argv) >= 4:
                    payload = {"slug": sys.argv[2], "doc_path": sys.argv[3]}
                elif cmd == "audit_log":
                    payload = {
                        "tool_name": sys.argv[2],
                        "action": sys.argv[3] if len(sys.argv) >= 4 else "",
                        "notes": sys.argv[4] if len(sys.argv) >= 5 else ""
                    }
                elif cmd == "session_record" and len(sys.argv) >= 3:
                    payload = {
                        "duration_seconds": sys.argv[2],
                        "project_name": sys.argv[3] if len(sys.argv) >= 4 else "The Rule of Thumb"
                    }
                elif cmd == "errors_analyze" and len(sys.argv) >= 3:
                    payload = {"error_text": sys.argv[2]}
                elif cmd == "telemetry_record" and len(sys.argv) >= 3:
                    payload = {"key_count": sys.argv[2], "source": sys.argv[3] if len(sys.argv) >= 4 else "typing"}
                elif cmd == "tasks_add" and len(sys.argv) >= 3:
                    payload = {"title": sys.argv[2], "detail": sys.argv[3] if len(sys.argv) >= 4 else "", "source": sys.argv[4] if len(sys.argv) >= 5 else "you"}
                else:
                    payload = {"arg": raw_arg}
        result = process_command(cmd, payload)
        print(json.dumps(result))
        return

    # Fallback to stdin line loop
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
            cmd = req.get("cmd")
            payload = req.get("payload", {})
            res = process_command(cmd, payload)
            print(json.dumps(res), flush=True)
        except Exception as e:
            print(json.dumps({"error": f"Invalid JSON input: {str(e)}"}), flush=True)


if __name__ == "__main__":
    main()
