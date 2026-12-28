use std::io::{self, BufRead, Write};

fn main() {
    let mut args = std::env::args().skip(1);
    if let Some(cmd) = args.next() {
        let raw = args.next().unwrap_or_else(|| "{}".into());
        println!("{}", app_lib::dispatch_json(&cmd, &raw));
        return;
    }
    let stdin = io::stdin();
    let mut stdout = io::stdout();
    for line in stdin.lock().lines() {
        let line = line.unwrap_or_default();
        if line.trim().is_empty() {
            continue;
        }
        let request: serde_json::Value = serde_json::from_str(&line).unwrap_or_else(|_| serde_json::json!({}));
        let cmd = request.get("cmd").and_then(|item| item.as_str()).unwrap_or("");
        let payload = request.get("payload").cloned().unwrap_or_else(|| serde_json::json!({}));
        let _ = writeln!(stdout, "{}", app_lib::dispatch(cmd, &payload));
        let _ = stdout.flush();
    }
}
