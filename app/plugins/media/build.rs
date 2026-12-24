const COMMANDS: &[&str] = &[
    "get_state",
    "load",
    "set_next",
    "play",
    "pause",
    "seek",
    "set_volume",
    "set_library",
    "get_saved_session",
    "choose_account",
    "get_auth_token",
    "invalidate_auth_token",
    "choose_cast_device",
    "browse",
    "register_listener",
    "remove_listener",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).android_path("android").build();
}
