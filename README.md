# The Rule of Thumb

> Hack Club Phantom · a desktop app for coding by hand  
> *Coding is being replaced by AI, but we will still code manually to prove our passions.*

An offline AI-audit desk. It tracks the time you actually sit and type, watches what assistants do, and keeps the help at one third of the work. The chat can file a task. It does not write the function. You type it.

The product wiki is in [`docs/wiki/Home.md`](docs/wiki/Home.md). The declaration is in [`docs/AI_DECLARATION.md`](docs/AI_DECLARATION.md).

## What you can do in the app

- Read the stopwatch time that SQLite already stored, next to live keystroke counts.
- Leave the audit chat open while you move between docs, files, and the tracker. Messages stay in that chat.
- Paste an error and keep it locally. Matching that error to a doc page is logic you still write.
- Turn a question into a task, then mark it when you have typed the code.
- Read DevDocs packages from disk instantly via SQLite pre-indexing, with no network after download.
- Align your project idea with AI into a live Roadmap Timeline, File Mind Map, and 30% Hack Club AI usage cap on the **Mission** tab.
- Hover over doc index entries for instant previews, enhance pages with custom tags/terms, and let the side AI bubble switch and highlight passages.

## Demo & One-Click Windows Installer

- **Landing Page / Demo URL:** Enable GitHub Pages from `/docs` -> `https://evinjsubin.github.io/The-rule-of-thumb/`
- **Download (.exe Installer):** [Latest GitHub Release](https://github.com/EVINJSUBIN/The-rule-of-thumb/releases/latest)

## Stack

- **Desktop shell & backend engine:** Tauri 2 + pure Rust (`src-tauri/src/engine.rs`, `src-tauri/src/lib.rs`) with custom frameless window management (drag, snap, minimize, maximize, close) and async `spawn_blocking` IPC.
- **AI Routing:** Auto-detects local CLIs (`agy` / `claude`), optional local Ollama (`127.0.0.1:11434`), and Gemini API backup.
- **UI:** Vite, React 18, TypeScript, Tailwind CSS (`frontend/`) with 4 themes (Hack Club, Midnight, Terminal, Amber) and `ErrorBoundary`.
- **Storage:** SQLite (`data/ruleofthumb.db` via bundled `rusqlite`) for pre-indexed docs (`doc_entries`, `doc_types`, `doc_pages`, `doc_enhancements`), missions, sessions, errors, and AI audit logs.
- **Legacy reference:** `backend/logic.py` and `backend/sidecar.py` are kept for reference and unit tests (`python run_tests.py`).

## Run it

From the repository root:

```bash
# Launch desktop app (Tauri v2 + React + Rust engine)
npm run desktop

# Run Rust unit tests (SQLite pre-indexer, offline error matcher, 30% cap)
cargo test --manifest-path src-tauri/Cargo.toml

# Build the Rust CLI binary (required for standalone Vite dev mode)
cargo build --manifest-path src-tauri/Cargo.toml --bin rot

# Build frontend production bundle
npm --prefix frontend run build

# Run legacy Python backend unit tests + build check
python run_tests.py
```

## Who writes what

Storage, screens, and the command wire are in the repo. The decisions live in [`backend/logic.py`](backend/logic.py). Those three functions are yours:

- `typing_seconds_from_keystrokes`
- `match_error_to_docs`
- `rule_of_thumb_decision`

Until you fill them in, the screens show the raw counts and say the logic is pending. Details are in [`docs/wiki/Backend-tasks.md`](docs/wiki/Backend-tasks.md).
