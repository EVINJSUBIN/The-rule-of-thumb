use chrono::Local;
use rusqlite::{params, Connection};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..")
}

fn data_dir() -> PathBuf {
    root().join("data")
}

fn docs_dir() -> PathBuf {
    data_dir().join("docs")
}

fn db_path() -> PathBuf {
    data_dir().join("ruleofthumb.db")
}

fn now_stamp() -> String {
    Local::now().format("%Y-%m-%d %H:%M:%S").to_string()
}

fn text(value: &Value, key: &str) -> String {
    value.get(key).and_then(|item| item.as_str()).unwrap_or("").to_string()
}

fn err(message: impl Into<String>) -> Value {
    json!({ "error": message.into() })
}

fn ensure_schema() {
    let _ = fs::create_dir_all(docs_dir());
    if let Ok(conn) = Connection::open(db_path()) {
        let _ = conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS ai_logs (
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
            CREATE TABLE IF NOT EXISTS doc_pages (
                slug TEXT NOT NULL,
                path TEXT NOT NULL,
                html TEXT NOT NULL,
                PRIMARY KEY (slug, path)
            );
            CREATE TABLE IF NOT EXISTS doc_entries (
                slug TEXT NOT NULL,
                name TEXT NOT NULL,
                path TEXT NOT NULL,
                type_name TEXT NOT NULL,
                name_lower TEXT NOT NULL,
                PRIMARY KEY (slug, path, name)
            );
            CREATE INDEX IF NOT EXISTS idx_doc_entries_slug_type ON doc_entries(slug, type_name);
            CREATE INDEX IF NOT EXISTS idx_doc_entries_search ON doc_entries(slug, name_lower);
            CREATE TABLE IF NOT EXISTS doc_types (
                slug TEXT NOT NULL,
                name TEXT NOT NULL,
                count INTEGER DEFAULT 0,
                PRIMARY KEY (slug, name)
            );
            CREATE TABLE IF NOT EXISTS doc_enhancements (
                slug TEXT NOT NULL,
                doc_path TEXT NOT NULL,
                custom_tags TEXT DEFAULT '[]',
                terms_json TEXT DEFAULT '[]',
                summary TEXT DEFAULT '',
                highlights_json TEXT DEFAULT '[]',
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (slug, doc_path)
            );
            CREATE TABLE IF NOT EXISTS hackclub_config (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS cloud_themes (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                data_json TEXT NOT NULL,
                is_active INTEGER DEFAULT 0,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS project_missions (
                project_id INTEGER PRIMARY KEY,
                idea TEXT DEFAULT '',
                alignment_json TEXT DEFAULT '[]',
                roadmap_json TEXT DEFAULT '[]',
                mindmap_json TEXT DEFAULT '[]',
                audit_summary TEXT DEFAULT '',
                aligned INTEGER DEFAULT 0,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );",
        );
    }
}

fn open_db() -> Result<Connection, String> {
    ensure_schema();
    Connection::open(db_path()).map_err(|error| error.to_string())
}

fn inside(rel: &str) -> Result<PathBuf, String> {
    let mut out = root();
    if rel.is_empty() {
        return Ok(out);
    }
    for part in Path::new(rel).components() {
        match part {
            std::path::Component::Normal(piece) => out.push(piece),
            std::path::Component::CurDir => {}
            _ => return Err("That path is outside the workspace".into()),
        }
    }
    Ok(out)
}

static DB_CACHE: Mutex<Option<HashMap<String, Value>>> = Mutex::new(None);

fn slug_variants(slug: &str) -> Vec<String> {
    let mut items = vec![slug.to_string(), slug.replace('-', "~"), slug.replace('~', "-")];
    items.dedup();
    items
}

fn cached_db(slug: &str) -> Result<Value, String> {
    let mut guard = DB_CACHE.lock().map_err(|error| error.to_string())?;
    let cache = guard.get_or_insert_with(HashMap::new);
    for variant in slug_variants(slug) {
        if let Some(found) = cache.get(&variant) {
            return Ok(found.clone());
        }
        let path = docs_dir().join(&variant).join("db.json");
        if path.is_file() {
            let raw = fs::read_to_string(&path).map_err(|error| error.to_string())?;
            let data: Value = serde_json::from_str(&raw).map_err(|error| error.to_string())?;
            cache.insert(variant, data.clone());
            return Ok(data);
        }
    }
    Err(format!("Docset '{slug}' not found locally."))
}

fn http_get(url: &str) -> Result<Vec<u8>, String> {
    ureq::get(url)
        .set("User-Agent", "TheRuleOfThumb/0.1.0")
        .call()
        .map_err(|error| error.to_string())?
        .into_reader()
        .bytes()
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())
}

fn gemini(token: &str, prompt: &str) -> Result<String, String> {
    let body = json!({ "contents": [{ "parts": [{ "text": prompt }] }] });
    let mut last = String::from("Gemini did not answer");
    for model in ["gemini-2.0-flash", "gemini-2.5-flash"] {
        let url = format!("https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={token}");
        match ureq::post(&url).set("Content-Type", "application/json").send_json(body.clone()) {
            Ok(response) => {
                let payload: Value = response.into_json().map_err(|error| error.to_string())?;
                if let Some(text) = payload
                    .pointer("/candidates/0/content/parts/0/text")
                    .and_then(|item| item.as_str())
                {
                    if !text.trim().is_empty() {
                        return Ok(text.trim().to_string());
                    }
                }
                last = payload.to_string();
            }
            Err(error) => last = error.to_string(),
        }
    }
    Err(last.chars().take(180).collect())
}

fn offline_summary(name: &str, content: &str) -> String {
    let mut heads = Vec::new();
    for line in content.lines() {
        let stripped = line.trim();
        if stripped.starts_with("def ")
            || stripped.starts_with("class ")
            || stripped.starts_with("fn ")
            || stripped.starts_with("function ")
            || stripped.starts_with("export function ")
            || stripped.starts_with("export const ")
            || stripped.starts_with("pub fn ")
            || stripped.starts_with("impl ")
        {
            heads.push(format!("- {}", stripped.chars().take(160).collect::<String>()));
        }
        if heads.len() >= 12 {
            break;
        }
    }
    if heads.is_empty() {
        heads.push("- No functions or classes stood out in the first part of the file.".into());
    }
    format!(
        "# {name}\n\nThis file is {} lines in this read. The notes below come from the file itself.\n\n## What is in it\n\n{}\n\n## What to do\n\nRead the matching page in Docs, then type the change in your editor. This summary does not rewrite the file.\n",
        content.lines().count(),
        heads.join("\n")
    )
}

fn resolve_doc_dir(slug: &str) -> Option<(String, PathBuf)> {
    for variant in slug_variants(slug) {
        let dir = docs_dir().join(&variant);
        if dir.join("index.json").is_file() || dir.join("db.json").is_file() {
            return Some((variant, dir));
        }
    }
    None
}

fn index_docset_into_sqlite(slug: &str) -> Result<String, String> {
    let (matched, dir) = resolve_doc_dir(slug)
        .ok_or_else(|| format!("Docset '{slug}' not found locally. Please download it first."))?;
    let mut conn = open_db()?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    let index_path = dir.join("index.json");
    if index_path.is_file() {
        let raw = fs::read_to_string(&index_path).map_err(|e| e.to_string())?;
        let data: Value = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
        let _ = tx.execute("DELETE FROM doc_types WHERE slug = ?1", params![matched]);
        let _ = tx.execute("DELETE FROM doc_entries WHERE slug = ?1", params![matched]);

        if let Some(types) = data.get("types").and_then(|v| v.as_array()) {
            let mut stmt = tx
                .prepare("INSERT OR REPLACE INTO doc_types (slug, name, count) VALUES (?1, ?2, ?3)")
                .map_err(|e| e.to_string())?;
            for t in types {
                let name = t.get("name").and_then(|v| v.as_str()).unwrap_or("");
                let count = t.get("count").and_then(|v| v.as_i64()).unwrap_or(0);
                if !name.is_empty() {
                    let _ = stmt.execute(params![matched, name, count]);
                }
            }
        }

        if let Some(entries) = data.get("entries").and_then(|v| v.as_array()) {
            let mut stmt = tx
                .prepare(
                    "INSERT OR REPLACE INTO doc_entries (slug, name, path, type_name, name_lower) VALUES (?1, ?2, ?3, ?4, ?5)",
                )
                .map_err(|e| e.to_string())?;
            for item in entries {
                let name = item.get("name").and_then(|v| v.as_str()).unwrap_or("");
                let path = item.get("path").and_then(|v| v.as_str()).unwrap_or("");
                let kind = item.get("type").and_then(|v| v.as_str()).unwrap_or("");
                if !path.is_empty() {
                    let _ = stmt.execute(params![matched, name, path, kind, name.to_lowercase()]);
                }
            }
        }
    }

    let db_file = dir.join("db.json");
    if db_file.is_file() {
        let raw = fs::read_to_string(&db_file).map_err(|e| e.to_string())?;
        let db: Value = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
        if let Some(obj) = db.as_object() {
            let _ = tx.execute("DELETE FROM doc_pages WHERE slug = ?1", params![matched]);
            let mut stmt = tx
                .prepare("INSERT OR REPLACE INTO doc_pages (slug, path, html) VALUES (?1, ?2, ?3)")
                .map_err(|e| e.to_string())?;
            for (k, v) in obj {
                let html = match v {
                    Value::String(s) => s.as_str(),
                    Value::Object(m) => m
                        .get("content")
                        .or_else(|| m.get("html"))
                        .and_then(|x| x.as_str())
                        .unwrap_or(""),
                    _ => "",
                };
                if !html.is_empty() {
                    let _ = stmt.execute(params![matched, k, html]);
                }
            }
        }
    }

    tx.commit().map_err(|e| e.to_string())?;
    Ok(matched)
}

fn ensure_docset_indexed(slug: &str) -> Result<String, String> {
    if let Ok(conn) = open_db() {
        for variant in slug_variants(slug) {
            let count: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM doc_entries WHERE slug = ?1",
                    params![variant],
                    |row| row.get(0),
                )
                .unwrap_or(0);
            if count > 0 {
                return Ok(variant);
            }
        }
    }
    index_docset_into_sqlite(slug)
}

fn docs_search(payload: &Value) -> Value {
    let slug = text(payload, "slug");
    if slug.is_empty() {
        return err("Missing slug");
    }
    let query = text(payload, "query");
    let mut type_name = text(payload, "type_name");
    if type_name.is_empty() {
        type_name = text(payload, "type");
    }
    let matched = match ensure_docset_indexed(&slug) {
        Ok(found) => found,
        Err(message) => return err(message),
    };
    let conn = match open_db() {
        Ok(c) => c,
        Err(message) => return err(message),
    };

    let total: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM doc_entries WHERE slug = ?1",
            params![matched],
            |row| row.get(0),
        )
        .unwrap_or(0);

    let mut types = Vec::new();
    if let Ok(mut stmt) = conn.prepare("SELECT name, count FROM doc_types WHERE slug = ?1 ORDER BY rowid ASC") {
        if let Ok(rows) = stmt.query_map(params![matched], |row| {
            Ok(json!({ "name": row.get::<_, String>(0)?, "count": row.get::<_, i64>(1)? }))
        }) {
            for row in rows.flatten() {
                types.push(row);
            }
        }
    }

    let q = query.trim().to_lowercase();
    let mut matches = Vec::new();
    let active_type;

    if !q.is_empty() {
        active_type = String::new();
        let pattern = format!("%{q}%");
        if let Ok(mut stmt) = conn.prepare(
            "SELECT name, path, type_name FROM doc_entries WHERE slug = ?1 AND (name_lower LIKE ?2 OR lower(path) LIKE ?2) LIMIT 120",
        ) {
            if let Ok(rows) = stmt.query_map(params![matched, pattern], |row| {
                Ok(json!({
                    "name": row.get::<_, String>(0)?,
                    "path": row.get::<_, String>(1)?,
                    "type": row.get::<_, String>(2)?
                }))
            }) {
                for row in rows.flatten() {
                    matches.push(row);
                }
            }
        }
    } else {
        let chosen = if !type_name.is_empty() {
            type_name
        } else {
            types
                .first()
                .and_then(|item| item.get("name"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string()
        };
        active_type = chosen.clone();
        let sql = if active_type.is_empty() {
            "SELECT name, path, type_name FROM doc_entries WHERE slug = ?1 LIMIT 200"
        } else {
            "SELECT name, path, type_name FROM doc_entries WHERE slug = ?1 AND type_name = ?2"
        };
        if let Ok(mut stmt) = conn.prepare(sql) {
            let map_row = |row: &rusqlite::Row| -> rusqlite::Result<Value> {
                Ok(json!({
                    "name": row.get::<_, String>(0)?,
                    "path": row.get::<_, String>(1)?,
                    "type": row.get::<_, String>(2)?
                }))
            };
            if active_type.is_empty() {
                if let Ok(rows) = stmt.query_map(params![matched], map_row) {
                    for row in rows.flatten() {
                        matches.push(row);
                    }
                }
            } else if let Ok(rows) = stmt.query_map(params![matched, active_type], map_row) {
                for row in rows.flatten() {
                    matches.push(row);
                }
            }
        }
    }

    json!({
        "slug": slug,
        "query": query,
        "total": total,
        "types": types,
        "active_type": active_type,
        "results": matches
    })
}

fn docs_get(payload: &Value) -> Value {
    let slug = text(payload, "slug");
    let doc_path = if text(payload, "doc_path").is_empty() { text(payload, "docPath") } else { text(payload, "doc_path") };
    if slug.is_empty() || doc_path.is_empty() {
        return err("Missing slug or doc_path");
    }
    let clean = doc_path.split('#').next().unwrap_or("").to_string();
    let _ = ensure_docset_indexed(&slug);
    if let Ok(conn) = open_db() {
        for variant in slug_variants(&slug) {
            if let Ok(html) = conn.query_row(
                "SELECT html FROM doc_pages WHERE slug = ?1 AND (path = ?2 OR path = ?3 OR path = ?4 OR path = ?5)",
                params![variant, clean, doc_path, clean.trim_end_matches('/'), format!("{clean}.html")],
                |row| row.get::<_, String>(0),
            ) {
                if !html.is_empty() {
                    let enhancement = conn
                        .query_row(
                            "SELECT custom_tags, terms_json, summary, highlights_json FROM doc_enhancements WHERE slug = ?1 AND (doc_path = ?2 OR doc_path = ?3)",
                            params![variant, clean, doc_path],
                            |row| {
                                Ok(json!({
                                    "custom_tags": serde_json::from_str::<Value>(&row.get::<_, String>(0)?).unwrap_or(json!([])),
                                    "terms": serde_json::from_str::<Value>(&row.get::<_, String>(1)?).unwrap_or(json!([])),
                                    "summary": row.get::<_, String>(2)?,
                                    "highlights": serde_json::from_str::<Value>(&row.get::<_, String>(3)?).unwrap_or(json!([]))
                                }))
                            },
                        )
                        .ok();
                    return json!({ "slug": slug, "path": doc_path, "html": html, "enhancement": enhancement });
                }
            }
        }
    }
    let db = match cached_db(&slug) {
        Ok(data) => data,
        Err(message) => return err(message),
    };
    let object = db.as_object();
    let Some(object) = object else {
        return err("That doc set has no pages");
    };
    let mut html = None;
    for key in [clean.as_str(), doc_path.as_str(), clean.trim_end_matches('/'), &format!("{clean}.html")] {
        if let Some(found) = object.get(key) {
            html = Some(found.clone());
            break;
        }
    }
    if html.is_none() {
        let lower = clean.to_lowercase();
        html = object.iter().find(|(key, _)| key.to_lowercase() == lower).map(|(_, value)| value.clone());
    }
    let html = match html {
        Some(Value::String(value)) => value,
        Some(Value::Object(map)) => map.get("content").or_else(|| map.get("html")).and_then(|v| v.as_str()).unwrap_or("").to_string(),
        _ => String::new(),
    };
    if html.is_empty() {
        return err(format!("Article '{doc_path}' not found in docset '{slug}'"));
    }
    if let Ok(conn) = open_db() {
        let _ = conn.execute(
            "INSERT OR REPLACE INTO doc_pages (slug, path, html) VALUES (?1, ?2, ?3)",
            params![slug, doc_path, html],
        );
    }
    json!({ "slug": slug, "path": doc_path, "html": html, "enhancement": Value::Null })
}

fn docs_download(payload: &Value) -> Value {
    let slug = text(payload, "slug");
    if slug.trim().is_empty() {
        return err("Missing slug");
    }
    let trimmed = slug.trim();
    let dir = docs_dir().join(trimmed);
    if fs::create_dir_all(&dir).is_err() {
        return err("Could not create the doc folder");
    }
    let index_url = format!("https://documents.devdocs.io/{trimmed}/index.json");
    let db_url = format!("https://documents.devdocs.io/{trimmed}/db.json");
    let index = match http_get(&index_url) {
        Ok(bytes) => bytes,
        Err(message) => return err(message),
    };
    let db = match http_get(&db_url) {
        Ok(bytes) => bytes,
        Err(message) => return err(message),
    };
    if fs::write(dir.join("index.json"), &index).is_err() || fs::write(dir.join("db.json"), &db).is_err() {
        return err("Could not save the doc set");
    }
    if let Ok(mut guard) = DB_CACHE.lock() {
        if let Some(cache) = guard.as_mut() {
            cache.remove(trimmed);
        }
    }
    let _ = index_docset_into_sqlite(trimmed);
    json!({ "status": "ok", "slug": trimmed, "path": dir.to_string_lossy() })
}

fn file_summary(payload: &Value) -> Value {
    let path = if text(payload, "path").is_empty() { text(payload, "filename") } else { text(payload, "path") };
    if path.is_empty() {
        return err("Missing path");
    }
    let full = match inside(&path) {
        Ok(found) => found,
        Err(message) => return err(message),
    };
    if !full.is_file() {
        return err("File not found");
    }
    let content = match fs::read_to_string(&full) {
        Ok(value) => value.chars().take(12000).collect::<String>(),
        Err(error) => return err(error.to_string()),
    };
    let name = full.file_name().and_then(|item| item.to_str()).unwrap_or("file");
    let mut markdown = offline_summary(name, &content);
    let mut source = "offline";
    let token = text(payload, "token");
    let local_model = text(payload, "local_model");
    if !content.trim().is_empty() && (!token.is_empty() || !local_model.is_empty() || cli_exists("agy") || cli_exists("claude") || ollama_running()) {
        let prompt = format!(
            "Explain this source file in plain English Markdown. Highlight the key functions, architecture, and what the developer should read in documentation next. Do not rewrite the file and do not invent behavior that is not in the text.\n\n{}",
            content.chars().take(8000).collect::<String>()
        );
        match run_ai_prompt(&prompt, &token, &local_model) {
            Ok((summary_text, src)) => {
                markdown = summary_text;
                source = src;
                append_ai_audit_log(&text(payload, "folder"), src, "file_summary", &path);
            }
            Err(message) => markdown.push_str(&format!("\n\nAI summary unavailable ({message}). The offline notes above are from the file itself.\n")),
        }
    }
    json!({ "status": "ok", "path": path, "markdown": markdown, "source": source })
}

fn assist_reply(payload: &Value) -> Value {
    let question = text(payload, "text");
    let project = text(payload, "project");
    let token = text(payload, "token");
    let local_model = text(payload, "local_model");
    let doc_slug = text(payload, "doc_slug");
    let doc_path = text(payload, "doc_path");
    let (_ai_count, _coding_secs, _keys, share, allowed) = compute_ai_share();
    let pct = (share * 100.0).round();

    let cap_instruction = if allowed {
        "Help is inside the 30% Hack Club cap. You may give brief conceptual hints, point to documentation, and suggest small tasks."
    } else {
        "STRICT 30% CAP REACHED — DOCS-ONLY GUIDE MODE: Do NOT write any code snippets. Only point to the exact DevDocs page, highlight phrases, and explain the concept so the user types it themselves."
    };

    let prompt = format!(
        "You are Assist inside The Rule of Thumb (Hack Club Phantom). Project: '{project}'. Active Doc: '{doc_slug}' / '{doc_path}'. \
         AI Share: {pct}% (Cap: 30%). {cap_instruction}\n\
         If you want the UI to switch docs or highlight text, include a JSON block at the end like:\n\
         ```actions\n[{{\"type\":\"open_doc\",\"slug\":\"{doc_slug}\",\"path\":\"...\"}},{{\"type\":\"highlight_text\",\"text\":\"...\"}}]\n```\n\
         User question:\n{question}"
    );

    match run_ai_prompt(&prompt, &token, &local_model) {
        Ok((raw, src)) => {
            append_ai_audit_log(&text(payload, "folder"), src, "assist_reply", &question);
            let mut actions = Value::Array(Vec::new());
            let mut clean_text = raw.clone();
            if let Some(start) = raw.find("```actions") {
                if let Some(end_rel) = raw[start + 10..].find("```") {
                    let json_str = raw[start + 10..start + 10 + end_rel].trim();
                    if let Ok(parsed) = serde_json::from_str::<Value>(json_str) {
                        if parsed.is_array() {
                            actions = parsed;
                        }
                    }
                    clean_text = format!("{}{}", raw[..start].trim(), raw[start + 10 + end_rel + 3..].trim());
                }
            }
            let notice = format!("Provider: {src} · AI Usage: {pct}% / 30%{}", if allowed { "" } else { " (Docs-Only Guide Mode)" });
            json!({
                "source": src,
                "notice": notice,
                "text": clean_text.trim(),
                "actions": actions,
                "ai_share": share,
                "allowed": allowed
            })
        }
        Err(_) => {
            let notice = format!("Offline Guide Mode · AI Usage: {pct}% / 30% (Connect agy, claude, Ollama, or Gemini key in Settings)");
            json!({
                "source": "offline",
                "notice": notice,
                "text": format!("I am running offline and do not modify your files.\n\nThe cap is 30% (currently {pct}%). Open the matching DevDocs page and type the solution yourself.\n\n{question}"),
                "actions": [],
                "ai_share": share,
                "allowed": allowed
            })
        }
    }
}

fn run_git(dir: &Path, args: &[&str]) -> Result<std::process::Output, String> {
    Command::new("git").args(args).current_dir(dir).output().map_err(|error| error.to_string())
}

fn git_action(payload: &Value) -> Value {
    let folder = text(payload, "folder");
    let root = match inside(&folder) {
        Ok(path) if path.is_dir() => path,
        _ => return err("Project folder is not on disk"),
    };
    let action = text(payload, "action");
    if !["status", "diff", "add", "commit", "pull", "push", "branch"].contains(&action.as_str()) {
        return err("That git action is not available");
    }
    if action == "status" || action == "branch" {
        let output = match run_git(&root, &["status", "--porcelain=v1", "-b"]) {
            Ok(value) => value,
            Err(message) => return err(message),
        };
        let stdout = String::from_utf8_lossy(&output.stdout).to_string();
        let mut lines = stdout.lines();
        let head = lines.next().unwrap_or("").trim_start_matches("## ").to_string();
        let branch = head.split("...").next().unwrap_or("").trim().to_string();
        let ahead = head.split("ahead ").nth(1).and_then(|item| item.split([',', ']']).next()).and_then(|item| item.trim().parse::<i64>().ok()).unwrap_or(0);
        let behind = head.split("behind ").nth(1).and_then(|item| item.split(']').next()).and_then(|item| item.trim().parse::<i64>().ok()).unwrap_or(0);
        let remote = run_git(&root, &["remote"]).ok().map(|item| String::from_utf8_lossy(&item.stdout).lines().next().unwrap_or("").to_string()).unwrap_or_default();
        let files: Vec<Value> = lines.filter(|line| line.len() >= 4).map(|line| json!({ "code": &line[..2], "path": &line[3..] })).collect();
        return json!({ "status": "ok", "branch": branch, "ahead": ahead, "behind": behind, "remote": remote, "files": files });
    }
    let rel = text(payload, "path");
    if (action == "diff" || action == "add") && (rel.is_empty() || rel.contains("..") || rel.contains(':') || rel.starts_with('/')) {
        return err("Pick a file inside the project");
    }
    if action == "diff" {
        let cached = run_git(&root, &["diff", "--cached", "--", &rel]).map(|item| String::from_utf8_lossy(&item.stdout).to_string()).unwrap_or_default();
        let work = run_git(&root, &["diff", "--", &rel]).map(|item| String::from_utf8_lossy(&item.stdout).to_string()).unwrap_or_default();
        let diff = format!("{cached}{work}");
        return json!({ "status": "ok", "diff": if diff.trim().is_empty() { "No changes in this file.".into() } else { diff.chars().take(20000).collect::<String>() } });
    }
    if action == "add" {
        let output = match run_git(&root, &["add", "--", &rel]) {
            Ok(value) => value,
            Err(message) => return err(message),
        };
        if !output.status.success() {
            return err(String::from_utf8_lossy(&output.stderr).to_string());
        }
        return json!({ "status": "ok", "text": "Staged." });
    }
    if action == "commit" {
        let message = text(payload, "message");
        if message.trim().is_empty() || message.len() > 500 {
            return err("Write a commit message");
        }
        let output = match run_git(&root, &["commit", "-m", message.trim()]) {
            Ok(value) => value,
            Err(message) => return err(message),
        };
        let text_out = format!("{}{}", String::from_utf8_lossy(&output.stdout), String::from_utf8_lossy(&output.stderr));
        if !output.status.success() {
            return err(if text_out.trim().is_empty() { "Commit did not run".into() } else { text_out.trim().to_string() });
        }
        return json!({ "status": "ok", "text": text_out.chars().take(500).collect::<String>() });
    }
    let remote = run_git(&root, &["remote"]).ok().map(|item| String::from_utf8_lossy(&item.stdout).to_string()).unwrap_or_default();
    if remote.trim().is_empty() {
        return err("This project has no remote. Pull and push need one already set up.");
    }
    let verb = if action == "pull" { "pull" } else { "push" };
    let output = match run_git(&root, &[verb]) {
        Ok(value) => value,
        Err(message) => return err(message),
    };
    let text_out = format!("{}{}", String::from_utf8_lossy(&output.stdout), String::from_utf8_lossy(&output.stderr));
    if !output.status.success() {
        return err(if text_out.trim().is_empty() { "Git could not reach the remote".into() } else { text_out.trim().to_string() });
    }
    json!({ "status": "ok", "text": if text_out.trim().is_empty() { "Done.".into() } else { text_out.chars().take(500).collect::<String>() } })
}

fn collect_files(dir: &Path, filepaths: &mut Vec<String>) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    let mut dirs = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if [".git", "__pycache__", ".venv", "node_modules", "target"].contains(&name.as_str()) {
            continue;
        }
        let path = entry.path();
        if path.is_dir() {
            dirs.push(path);
        } else if let Ok(rel) = path.strip_prefix(root()) {
            filepaths.push(rel.to_string_lossy().replace('\\', "/"));
        }
    }
    for dir in dirs {
        collect_files(&dir, filepaths);
    }
}

fn list_files(payload: &Value) -> Value {
    let sub = text(payload, "subpath");
    let start = match inside(&sub) {
        Ok(path) if path.is_dir() => path,
        _ => return err("That folder is not on disk"),
    };
    let mut filepaths = Vec::new();
    collect_files(&start, &mut filepaths);
    json!({ "filepaths": filepaths })
}

fn vscode_pulse(payload: &Value) -> Value {
    let folder = text(payload, "folder");
    let root_path = match inside(&folder) {
        Ok(path) if path.is_dir() => path,
        _ => return err("Project folder is not on disk"),
    };
    let listed = Command::new("tasklist").args(["/FI", "IMAGENAME eq Code.exe"]).output();
    let vscode = listed.ok().map(|item| String::from_utf8_lossy(&item.stdout).contains("Code.exe")).unwrap_or(false);
    let newest = newest_mtime(&root_path);
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map(|item| item.as_secs()).unwrap_or(0);
    let fresh = newest > 0 && now.saturating_sub(newest) < 180;
    json!({ "status": "ok", "vscode": vscode, "active": vscode && fresh, "folder": folder })
}

fn newest_mtime(dir: &Path) -> u64 {
    let Ok(entries) = fs::read_dir(dir) else { return 0 };
    let mut newest = 0u64;
    let mut dirs = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if [".git", "node_modules", "target", "__pycache__"].contains(&name.as_str()) {
            continue;
        }
        let path = entry.path();
        if path.is_dir() {
            dirs.push(path);
        } else if let Ok(meta) = entry.metadata() {
            if let Ok(modified) = meta.modified() {
                if let Ok(age) = modified.duration_since(UNIX_EPOCH) {
                    newest = newest.max(age.as_secs());
                }
            }
        }
    }
    for dir in dirs {
        newest = newest.max(newest_mtime(&dir));
    }
    newest
}

fn project_folder(name: &str) -> String {
    let mut safe = String::new();
    for ch in name.chars() {
        if ch.is_ascii_alphanumeric() || ch == '.' || ch == '_' || ch == '-' {
            safe.push(ch);
        } else if !safe.ends_with('-') {
            safe.push('-');
        }
    }
    let safe = safe.trim_matches('-');
    format!("projects/{}", if safe.is_empty() { "project" } else { safe })
}

pub fn dispatch(cmd: &str, payload: &Value) -> Value {
    match cmd {
        "read" => {
            let filename = text(payload, "filename");
            let path = match inside(&filename) {
                Ok(path) => path,
                Err(message) => return err(message),
            };
            match fs::read_to_string(path) {
                Ok(content) => json!({ "filename": filename, "content": content }),
                Err(_) => err(format!("File '{filename}' not found")),
            }
        }
        "write" => {
            let file_path = text(payload, "file_path");
            let content = payload.get("content").and_then(|item| item.as_str());
            if file_path.is_empty() || content.is_none() {
                return err("Missing file_path or content");
            }
            let path = match inside(&file_path) {
                Ok(path) => path,
                Err(message) => return err(message),
            };
            if let Some(parent) = path.parent() {
                let _ = fs::create_dir_all(parent);
            }
            match fs::write(path, content.unwrap_or("")) {
                Ok(()) => json!({ "status": "ok", "message": format!("Data successfully written into '{file_path}'") }),
                Err(error) => err(error.to_string()),
            }
        }
        "list" => list_files(payload),
        "docs_installed" => {
            let installed = fs::read_dir(docs_dir()).map(|entries| {
                entries.flatten().filter(|entry| entry.path().is_dir()).map(|entry| entry.file_name().to_string_lossy().to_string()).collect::<Vec<_>>()
            }).unwrap_or_default();
            json!({ "installed": installed })
        }
        "docs_available" => match http_get("https://devdocs.io/docs.json") {
            Ok(bytes) => match serde_json::from_slice::<Vec<Value>>(&bytes) {
                Ok(docs) => json!({ "docs": docs.into_iter().map(|doc| json!({
                    "name": doc.get("name"), "slug": doc.get("slug"), "type": doc.get("type"),
                    "links": doc.get("links"), "release": doc.get("release"), "db_size": doc.get("db_size"),
                    "attribution": doc.get("attribution")
                })).collect::<Vec<_>>() }),
                Err(error) => err(error.to_string()),
            },
            Err(message) => err(message),
        },
        "docs_download" => docs_download(payload),
        "docs_search" => docs_search(payload),
        "docs_get" => docs_get(payload),
        "audit_log" => {
            let tool = text(payload, "tool_name");
            if tool.is_empty() {
                return err("Missing tool_name");
            }
            match open_db() {
                Ok(conn) => match conn.execute("INSERT INTO ai_logs (tool_name, action, notes) VALUES (?1, ?2, ?3)", params![tool, text(payload, "action"), text(payload, "notes")]) {
                    Ok(_) => json!({ "status": "ok", "id": conn.last_insert_rowid() }),
                    Err(error) => err(error.to_string()),
                },
                Err(message) => err(message),
            }
        }
        "audit_stats" => match open_db() {
            Ok(conn) => {
                let ai_count: i64 = conn.query_row("SELECT COUNT(*) FROM ai_logs", [], |row| row.get(0)).unwrap_or(0);
                let coding_seconds: i64 = conn.query_row("SELECT COALESCE(SUM(duration_seconds), 0) FROM coding_sessions", [], |row| row.get(0)).unwrap_or(0);
                let mut recent = Vec::new();
                if let Ok(mut stmt) = conn.prepare("SELECT id, timestamp, tool_name, action, notes FROM ai_logs ORDER BY id DESC LIMIT 10") {
                    if let Ok(rows) = stmt.query_map([], |row| Ok(json!({ "id": row.get::<_, i64>(0)?, "timestamp": row.get::<_, String>(1)?, "tool_name": row.get::<_, String>(2)?, "action": row.get::<_, String>(3)?, "notes": row.get::<_, String>(4)? }))) {
                        for row in rows.flatten() {
                            recent.push(row);
                        }
                    }
                }
                json!({ "total_ai_requests": ai_count, "total_coding_seconds": coding_seconds, "total_coding_hours": (coding_seconds as f64) / 3600.0, "recent_logs": recent })
            }
            Err(message) => err(message),
        },
        "session_record" => {
            let seconds = payload.get("duration_seconds").and_then(|item| item.as_i64()).or_else(|| text(payload, "duration_seconds").parse().ok());
            let Some(seconds) = seconds else { return err("duration_seconds must be an integer"); };
            if seconds < 0 {
                return err("duration_seconds must be zero or greater");
            }
            let name = if text(payload, "project_name").is_empty() { "Project 1".into() } else { text(payload, "project_name") };
            let end = Local::now();
            let start = end - chrono::Duration::seconds(seconds);
            match open_db() {
                Ok(conn) => match conn.execute(
                    "INSERT INTO coding_sessions (start_time, end_time, duration_seconds, project_name) VALUES (?1, ?2, ?3, ?4)",
                    params![start.format("%Y-%m-%d %H:%M:%S").to_string(), end.format("%Y-%m-%d %H:%M:%S").to_string(), seconds, name],
                ) {
                    Ok(_) => json!({ "status": "ok", "id": conn.last_insert_rowid(), "duration_seconds": seconds, "project_name": name, "message": "Coding session logged successfully" }),
                    Err(error) => err(error.to_string()),
                },
                Err(message) => err(message),
            }
        }
        "sessions_list" => match open_db() {
            Ok(conn) => {
                let mut sessions = Vec::new();
                if let Ok(mut stmt) = conn.prepare("SELECT id, start_time, end_time, duration_seconds, project_name FROM coding_sessions ORDER BY id DESC LIMIT 30") {
                    if let Ok(rows) = stmt.query_map([], |row| Ok(json!({ "id": row.get::<_, i64>(0)?, "start_time": row.get::<_, String>(1)?, "end_time": row.get::<_, String>(2)?, "duration_seconds": row.get::<_, i64>(3)?, "project_name": row.get::<_, String>(4)? }))) {
                        for row in rows.flatten() { sessions.push(row); }
                    }
                }
                let total: i64 = conn.query_row("SELECT COALESCE(SUM(duration_seconds), 0) FROM coding_sessions", [], |row| row.get(0)).unwrap_or(0);
                json!({ "sessions": sessions, "total_coding_seconds": total })
            }
            Err(message) => err(message),
        },
        "telemetry_record" => {
            let count = payload.get("key_count").and_then(|item| item.as_i64()).unwrap_or(0);
            if count <= 0 {
                return json!({ "status": "ok", "stored": 0 });
            }
            match open_db() {
                Ok(conn) => {
                    if let Err(error) = conn.execute("INSERT INTO typing_events (timestamp, key_count, source) VALUES (?1, ?2, ?3)", params![now_stamp(), count, if text(payload, "source").is_empty() { "typing".into() } else { text(payload, "source") }]) {
                        return err(error.to_string());
                    }
                    let total: i64 = conn.query_row("SELECT COALESCE(SUM(key_count), 0) FROM typing_events", [], |row| row.get(0)).unwrap_or(0);
                    json!({ "status": "ok", "stored": count, "total_keystrokes": total })
                }
                Err(message) => err(message),
            }
        }
        "telemetry_stats" => match open_db() {
            Ok(conn) => {
                let total: i64 = conn.query_row("SELECT COALESCE(SUM(key_count), 0) FROM typing_events", [], |row| row.get(0)).unwrap_or(0);
                json!({ "total_keystrokes": total, "typing_time": { "logic": "pending", "file": "backend/logic.py", "function": "typing_seconds_from_keystrokes" } })
            }
            Err(message) => err(message),
        },
        "errors_analyze" => errors_analyze(payload),
        "errors_list" => match open_db() {
            Ok(conn) => {
                let mut errors = Vec::new();
                if let Ok(mut stmt) = conn.prepare("SELECT id, timestamp, raw_text, match_json FROM error_reports ORDER BY id DESC LIMIT 20") {
                    if let Ok(rows) = stmt.query_map([], |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?, row.get::<_, String>(2)?, row.get::<_, String>(3)?))) {
                        for row in rows.flatten() {
                            let parsed = serde_json::from_str::<Value>(&row.3).unwrap_or(Value::Null);
                            errors.push(json!({ "id": row.0, "timestamp": row.1, "raw_text": row.2, "match": parsed }));
                        }
                    }
                }
                json!({ "errors": errors })
            }
            Err(message) => err(message),
        },
        "tasks_add" => {
            let title = text(payload, "title");
            if title.trim().is_empty() {
                return err("Missing title");
            }
            match open_db() {
                Ok(conn) => match conn.execute("INSERT INTO tasks (timestamp, title, detail, source, status) VALUES (?1, ?2, ?3, ?4, 'open')", params![now_stamp(), title.trim(), text(payload, "detail"), if text(payload, "source").is_empty() { "you".into() } else { text(payload, "source") }]) {
                    Ok(_) => json!({ "status": "ok", "id": conn.last_insert_rowid() }),
                    Err(error) => err(error.to_string()),
                },
                Err(message) => err(message),
            }
        }
        "tasks_list" => match open_db() {
            Ok(conn) => {
                let mut tasks = Vec::new();
                if let Ok(mut stmt) = conn.prepare("SELECT id, timestamp, title, detail, source, status FROM tasks ORDER BY id DESC LIMIT 40") {
                    if let Ok(rows) = stmt.query_map([], |row| Ok(json!({ "id": row.get::<_, i64>(0)?, "timestamp": row.get::<_, String>(1)?, "title": row.get::<_, String>(2)?, "detail": row.get::<_, String>(3)?, "source": row.get::<_, String>(4)?, "status": row.get::<_, String>(5)? }))) {
                        for row in rows.flatten() { tasks.push(row); }
                    }
                }
                json!({ "tasks": tasks })
            }
            Err(message) => err(message),
        },
        "tasks_update" => {
            let status = text(payload, "status");
            if status != "open" && status != "done" {
                return err("status must be open or done");
            }
            let id = payload.get("task_id").and_then(|item| item.as_i64());
            let Some(id) = id else { return err("task_id must be an integer"); };
            match open_db() {
                Ok(conn) => match conn.execute("UPDATE tasks SET status = ?1 WHERE id = ?2", params![status, id]) {
                    Ok(updated) => json!({ "status": "ok", "updated": updated }),
                    Err(error) => err(error.to_string()),
                },
                Err(message) => err(message),
            }
        }
        "rule_status" => {
            let (ai_count, coding_seconds, keystroke_count, ai_share, allowed) = compute_ai_share();
            let percent = (ai_share * 100.0).round();
            json!({
                "ai_count": ai_count,
                "coding_seconds": coding_seconds,
                "keystroke_count": keystroke_count,
                "decision": {
                    "logic": "ready",
                    "result": {
                        "ai_share": ai_share,
                        "percent": percent,
                        "limit": 0.30,
                        "allowed": allowed,
                        "note": if allowed {
                            format!("AI usage is {percent}% (under 30% Hack Club cap).")
                        } else {
                            format!("AI usage reached {percent}% — Docs-Only Guide Mode active.")
                        }
                    }
                }
            })
        }
        "projects_list" => match open_db() {
            Ok(conn) => {
                let mut projects = Vec::new();
                if let Ok(mut stmt) = conn.prepare("SELECT id, timestamp, name, tags, slugs FROM projects ORDER BY id DESC") {
                    if let Ok(rows) = stmt.query_map([], |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?, row.get::<_, String>(2)?, row.get::<_, String>(3)?, row.get::<_, String>(4)?))) {
                        for row in rows.flatten() {
                            projects.push(json!({
                                "id": row.0, "timestamp": row.1, "name": row.2,
                                "tags": serde_json::from_str::<Value>(&row.3).unwrap_or(json!([])),
                                "slugs": serde_json::from_str::<Value>(&row.4).unwrap_or(json!([])),
                                "folder": project_folder(&row.2)
                            }));
                        }
                    }
                }
                json!({ "projects": projects })
            }
            Err(message) => err(message),
        },
        "projects_add" => projects_add(payload),
        "git_status" => {
            let mut body = payload.clone();
            if let Some(object) = body.as_object_mut() {
                object.insert("action".into(), json!("status"));
            }
            git_action(&body)
        }
        "git" => git_action(payload),
        "file_summary" => file_summary(payload),
        "assist_reply" => assist_reply(payload),
        "vscode_pulse" => vscode_pulse(payload),
        "hackclub_get_config" => hackclub_get(payload),
        "hackclub_connect" => hackclub_connect(payload),
        "cloud_theme_get" => cloud_get(),
        "cloud_theme_set" => cloud_set(payload),
        "docs_hover_preview" => docs_hover_preview(payload),
        "docs_enhance" => docs_enhance(payload),
        "ai_providers_detect" => ai_providers_detect(),
        "mission_get" => mission_get(payload),
        "mission_align" => mission_align(payload),
        "mission_audit" => mission_audit(payload),
        "practice_templates" => practice_templates(),
        "practice_create" => practice_create(payload),
        "project_hackclub_check" => project_hackclub_check(payload),
        "file_run_local" => file_run_local(payload),
        _ => err(format!("Unknown command: '{cmd}'")),
    }
}

fn practice_templates_data() -> Value {
    json!([
        {
            "id": "python-cli-quiz",
            "title": "Python CLI Quiz",
            "language": "python",
            "doc_slug": "python~3.13",
            "difficulty": "Beginner",
            "summary": "Build an interactive terminal quiz with scoring, input validation, and JSON question loading — 100% offline.",
            "starter_file": "main.py",
            "files": [
                {
                    "path": "main.py",
                    "content": "# Python CLI Quiz (Practice Project)\n# Goal: Load questions, ask the user, track score, and handle bad input.\n\nquestions = [\n    {\"q\": \"What keyword defines a function in Python?\", \"a\": \"def\"},\n    {\"q\": \"What built-in reads text from stdin?\", \"a\": \"input\"},\n    {\"q\": \"Which data structure stores key-value pairs?\", \"a\": \"dict\"},\n]\n\ndef run_quiz():\n    score = 0\n    for idx, item in enumerate(questions, start=1):\n        print(f\"\\nQ{idx}: {item['q']}\")\n        # TODO: read user answer with input(), compare case-insensitively, and update score\n        answer = \"\"\n        if answer == item[\"a\"]:\n            score += 1\n            print(\"Correct!\")\n        else:\n            print(f\"Expected: {item['a']}\")\n    print(f\"\\nFinal score: {score}/{len(questions)}\")\n\nif __name__ == \"__main__\":\n    run_quiz()\n"
                },
                {
                    "path": "README.md",
                    "content": "# Python CLI Quiz\n\nAn offline practice project built in The Rule of Thumb.\n\n## Challenges\n1. Read user input with `input()` and strip/lowercase it.\n2. Move questions into a separate `questions.json` file.\n3. Add a high-score tracker saved to a local text file.\n"
                }
            ],
            "roadmap": [
                { "phase": "Step 1", "title": "Accept & check user answers", "status": "in_progress", "tasks": ["Use input() inside run_quiz()", "Strip whitespace and lowercase comparison"] },
                { "phase": "Step 2", "title": "Load questions from JSON", "status": "pending", "tasks": ["Create questions.json", "Use json.load() with FileNotFoundError handling"] },
                { "phase": "Step 3", "title": "Persist high score", "status": "pending", "tasks": ["Write best score to highscore.txt", "Display it at the end of each run"] }
            ]
        },
        {
            "id": "sqlite-habit-tracker",
            "title": "SQLite Habit Tracker",
            "language": "sqlite",
            "doc_slug": "sqlite",
            "difficulty": "Intermediate",
            "summary": "Learn SQL tables, INSERT, SELECT, and aggregates offline by building a local habit logger.",
            "starter_file": "schema.sql",
            "files": [
                {
                    "path": "schema.sql",
                    "content": "-- SQLite Habit Tracker (Practice Project)\n-- Use the offline SQLite Docs tab to look up CREATE TABLE, INSERT, and GROUP BY.\n\nCREATE TABLE IF NOT EXISTS habits (\n    id INTEGER PRIMARY KEY AUTOINCREMENT,\n    name TEXT NOT NULL,\n    created_at TEXT DEFAULT CURRENT_TIMESTAMP\n);\n\n-- TODO: Create a habit_logs table linking to habits(id) with a logged_date column.\n"
                },
                {
                    "path": "README.md",
                    "content": "# SQLite Habit Tracker\n\nPractice relational schemas and queries completely offline.\n\n## Challenges\n1. Create `habit_logs` with a `FOREIGN KEY` referencing `habits(id)`.\n2. Write a `SELECT` query counting completions per habit using `GROUP BY`.\n3. Write a Python script using `sqlite3` to insert and list habits.\n"
                }
            ],
            "roadmap": [
                { "phase": "Step 1", "title": "Design the tables", "status": "in_progress", "tasks": ["Add habit_logs table in schema.sql", "Add FOREIGN KEY constraint"] },
                { "phase": "Step 2", "title": "Write queries", "status": "pending", "tasks": ["Insert sample habits", "Query counts with GROUP BY"] },
                { "phase": "Step 3", "title": "Wrap with a CLI", "status": "pending", "tasks": ["Create tracker.py using built-in sqlite3", "Add list and log commands"] }
            ]
        },
        {
            "id": "js-todo-cli",
            "title": "JavaScript Task Runner",
            "language": "javascript",
            "doc_slug": "javascript",
            "difficulty": "Beginner",
            "summary": "Practice modern JS arrays, objects, JSON, and file persistence using Node with zero dependencies.",
            "starter_file": "index.js",
            "files": [
                {
                    "path": "index.js",
                    "content": "// JavaScript Task Runner (Practice Project)\n// Run this right inside The Rule of Thumb with the Run button!\n\nconst tasks = [\n  { id: 1, title: \"Read array.prototype.filter in Docs\", done: false },\n  { id: 2, title: \"Implement toggleTask(id)\", done: false },\n];\n\nfunction listTasks() {\n  for (const t of tasks) {\n    console.log(`[${t.done ? \"x\" : \" \"}] #${t.id} ${t.title}`);\n  }\n}\n\n// TODO: Implement addTask(title) and toggleTask(id)\nlistTasks();\n"
                },
                {
                    "path": "README.md",
                    "content": "# JavaScript Task Runner\n\nOffline JS practice using Node.\n\n## Challenges\n1. Implement `addTask(title)`.\n2. Implement `toggleTask(id)` using `.find()`.\n3. Filter completed vs open tasks with `.filter()`.\n"
                }
            ],
            "roadmap": [
                { "phase": "Step 1", "title": "Core task functions", "status": "in_progress", "tasks": ["Write addTask(title)", "Write toggleTask(id)"] },
                { "phase": "Step 2", "title": "Filtering & summaries", "status": "pending", "tasks": ["Print open vs done counts using .filter()"] },
                { "phase": "Step 3", "title": "Save to disk", "status": "pending", "tasks": ["Use node:fs to persist tasks.json"] }
            ]
        },
        {
            "id": "html-portfolio",
            "title": "Offline Hack Club Portfolio",
            "language": "html",
            "doc_slug": "html",
            "difficulty": "Beginner",
            "summary": "Build a clean personal portfolio page ready to ship on GitHub Pages for Hack Club.",
            "starter_file": "index.html",
            "files": [
                {
                    "path": "index.html",
                    "content": "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n  <meta charset=\"UTF-8\" />\n  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\" />\n  <title>My Hack Club Portfolio</title>\n  <style>\n    body { font-family: system-ui, sans-serif; background: #0f1117; color: #eee; max-width: 720px; margin: 3rem auto; padding: 0 1rem; }\n    h1 { color: #ec3750; }\n  </style>\n</head>\n<body>\n  <h1>Hello, I'm building offline!</h1>\n  <p>TODO: Add your bio, projects list, and links to GitHub &amp; Scrapbook.</p>\n</body>\n</html>\n"
                },
                {
                    "path": "README.md",
                    "content": "# Offline Hack Club Portfolio\n\nBuild and style a personal portfolio using semantic HTML and CSS.\n"
                }
            ],
            "roadmap": [
                { "phase": "Step 1", "title": "Semantic HTML layout", "status": "in_progress", "tasks": ["Add header, main, section, and footer elements"] },
                { "phase": "Step 2", "title": "Project cards", "status": "pending", "tasks": ["Create a responsive CSS Grid of your projects"] },
                { "phase": "Step 3", "title": "Ship to GitHub Pages", "status": "pending", "tasks": ["Commit and push to GitHub", "Enable Pages on main"] }
            ]
        }
    ])
}

fn practice_templates() -> Value {
    json!({ "templates": practice_templates_data() })
}

fn practice_create(payload: &Value) -> Value {
    let template_id = text(payload, "template_id");
    let custom_name = text(payload, "name");
    let list = practice_templates_data();
    let Some(tpl) = list
        .as_array()
        .and_then(|arr| arr.iter().find(|item| item.get("id").and_then(|v| v.as_str()) == Some(template_id.as_str())))
    else {
        return err("Unknown practice template");
    };

    let title = if custom_name.trim().is_empty() {
        tpl.get("title").and_then(|v| v.as_str()).unwrap_or("Practice Project").to_string()
    } else {
        custom_name.trim().to_string()
    };
    let lang = tpl.get("language").and_then(|v| v.as_str()).unwrap_or("python").to_string();
    let slug = tpl.get("doc_slug").and_then(|v| v.as_str()).unwrap_or(&lang).to_string();

    let created = projects_add(&json!({ "name": title, "tags": lang }));
    if created.get("error").is_some() {
        return created;
    }
    let project_id = created.get("id").and_then(|v| v.as_i64()).unwrap_or(0);
    let folder = created.get("folder").and_then(|v| v.as_str()).unwrap_or("");
    let full = root().join(folder);
    let mut mindmap = Vec::new();

    if let Some(files) = tpl.get("files").and_then(|v| v.as_array()) {
        for f in files {
            let rel = f.get("path").and_then(|v| v.as_str()).unwrap_or("");
            let content = f.get("content").and_then(|v| v.as_str()).unwrap_or("");
            if !rel.is_empty() {
                let dest = full.join(rel);
                if let Some(parent) = dest.parent() {
                    let _ = fs::create_dir_all(parent);
                }
                let _ = fs::write(dest, content);
                mindmap.push(json!({ "path": rel, "purpose": "Practice starter file", "status": "active" }));
            }
        }
    }

    let decl_path = full.join("AI_DECLARATION.md");
    if !decl_path.exists() {
        let _ = fs::write(
            decl_path,
            format!("# AI Declaration — {title}\n\nThis project was started from an offline practice template in The Rule of Thumb.\nAll solution code is written by hand with AI capped at 30% guidance.\n"),
        );
        mindmap.push(json!({ "path": "AI_DECLARATION.md", "purpose": "Hack Club AI transparency log", "status": "done" }));
    }

    let roadmap = tpl.get("roadmap").cloned().unwrap_or(json!([]));
    if let Ok(conn) = open_db() {
        let _ = conn.execute(
            "INSERT OR REPLACE INTO project_missions (project_id, idea, alignment_json, roadmap_json, mindmap_json, audit_summary, aligned, updated_at) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, CURRENT_TIMESTAMP)",
            params![
                project_id,
                tpl.get("summary").and_then(|v| v.as_str()).unwrap_or(""),
                json!([{ "role": "ai", "text": format!("Practice template '{title}' is ready offline. Open {slug} docs and start Step 1!") }]).to_string(),
                roadmap.to_string(),
                Value::Array(mindmap).to_string(),
                format!("Starter practice project created with {} docs ready.", slug)
            ],
        );
        if let Some(phases) = roadmap.as_array() {
            if let Some(first_tasks) = phases.first().and_then(|p| p.get("tasks")).and_then(|t| t.as_array()) {
                for task in first_tasks {
                    if let Some(task_title) = task.as_str() {
                        let _ = conn.execute(
                            "INSERT INTO tasks (timestamp, title, detail, source, status) VALUES (?1, ?2, ?3, 'practice', 'open')",
                            params![now_stamp(), task_title, title],
                        );
                    }
                }
            }
        }
    }

    let starter_file = format!("{}/{}", folder.replace('\\', "/"), tpl.get("starter_file").and_then(|v| v.as_str()).unwrap_or("README.md"));
    json!({
        "status": "ok",
        "id": project_id,
        "name": title,
        "tags": [lang],
        "slugs": [slug],
        "folder": folder,
        "starter_file": starter_file
    })
}

fn project_hackclub_check(payload: &Value) -> Value {
    let folder = text(payload, "folder");
    let full = match inside(&folder) {
        Ok(p) if p.is_dir() => p,
        _ => return err("Project folder is not on disk"),
    };
    let has_readme = full.join("README.md").is_file() || full.join("readme.md").is_file();
    let has_ai_decl = full.join("AI_DECLARATION.md").is_file()
        || full.join("docs").join("AI_DECLARATION.md").is_file();
    let has_git = full.join(".git").is_dir();
    let remote = if has_git {
        run_git(&full, &["remote"])
            .ok()
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
            .unwrap_or_default()
    } else {
        String::new()
    };
    let commit_count: i64 = if has_git {
        run_git(&full, &["rev-list", "--count", "HEAD"])
            .ok()
            .and_then(|o| String::from_utf8_lossy(&o.stdout).trim().parse().ok())
            .unwrap_or(0)
    } else {
        0
    };
    let hc = hackclub_get(&json!({}));
    let connected = hc.get("connected").and_then(|v| v.as_bool()).unwrap_or(false);
    let (_ai_count, _coding_secs, _keys, share, allowed) = compute_ai_share();
    let pct = (share * 100.0).round();

    let items = json!([
        { "id": "readme", "label": "README.md present", "ok": has_readme, "hint": "Create a README.md explaining what your project does and how to run it." },
        { "id": "ai_decl", "label": "AI_DECLARATION.md present", "ok": has_ai_decl, "hint": "Document honestly how AI was used on this project." },
        { "id": "git", "label": "Git repository initialized", "ok": has_git, "hint": "Git tracks incremental human coding progress for reviewers." },
        { "id": "commits", "label": format!("Commits recorded ({commit_count})"), "ok": commit_count >= 1, "hint": "Make clean, descriptive commits as you finish each step." },
        { "id": "remote", "label": "GitHub remote configured", "ok": !remote.is_empty(), "hint": "Add a GitHub remote so Phantom reviewers can inspect your code." },
        { "id": "hackclub", "label": "Hack Club Scrapbook connected", "ok": connected, "hint": "Connect your Hack Club username in Settings or the Mission card." },
        { "id": "cap", "label": format!("AI share under 30% ({pct}%)"), "ok": allowed, "hint": "Log more manual coding time and keystrokes to stay inside the 30% cap." }
    ]);

    json!({
        "status": "ok",
        "folder": folder,
        "has_readme": has_readme,
        "has_ai_declaration": has_ai_decl,
        "has_git": has_git,
        "commit_count": commit_count,
        "remote": remote,
        "hackclub_connected": connected,
        "ai_percent": pct,
        "ai_allowed": allowed,
        "checks": items
    })
}

fn file_run_local(payload: &Value) -> Value {
    let rel = text(payload, "path");
    if rel.is_empty() {
        return err("Open a file first");
    }
    let full = match inside(&rel) {
        Ok(p) if p.is_file() => p,
        _ => return err("File not found inside workspace"),
    };
    let ext = full
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();
    let cwd = full.parent().unwrap_or_else(|| Path::new("."));
    let output = match ext.as_str() {
        "py" => Command::new("python").arg(&full).current_dir(cwd).output(),
        "js" | "mjs" => Command::new("node").arg(&full).current_dir(cwd).output(),
        _ => return err(format!("Running '.{ext}' files directly isn't configured yet (supports .py and .js).")),
    };
    match output {
        Ok(out) => {
            let stdout = String::from_utf8_lossy(&out.stdout).to_string();
            let stderr = String::from_utf8_lossy(&out.stderr).to_string();
            json!({
                "status": "ok",
                "exit_code": out.status.code().unwrap_or(-1),
                "ok": out.status.success(),
                "stdout": stdout.chars().take(12000).collect::<String>(),
                "stderr": stderr.chars().take(12000).collect::<String>()
            })
        }
        Err(e) => err(format!("Could not run file: {e}")),
    }
}

fn cli_exists(bin: &str) -> bool {
    let checker = if cfg!(windows) { "where" } else { "which" };
    Command::new(checker)
        .arg(bin)
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

fn ollama_running() -> bool {
    ureq::get("http://127.0.0.1:11434/api/tags")
        .timeout(std::time::Duration::from_millis(600))
        .call()
        .is_ok()
}

fn ai_providers_detect() -> Value {
    let agy = cli_exists("agy");
    let claude = cli_exists("claude");
    let ollama = ollama_running();
    let primary = if agy {
        "agy"
    } else if claude {
        "claude"
    } else if ollama {
        "ollama"
    } else {
        "gemini"
    };
    json!({
        "agy": agy,
        "claude": claude,
        "ollama": ollama,
        "primary": primary
    })
}

fn run_local_cli(bin: &str, prompt: &str) -> Result<String, String> {
    let args: Vec<&str> = match bin {
        "agy" => vec!["-p", prompt, "--print-timeout", "45s"],
        "claude" => vec!["-p", prompt],
        _ => vec!["-p", prompt],
    };
    let output = Command::new(bin)
        .args(&args)
        .stdin(std::process::Stdio::null())
        .output()
        .map_err(|e| format!("{bin} failed: {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        return Err(if !stderr.is_empty() { stderr } else { stdout });
    }
    let out = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if out.is_empty() {
        Err(format!("{bin} returned empty output"))
    } else {
        Ok(out)
    }
}

fn run_ollama(prompt: &str, model: &str) -> Result<String, String> {
    let m = if model.trim().is_empty() { "llama3.2" } else { model.trim() };
    let body = json!({ "model": m, "prompt": prompt, "stream": false });
    let resp = ureq::post("http://127.0.0.1:11434/api/generate")
        .set("Content-Type", "application/json")
        .send_json(body)
        .map_err(|e| e.to_string())?;
    let payload: Value = resp.into_json().map_err(|e| e.to_string())?;
    payload
        .get("response")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Ollama returned empty response".to_string())
}

fn run_ai_prompt(prompt: &str, token: &str, local_model: &str) -> Result<(String, &'static str), String> {
    if cli_exists("agy") {
        if let Ok(ans) = run_local_cli("agy", prompt) {
            return Ok((ans, "agy"));
        }
    }
    if cli_exists("claude") {
        if let Ok(ans) = run_local_cli("claude", prompt) {
            return Ok((ans, "claude"));
        }
    }
    if !local_model.trim().is_empty() || ollama_running() {
        if let Ok(ans) = run_ollama(prompt, local_model) {
            return Ok((ans, "ollama"));
        }
    }
    if !token.trim().is_empty() {
        let ans = gemini(token.trim(), prompt)?;
        return Ok((ans, "gemini"));
    }
    Err("No local CLI (agy/claude), Ollama, or Gemini key available.".to_string())
}

fn append_ai_audit_log(project_folder: &str, tool: &str, action: &str, notes: &str) {
    let clean_notes: String = notes
        .replace('\n', " ")
        .replace('\r', " ")
        .replace('|', "/")
        .chars()
        .take(140)
        .collect();
    if let Ok(conn) = open_db() {
        let _ = conn.execute(
            "INSERT INTO ai_logs (tool_name, action, notes) VALUES (?1, ?2, ?3)",
            params![tool, action, clean_notes],
        );
    }
    let target_dir = if !project_folder.trim().is_empty() {
        inside(project_folder).unwrap_or_else(|_| root())
    } else {
        root()
    };
    if !target_dir.is_dir() {
        return;
    }
    let log_path = target_dir.join("AI_USAGE_LOG.md");
    let (_, _, _, share, allowed) = compute_ai_share();
    let pct = (share * 100.0).round();
    let mode = if allowed { "Guidance" } else { "Docs-Only (30% cap)" };
    let header = "# AI Usage Audit Log\n\nAutomatically generated by **The Rule of Thumb** for Hack Club Phantom reviewer transparency.\n\n| Timestamp | Tool | Action | AI Share | Mode | Summary |\n|---|---|---|---|---|---|\n";
    let mut existing = fs::read_to_string(&log_path).unwrap_or_default();
    if existing.trim().is_empty() {
        existing = header.to_string();
    }
    existing.push_str(&format!(
        "| {} | `{}` | `{}` | {}% | {} | {} |\n",
        now_stamp(),
        tool,
        action,
        pct,
        mode,
        clean_notes
    ));
    let _ = fs::write(log_path, existing);
}

fn compute_ai_share() -> (i64, i64, i64, f64, bool) {
    let Ok(conn) = open_db() else {
        return (0, 0, 0, 0.0, true);
    };
    let ai_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM ai_logs", [], |r| r.get(0))
        .unwrap_or(0);
    let coding_seconds: i64 = conn
        .query_row("SELECT COALESCE(SUM(duration_seconds), 0) FROM coding_sessions", [], |r| r.get(0))
        .unwrap_or(0);
    let keystroke_count: i64 = conn
        .query_row("SELECT COALESCE(SUM(key_count), 0) FROM typing_events", [], |r| r.get(0))
        .unwrap_or(0);

    // Human effort units: 1 unit per 40 keystrokes or 60 coding seconds (minimum 3 baseline units)
    let human_units = ((keystroke_count / 40) + (coding_seconds / 60)).max(3) as f64;
    let total = human_units + (ai_count as f64);
    let share = if total > 0.0 { (ai_count as f64) / total } else { 0.0 };
    let allowed = share < 0.30;
    (ai_count, coding_seconds, keystroke_count, (share * 1000.0).round() / 1000.0, allowed)
}

fn docs_hover_preview(payload: &Value) -> Value {
    let slug = text(payload, "slug");
    let doc_path = if text(payload, "doc_path").is_empty() { text(payload, "docPath") } else { text(payload, "doc_path") };
    if slug.is_empty() || doc_path.is_empty() {
        return err("Missing slug or doc_path");
    }
    let clean = doc_path.split('#').next().unwrap_or("").to_string();
    let _ = ensure_docset_indexed(&slug);
    let Ok(conn) = open_db() else {
        return err("Database unavailable");
    };

    for variant in slug_variants(&slug) {
        if let Ok(row) = conn.query_row(
            "SELECT summary, custom_tags, terms_json FROM doc_enhancements WHERE slug = ?1 AND (doc_path = ?2 OR doc_path = ?3)",
            params![variant, clean, doc_path],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?)),
        ) {
            if !row.0.is_empty() {
                return json!({
                    "slug": slug,
                    "path": doc_path,
                    "summary": row.0,
                    "tags": serde_json::from_str::<Value>(&row.1).unwrap_or(json!([])),
                    "terms": serde_json::from_str::<Value>(&row.2).unwrap_or(json!([])),
                    "enhanced": true
                });
            }
        }
        if let Ok(html) = conn.query_row(
            "SELECT html FROM doc_pages WHERE slug = ?1 AND (path = ?2 OR path = ?3 OR path = ?4)",
            params![variant, clean, doc_path, format!("{clean}.html")],
            |r| r.get::<_, String>(0),
        ) {
            let (summary, snippet, terms) = extract_brief_guide(&html);
            return json!({
                "slug": slug,
                "path": doc_path,
                "summary": summary,
                "snippet": snippet,
                "terms": terms,
                "tags": [],
                "enhanced": false
            });
        }
    }
    err("Preview not found")
}

fn docs_enhance(payload: &Value) -> Value {
    let slug = text(payload, "slug");
    let doc_path = if text(payload, "doc_path").is_empty() { text(payload, "docPath") } else { text(payload, "doc_path") };
    let token = text(payload, "token");
    let local_model = text(payload, "local_model");
    if slug.is_empty() || doc_path.is_empty() {
        return err("Missing slug or doc_path");
    }
    let page = docs_get(&json!({ "slug": slug, "doc_path": doc_path }));
    let Some(html) = page.get("html").and_then(|v| v.as_str()) else {
        return page;
    };
    let (offline_summary, _snippet, offline_terms) = extract_brief_guide(html);
    let plain = strip_html_tags(html).chars().take(3500).collect::<String>();

    let prompt = format!(
        "Analyze this documentation page ({slug} / {doc_path}) and return ONLY valid JSON with keys: \
         \"custom_tags\" (array of 3-6 lowercase tags), \"terms\" (array of 3-6 key terms/attributes), \
         \"summary\" (concise 2-sentence plain-English explanation), and \"highlights\" (array of 2-4 exact short phrases from the text to highlight).\n\n{plain}"
    );

    let (custom_tags, terms, summary, highlights, source) = match run_ai_prompt(&prompt, &token, &local_model) {
        Ok((raw, src)) => {
            append_ai_audit_log(&text(payload, "folder"), src, "docs_enhance", &format!("{slug}/{doc_path}"));
            let cleaned = raw
                .trim()
                .trim_start_matches("```json")
                .trim_start_matches("```")
                .trim_end_matches("```")
                .trim();
            if let Ok(parsed) = serde_json::from_str::<Value>(cleaned) {
                (
                    parsed.get("custom_tags").cloned().unwrap_or(json!([])),
                    parsed.get("terms").cloned().unwrap_or(json!(offline_terms)),
                    parsed.get("summary").and_then(|v| v.as_str()).unwrap_or(&offline_summary).to_string(),
                    parsed.get("highlights").cloned().unwrap_or(json!([])),
                    src,
                )
            } else {
                (json!([slug]), json!(offline_terms), offline_summary, json!([]), "offline")
            }
        }
        Err(_) => (json!([slug]), json!(offline_terms), offline_summary, json!([]), "offline"),
    };

    if let Ok(conn) = open_db() {
        let _ = conn.execute(
            "INSERT OR REPLACE INTO doc_enhancements (slug, doc_path, custom_tags, terms_json, summary, highlights_json, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, CURRENT_TIMESTAMP)",
            params![
                slug,
                doc_path,
                custom_tags.to_string(),
                terms.to_string(),
                summary,
                highlights.to_string()
            ],
        );
    }

    json!({
        "status": "ok",
        "source": source,
        "slug": slug,
        "doc_path": doc_path,
        "enhancement": {
            "custom_tags": custom_tags,
            "terms": terms,
            "summary": summary,
            "highlights": highlights
        }
    })
}

fn mission_get(payload: &Value) -> Value {
    let project_id = payload.get("project_id").and_then(|v| v.as_i64()).unwrap_or(0);
    if project_id <= 0 {
        return err("Missing project_id");
    }
    let Ok(conn) = open_db() else { return err("Database unavailable") };
    let row = conn
        .query_row(
            "SELECT idea, alignment_json, roadmap_json, mindmap_json, audit_summary, aligned, updated_at FROM project_missions WHERE project_id = ?1",
            params![project_id],
            |r| {
                Ok(json!({
                    "project_id": project_id,
                    "idea": r.get::<_, String>(0)?,
                    "alignment": serde_json::from_str::<Value>(&r.get::<_, String>(1)?).unwrap_or(json!([])),
                    "roadmap": serde_json::from_str::<Value>(&r.get::<_, String>(2)?).unwrap_or(json!([])),
                    "mindmap": serde_json::from_str::<Value>(&r.get::<_, String>(3)?).unwrap_or(json!([])),
                    "audit_summary": r.get::<_, String>(4)?,
                    "aligned": r.get::<_, i64>(5)? == 1,
                    "updated_at": r.get::<_, String>(6)?
                }))
            },
        )
        .unwrap_or_else(|_| {
            json!({
                "project_id": project_id,
                "idea": "",
                "alignment": [],
                "roadmap": [],
                "mindmap": [],
                "audit_summary": "",
                "aligned": false
            })
        });
    row
}

fn mission_align(payload: &Value) -> Value {
    let project_id = payload.get("project_id").and_then(|v| v.as_i64()).unwrap_or(0);
    let project_name = text(payload, "project_name");
    let message = text(payload, "message");
    let token = text(payload, "token");
    let local_model = text(payload, "local_model");
    if project_id <= 0 || message.trim().is_empty() {
        return err("Missing project_id or message");
    }

    let current = mission_get(&json!({ "project_id": project_id }));
    let mut history = current
        .get("alignment")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    history.push(json!({ "role": "user", "text": message }));

    let prompt = format!(
        "You are the Mission Architect inside The Rule of Thumb for project '{project_name}'. \
         Interview the user until you are 100% aligned on their idea, then generate the complete roadmap timeline and file mind map. \
         Return ONLY valid JSON with keys: \
         \"aligned\" (boolean: true when ready to lock the roadmap, false if asking clarifying questions), \
         \"reply\" (string: either your next targeted clarifying questions or a confirmation summary), \
         \"roadmap\" (array of {{ \"phase\": string, \"title\": string, \"status\": \"pending\"|\"in_progress\"|\"done\", \"tasks\": [string] }}), \
         \"mindmap\" (array of {{ \"path\": string, \"purpose\": string, \"status\": \"planned\"|\"active\"|\"done\" }}).\n\n\
         Conversation so far:\n{}",
        serde_json::to_string(&history).unwrap_or_default()
    );

    let (reply, aligned, roadmap, mindmap, source) = match run_ai_prompt(&prompt, &token, &local_model) {
        Ok((raw, src)) => {
            append_ai_audit_log(&text(payload, "folder"), src, "mission_align", &message);
            let cleaned = raw
                .trim()
                .trim_start_matches("```json")
                .trim_start_matches("```")
                .trim_end_matches("```")
                .trim();
            if let Ok(parsed) = serde_json::from_str::<Value>(cleaned) {
                (
                    parsed.get("reply").and_then(|v| v.as_str()).unwrap_or("Aligned.").to_string(),
                    parsed.get("aligned").and_then(|v| v.as_bool()).unwrap_or(false),
                    parsed.get("roadmap").cloned().unwrap_or_else(|| current.get("roadmap").cloned().unwrap_or(json!([]))),
                    parsed.get("mindmap").cloned().unwrap_or_else(|| current.get("mindmap").cloned().unwrap_or(json!([]))),
                    src,
                )
            } else {
                (raw, false, current.get("roadmap").cloned().unwrap_or(json!([])), current.get("mindmap").cloned().unwrap_or(json!([])), src)
            }
        }
        Err(_) => (
            format!("Captured your idea for '{project_name}'. Connect Antigravity CLI (`agy`), Claude Code (`claude`), Ollama, or a Gemini key in Settings to run live alignment—meanwhile your roadmap starter is ready."),
            true,
            json!([
                { "phase": "Phase 1", "title": "Core Setup & Entry Point", "status": "in_progress", "tasks": ["Initialize project structure", "Write entry point"] },
                { "phase": "Phase 2", "title": "Main Feature Implementation", "status": "pending", "tasks": ["Build primary logic", "Add tests"] }
            ]),
            json!([
                { "path": "README.md", "purpose": "Project overview & Hack Club declaration", "status": "done" }
            ]),
            "offline",
        ),
    };

    history.push(json!({ "role": "ai", "text": reply }));
    if let Ok(conn) = open_db() {
        let _ = conn.execute(
            "INSERT OR REPLACE INTO project_missions (project_id, idea, alignment_json, roadmap_json, mindmap_json, audit_summary, aligned, updated_at) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, CURRENT_TIMESTAMP)",
            params![
                project_id,
                message,
                serde_json::to_string(&history).unwrap_or_else(|_| "[]".into()),
                roadmap.to_string(),
                mindmap.to_string(),
                current.get("audit_summary").and_then(|v| v.as_str()).unwrap_or(""),
                if aligned { 1 } else { 0 }
            ],
        );
    }

    json!({
        "status": "ok",
        "source": source,
        "aligned": aligned,
        "reply": reply,
        "alignment": history,
        "roadmap": roadmap,
        "mindmap": mindmap
    })
}

fn mission_audit(payload: &Value) -> Value {
    let project_id = payload.get("project_id").and_then(|v| v.as_i64()).unwrap_or(0);
    let folder = text(payload, "folder");
    let token = text(payload, "token");
    let local_model = text(payload, "local_model");
    if project_id <= 0 {
        return err("Missing project_id");
    }

    let current = mission_get(&json!({ "project_id": project_id }));
    let files_val = list_files(&json!({ "subpath": folder }));
    let files = files_val.get("filepaths").cloned().unwrap_or(json!([]));
    let git_val = git_action(&json!({ "folder": folder, "action": "status" }));

    let prompt = format!(
        "Audit this project's current files and git status against its roadmap and mind map. \
         Return ONLY valid JSON with keys: \"audit_summary\" (concise 2-sentence status), \
         \"roadmap\" (updated array), and \"mindmap\" (updated array marking existing/modified files).\n\n\
         Files: {files}\nGit: {git_val}\nCurrent Roadmap: {}\nCurrent MindMap: {}",
        current.get("roadmap").cloned().unwrap_or(json!([])),
        current.get("mindmap").cloned().unwrap_or(json!([]))
    );

    let (audit_summary, roadmap, mindmap, source) = match run_ai_prompt(&prompt, &token, &local_model) {
        Ok((raw, src)) => {
            append_ai_audit_log(&folder, src, "mission_audit", &format!("project_id={project_id}"));
            let cleaned = raw
                .trim()
                .trim_start_matches("```json")
                .trim_start_matches("```")
                .trim_end_matches("```")
                .trim();
            if let Ok(parsed) = serde_json::from_str::<Value>(cleaned) {
                (
                    parsed.get("audit_summary").and_then(|v| v.as_str()).unwrap_or("Audit complete.").to_string(),
                    parsed.get("roadmap").cloned().unwrap_or_else(|| current.get("roadmap").cloned().unwrap_or(json!([]))),
                    parsed.get("mindmap").cloned().unwrap_or_else(|| current.get("mindmap").cloned().unwrap_or(json!([]))),
                    src,
                )
            } else {
                (format!("Audited {} workspace files.", files.as_array().map(|a| a.len()).unwrap_or(0)), current.get("roadmap").cloned().unwrap_or(json!([])), current.get("mindmap").cloned().unwrap_or(json!([])), src)
            }
        }
        Err(_) => (
            format!("Local audit: {} files tracked in workspace.", files.as_array().map(|a| a.len()).unwrap_or(0)),
            current.get("roadmap").cloned().unwrap_or(json!([])),
            current.get("mindmap").cloned().unwrap_or(json!([])),
            "offline",
        ),
    };

    if let Ok(conn) = open_db() {
        let _ = conn.execute(
            "UPDATE project_missions SET roadmap_json = ?1, mindmap_json = ?2, audit_summary = ?3, updated_at = CURRENT_TIMESTAMP WHERE project_id = ?4",
            params![roadmap.to_string(), mindmap.to_string(), audit_summary, project_id],
        );
    }

    json!({
        "status": "ok",
        "source": source,
        "audit_summary": audit_summary,
        "roadmap": roadmap,
        "mindmap": mindmap,
        "git": git_val
    })
}

fn projects_add(payload: &Value) -> Value {
    let name = text(payload, "name");
    if name.trim().is_empty() {
        return err("Name the project");
    }
    let tags_raw = payload.get("tags").cloned().unwrap_or(json!(""));
    let tag_list: Vec<String> = if let Some(list) = tags_raw.as_array() {
        list.iter().filter_map(|item| item.as_str()).map(|item| item.trim().to_lowercase()).filter(|item| !item.is_empty()).collect()
    } else {
        tags_raw.as_str().unwrap_or("").split(',').map(|item| item.trim().to_lowercase()).filter(|item| !item.is_empty()).collect()
    };
    let map = [("python", "python~3.13"), ("javascript", "javascript"), ("typescript", "typescript"), ("rust", "rust"), ("sqlite", "sqlite"), ("html", "html"), ("css", "css"), ("react", "react")];
    let mut slugs = Vec::new();
    for tag in &tag_list {
        let slug = map.iter().find(|(key, _)| *key == tag).map(|(_, slug)| *slug).unwrap_or(tag.as_str()).to_string();
        if !slugs.contains(&slug) {
            slugs.push(slug);
        }
    }
    let folder = project_folder(name.trim());
    let full = root().join(&folder);
    if fs::create_dir_all(&full).is_err() {
        return err("Could not create the project folder");
    }
    let readme = full.join("README.md");
    if !readme.exists() {
        let _ = fs::write(readme, format!("# {}\n", name.trim()));
    }
    if !full.join(".git").is_dir() {
        let _ = Command::new("git").arg("init").current_dir(&full).output();
    }
    match open_db() {
        Ok(conn) => match conn.execute(
            "INSERT INTO projects (timestamp, name, tags, slugs) VALUES (?1, ?2, ?3, ?4)",
            params![now_stamp(), name.trim(), serde_json::to_string(&tag_list).unwrap_or_else(|_| "[]".into()), serde_json::to_string(&slugs).unwrap_or_else(|_| "[]".into())],
        ) {
            Ok(_) => json!({ "status": "ok", "id": conn.last_insert_rowid(), "name": name.trim(), "tags": tag_list, "slugs": slugs, "folder": folder }),
            Err(error) => err(error.to_string()),
        },
        Err(message) => err(message),
    }
}

fn errors_analyze(payload: &Value) -> Value {
    let error_text = text(payload, "error_text");
    if error_text.trim().is_empty() {
        return err("Paste an error first");
    }
    let token = text(payload, "token");
    let local_model = text(payload, "local_model");
    let use_ai = payload.get("use_ai").and_then(|v| v.as_bool()).unwrap_or(false);
    let installed = fs::read_dir(docs_dir()).map(|entries| entries.flatten().filter(|entry| entry.path().is_dir()).map(|entry| entry.file_name().to_string_lossy().to_string()).collect::<Vec<_>>()).unwrap_or_default();
    let mut judged = match_error(&error_text, &installed);

    let mut analysis = String::new();
    let mut analysis_source = "offline";
    if use_ai || !token.is_empty() || !local_model.is_empty() {
        let doc_hint = judged
            .get("title")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or("none");
        let guide_hint = judged
            .get("guide_summary")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let (_ai_count, _coding_secs, _keys, _share, allowed) = compute_ai_share();
        let cap_note = if allowed {
            "Explain the root cause concisely in 2-3 sentences and suggest how to check/fix it without rewriting the whole file."
        } else {
            "STRICT 30% CAP REACHED: Do NOT write code. Only explain what the error means conceptually and tell the developer what doc section to read."
        };
        let prompt = format!(
            "You are the offline-first Error Analyzer inside The Rule of Thumb. {cap_note}\n\
             Matched DevDocs page: {doc_hint}\nDoc guide excerpt: {guide_hint}\n\nError:\n{}",
            error_text.chars().take(2500).collect::<String>()
        );
        if let Ok((ans, src)) = run_ai_prompt(&prompt, &token, &local_model) {
            analysis = ans;
            analysis_source = src;
            if let Some(obj) = judged.as_object_mut() {
                obj.insert("analysis".into(), json!(analysis));
                obj.insert("analysis_source".into(), json!(src));
            }
            append_ai_audit_log(&text(payload, "folder"), src, "errors_analyze", &error_text);
        }
    }

    match open_db() {
        Ok(conn) => match conn.execute("INSERT INTO error_reports (timestamp, raw_text, match_json) VALUES (?1, ?2, ?3)", params![now_stamp(), error_text, judged.to_string()]) {
            Ok(_) => json!({
                "status": "ok",
                "id": conn.last_insert_rowid(),
                "analysis": analysis,
                "analysis_source": analysis_source,
                "match": { "logic": "ready", "result": judged }
            }),
            Err(error) => err(error.to_string()),
        },
        Err(message) => err(message),
    }
}

fn strip_html_tags(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut in_tag = false;
    for ch in raw.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => {
                in_tag = false;
                out.push(' ');
            }
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    let decoded = out
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&nbsp;", " ");
    decoded.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn extract_tag_inner<'a>(html: &'a str, open_prefix: &str, close_tag: &str) -> Option<&'a str> {
    let low = html.to_lowercase();
    let start = low.find(open_prefix)?;
    let after_open = html[start..].find('>')? + start + 1;
    let end_rel = low[after_open..].find(close_tag)?;
    Some(&html[after_open..after_open + end_rel])
}

fn extract_brief_guide(html: &str) -> (String, String, Vec<String>) {
    let summary = extract_tag_inner(html, "<p", "</p>")
        .map(strip_html_tags)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| strip_html_tags(html))
        .chars()
        .take(260)
        .collect::<String>();

    let snippet = extract_tag_inner(html, "<pre", "</pre>")
        .map(strip_html_tags)
        .unwrap_or_default()
        .chars()
        .take(280)
        .collect::<String>();

    let mut terms = Vec::new();
    let low = html.to_lowercase();
    let mut offset = 0usize;
    while let Some(pos) = low[offset..].find("<h2").or_else(|| low[offset..].find("<h3")) {
        let abs = offset + pos;
        let Some(gt) = html[abs..].find('>') else { break };
        let body_start = abs + gt + 1;
        let close = if low[abs..].starts_with("<h2") { "</h2>" } else { "</h3>" };
        let Some(end_rel) = low[body_start..].find(close) else { break };
        let heading = strip_html_tags(&html[body_start..body_start + end_rel]);
        if !heading.is_empty() && !terms.contains(&heading) {
            terms.push(heading);
        }
        if terms.len() >= 5 {
            break;
        }
        offset = body_start + end_rel + close.len();
    }
    (summary, snippet, terms)
}

fn extract_error_tokens(text: &str) -> Vec<String> {
    let skip = [
        "self", "print", "len", "str", "int", "list", "dict", "type", "open", "range", "super",
        "file", "line", "error", "traceback", "most", "recent", "call", "last",
    ];
    let mut tokens: Vec<String> = Vec::new();
    let mut push_tok = |raw: &str| {
        let piece = raw.trim_matches(|c: char| !c.is_alphanumeric() && c != '_' && c != '.').trim_matches('.');
        if piece.len() < 2 || skip.contains(&piece.to_lowercase().as_str()) {
            return;
        }
        if !tokens.iter().any(|t| t.eq_ignore_ascii_case(piece)) && tokens.len() < 24 {
            tokens.push(piece.to_string());
        }
    };

    for word in text.split(|c: char| c.is_whitespace() || matches!(c, '(' | ')' | '[' | ']' | '{' | '}' | ',' | ':' | ';' | '"' | '\'' | '`')) {
        if word.ends_with("Error") || word.ends_with("Exception") || word.ends_with("Warning") {
            push_tok(word);
        } else if word.len() == 5 && word.starts_with('E') && word[1..].chars().all(|c| c.is_ascii_digit()) {
            push_tok(word);
        } else if word.contains('.') || word.contains('_') {
            push_tok(word);
        } else if ["SELECT", "INSERT", "UPDATE", "DELETE", "PRAGMA", "CREATE", "ALTER", "DROP", "JOIN", "WHERE", "FROM"]
            .contains(&word.to_uppercase().as_str())
        {
            push_tok(word);
        }
    }
    for word in text.split_whitespace() {
        let trimmed = word.trim_matches(|c: char| matches!(c, '\'' | '"' | '`' | ',' | ':' | ';'));
        if trimmed.len() >= 3 && trimmed.len() <= 48 {
            push_tok(trimmed);
        }
    }
    tokens
}

fn match_error(text: &str, slugs: &[String]) -> Value {
    let low = text.to_lowercase();
    let tokens = extract_error_tokens(text);

    let mut preferred = Vec::new();
    if low.contains("traceback") || low.contains(".py") || low.contains("nameerror") || low.contains("attributeerror") || low.contains("importerror") || low.contains("python") {
        preferred.push("python");
    }
    if low.contains("sqlite") || low.contains("operationalerror") || low.contains("select") || low.contains("pragma") {
        preferred.push("sqlite");
    }
    if low.contains("rustc") || low.contains("error[e") || low.contains(".rs") {
        preferred.push("rust");
    }
    if low.contains("typescript") || low.contains(".ts") || low.contains(".tsx") {
        preferred.push("typescript");
    }
    if low.contains("javascript") || low.contains("referenceerror") || low.contains("typeerror") || low.contains(".js") {
        preferred.push("javascript");
    }
    if low.contains("<html") || low.contains("domexception") {
        preferred.push("html");
    }
    if low.contains("css") || low.contains("stylesheet") {
        preferred.push("css");
    }

    let mut best: Option<(String, String, String, i32)> = None;
    let conn = open_db().ok();

    for slug in slugs {
        if slug == ".gitkeep" {
            continue;
        }
        let Ok(matched_slug) = ensure_docset_indexed(slug) else { continue };
        let bonus = if preferred.iter().any(|hint| matched_slug.contains(hint)) { 12 } else { 0 };

        if let Some(ref c) = conn {
            if let Ok(mut stmt) = c.prepare("SELECT name, path, name_lower FROM doc_entries WHERE slug = ?1") {
                if let Ok(rows) = stmt.query_map(params![matched_slug], |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                    ))
                }) {
                    for (name, path, lname) in rows.flatten() {
                        if path.is_empty() {
                            continue;
                        }
                        let lpath = path.to_lowercase();
                        let mut score = bonus;
                        for token in &tokens {
                            let needle = token.to_lowercase();
                            let tail = needle.split('.').next_back().unwrap_or(&needle);
                            if lname == needle || lname == tail {
                                score += 60;
                            } else if lname.contains(&needle) {
                                score += 24;
                            } else if lpath.contains(&needle) {
                                score += 10;
                            }
                        }
                        if score > best.as_ref().map(|item| item.3).unwrap_or(0) {
                            best = Some((matched_slug.clone(), path, name, score));
                        }
                    }
                }
            }
        }
    }

    match best {
        Some((slug, path, name, score)) if score >= 20 => {
            let clean = path.split('#').next().unwrap_or("").to_string();
            let (guide_summary, guide_snippet, terms) = conn
                .as_ref()
                .and_then(|c| {
                    c.query_row(
                        "SELECT html FROM doc_pages WHERE slug = ?1 AND (path = ?2 OR path = ?3 OR path = ?4)",
                        params![slug, clean, path, format!("{clean}.html")],
                        |row| row.get::<_, String>(0),
                    )
                    .ok()
                })
                .map(|html| extract_brief_guide(&html))
                .unwrap_or_else(|| (String::new(), String::new(), Vec::new()));

            json!({
                "slug": slug,
                "doc_path": path,
                "title": name,
                "reason": format!("{name} in {slug} scored {score}."),
                "guide_summary": guide_summary,
                "guide_snippet": guide_snippet,
                "terms": terms
            })
        }
        _ => {
            let suggest = [("python", "python~3.13"), ("javascript", "javascript"), ("typescript", "typescript"), ("rust", "rust"), ("sqlite", "sqlite"), ("html", "html"), ("css", "css")];
            let missing = preferred
                .iter()
                .filter(|hint| !slugs.iter().any(|s| s.contains(**hint)))
                .filter_map(|hint| suggest.iter().find(|(k, _)| k == hint).map(|(_, v)| *v))
                .next();
            let hint_msg = match missing {
                Some(m) => format!(" Download {m} first."),
                None => " Try another installed set.".to_string(),
            };
            json!({
                "slug": "",
                "doc_path": "",
                "title": "",
                "reason": format!("No installed page matched that error.{hint_msg}"),
                "guide_summary": "",
                "guide_snippet": "",
                "terms": []
            })
        }
    }
}

fn hackclub_get(_payload: &Value) -> Value {
    match open_db() {
        Ok(conn) => {
            let mut config = HashMap::new();
            if let Ok(mut stmt) = conn.prepare("SELECT key, value FROM hackclub_config") {
                if let Ok(rows) = stmt.query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))) {
                    for row in rows.flatten() {
                        config.insert(row.0, row.1);
                    }
                }
            }
            let profile = config.get("profile").and_then(|raw| serde_json::from_str::<Value>(raw).ok()).unwrap_or(json!({}));
            json!({
                "connected": config.get("username").map(|item| !item.is_empty()).unwrap_or(false),
                "username": config.get("username").cloned().unwrap_or_default(),
                "slack_id": config.get("slack_id").cloned().unwrap_or_default(),
                "grant_goal_hours": 40.0,
                "profile": profile,
                "last_synced": config.get("last_synced").cloned().unwrap_or_default()
            })
        }
        Err(message) => err(message),
    }
}

fn hackclub_connect(payload: &Value) -> Value {
    let username = text(payload, "username").trim().trim_start_matches('@').to_string();
    if username.is_empty() && text(payload, "slack_id").is_empty() {
        return err("Please provide a Hack Club username or Slack ID");
    }
    let mut profile = json!({ "username": username, "slack_id": text(payload, "slack_id"), "streak_count": 0, "posts_count": 0, "avatar": "", "display_name": username, "hours_logged": null });
    if !username.is_empty() {
        if let Ok(bytes) = http_get(&format!("https://scrapbook.hackclub.com/api/users/{username}")) {
            if let Ok(scrap) = serde_json::from_slice::<Value>(&bytes) {
                if let Some(object) = profile.as_object_mut() {
                    object.insert("avatar".into(), scrap.get("avatar").cloned().unwrap_or(json!("")));
                    object.insert("display_name".into(), scrap.get("displayName").cloned().unwrap_or(json!(username)));
                    object.insert("streak_count".into(), scrap.get("streakCount").cloned().unwrap_or(json!(0)));
                }
            }
        }
        if let Ok(bytes) = http_get(&format!("https://hackatime.hackclub.com/api/v1/users/{username}/stats?features=languages")) {
            if let Ok(stats) = serde_json::from_slice::<Value>(&bytes) {
                let seconds = stats.pointer("/data/total_seconds").and_then(|item| item.as_f64());
                if let (Some(object), Some(seconds)) = (profile.as_object_mut(), seconds) {
                    object.insert("hours_logged".into(), json!((seconds / 3600.0 * 100.0).round() / 100.0));
                }
            }
        }
    }
    match open_db() {
        Ok(conn) => {
            let stamp = now_stamp();
            let _ = conn.execute("INSERT OR REPLACE INTO hackclub_config (key, value, updated_at) VALUES ('username', ?1, ?2)", params![username, stamp]);
            let _ = conn.execute("INSERT OR REPLACE INTO hackclub_config (key, value, updated_at) VALUES ('profile', ?1, ?2)", params![profile.to_string(), stamp]);
            json!({ "status": "ok", "connected": true, "username": username, "profile": profile, "message": format!("Connected to Hack Club as @{username}!") })
        }
        Err(message) => err(message),
    }
}

fn cloud_get() -> Value {
    match open_db() {
        Ok(conn) => match conn.query_row("SELECT id, name, data_json FROM cloud_themes WHERE is_active = 1 LIMIT 1", [], |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?, row.get::<_, String>(2)?))) {
            Ok((id, name, data)) => json!({ "active": true, "id": id, "name": name, "theme": serde_json::from_str::<Value>(&data).unwrap_or(json!({})) }),
            Err(_) => json!({ "active": false }),
        },
        Err(message) => err(message),
    }
}

fn cloud_set(payload: &Value) -> Value {
    let theme_id = if text(payload, "theme_id").is_empty() { text(payload, "id") } else { text(payload, "theme_id") };
    let theme = payload.get("theme_data").or_else(|| payload.get("theme")).cloned().unwrap_or(json!({}));
    if theme_id.is_empty() || theme.is_null() {
        return err("Missing theme_id or theme_data");
    }
    match open_db() {
        Ok(conn) => {
            let _ = conn.execute("UPDATE cloud_themes SET is_active = 0", []);
            match conn.execute("INSERT OR REPLACE INTO cloud_themes (id, name, data_json, is_active, updated_at) VALUES (?1, ?2, ?3, 1, CURRENT_TIMESTAMP)", params![theme_id, if text(payload, "name").is_empty() { theme_id.clone() } else { text(payload, "name") }, theme.to_string()]) {
                Ok(_) => json!({ "status": "ok", "theme_id": theme_id }),
                Err(error) => err(error.to_string()),
            }
        }
        Err(message) => err(message),
    }
}

pub fn dispatch_json(cmd: &str, raw: &str) -> String {
    let payload = serde_json::from_str::<Value>(raw).unwrap_or_else(|_| json!({}));
    let payload = if payload.is_object() { payload } else { json!({}) };
    dispatch(cmd, &payload).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sqlite_docset_preindexes_and_searches_instantly() {
        let search = dispatch("docs_search", &json!({ "slug": "sqlite", "query": "SELECT" }));
        assert!(search.get("error").is_none(), "search error: {:?}", search);
        let results = search.get("results").and_then(|v| v.as_array()).expect("results array");
        assert!(!results.is_empty(), "expected sqlite SELECT search results");

        let first_path = results[0].get("path").and_then(|v| v.as_str()).unwrap_or("");
        assert!(!first_path.is_empty());

        let page = dispatch("docs_get", &json!({ "slug": "sqlite", "doc_path": first_path }));
        assert!(page.get("error").is_none(), "docs_get error: {:?}", page);
        let html = page.get("html").and_then(|v| v.as_str()).unwrap_or("");
        assert!(!html.is_empty(), "expected non-empty doc HTML from SQLite cache");

        let preview = dispatch("docs_hover_preview", &json!({ "slug": "sqlite", "doc_path": first_path }));
        assert!(preview.get("error").is_none(), "hover preview error: {:?}", preview);
    }

    #[test]
    fn offline_error_matcher_and_rule_status_work() {
        let err_res = dispatch("errors_analyze", &json!({ "error_text": "OperationalError: SELECT syntax error in sqlite" }));
        assert_eq!(err_res.get("status").and_then(|v| v.as_str()), Some("ok"));
        let match_obj = err_res.pointer("/match/result").expect("match result");
        assert!(!match_obj.get("doc_path").and_then(|v| v.as_str()).unwrap_or("").is_empty());

        let status = dispatch("rule_status", &json!({}));
        assert!(status.pointer("/decision/result/limit").is_some());
    }

    #[test]
    fn practice_templates_and_hackclub_check_work() {
        let tpls = dispatch("practice_templates", &json!({}));
        let arr = tpls.get("templates").and_then(|v| v.as_array()).expect("templates array");
        assert!(arr.len() >= 4, "expected at least 4 offline practice templates");

        let check = dispatch("project_hackclub_check", &json!({ "folder": "" }));
        assert_eq!(check.get("status").and_then(|v| v.as_str()), Some("ok"));
        assert!(check.get("has_readme").and_then(|v| v.as_bool()).unwrap_or(false));
        assert!(check.get("has_ai_declaration").and_then(|v| v.as_bool()).unwrap_or(false));
    }
}
