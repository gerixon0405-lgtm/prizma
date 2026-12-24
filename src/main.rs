#![cfg_attr(windows, windows_subsystem = "windows")]
fn main() {
    std::process::exit(prizma::run(std::ptr::null_mut()));
}
