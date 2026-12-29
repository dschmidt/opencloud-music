use tauri::{
    plugin::{Builder, TauriPlugin},
    Runtime,
};

/// Plays music natively on Android, with the media session of the system, and signs in with the
/// account of the OpenCloud app. Elsewhere it does nothing, and the web player plays by itself.
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("media")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("io.github.dschmidt.opencloud_music.media", "MediaPlugin")?;
            Ok(())
        })
        .build()
}
