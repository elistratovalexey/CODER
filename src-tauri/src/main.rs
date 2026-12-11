#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::collections::HashMap;
use std::io::{BufRead, BufReader};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;
use tauri::webview::WebviewBuilder;
use tauri::{Emitter, LogicalPosition, LogicalSize, Manager, State, WebviewUrl};

struct Procs(Mutex<HashMap<u32, std::process::Child>>);
static NEXT_ID: AtomicU32 = AtomicU32::new(1);

const BRIDGE: &str = r#"
(function () {
  if (window.__ucBridge) return;
  window.__ucBridge = true;
  const send = (text) => {
    if (!text || !text.trim()) return;
    try {
      window.__TAURI_INTERNALS__.invoke("plugin:event|emit", { event: "qwenweb://code", payload: text });
    } catch (e) { /* ipc unavailable */ }
  };
  const btn = document.createElement("button");
  btn.textContent = "\u25B6 \u0412 \u0442\u0435\u0440\u043C\u0438\u043D\u0430\u043B";
  btn.style.cssText = "position:fixed;left:12px;bottom:12px;z-index:2147483647;display:none;padding:8px 14px;border-radius:10px;border:1px solid #3ddc84;background:#0b1020;color:#3ddc84;font:600 12px monospace;cursor:pointer;box-shadow:0 0 14px rgba(61,220,132,.45)";
  btn.onclick = () => send(window.getSelection().toString());
  document.addEventListener("selectionchange", () => {
    const t = window.getSelection().toString();
    btn.style.display = t && t.trim() ? "block" : "none";
  });
  document.documentElement.appendChild(btn);
  const hook = () => {
    document.querySelectorAll("pre").forEach((pre) => {
      if (pre.__uc) return;
      pre.__uc = true;
      pre.style.position = "relative";
      const b = document.createElement("button");
      b.textContent = "\u25B6";
      b.title = "\u041E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C \u0432 \u0442\u0435\u0440\u043C\u0438\u043D\u0430\u043B UniversalCoder";
      b.style.cssText = "position:absolute;top:6px;right:6px;z-index:99999;padding:3px 8px;border-radius:6px;border:1px solid #3ddc84;background:rgba(11,16,32,.85);color:#3ddc84;font:600 11px monospace;cursor:pointer";
      b.onclick = (e) => {
        e.stopPropagation();
        const clone = pre.cloneNode(true);
        clone.querySelectorAll("button").forEach((x) => x.remove());
        send(clone.innerText);
      };
      pre.appendChild(b);
    });
  };
  hook();
  new MutationObserver(hook).observe(document.documentElement, { childList: true, subtree: true });
})();
"#;

#[tauri::command]
fn app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
fn qwen_web_open(app: tauri::AppHandle, x: f64, y: f64, w: f64, h: f64) -> Result<(), String> {
    let win = app.get_window("main").ok_or("main window not found")?;
    if let Some(wv) = app.get_webview("qwenweb") {
        wv.set_position(LogicalPosition::new(x, y)).map_err(|e| e.to_string())?;
        wv.set_size(LogicalSize::new(w, h)).map_err(|e| e.to_string())?;
        return Ok(());
    }
    let url = "https://chat.qwen.ai/".parse::<tauri::Url>().map_err(|e| e.to_string())?;
    let builder = WebviewBuilder::new("qwenweb", WebviewUrl::External(url))
        .user_agent("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
        .initialization_script(BRIDGE);
    win.add_child(builder, LogicalPosition::new(x, y), LogicalSize::new(w, h))
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn qwen_web_bounds(app: tauri::AppHandle, x: f64, y: f64, w: f64, h: f64) -> Result<(), String> {
    if let Some(wv) = app.get_webview("qwenweb") {
        wv.set_position(LogicalPosition::new(x, y)).map_err(|e| e.to_string())?;
        wv.set_size(LogicalSize::new(w, h)).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn qwen_web_reload(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(wv) = app.get_webview("qwenweb") {
        wv.eval("location.reload()").map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn qwen_web_close(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(wv) = app.get_webview("qwenweb") {
        let _ = wv.close();
    }
    Ok(())
}

#[tauri::command]
fn qwen_web_cookies(app: tauri::AppHandle, header: String) -> Result<usize, String> {
    let wv = app.get_webview("qwenweb").ok_or("Сначала откройте режим «Проекты»")?;
    let pairs: Vec<(String, String)> = header
        .split(';')
        .filter_map(|p| p.split_once('='))
        .map(|(k, v)| (k.trim().to_string(), v.trim().to_string()))
        .filter(|(k, _)| !k.is_empty())
        .collect();
    if pairs.is_empty() {
        return Err("Пустой заголовок Cookie".into());
    }

    #[cfg(target_os = "linux")]
    {
        let count = pairs.len();
        wv.with_webview(move |platform| {
            use webkit2gtk::glib::translate::from_glib_none;
            unsafe {
                let webkit: webkit2gtk::WebView =
                    from_glib_none(platform.inner() as *mut webkit2gtk::ffi::WebKitWebView);
                if let Some(ctx) = webkit.web_context() {
                    if let Some(cm) = ctx.cookie_manager() {
                        for (name, value) in &pairs {
                            for domain in [".qwen.ai", "chat.qwen.ai"] {
                                let cookie = webkit2gtk::soup::Cookie::new(domain, name, value, "/", -1);
                                cookie.set_secure(true);
                                cookie.set_http_only(true);
                                cm.add_cookie(&cookie, None::<&webkit2gtk::gio::Cancellable>, |_| {});
                            }
                        }
                    }
                }
            }
        })
        .map_err(|e| e.to_string())?;
        let _ = wv.eval("location.reload()");
        return Ok(count);
    }

    #[cfg(not(target_os = "linux"))]
    {
        let _ = pairs;
        Err("Импорт сессии доступен на Ubuntu. На Windows используйте API-чат или браузер.".into())
    }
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
        .invoke_handler(tauri::generate_handler![
            app_version,
            qwen_web_open,
            qwen_web_bounds,
            qwen_web_reload,
            qwen_web_close,
            qwen_web_cookies,
            run_command,
            term_kill,
            open_external
        ])
        .run(tauri::generate_context!())
        .expect("error while running UniversalCoder");
}
