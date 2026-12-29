use std::ffi::{c_char, CStr, CString};
use std::path::Path;

extern "C" {
    fn MusicShellStart(
        web: *const c_char,
        music: *const c_char,
        music_entry: *const c_char,
        server_url: *const c_char,
        insecure: i32,
    ) -> *mut c_char;
}

pub struct Options<'a> {
    pub web: &'a Path,
    pub music: &'a Path,
    /// a Music app served elsewhere, such as its dev server, instead of `music`
    pub music_entry: &'a str,
    pub server_url: &'a str,
    /// for development: takes every certificate of a music server
    pub insecure: bool,
}

fn c_string(value: &str) -> CString {
    CString::new(value).unwrap_or_default()
}

/// starts the shell of the Go library and answers with its address
pub fn start(options: Options) -> Result<String, String> {
    let web = c_string(&options.web.to_string_lossy());
    let music = c_string(&options.music.to_string_lossy());
    let music_entry = c_string(options.music_entry);
    let server_url = c_string(options.server_url);
    let answer = unsafe {
        let pointer = MusicShellStart(
            web.as_ptr(),
            music.as_ptr(),
            music_entry.as_ptr(),
            server_url.as_ptr(),
            options.insecure as i32,
        );
        let answer = CStr::from_ptr(pointer).to_string_lossy().into_owned();
        libc_free(pointer);
        answer
    };
    match answer.strip_prefix("error: ") {
        Some(error) => Err(error.to_owned()),
        None => Ok(answer),
    }
}

extern "C" {
    #[link_name = "free"]
    fn libc_free(pointer: *mut c_char);
}
