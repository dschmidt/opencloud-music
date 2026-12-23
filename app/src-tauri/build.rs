use std::{env, fs, path::PathBuf, process::Command, time::SystemTime};

/// GOARCH, GOARM, the clang of the NDK and the ABI of an Android target of Rust
fn android(target: &str) -> Option<(&'static str, &'static str, &'static str, &'static str)> {
    Some(match target {
        "aarch64-linux-android" => ("arm64", "", "aarch64-linux-android24-clang", "arm64-v8a"),
        "armv7-linux-androideabi" => ("arm", "7", "armv7a-linux-androideabi24-clang", "armeabi-v7a"),
        "i686-linux-android" => ("386", "", "i686-linux-android24-clang", "x86"),
        "x86_64-linux-android" => ("amd64", "", "x86_64-linux-android24-clang", "x86_64"),
        _ => return None,
    })
}

fn main() {
    let out = PathBuf::from(env::var("OUT_DIR").unwrap());
    let target = env::var("TARGET").unwrap();
    let backend = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap()).join("../../backend");
    let android = android(&target);
    // Go builds no static library for Android, the app carries the shared one of the shell
    let library = if android.is_some() { "libmusicshell.so" } else { "libmusicshell.a" };
    let mut go = Command::new("go");
    go.current_dir(&backend)
        .args(["build", if android.is_some() { "-buildmode=c-shared" } else { "-buildmode=c-archive" }])
        .args(if env::var("PROFILE").as_deref() == Ok("release") { &["-trimpath", "-ldflags=-s -w"][..] } else { &[] })
        .arg("-o")
        .arg(out.join(library))
        .arg("./cmd/libmusicshell");
    if let Some((arch, arm, clang, _)) = android {
        let ndk = env::var("NDK_HOME").expect("NDK_HOME names the Android NDK");
        let compiler = PathBuf::from(ndk).join("toolchains/llvm/prebuilt/linux-x86_64/bin").join(clang);
        go.env("CGO_ENABLED", "1")
            .env("GOOS", "android")
            .env("GOARCH", arch)
            .env("GOARM", arm)
            .env("CC", compiler);
    }
    let status = go.status().expect("go is needed to build the shell");
    assert!(status.success(), "the shell did not build");
    if let Some((_, _, _, abi)) = android {
        let libs = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap()).join("gen/android/app/src/main/jniLibs").join(abi);
        fs::create_dir_all(&libs).unwrap();
        fs::copy(out.join(library), libs.join(library)).unwrap();
        println!("cargo:rustc-link-lib=dylib=musicshell");
    } else {
        println!("cargo:rustc-link-lib=static=musicshell");
    }
    println!("cargo:rustc-link-search=native={}", out.display());
    println!("cargo:rerun-if-changed=../../backend");
    println!("cargo:rerun-if-changed=../dist");
    let built = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).unwrap().as_secs();
    println!("cargo:rustc-env=MUSIC_SHELL_BUILD={built}");
    tauri_build::build()
}
