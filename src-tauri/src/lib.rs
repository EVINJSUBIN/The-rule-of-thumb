mod engine;

pub use engine::{dispatch, dispatch_json};

fn sidecar_json(cmd: &str, payload: serde_json::Value) -> Result<String, String> {
    Ok(engine::dispatch(cmd, &payload).to_string())
}

fn call_sidecar(cmd: &str, arg1: Option<&str>, arg2: Option<&str>) -> Result<String, String> {
    let payload = match arg1 {
        Some(raw) => serde_json::from_str::<serde_json::Value>(raw).unwrap_or_else(|_| match cmd {
            "read" => serde_json::json!({ "filename": raw }),
            "list" => serde_json::json!({ "subpath": raw }),
            "write" => serde_json::json!({ "file_path": raw, "content": arg2.unwrap_or("") }),
            _ => serde_json::json!({}),
        }),
        None => serde_json::json!({}),
    };
    let payload = if payload.is_object() { payload } else { serde_json::json!({}) };
    Ok(engine::dispatch(cmd, &payload).to_string())
}

#[tauri::command]
fn read_file(filename: String) -> Result<String, String> {
    call_sidecar("read", Some(&filename), None)
}

#[tauri::command]
fn write_file(file_path: String, content: String) -> Result<String, String> {
    call_sidecar("write", Some(&file_path), Some(&content))
}

#[tauri::command]
fn list_files(subpath: Option<String>) -> Result<String, String> {
    call_sidecar("list", subpath.as_deref(), None)
}

async fn sidecar_async(cmd: &'static str, payload: serde_json::Value) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || engine::dispatch(cmd, &payload).to_string())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn docs_available() -> Result<String, String> {
    sidecar_async("docs_available", serde_json::json!({})).await
}

#[tauri::command]
async fn docs_download(slug: String) -> Result<String, String> {
    sidecar_async("docs_download", serde_json::json!({ "slug": slug })).await
}

#[tauri::command]
fn docs_installed() -> Result<String, String> {
    call_sidecar("docs_installed", None, None)
}

#[tauri::command]
async fn docs_search(slug: String, query: String, type_name: Option<String>) -> Result<String, String> {
    sidecar_async(
        "docs_search",
        serde_json::json!({
            "slug": slug,
            "query": query,
            "type_name": type_name.unwrap_or_default()
        }),
    )
    .await
}

#[tauri::command]
async fn docs_get(slug: String, doc_path: String) -> Result<String, String> {
    sidecar_async("docs_get", serde_json::json!({ "slug": slug, "doc_path": doc_path })).await
}

#[tauri::command]
async fn docs_hover_preview(slug: String, doc_path: String) -> Result<String, String> {
    sidecar_async("docs_hover_preview", serde_json::json!({ "slug": slug, "doc_path": doc_path })).await
}

#[tauri::command]
async fn docs_enhance(slug: String, doc_path: String, token: Option<String>, local_model: Option<String>, folder: Option<String>) -> Result<String, String> {
    sidecar_async(
        "docs_enhance",
        serde_json::json!({
            "slug": slug,
            "doc_path": doc_path,
            "token": token.unwrap_or_default(),
            "local_model": local_model.unwrap_or_default(),
            "folder": folder.unwrap_or_default()
        }),
    )
    .await
}

#[tauri::command]
fn audit_log(tool_name: String, action: String, notes: String) -> Result<String, String> {
    let payload = format!(
        "{{\"tool_name\":\"{}\",\"action\":\"{}\",\"notes\":\"{}\"}}",
        tool_name, action, notes
    );
    call_sidecar("audit_log", Some(&payload), None)
}

#[tauri::command]
fn audit_stats() -> Result<String, String> {
    call_sidecar("audit_stats", None, None)
}

#[tauri::command]
fn session_record(duration_seconds: i64, project_name: Option<String>) -> Result<String, String> {
    let name = project_name.unwrap_or_else(|| "The Rule of Thumb".to_string());
    let safe_name = name.replace('\\', "\\\\").replace('"', "\\\"");
    let payload = format!(
        "{{\"duration_seconds\":{},\"project_name\":\"{}\"}}",
        duration_seconds, safe_name
    );
    call_sidecar("session_record", Some(&payload), None)
}

#[tauri::command]
fn sessions_list() -> Result<String, String> {
    call_sidecar("sessions_list", None, None)
}

#[tauri::command]
fn telemetry_record(key_count: i64, source: Option<String>) -> Result<String, String> {
    sidecar_json(
        "telemetry_record",
        serde_json::json!({
            "key_count": key_count,
            "source": source.unwrap_or_else(|| "typing".to_string()),
        }),
    )
}

#[tauri::command]
fn telemetry_stats() -> Result<String, String> {
    call_sidecar("telemetry_stats", None, None)
}

#[tauri::command]
async fn errors_analyze(
    error_text: String,
    token: Option<String>,
    local_model: Option<String>,
    use_ai: Option<bool>,
    folder: Option<String>,
) -> Result<String, String> {
    sidecar_async(
        "errors_analyze",
        serde_json::json!({
            "error_text": error_text,
            "token": token.unwrap_or_default(),
            "local_model": local_model.unwrap_or_default(),
            "use_ai": use_ai.unwrap_or(false),
            "folder": folder.unwrap_or_default()
        }),
    )
    .await
}

#[tauri::command]
async fn ai_providers_detect() -> Result<String, String> {
    sidecar_async("ai_providers_detect", serde_json::json!({})).await
}

#[tauri::command]
async fn assist_reply(
    text: String,
    project: Option<String>,
    token: Option<String>,
    local_model: Option<String>,
    doc_slug: Option<String>,
    doc_path: Option<String>,
    folder: Option<String>,
) -> Result<String, String> {
    sidecar_async(
        "assist_reply",
        serde_json::json!({
            "text": text,
            "project": project.unwrap_or_default(),
            "token": token.unwrap_or_default(),
            "local_model": local_model.unwrap_or_default(),
            "doc_slug": doc_slug.unwrap_or_default(),
            "doc_path": doc_path.unwrap_or_default(),
            "folder": folder.unwrap_or_default()
        }),
    )
    .await
}

#[tauri::command]
async fn mission_get(project_id: i64) -> Result<String, String> {
    sidecar_async("mission_get", serde_json::json!({ "project_id": project_id })).await
}

#[tauri::command]
async fn mission_align(
    project_id: i64,
    project_name: String,
    message: String,
    token: Option<String>,
    local_model: Option<String>,
    folder: Option<String>,
) -> Result<String, String> {
    sidecar_async(
        "mission_align",
        serde_json::json!({
            "project_id": project_id,
            "project_name": project_name,
            "message": message,
            "token": token.unwrap_or_default(),
            "local_model": local_model.unwrap_or_default(),
            "folder": folder.unwrap_or_default()
        }),
    )
    .await
}

#[tauri::command]
async fn mission_audit(
    project_id: i64,
    folder: String,
    token: Option<String>,
    local_model: Option<String>,
) -> Result<String, String> {
    sidecar_async(
        "mission_audit",
        serde_json::json!({
            "project_id": project_id,
            "folder": folder,
            "token": token.unwrap_or_default(),
            "local_model": local_model.unwrap_or_default()
        }),
    )
    .await
}

#[tauri::command]
fn practice_templates() -> Result<String, String> {
    call_sidecar("practice_templates", None, None)
}

#[tauri::command]
async fn practice_create(template_id: String, name: Option<String>) -> Result<String, String> {
    sidecar_async(
        "practice_create",
        serde_json::json!({
            "template_id": template_id,
            "name": name.unwrap_or_default()
        }),
    )
    .await
}

#[tauri::command]
async fn project_hackclub_check(folder: String) -> Result<String, String> {
    sidecar_async("project_hackclub_check", serde_json::json!({ "folder": folder })).await
}

#[tauri::command]
async fn file_run_local(path: String) -> Result<String, String> {
    sidecar_async("file_run_local", serde_json::json!({ "path": path })).await
}

#[tauri::command]
fn errors_list() -> Result<String, String> {
    call_sidecar("errors_list", None, None)
}

#[tauri::command]
fn tasks_add(title: String, detail: Option<String>, source: Option<String>) -> Result<String, String> {
    sidecar_json(
        "tasks_add",
        serde_json::json!({
            "title": title,
            "detail": detail.unwrap_or_default(),
            "source": source.unwrap_or_else(|| "you".to_string()),
        }),
    )
}

#[tauri::command]
fn tasks_list() -> Result<String, String> {
    call_sidecar("tasks_list", None, None)
}

#[tauri::command]
fn tasks_update(task_id: i64, status: String) -> Result<String, String> {
    sidecar_json(
        "tasks_update",
        serde_json::json!({ "task_id": task_id, "status": status }),
    )
}

#[tauri::command]
fn rule_status() -> Result<String, String> {
    call_sidecar("rule_status", None, None)
}

#[tauri::command]
fn projects_list() -> Result<String, String> {
    call_sidecar("projects_list", None, None)
}

#[tauri::command]
fn projects_add(name: String, tags: String) -> Result<String, String> {
    sidecar_json(
        "projects_add",
        serde_json::json!({ "name": name, "tags": tags }),
    )
}

#[tauri::command]
fn git_status(folder: String) -> Result<String, String> {
    sidecar_json("git_status", serde_json::json!({ "folder": folder }))
}

#[tauri::command]
fn git(folder: String, action: String, path: Option<String>, message: Option<String>) -> Result<String, String> {
    sidecar_json(
        "git",
        serde_json::json!({
            "folder": folder,
            "action": action,
            "path": path.unwrap_or_default(),
            "message": message.unwrap_or_default()
        }),
    )
}

#[tauri::command]
async fn file_summary(path: String, token: Option<String>, local_model: Option<String>, folder: Option<String>) -> Result<String, String> {
    sidecar_async(
        "file_summary",
        serde_json::json!({
            "path": path,
            "token": token.unwrap_or_default(),
            "local_model": local_model.unwrap_or_default(),
            "folder": folder.unwrap_or_default()
        }),
    )
    .await
}

#[tauri::command]
fn vscode_pulse(folder: String) -> Result<String, String> {
    sidecar_json("vscode_pulse", serde_json::json!({ "folder": folder }))
}

#[tauri::command]
fn app_minimize(window: tauri::Window) -> Result<(), String> {
    window.minimize().map_err(|e| e.to_string())
}

#[tauri::command]
fn app_toggle_maximize(window: tauri::Window) -> Result<(), String> {
    if let Ok(is_max) = window.is_maximized() {
        if is_max {
            window.unmaximize().map_err(|e| e.to_string())
        } else {
            window.maximize().map_err(|e| e.to_string())
        }
    } else {
        window.maximize().map_err(|e| e.to_string())
    }
}

#[tauri::command]
fn app_close(window: tauri::Window) -> Result<(), String> {
    window.close().map_err(|e| e.to_string())
}

#[tauri::command]
fn app_start_drag(window: tauri::Window) -> Result<(), String> {
    window.start_dragging().map_err(|e| e.to_string())
}

#[tauri::command]
fn hackclub_get_config() -> Result<String, String> {
    call_sidecar("hackclub_get_config", None, None)
}

#[tauri::command]
fn hackclub_connect(username: Option<String>, slack_id: Option<String>, api_key: Option<String>) -> Result<String, String> {
    sidecar_json("hackclub_connect", serde_json::json!({
        "username": username.unwrap_or_default(),
        "slack_id": slack_id.unwrap_or_default(),
        "api_key": api_key.unwrap_or_default()
    }))
}

#[tauri::command]
fn cloud_theme_get() -> Result<String, String> {
    call_sidecar("cloud_theme_get", None, None)
}

#[tauri::command]
fn cloud_theme_set(theme_id: String, name: String, theme_data: serde_json::Value) -> Result<String, String> {
    sidecar_json("cloud_theme_set", serde_json::json!({
        "theme_id": theme_id,
        "name": name,
        "theme_data": theme_data
    }))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            read_file,
            write_file,
            list_files,
            docs_available,
            docs_download,
            docs_installed,
            docs_search,
            docs_get,
            docs_hover_preview,
            docs_enhance,
            audit_log,
            audit_stats,
            session_record,
            sessions_list,
            telemetry_record,
            telemetry_stats,
            errors_analyze,
            errors_list,
            ai_providers_detect,
            assist_reply,
            mission_get,
            mission_align,
            mission_audit,
            practice_templates,
            practice_create,
            project_hackclub_check,
            file_run_local,
            tasks_add,
            tasks_list,
            tasks_update,
            rule_status,
            projects_list,
            projects_add,
            git_status,
            git,
            file_summary,
            vscode_pulse,
            app_minimize,
            app_toggle_maximize,
            app_close,
            app_start_drag,
            hackclub_get_config,
            hackclub_connect,
            cloud_theme_get,
            cloud_theme_set
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
