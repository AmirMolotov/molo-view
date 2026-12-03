fn main() {
    println!("cargo:rerun-if-changed=src/molo-view.ico");
    #[cfg(windows)]
    winresource::WindowsResource::new()
        .set("FileDescription", "Molo View")
        .set("ProductName", "Molo View")
        .set_icon("src/molo-view.ico")
        .compile()
        .expect("could not link the Windows icon");
}
