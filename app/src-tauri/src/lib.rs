mod shell;

use std::env::var;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use tauri::{App, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

/// the dev server of the Music app has a certificate of its own
#[cfg(all(target_os = "linux", debug_assertions))]
fn trust_dev_server(window: &WebviewWindow) -> tauri::Result<()> {
    window.with_webview(|webview| {
        use webkit2gtk::{TLSErrorsPolicy, WebViewExt, WebsiteDataManagerExt};
        if let Some(data) = webview.inner().website_data_manager() {
            data.set_tls_errors_policy(TLSErrorsPolicy::Ignore);
        }
    })
}

#[cfg(not(all(target_os = "linux", debug_assertions)))]
fn trust_dev_server(_: &WebviewWindow) -> tauri::Result<()> {
    Ok(())
}

/// unpacks OpenCloud Web and the Music app, which the app carries compressed, once per build
fn unpack(app: &App) -> Result<PathBuf, Box<dyn std::error::Error>> {
    let folder = app.path().app_cache_dir()?.join("shell");
    let build = env!("MUSIC_SHELL_BUILD");
    let marker = folder.join(".build");
    if fs::read_to_string(&marker).ok().as_deref() == Some(build) {
        return Ok(folder);
    }
    let _ = fs::remove_dir_all(&folder);
    for (key, compressed) in app.asset_resolver().iter() {
        let file = folder.join(key.trim_start_matches('/'));
        fs::create_dir_all(file.parent().unwrap_or(Path::new(".")))?;
        let mut content = Vec::new();
        brotli::Decompressor::new(compressed.as_ref(), 4096).read_to_end(&mut content)?;
        fs::write(file, content)?;
    }
    fs::write(marker, build)?;
    Ok(folder)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_media::init())
        .setup(|app| {
            let web = match var("MUSIC_WEB_DIST") {
                Ok(folder) => PathBuf::from(folder),
                Err(_) => unpack(app)?,
            };
            let music_entry = var("MUSIC_EXTENSION_ENTRY").unwrap_or_default();
            let origin = shell::start(shell::Options {
                web: &web,
                music: &web.join("assets/apps/music"),
                music_entry: &music_entry,
                server_url: &var("MUSIC_SERVER_URL").unwrap_or_default(),
                // a debug build for Android only meets the servers of a developer, in an emulator
                insecure: cfg!(all(debug_assertions, target_os = "android"))
                    || var("OC_INSECURE").is_ok_and(|value| value == "true"),
            })?;
            let mut window = WebviewWindowBuilder::new(app, "main", WebviewUrl::External("about:blank".parse()?));
            #[cfg(desktop)]
            {
                window = window.title("OpenCloud Music").inner_size(1280.0, 800.0);
                if let Some(icon) = app.default_window_icon() {
                    window = window.icon(icon.clone())?;
                }
            }
            let window = window.build()?;
            if !music_entry.is_empty() {
                trust_dev_server(&window)?;
            }
            window.navigate(Url::parse(&origin)?)?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("OpenCloud Music could not start");
}
