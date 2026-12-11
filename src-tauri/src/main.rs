#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::collections::HashMap;
use std::io::{BufRead, BufReader};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;
use tauri::{Emitter, Manager, State};

struct Procs(Mutex<HashMap<u32, std::process::Child>>);
static NEXT_ID: AtomicU32 = AtomicU32::new(1);

#[tauri::command]
fn app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
fn run_command(
    app: tauri::AppHandle,
    procs: State<Procs>,
    cmd: String,
    cwd: Option<String>,
) -> Result<u32, String> {
    let id = NEXT_ID.fetch_add(1, Ordering::SeqCst);

    let mut c = if cfg!(windows) {
        let mut c = Command::new("cmd");
        c.args(["/C", &cmd]);
        c
    } else {
        let mut c = Command::new("bash");
        c.args(["-lc", &cmd]);
        c
    };

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x08000000);
    }

    let dir = cwd
        .filter(|d| !d.trim().is_empty())
        .or_else(|| std::env::var("HOME").ok())
        .or_else(|| std::env::var("USERPROFILE").ok());
    if let Some(dir) = dir {
        if std::path::Path::new(&dir).is_dir() {
            c.current_dir(dir);
        }
    }

    c.stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = c.spawn().map_err(|e| e.to_string())?;

    if let Some(out) = child.stdout.take() {
        let app2 = app.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(out).lines().flatten() {
                let _ = app2.emit("term://out", serde_json::json!({"id": id, "stream": "stdout", "line": line}));
            }
        });
    }
    if let Some(err) = child.stderr.take() {
        let app2 = app.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(err).lines().flatten() {
                let _ = app2.emit("term://out", serde_json::json!({"id": id, "stream": "stderr", "line": line}));
            }
        });
    }

    procs.0.lock().unwrap().insert(id, child);

    let app3 = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_millis(120));
        let procs = app3.state::<Procs>();
        let mut map = procs.0.lock().unwrap();
        match map.get_mut(&id) {
            Some(ch) => match ch.try_wait() {
                Ok(Some(status)) => {
                    let code = status.code();
                    map.remove(&id);
                    drop(map);
                    let _ = app3.emit("term://exit", serde_json::json!({"id": id, "code": code}));
                    break;
                }
                Ok(None) => {}
                Err(_) => {
                    map.remove(&id);
                    drop(map);
                    let _ = app3.emit("term://exit", serde_json::json!({"id": id, "code": null}));
                    break;
                }
            },
            None => break,
        }
    });

    Ok(id)
}

#[tauri::command]
fn term_kill(procs: State<Procs>, id: u32) -> Result<(), String> {
    let mut map = procs.0.lock().unwrap();
    if let Some(ch) = map.get_mut(&id) {
        ch.kill().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn open_external(url: String) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        Command::new("xdg-open").arg(&url).spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "windows")]
    {
        Command::new("cmd").args(["/C", "start", "", &url]).spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open").arg(&url).spawn().map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(Procs(Mutex::new(HashMap::new())))
        .invoke_handler(tauri::generate_handler![app_version, run_command, term_kill, open_external])
        .run(tauri::generate_context!())
        .expect("error while running UniversalCoder");
}
