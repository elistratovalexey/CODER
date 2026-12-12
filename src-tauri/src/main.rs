#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::collections::HashMap;
use std::io::{BufRead, BufReader};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;
use tauri::{Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, WindowEvent};

struct Procs(Mutex<HashMap<u32, std::process::Child>>);
static NEXT_ID: AtomicU32 = AtomicU32::new(1);

const UA: &str = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const BRIDGE_PORT: u16 = 46321;

#[cfg(target_os = "linux")]
const BRIDGE: &str = r#"
(function () {
  if (window.__ucBridge) return;
  window.__ucBridge = true;
  const send = (text) => {
    if (!text || !text.trim()) return;
    location.assign("https://chat.qwen.ai/__uc_code__#" + encodeURIComponent(text));
  };
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && (e.key === "v" || e.key === "V")) {
      e.preventDefault();
      location.assign("https://chat.qwen.ai/__uc_paste__");
    }
  }, true);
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

#[cfg(not(target_os = "linux"))]
const BRIDGE: &str = r#"
(function () {
  if (window.__ucBridge) return;
  window.__ucBridge = true;
  const send = (text) => {
    if (!text || !text.trim()) return;
    try {
      window.__TAURI_INTERNALS__.invoke("plugin:event|emit", { event: "qwenweb://code", payload: text });
    } catch (e) { /* ignore */ }
  };
  const btn = document.createElement("button");
  btn.textContent = "\u25B6 \u0412 \u0442\u0435\u0440\u043C\u0438\u043D\u0430\u043B";
  btn.style.cssText = "position:fixed;left:12px;bottom:12px;z-index:2147483647;display:none;padding:8px 14px;border-radius:10px;border:1px solid #3ddc84;background:#0b1020;color:#3ddc84;font:600 12px monospace;cursor:pointer";
  btn.onclick = () => send(window.getSelection().toString());
  document.addEventListener("selectionchange", () => {
    const t = window.getSelection().toString();
    btn.style.display = t && t.trim() ? "block" : "none";
  });
  document.documentElement.appendChild(btn);
})();
"#;

#[tauri::command]
fn app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

/* ================= Linux: нативный WebKitWebView внутри панели ================= */
#[cfg(target_os = "linux")]
mod qwen {
    use gtk::prelude::*;
    use std::sync::atomic::Ordering;
    use tauri::{Emitter, Manager};
    use webkit2gtk::{
        CookieManagerExt, SettingsExt, UserContentInjectedFrames, UserContentManager,
        UserContentManagerExt, UserScript, UserScriptInjectionTime, WebContextExt, WebView, WebViewExt,
    };

    const MAIN_NAME: &str = "uc-main";
    const CHAT_NAME: &str = "uc-qwen";

    fn ensure_layout(main_wv: &WebView) -> Option<gtk::Overlay> {
        main_wv.set_widget_name(MAIN_NAME);
        let parent = main_wv.parent()?;
        if let Ok(ov) = parent.clone().downcast::<gtk::Overlay>() {
            return Some(ov);
        }
        let cont = parent.downcast_ref::<gtk::Container>()?;
        let overlay = gtk::Overlay::new();
        cont.remove(main_wv);
        overlay.add(main_wv);
        cont.add(&overlay);
        overlay.set_hexpand(true);
        overlay.set_vexpand(true);
        if let Some(bx) = parent.downcast_ref::<gtk::Box>() {
            bx.set_child_packing(&overlay, true, true, 0, gtk::PackType::Start);
        }
        overlay.show();
        main_wv.show();
        Some(overlay)
    }

    fn find_chat(ov: &gtk::Overlay) -> Option<WebView> {
        ov.children()
            .into_iter()
            .find(|w| w.widget_name().as_str() == CHAT_NAME)
            .and_then(|w| w.downcast::<WebView>().ok())
    }

    fn place(_ov: &gtk::Overlay, chat: &WebView, x: f64, y: f64, w: f64, h: f64) {
        chat.set_hexpand(false);
        chat.set_vexpand(false);
        chat.set_halign(gtk::Align::Start);
        chat.set_valign(gtk::Align::Start);
        chat.set_margin_start(x.max(0.0) as i32);
        chat.set_margin_top(y.max(0.0) as i32);
        let wi = w.max(1.0) as i32;
        let hi = h.max(1.0) as i32;
        let (cw, ch) = chat.size_request();
        if cw != wi || ch != hi {
            chat.set_size_request(wi, hi);
        }
    }

    pub fn open(app: &tauri::AppHandle, x: f64, y: f64, w: f64, h: f64) -> Result<(), String> {
        let app_owned = app.clone();
        let wv = app.get_webview("main").ok_or("main webview not found")?;
        wv.with_webview(move |p| {
            let main_wv = p.inner();
            let Some(overlay) = ensure_layout(&main_wv) else { return };
            let mut created = false;
            let chat = match find_chat(&overlay) {
                Some(c) => c,
                None => {
                    created = true;
                    let ucm = UserContentManager::new();
                    ucm.add_script(&UserScript::new(
                        super::BRIDGE,
                        UserContentInjectedFrames::AllFrames,
                        UserScriptInjectionTime::Start,
                        &[],
                        &[],
                    ));
                    let ctx = main_wv.web_context().unwrap_or_else(|| webkit2gtk::WebContext::builder().build());
                    let c = WebView::builder().user_content_manager(&ucm).web_context(&ctx).build();
                    c.set_widget_name(CHAT_NAME);
                    if let Some(st) = WebViewExt::settings(&c) {
                        st.set_user_agent(Some(super::UA));
                        st.set_enable_developer_extras(true);
                    }
                    let retries = std::sync::Arc::new(std::sync::atomic::AtomicU32::new(0));
                    let app_err = app_owned.clone();
                    let r_err = retries.clone();
                    c.connect_load_failed(move |view, _event, _uri, error| {
                        let msg = error.to_string();
                        let _ = app_err.emit("qwenweb://load-error", msg);
                        if r_err.load(Ordering::SeqCst) < 2 {
                            r_err.fetch_add(1, Ordering::SeqCst);
                            let v = view.clone();
                            gtk::glib::idle_add_local_once(move || {
                                v.load_uri("https://chat.qwen.ai/");
                            });
                        }
                        true
                    });
                    let app_ok = app_owned.clone();
                    let r_ok = retries.clone();
                    c.connect_load_changed(move |_view, event| {
                        if event == webkit2gtk::LoadEvent::Finished {
                            r_ok.store(0, Ordering::SeqCst);
                            let _ = app_ok.emit("qwenweb://load-ok", ());
                        }
                    });
                    overlay.add_overlay(&c);
                    c.show();
                    c
                }
            };
            place(&overlay, &chat, x, y, w, h);
            if created {
                chat.load_uri("https://chat.qwen.ai/");
            }
        })
        .map_err(|e| e.to_string())
    }

    pub fn bounds(app: &tauri::AppHandle, x: f64, y: f64, w: f64, h: f64) -> Result<(), String> {
        let wv = app.get_webview("main").ok_or("main webview not found")?;
        wv.with_webview(move |p| {
            let main_wv = p.inner();
            if let Some(overlay) = ensure_layout(&main_wv) {
                if let Some(chat) = find_chat(&overlay) {
                    place(&overlay, &chat, x, y, w, h);
                }
            }
        })
        .map_err(|e| e.to_string())
    }

    pub fn set_visible(app: &tauri::AppHandle, visible: bool) {
        if let Some(wv) = app.get_webview("main") {
            let _ = wv.with_webview(move |p| {
                let main_wv = p.inner();
                if let Some(overlay) = ensure_layout(&main_wv) {
                    if let Some(chat) = find_chat(&overlay) {
                        if visible {
                            chat.show();
                        } else {
                            chat.hide();
                        }
                    }
                }
            });
        }
    }

    pub fn close(app: &tauri::AppHandle) -> Result<(), String> {
        let wv = app.get_webview("main").ok_or("main webview not found")?;
        wv.with_webview(move |p| {
            let main_wv = p.inner();
            if let Some(overlay) = ensure_layout(&main_wv) {
                if let Some(chat) = find_chat(&overlay) {
                    overlay.remove(&chat);
                }
            }
        })
        .map_err(|e| e.to_string())
    }

    #[allow(deprecated)]
    pub fn paste(app: &tauri::AppHandle) {
        let Some(wv) = app.get_webview("main") else { return };
        let _ = wv.with_webview(move |p| {
            let main_wv = p.inner();
            let Some(overlay) = ensure_layout(&main_wv) else { return };
            let Some(chat) = find_chat(&overlay) else { return };
            let Some(display) = gtk::gdk::Display::default() else { return };
            let Some(clipboard) = gtk::Clipboard::default(&display) else { return };
            if let Some(pixbuf) = clipboard.wait_for_image() {
                if let Ok(buf) = pixbuf.save_to_bufferv("png", &[]) {
                    use base64::Engine;
                    let b64 = base64::engine::general_purpose::STANDARD.encode(&buf);
                    let js = format!(
                        "(function(){{var b=atob({});var a=new Uint8Array(b.length);for(var i=0;i<b.length;i++)a[i]=b.charCodeAt(i);var f=new File([a],'screenshot.png',{{type:'image/png'}});var dt=new DataTransfer();dt.items.add(f);var t=document.activeElement||document.body;var e=new Event('paste',{{bubbles:true,cancelable:true}});Object.defineProperty(e,'clipboardData',{{value:dt}});t.dispatchEvent(e);var d=new Event('drop',{{bubbles:true,cancelable:true}});Object.defineProperty(d,'dataTransfer',{{value:dt}});t.dispatchEvent(d);}})();",
                        serde_json::to_string(&b64).unwrap_or_default()
                    );
                    chat.run_javascript(&js, None::<&webkit2gtk::gio::Cancellable>, |_| {});
                }
            } else if let Some(text) = clipboard.wait_for_text() {
                let text = text.to_string();
                let js = format!("document.execCommand('insertText',false,{});", serde_json::to_string(&text).unwrap_or_default());
                chat.run_javascript(&js, None::<&webkit2gtk::gio::Cancellable>, |_| {});
            }
        });
    }

    pub fn reload(app: &tauri::AppHandle) -> Result<(), String> {
        let wv = app.get_webview("main").ok_or("main webview not found")?;
        wv.with_webview(move |p| {
            let main_wv = p.inner();
            if let Some(overlay) = ensure_layout(&main_wv) {
                if let Some(chat) = find_chat(&overlay) {
                    chat.reload();
                }
            }
        })
        .map_err(|e| e.to_string())
    }

    pub fn cookies(app: &tauri::AppHandle, header: String) -> Result<usize, String> {
        let pairs: Vec<(String, String)> = header
            .split(';')
            .filter_map(|q| q.split_once('='))
            .map(|(k, v)| (k.trim().to_string(), v.trim().to_string()))
            .filter(|(k, _)| !k.is_empty())
            .collect();
        if pairs.is_empty() {
            return Err("Пустой заголовок Cookie".into());
        }
        let count = pairs.len();
        let wv = app.get_webview("main").ok_or("main webview not found")?;
        wv.with_webview(move |p| {
            let main_wv = p.inner();
            let Some(overlay) = ensure_layout(&main_wv) else { return };
            let Some(chat) = find_chat(&overlay) else { return };
            if let Some(ctx) = chat.web_context() {
                if let Some(cm) = ctx.cookie_manager() {
                    for (name, value) in &pairs {
                        for domain in [".qwen.ai", "chat.qwen.ai"] {
                            let mut cookie = soup::Cookie::new(domain, name, value, "/", -1);
                            cookie.set_secure(true);
                            cookie.set_http_only(true);
                            cm.add_cookie(&mut cookie, None::<&webkit2gtk::gio::Cancellable>, |_| {});
                        }
                    }
                }
            }
            chat.reload();
        })
        .map_err(|e| e.to_string())?;
        Ok(count)
    }
}

#[cfg(target_os = "linux")]
#[tauri::command]
fn qwen_web_open(app: tauri::AppHandle, x: f64, y: f64, w: f64, h: f64) -> Result<(), String> {
    qwen::open(&app, x, y, w, h)
}
#[cfg(target_os = "linux")]
#[tauri::command]
fn qwen_web_bounds(app: tauri::AppHandle, x: f64, y: f64, w: f64, h: f64) -> Result<(), String> {
    qwen::bounds(&app, x, y, w, h)
}
#[cfg(target_os = "linux")]
#[tauri::command]
fn qwen_web_reload(app: tauri::AppHandle) -> Result<(), String> {
    qwen::reload(&app)
}
#[cfg(target_os = "linux")]
#[tauri::command]
fn qwen_web_close(app: tauri::AppHandle) -> Result<(), String> {
    qwen::close(&app)
}
#[cfg(target_os = "linux")]
#[tauri::command]
fn qwen_web_cookies(app: tauri::AppHandle, header: String) -> Result<usize, String> {
    qwen::cookies(&app, header)
}

/* ============ Не-Linux: прежнее overlay-окно ============ */
#[cfg(not(target_os = "linux"))]
mod qwenwin {
    use tauri::{Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder};

    fn place(app: &tauri::AppHandle, x: f64, y: f64, w: f64, h: f64) -> Result<(), String> {
        let main = app.get_webview_window("main").ok_or("main window not found")?;
        let ov = app.get_webview_window("qwenweb").ok_or("overlay not open")?;
        let scale = main.scale_factor().map_err(|e| e.to_string())?;
        let ip = main.inner_position().map_err(|e| e.to_string())?;
        ov.set_position(PhysicalPosition::new(ip.x as f64 + x * scale, ip.y as f64 + y * scale))
            .map_err(|e| e.to_string())?;
        ov.set_size(PhysicalSize::new((w * scale).max(1.0), (h * scale).max(1.0)))
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn open(app: &tauri::AppHandle, x: f64, y: f64, w: f64, h: f64) -> Result<(), String> {
        if app.get_webview_window("qwenweb").is_none() {
            let url = "https://chat.qwen.ai/".parse::<tauri::Url>().map_err(|e| e.to_string())?;
            WebviewWindowBuilder::new(app, "qwenweb", WebviewUrl::External(url))
                .decorations(false)
                .skip_taskbar(true)
                .always_on_top(true)
                .visible(false)
                .user_agent(super::UA)
                .initialization_script(super::BRIDGE)
                .build()
                .map_err(|e| e.to_string())?;
        }
        place(app, x, y, w, h)?;
        if let Some(ov) = app.get_webview_window("qwenweb") {
            ov.show().map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    pub fn bounds(app: &tauri::AppHandle, x: f64, y: f64, w: f64, h: f64) -> Result<(), String> {
        if app.get_webview_window("qwenweb").is_some() {
            place(app, x, y, w, h)?;
        }
        Ok(())
    }

    pub fn reload(app: &tauri::AppHandle) -> Result<(), String> {
        if let Some(ov) = app.get_webview_window("qwenweb") {
            ov.eval("location.reload()").map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    pub fn set_visible(app: &tauri::AppHandle, visible: bool) {
        if let Some(ov) = app.get_webview_window("qwenweb") {
            if visible {
                let _ = ov.show();
            } else {
                let _ = ov.hide();
            }
        }
    }

    pub fn close(app: &tauri::AppHandle) -> Result<(), String> {
        if let Some(ov) = app.get_webview_window("qwenweb") {
            let _ = ov.close();
        }
        Ok(())
    }

    pub fn paste(_app: &tauri::AppHandle) {}

    pub fn cookies(app: &tauri::AppHandle, header: String) -> Result<usize, String> {
        let _ = (app, header);
        Err("Импорт сессии доступен на Ubuntu. На Windows используйте API-чат или браузер.".into())
    }
}

#[cfg(not(target_os = "linux"))]
#[tauri::command]
fn qwen_web_open(app: tauri::AppHandle, x: f64, y: f64, w: f64, h: f64) -> Result<(), String> {
    qwenwin::open(&app, x, y, w, h)
}
#[cfg(not(target_os = "linux"))]
#[tauri::command]
fn qwen_web_bounds(app: tauri::AppHandle, x: f64, y: f64, w: f64, h: f64) -> Result<(), String> {
    qwenwin::bounds(&app, x, y, w, h)
}
#[cfg(not(target_os = "linux"))]
#[tauri::command]
fn qwen_web_reload(app: tauri::AppHandle) -> Result<(), String> {
    qwenwin::reload(&app)
}
#[cfg(not(target_os = "linux"))]
#[tauri::command]
fn qwen_web_close(app: tauri::AppHandle) -> Result<(), String> {
    qwenwin::close(&app)
}
#[cfg(not(target_os = "linux"))]
#[tauri::command]
fn qwen_web_cookies(app: tauri::AppHandle, header: String) -> Result<usize, String> {
    qwenwin::cookies(&app, header)
}

#[derive(serde::Serialize)]
struct Capture {
    code: i32,
    output: String,
}

#[tauri::command]
async fn run_capture(cmd: String, cwd: Option<String>, timeout_secs: Option<u64>) -> Result<Capture, String> {
    tauri::async_runtime::spawn_blocking(move || run_capture_blocking(cmd, cwd, timeout_secs))
        .await
        .map_err(|e| e.to_string())?
}

fn run_capture_blocking(cmd: String, cwd: Option<String>, timeout_secs: Option<u64>) -> Result<Capture, String> {
    let dir = resolve_dir(cwd);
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
    c.current_dir(&dir).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = c.spawn().map_err(|e| e.to_string())?;
    let (tx, rx) = std::sync::mpsc::channel::<(u8, String)>();
    if let Some(out) = child.stdout.take() {
        let tx = tx.clone();
        std::thread::spawn(move || {
            let mut s = String::new();
            let _ = std::io::Read::read_to_string(&mut BufReader::new(out), &mut s);
            let _ = tx.send((0, s));
        });
    } else {
        let _ = tx.send((0, String::new()));
    }
    if let Some(err) = child.stderr.take() {
        let tx = tx.clone();
        std::thread::spawn(move || {
            let mut s = String::new();
            let _ = std::io::Read::read_to_string(&mut BufReader::new(err), &mut s);
            let _ = tx.send((1, s));
        });
    } else {
        let _ = tx.send((1, String::new()));
    }
    drop(tx);
    let limit = std::time::Duration::from_secs(timeout_secs.unwrap_or(600));
    let start = std::time::Instant::now();
    let mut so = String::new();
    let mut se = String::new();
    let mut got = 0;
    while got < 2 {
        let left = limit.checked_sub(start.elapsed()).unwrap_or(std::time::Duration::ZERO);
        match rx.recv_timeout(left) {
            Ok((k, t)) => {
                if k == 0 { so.push_str(&t); } else { se.push_str(&t); }
                got += 1;
            }
            Err(_) => break,
        }
    }
    if got < 2 {
        let _ = child.kill();
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    let mut output = format!("{}{}", so, se);
    if output.len() > 20000 {
        output = output[output.len() - 20000..].to_string();
    }
    Ok(Capture { code: status.code().unwrap_or(-1), output })
}

const LOGIN_BRIDGE: &str = r#"
(function () {
  if (window.__ucLogin) return;
  window.__ucLogin = true;
  const b = document.createElement("button");
  b.textContent = "\u2714 \u0412\u0445\u043E\u0434 \u0437\u0430\u0432\u0435\u0440\u0448\u0451\u043D \u2014 \u0432 \u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u0435";
  b.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483647;padding:10px 16px;border-radius:10px;border:1px solid #3ddc84;background:#0b1020;color:#3ddc84;font:600 13px sans-serif;cursor:pointer;box-shadow:0 0 16px rgba(61,220,132,.5)";
  b.onclick = () => {
    location.assign("https://chat.qwen.ai/__uc_login_done__");
  };
  document.documentElement.appendChild(b);
})();
"#;

#[tauri::command]
fn qwen_login_open(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("qwenlogin") {
        let _ = w.show();
        let _ = w.set_focus();
        return Ok(());
    }
    let url = "https://chat.qwen.ai/".parse::<tauri::Url>().map_err(|e| e.to_string())?;
    let handle = app.clone();
    WebviewWindowBuilder::new(&app, "qwenlogin", WebviewUrl::External(url))
        .title("Вход в Qwen через Google")
        .inner_size(1020.0, 820.0)
        .center()
        .user_agent(UA)
        .initialization_script(LOGIN_BRIDGE)
        .on_navigation(move |u| {
            if u.path() == "/__uc_login_done__" {
                let _ = handle.emit("qwenweb://login-done", ());
                if let Some(w) = handle.get_webview_window("qwenlogin") {
                    let _ = w.close();
                }
                if let Some(m) = handle.get_webview_window("main") {
                    let _ = m.set_focus();
                }
                return false;
            }
            if u.path() == "/__uc_code__" {
                if let Some(frag) = u.fragment() {
                    let text = pct_decode(frag);
                    if !text.trim().is_empty() {
                        let _ = handle.emit("qwenweb://code", text);
                    }
                }
                return false;
            }
            if u.path() == "/__uc_paste__" {
                #[cfg(target_os = "linux")]
                qwen::paste(&handle);
                #[cfg(not(target_os = "linux"))]
                qwenwin::paste(&handle);
                return false;
            }
            true
        })
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn qwen_paste_clipboard(app: tauri::AppHandle) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    qwen::paste(&app);
    #[cfg(not(target_os = "linux"))]
    qwenwin::paste(&app);
    Ok(())
}

#[tauri::command]
fn qwen_login_close(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("qwenlogin") {
        let _ = w.close();
    }
    Ok(())
}

#[tauri::command]
fn write_temp_file_b64(name: String, data: String) -> Result<String, String> {
    use base64::Engine;
    let safe: String = name
        .chars()
        .filter(|c| c.is_alphanumeric() || *c == '.' || *c == '_' || *c == '-')
        .collect();
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data.as_bytes())
        .map_err(|e| e.to_string())?;
    let path = std::env::temp_dir().join(format!("uc-update-{}", safe));
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn clipboard_read_fallback() -> Result<String, String> {
    #[cfg(target_os = "linux")]
    {
        let candidates: [(&str, Vec<&str>); 3] = [
            ("wl-paste", vec!["--no-newline"]),
            ("xclip", vec!["-selection", "clipboard", "-o"]),
            ("xsel", vec!["--clipboard", "--output"]),
        ];
        for (cmd, args) in candidates {
            if let Ok(out) = Command::new(cmd).args(&args).output() {
                if out.status.success() {
                    let t = String::from_utf8_lossy(&out.stdout).to_string();
                    if !t.is_empty() {
                        return Ok(t);
                    }
                }
            }
        }
        Err("Буфер обмена недоступен".into())
    }
    #[cfg(not(target_os = "linux"))]
    {
        Err("Системный fallback буфера доступен только на Linux".into())
    }
}

#[tauri::command]
fn qwen_web_set_visible(app: tauri::AppHandle, visible: bool) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    qwen::set_visible(&app, visible);
    #[cfg(not(target_os = "linux"))]
    qwenwin::set_visible(&app, visible);
    Ok(())
}

/* ================= Терминал и прочее ================= */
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

#[cfg(target_os = "linux")]
fn start_bridge_server(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        let listener = match std::net::TcpListener::bind(("127.0.0.1", BRIDGE_PORT)) {
            Ok(l) => l,
            Err(_) => return,
        };
        for stream in listener.incoming() {
            let Ok(mut s) = stream else { continue };
            let app2 = app.clone();
            std::thread::spawn(move || {
                let mut buf = Vec::new();
                let mut tmp = [0u8; 4096];
                let mut header_end = None;
                loop {
                    match s.read(&mut tmp) {
                        Ok(0) => break,
                        Ok(n) => {
                            buf.extend_from_slice(&tmp[..n]);
                            if let Some(pos) = find_header_end(&buf) {
                                header_end = Some(pos);
                                break;
                            }
                            if buf.len() > 65536 { break; }
                        }
                        Err(_) => return,
                    }
                }
                let Some(pos) = header_end else { return };
                let head = String::from_utf8_lossy(&buf[..pos]).to_string();
                let mut body = buf[pos..].to_vec();
                let len = head
                    .lines()
                    .find_map(|l| l.to_lowercase().strip_prefix("content-length:").map(|v| v.trim().parse::<usize>().unwrap_or(0)))
                    .unwrap_or(0);
                while body.len() < len {
                    match s.read(&mut tmp) {
                        Ok(0) => break,
                        Ok(n) => body.extend_from_slice(&tmp[..n]),
                        Err(_) => break,
                    }
                }
                let cors = "HTTP/1.1 200 OK\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok";
                let _ = s.write_all(cors.as_bytes());
                if head.starts_with("OPTIONS") {
                    return;
                }
                if head.starts_with("POST") {
                    let text = String::from_utf8_lossy(&body[..len.min(body.len())]).to_string();
                    if !text.trim().is_empty() {
                        let _ = app2.emit("qwenweb://code", text);
                    }
                }
            });
        }
    });
}

fn pct_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out: Vec<u8> = Vec::new();
    let mut i = 0;
    let hex = |c: u8| -> Option<u8> {
        match c {
            b'0'..=b'9' => Some(c - b'0'),
            b'a'..=b'f' => Some(c - b'a' + 10),
            b'A'..=b'F' => Some(c - b'A' + 10),
            _ => None,
        }
    };
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let (Some(h), Some(l)) = (hex(b[i + 1]), hex(b[i + 2])) {
                out.push(h * 16 + l);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

#[cfg(target_os = "linux")]
fn find_header_end(buf: &[u8]) -> Option<usize> {
    buf.windows(4).position(|w| w == b"\r\n\r\n").map(|p| p + 4)
}

#[cfg(target_os = "linux")]
use std::io::{Read, Write};


fn resolve_dir(cwd: Option<String>) -> std::path::PathBuf {
    cwd.filter(|d| !d.trim().is_empty())
        .map(std::path::PathBuf::from)
        .filter(|d| d.is_dir())
        .unwrap_or_else(|| {
            std::env::var("HOME")
                .or_else(|_| std::env::var("USERPROFILE"))
                .map(std::path::PathBuf::from)
                .unwrap_or_else(|_| std::env::current_dir().unwrap_or_default())
        })
}

fn emit_out(app: &tauri::AppHandle, text: &str, stream: &str) {
    for line in text.lines() {
        let _ = app.emit("term://out", serde_json::json!({"id": 0, "stream": stream, "line": line}));
    }
}

fn combined(out: &std::process::Output) -> String {
    format!(
        "{}{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    )
}

#[derive(serde::Serialize)]
struct ContextFile {
    path: String,
    content: String,
    truncated: bool,
}

#[tauri::command]
async fn apply_patch(app: tauri::AppHandle, cwd: Option<String>, patch: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || apply_patch_blocking(app, cwd, patch))
        .await
        .map_err(|e| e.to_string())?
}

fn apply_patch_blocking(app: tauri::AppHandle, cwd: Option<String>, patch: String) -> Result<String, String> {
    let dir = resolve_dir(cwd);
    let id = NEXT_ID.fetch_add(1, Ordering::SeqCst);
    let tmp = std::env::temp_dir().join(format!("uc-patch-{}-{}.diff", std::process::id(), id));
    std::fs::write(&tmp, patch.as_bytes()).map_err(|e| e.to_string())?;
    let check = Command::new("git")
        .args(["apply", "--check"])
        .arg(&tmp)
        .current_dir(&dir)
        .output()
        .map_err(|e| e.to_string())?;
    if !check.status.success() {
        let msg = combined(&check);
        emit_out(&app, &msg, "stderr");
        let _ = std::fs::remove_file(&tmp);
        return Err(msg);
    }
    let apply = Command::new("git")
        .arg("apply")
        .arg(&tmp)
        .current_dir(&dir)
        .output()
        .map_err(|e| e.to_string())?;
    let msg = combined(&apply);
    emit_out(&app, if msg.trim().is_empty() { "patch applied" } else { &msg }, "stdout");
    let _ = std::fs::remove_file(&tmp);
    if apply.status.success() {
        Ok("Патч применён".into())
    } else {
        Err(msg)
    }
}

#[tauri::command]
async fn git_commit_push(
    app: tauri::AppHandle,
    cwd: Option<String>,
    message: String,
    add_all: bool,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || git_commit_push_blocking(app, cwd, message, add_all))
        .await
        .map_err(|e| e.to_string())?
}

fn git_commit_push_blocking(
    app: tauri::AppHandle,
    cwd: Option<String>,
    message: String,
    add_all: bool,
) -> Result<String, String> {
    let dir = resolve_dir(cwd);
    let mut log = String::new();
    if add_all {
        let out = Command::new("git").args(["add", "-A"]).current_dir(&dir).output().map_err(|e| e.to_string())?;
        let t = combined(&out);
        emit_out(&app, &t, "stdout");
        log.push_str(&t);
        if !out.status.success() {
            return Err(t);
        }
    }
    let commit = Command::new("git").args(["commit", "-m", &message]).current_dir(&dir).output().map_err(|e| e.to_string())?;
    let ct = combined(&commit);
    emit_out(&app, &ct, if commit.status.success() { "stdout" } else { "stderr" });
    log.push_str(&ct);
    if !commit.status.success() {
        if ct.contains("nothing to commit") {
            return Ok("Нечего коммитить".into());
        }
        return Err(ct);
    }
    let push = Command::new("git").arg("push").current_dir(&dir).output().map_err(|e| e.to_string())?;
    let pt = combined(&push);
    emit_out(&app, &pt, if push.status.success() { "stdout" } else { "stderr" });
    log.push_str(&pt);
    if push.status.success() {
        Ok("Коммит и пуш выполнены".into())
    } else {
        Err(pt)
    }
}

#[tauri::command]
fn list_files(cwd: Option<String>) -> Result<Vec<String>, String> {
    let dir = resolve_dir(cwd);
    let out = Command::new("git").arg("ls-files").current_dir(&dir).output().map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err("Не git-репозиторий или git недоступен".into());
    }
    Ok(String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter(|l| !l.trim().is_empty())
        .take(3000)
        .map(|l| l.to_string())
        .collect())
}

#[tauri::command]
fn read_files(cwd: Option<String>, paths: Vec<String>) -> Result<Vec<ContextFile>, String> {
    let dir = resolve_dir(cwd);
    let base = dir.canonicalize().map_err(|e| e.to_string())?;
    let mut total = 0usize;
    let mut res = Vec::new();
    for p in paths.iter().take(40) {
        let full = dir.join(p);
        let Ok(canon) = full.canonicalize() else { continue };
        if !canon.starts_with(&base) {
            continue;
        }
        let Ok(text) = std::fs::read_to_string(&canon) else { continue };
        let mut content = text;
        let mut truncated = false;
        if content.chars().count() > 20000 {
            content = content.chars().take(20000).collect();
            truncated = true;
        }
        total += content.len();
        res.push(ContextFile { path: p.clone(), content, truncated });
        if total > 150000 {
            break;
        }
    }
    Ok(res)
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_notification::init())
        .manage(Procs(Mutex::new(HashMap::new())))
        .setup(|app| {
            let handle = app.handle().clone();
            #[cfg(target_os = "linux")]
            start_bridge_server(handle.clone());
            if let Some(main) = app.get_webview_window("main") {
                main.on_window_event(move |ev| match ev {
                    WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
                        let _ = handle.emit("win://sync", ());
                    }
                    WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed => {
                        let _ = handle.emit("win://close", ());
                    }
                    _ => {}
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_version,
            qwen_web_open,
            qwen_web_bounds,
            qwen_web_reload,
            qwen_web_close,
            qwen_web_cookies,
            qwen_web_set_visible,
            qwen_login_open,
            qwen_login_close,
            qwen_paste_clipboard,
            clipboard_read_fallback,
            run_capture,
            write_temp_file_b64,
            run_command,
            term_kill,
            open_external,
            apply_patch,
            git_commit_push,
            list_files,
            read_files
        ])
        .run(tauri::generate_context!())
        .expect("error while running UniversalCoder");
}
