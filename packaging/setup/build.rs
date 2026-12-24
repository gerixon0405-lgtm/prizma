fn main() {
    println!("cargo:rerun-if-changed=setup.rc");
    let res = std::path::Path::new(&std::env::var("OUT_DIR").unwrap()).join("setup.res");
    let ok = std::process::Command::new("llvm-rc").arg("/fo").arg(&res).arg("setup.rc").status().is_ok_and(|s| s.success());
    assert!(ok, "llvm-rc kell az ikonhoz (llvm csomag)");
    println!("cargo:rustc-link-arg-bins={}", res.display());
}
