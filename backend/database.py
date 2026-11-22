import sqlite3
import os
import json
from config import DATABASE_PATH

def get_db_connection():
    """
    Returns an open connection to the SQLite database with high-performance PRAGMAs.
    """
    conn = sqlite3.connect(DATABASE_PATH, timeout=20.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA synchronous = NORMAL;")
    conn.execute("PRAGMA temp_store = MEMORY;")
    conn.execute("PRAGMA cache_size = -64000;")  # 64MB memory cache
    return conn

def init_db():
    """
    Initializes database tables if they do not already exist.
    """
    # Ensure the parent directory exists
    os.makedirs(os.path.dirname(DATABASE_PATH), exist_ok=True)
    
    conn = get_db_connection()
    cursor = conn.cursor()
    
    # 1. AI Audit Log Table (Tracks AI reliance & MCP calls)
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS ai_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            tool_name TEXT NOT NULL,
            action TEXT,
            notes TEXT
        );
    """)
    
    # 2. Manual Coding Sessions Table (Tracks keystroke/active coding time)
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS coding_sessions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            start_time DATETIME DEFAULT CURRENT_TIMESTAMP,
            end_time DATETIME,
            duration_seconds INTEGER DEFAULT 0,
            project_name TEXT
        );
    """)

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS typing_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            key_count INTEGER NOT NULL,
            source TEXT
        );
    """)

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS error_reports (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            raw_text TEXT NOT NULL,
            match_json TEXT
        );
    """)

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS tasks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            title TEXT NOT NULL,
            detail TEXT,
            source TEXT,
            status TEXT DEFAULT 'open'
        );
    """)

    # 3. High-Speed Doc Pages Cache Table (eliminates 19MB JSON disk loads)
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS doc_pages (
            slug TEXT NOT NULL,
            path TEXT NOT NULL,
            html TEXT NOT NULL,
            PRIMARY KEY (slug, path)
        );
    """)
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_doc_pages_slug ON doc_pages(slug);")

    # 4. Hack Club Connection & Synced Profile Table
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS hackclub_config (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
    """)

    # 5. Cloud Themes Table
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS cloud_themes (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            data_json TEXT NOT NULL,
            is_active INTEGER DEFAULT 0,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
    """)
    
    conn.commit()
    conn.close()
    print(f"[*] SQLite Database initialized at: {DATABASE_PATH}")
    index_installed_docs()

def index_installed_docs():
    """
    Populates doc_pages in SQLite from installed docsets if not already cached.
    Makes doc lookups sub-millisecond instead of reading 19MB JSON files.
    """
    docs_dir = os.path.join(os.path.dirname(DATABASE_PATH), "docs")
    if not os.path.exists(docs_dir):
        return
    conn = get_db_connection()
    cursor = conn.cursor()
    for d in os.listdir(docs_dir):
        db_path = os.path.join(docs_dir, d, "db.json")
        if not os.path.exists(db_path):
            continue
        count = cursor.execute(
            "SELECT COUNT(*) FROM doc_pages WHERE slug = ? OR slug = ?",
            (d, d.replace("~", "-"))
        ).fetchone()[0]
        if count > 0:
            continue
        try:
            with open(db_path, "r", encoding="utf-8") as f:
                data = json.load(f)
            items = []
            slug_hyphen = d.replace("~", "-")
            for k, v in data.items():
                html = v if isinstance(v, str) else (v.get("content") or v.get("html") or "")
                if html:
                    items.append((d, str(k), html))
                    if slug_hyphen != d:
                        items.append((slug_hyphen, str(k), html))
            if items:
                cursor.executemany("INSERT OR REPLACE INTO doc_pages (slug, path, html) VALUES (?, ?, ?)", items)
                conn.commit()
                print(f"[✓] Indexed {len(items)} doc pages for '{d}' into SQLite")
        except Exception as e:
            print(f"[!] Failed to index docset {d}: {e}")
    conn.close()

if __name__ == "__main__":
    init_db()
