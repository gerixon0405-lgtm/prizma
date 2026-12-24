//! The Windows installer: one exe with the packed browser at its end (see pack.py).
//!   setup.exe            window with one button
//!   setup.exe /S         silent install
//!   setup.exe /S /update [/restart]   from the browser: waits until it has closed
//!   setup.exe --uninstall [/S]
//!   setup.exe --stamp <exe>   build step: copies this exe's icon and version info into <exe>
#![windows_subsystem = "windows"]
use std::fs::{self, File};
use std::io::{self, BufReader, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::sync::atomic::{AtomicU32, Ordering::Relaxed};
use windows::Win32::Foundation::*;
use windows::Win32::Graphics::{Dwm::*, Gdi::*};
use windows::Win32::Globalization::GetUserDefaultLocaleName;
use windows::Win32::System::{Com::*, LibraryLoader::*, Registry::*};
use windows::Win32::UI::{HiDpi::*, Shell::*, WindowsAndMessaging::*};
use windows::core::{BOOL, HSTRING, Interface, PCWSTR, Result, w};

const MARK: &[u8; 8] = b"PRIZMA01";
const UNINSTALL: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Prizma";
const CLIENT: &str = r"Software\Clients\StartMenuInternet\Prizma";
const CLASS: &str = r"Software\Classes\PrizmaHTML";
/// The files the browser can show.
const FILES: [&str; 21] = [".htm", ".html", ".shtml", ".xht", ".xhtml", ".mhtml", ".pdf", ".svg", ".webp", ".avif", ".png", ".jpg", ".jpeg", ".gif", ".xml", ".json", ".webm", ".mp4", ".mp3", ".ogg", ".txt"];
fn open_with(ext: &str) -> String {
    format!(r"Software\Classes\{ext}\OpenWithProgids")
}

fn folder(id: &windows::core::GUID) -> PathBuf {
    unsafe {
        let p = SHGetKnownFolderPath(id, KF_FLAG_DEFAULT, None).expect("known folder");
        let s = p.to_string().unwrap_or_default();
        CoTaskMemFree(Some(p.0 as _));
        s.into()
    }
}
fn target() -> PathBuf {
    folder(&FOLDERID_LocalAppData).join(r"Programs\Prizma")
}
fn shortcuts() -> [PathBuf; 2] {
    [folder(&FOLDERID_Programs).join("Prizma.lnk"), folder(&FOLDERID_Desktop).join("Prizma.lnk")]
}

const LANGS: [&str; 5] = ["en", "hu", "de", "es", "fr"];
/// Picks the text of the user's language from ones in the order of `LANGS`.
fn t(texts: [&'static str; 5]) -> &'static str {
    texts[lang()]
}
/// The language chosen in the browser, if it has run already, or that of Windows.
fn lang() -> usize {
    static NOW: OnceLock<usize> = OnceLock::new();
    *NOW.get_or_init(|| {
        let name = fs::read_to_string(folder(&FOLDERID_LocalAppData).join(r"Prizma\lang")).unwrap_or_else(|_| {
            let mut name = [0u16; 85]; // LOCALE_NAME_MAX_LENGTH
            let n = unsafe { GetUserDefaultLocaleName(&mut name) };
            String::from_utf16_lossy(&name[..(n.max(1) - 1) as usize])
        });
        LANGS.iter().position(|l| name.split('-').next() == Some(l)).unwrap_or(0)
    })
}
fn damaged() -> io::Error {
    io::Error::other(t(["the installer is damaged, download it again.", "a telepítő sérült, töltsd le újra.", "das Installationsprogramm ist beschädigt, lade es noch einmal herunter.", "el instalador está dañado, descárgalo otra vez.", "le programme d’installation est abîmé, télécharge-le à nouveau."]))
}

/// Start and length of the packed files inside this exe.
fn payload(f: &mut File) -> io::Result<(u64, u64)> {
    let end = f.seek(SeekFrom::End(-16))?;
    let mut tail = [0u8; 16];
    f.read_exact(&mut tail)?;
    let len = u64::from_le_bytes(tail[..8].try_into().unwrap());
    if &tail[8..] != MARK || len > end {
        return Err(damaged());
    }
    Ok((end - len, len))
}

/// Unpacks into `to`; `progress` gets 0..=1000.
fn unpack(to: &Path, progress: &AtomicU32) -> io::Result<()> {
    struct Meter<'a>(io::Take<File>, u64, &'a AtomicU32);
    impl Read for Meter<'_> {
        fn read(&mut self, b: &mut [u8]) -> io::Result<usize> {
            self.2.store(((self.1 - self.0.limit()) * 1000 / self.1.max(1)) as u32, Relaxed);
            self.0.read(b)
        }
    }
    let mut f = File::open(std::env::current_exe()?)?;
    let (start, len) = payload(&mut f)?;
    f.seek(SeekFrom::Start(start))?;
    let mut r = lzma_rust2::XzReader::new(BufReader::with_capacity(1 << 20, Meter(f.take(len), len, progress)), false);
    loop {
        let mut head = [0u8; 10];
        r.read_exact(&mut head)?;
        let n = u16::from_le_bytes([head[0], head[1]]) as usize;
        if n == 0 {
            return Ok(());
        }
        let mut name = vec![0; n];
        r.read_exact(&mut name)?;
        let p = to.join(String::from_utf8(name).map_err(io::Error::other)?);
        fs::create_dir_all(p.parent().unwrap())?;
        let size = u64::from_le_bytes(head[2..].try_into().unwrap());
        if io::copy(&mut (&mut r).take(size), &mut File::create(&p)?)? != size {
            return Err(damaged());
        }
    }
}

/// Windows refuses to open a running exe for writing.
fn not_running() -> io::Result<()> {
    let exe = target().join("prizma.exe");
    if exe.exists() {
        fs::OpenOptions::new().write(true).open(exe).map_err(|_| io::Error::other(t(["Prizma is running. Close it, then try again.", "a Prizma éppen fut. Zárd be, majd próbáld újra.", "Prizma läuft gerade. Schließe es und versuche es noch einmal.", "Prizma está abierto. Ciérralo y vuelve a intentarlo.", "Prizma est ouvert. Ferme-le, puis réessaie."])))?;
    }
    Ok(())
}

fn install(progress: &AtomicU32) -> io::Result<()> {
    not_running()?;
    let dir = target();
    let (new, old) = (dir.with_file_name("Prizma.uj"), dir.with_file_name("Prizma.regi"));
    for d in [&new, &old] {
        if d.exists() {
            fs::remove_dir_all(d)?;
        }
    }
    unpack(&new, progress)?;
    // the uninstaller is this exe without the packed files
    let mut me = File::open(std::env::current_exe()?)?;
    let (stub, _) = payload(&mut me)?;
    me.seek(SeekFrom::Start(0))?;
    io::copy(&mut me.take(stub), &mut File::create(new.join("eltavolitas.exe"))?)?;
    // swap whole folders, so a failure never leaves half a browser behind
    if dir.exists() {
        fs::rename(&dir, &old)?;
    }
    if let Err(e) = fs::rename(&new, &dir) {
        let _ = fs::rename(&old, &dir);
        return Err(e);
    }
    let _ = fs::remove_dir_all(&old);
    register(&dir).map_err(io::Error::other)
}

fn set(key: &str, name: &str, value: &str) -> Result<()> {
    let v: Vec<u16> = value.encode_utf16().chain([0]).collect();
    unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, &HSTRING::from(key), &HSTRING::from(name), REG_SZ.0, Some(v.as_ptr().cast()), (v.len() * 2) as u32).ok() }
}
fn set_num(key: &str, name: &str, v: u32) -> Result<()> {
    unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, &HSTRING::from(key), &HSTRING::from(name), REG_DWORD.0, Some((&raw const v).cast()), 4).ok() }
}

fn browser() -> &'static str {
    t(["Prizma web browser", "Prizma böngésző", "Prizma Webbrowser", "Navegador web Prizma", "Navigateur web Prizma"])
}
fn register(dir: &Path) -> Result<()> {
    let exe = dir.join("prizma.exe");
    let (exe_s, dir_s) = (exe.display().to_string(), dir.display().to_string());
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        for lnk in shortcuts() {
            let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
            link.SetPath(&HSTRING::from(&*exe))?;
            link.SetWorkingDirectory(&HSTRING::from(dir))?;
            link.SetDescription(&HSTRING::from(browser()))?;
            link.cast::<IPersistFile>()?.Save(&HSTRING::from(&*lnk), true)?;
        }
    }
    let size: u64 = fs::read_dir(dir).into_iter().flatten().flatten().filter_map(|e| e.metadata().ok()).map(|m| m.len()).sum();
    let un = format!("\"{}\"", dir.join("eltavolitas.exe").display());
    for (k, v) in [("DisplayName", "Prizma"), ("DisplayVersion", env!("CARGO_PKG_VERSION")), ("Publisher", "Prizma"), ("DisplayIcon", &exe_s), ("InstallLocation", &dir_s),
        ("UninstallString", &format!("{un} --uninstall")), ("QuietUninstallString", &format!("{un} --uninstall /S"))] {
        set(UNINSTALL, k, v)?;
    }
    for (k, v) in [("EstimatedSize", (size / 1024) as u32), ("NoModify", 1), ("NoRepair", 1)] {
        set_num(UNINSTALL, k, v)?;
    }
    // lets the user pick Prizma as the default browser in Windows Settings
    let open = format!("\"{exe_s}\" \"%1\"");
    set(CLASS, "", t(["Prizma document", "Prizma-dokumentum", "Prizma-Dokument", "Documento de Prizma", "Document Prizma"]))?;
    set(&format!(r"{CLASS}\DefaultIcon"), "", &format!("{exe_s},0"))?;
    set(&format!(r"{CLASS}\shell\open\command"), "", &open)?;
    set(CLIENT, "", "Prizma")?;
    set(&format!(r"{CLIENT}\DefaultIcon"), "", &format!("{exe_s},0"))?;
    set(&format!(r"{CLIENT}\shell\open\command"), "", &format!("\"{exe_s}\""))?;
    let caps = format!(r"{CLIENT}\Capabilities");
    set(&caps, "ApplicationName", "Prizma")?;
    set(&caps, "ApplicationDescription", browser())?;
    set(&caps, "ApplicationIcon", &format!("{exe_s},0"))?;
    for x in ["http", "https"] {
        set(&format!(r"{caps}\URLAssociations"), x, "PrizmaHTML")?;
    }
    for x in FILES {
        set(&format!(r"{caps}\FileAssociations"), x, "PrizmaHTML")?;
        set(&open_with(x), "PrizmaHTML", "")?;
    }
    set(r"Software\RegisteredApplications", "Prizma", &caps)?;
    unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None) };
    Ok(())
}

fn uninstall(quiet: bool) -> io::Result<()> {
    if !quiet && ask(t(["Do you really want to remove Prizma?", "Biztosan eltávolítod a Prizmát?", "Prizma wirklich entfernen?", "¿Seguro que quieres quitar Prizma?", "Veux-tu vraiment supprimer Prizma ?"]), MB_YESNO | MB_ICONQUESTION) != IDYES {
        return Ok(());
    }
    let dir = target();
    let gone = dir.with_file_name("Prizma.regi");
    not_running()?;
    if !quiet && ask(t(["Delete your profiles too (favorites, passwords, reshaped pages)?\n\nThis cannot be undone.", "Töröljem a profiljaidat is (kedvencek, jelszavak, átszabott oldalak)?\n\nEzt nem lehet visszavonni.", "Auch deine Profile löschen (Favoriten, Passwörter, umgestaltete Seiten)?\n\nDas lässt sich nicht rückgängig machen.",
        "¿Eliminar también tus perfiles (favoritos, contraseñas, páginas rediseñadas)?\n\nNo se puede deshacer.", "Supprimer aussi tes profils (favoris, mots de passe, pages transformées) ?\n\nC’est irréversible."]), MB_YESNO | MB_ICONWARNING | MB_DEFBUTTON2) == IDYES {
        fs::remove_dir_all(folder(&FOLDERID_LocalAppData).join("Prizma"))?;
    }
    for l in shortcuts() {
        let _ = fs::remove_file(l);
    }
    unsafe {
        for k in [UNINSTALL, CLIENT, CLASS] {
            let _ = RegDeleteTreeW(HKEY_CURRENT_USER, &HSTRING::from(k));
        }
        let _ = RegDeleteKeyValueW(HKEY_CURRENT_USER, w!(r"Software\RegisteredApplications"), w!("Prizma"));
        for x in FILES {
            let _ = RegDeleteKeyValueW(HKEY_CURRENT_USER, &HSTRING::from(open_with(x)), w!("PrizmaHTML"));
        }
        SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None);
    }
    for f in fs::read_dir(&dir)?.flatten().filter(|f| f.file_name() != "eltavolitas.exe") {
        let _ = if f.path().is_dir() { fs::remove_dir_all(f.path()) } else { fs::remove_file(f.path()) };
    }
    if !quiet {
        ask(t(["Prizma has been removed.", "A Prizma eltávolítva.", "Prizma wurde entfernt.", "Prizma se ha quitado.", "Prizma a été supprimé."]), MB_OK | MB_ICONINFORMATION);
    }
    // a running exe cannot delete itself, cmd does it a moment later
    let _ = fs::rename(&dir, &gone);
    use std::os::windows::process::CommandExt;
    let _ = std::process::Command::new("cmd").raw_arg(format!("/c ping -n 3 127.0.0.1 >nul & rmdir /s /q \"{}\"", gone.display())).current_dir(std::env::temp_dir()).creation_flags(0x0800_0000).spawn(); // CREATE_NO_WINDOW
    Ok(())
}

fn stamp(exe: &str) -> Result<()> {
    unsafe {
        let h = BeginUpdateResourceW(&HSTRING::from(exe), false)?;
        let put = |kind: PCWSTR, id: u16| -> Result<()> {
            let name = PCWSTR(id as usize as _);
            let r = FindResourceW(None, name, kind);
            if r.is_invalid() {
                return Err(windows::core::Error::from_thread());
            }
            let data = std::slice::from_raw_parts(LockResource(LoadResource(None, r)?) as *const u8, SizeofResource(None, r) as usize);
            UpdateResourceW(h, kind, name, 0x409, Some(data.as_ptr().cast()), data.len() as u32)
        };
        let group = FindResourceW(None, PCWSTR(1 as _), RT_GROUP_ICON);
        let g = LockResource(LoadResource(None, group)?) as *const u8;
        for i in 0..*g.add(4) as usize {
            put(RT_ICON, u16::from_le_bytes([*g.add(6 + i * 14 + 12), *g.add(6 + i * 14 + 13)]))?;
        }
        put(RT_GROUP_ICON, 1)?;
        put(RT_VERSION, 1)?;
        EndUpdateResourceW(h, false)
    }
}

fn ask(text: &str, style: MESSAGEBOX_STYLE) -> MESSAGEBOX_RESULT {
    unsafe { MessageBoxW(None, &HSTRING::from(text), w!("Prizma"), style | MB_SETFOREGROUND) }
}
fn sorry(e: io::Error) {
    ask(&format!("{}: {e}", t(["It did not work", "Nem sikerült", "Das hat nicht geklappt", "No ha funcionado", "Ça n’a pas marché"])), MB_OK | MB_ICONERROR);
}
fn fail(e: io::Error) -> ! {
    sorry(e);
    std::process::exit(1)
}

// ---- the window: three ready-made pictures, two click areas and a bar
const W: i32 = 720;
const H: i32 = 440;
static ART: OnceLock<Vec<u8>> = OnceLock::new();
static STAGE: AtomicU32 = AtomicU32::new(0); // 0 start, 1 working, 2 done
static DONE: AtomicU32 = AtomicU32::new(0);

fn hit(h: HWND, l: LPARAM, screen: bool) -> u8 {
    unsafe {
        let mut p = POINT { x: l.0 as i16 as i32, y: (l.0 >> 16) as i16 as i32 };
        if screen {
            let _ = ScreenToClient(h, &mut p);
        }
        let mut r = RECT::default();
        let _ = GetClientRect(h, &mut r);
        let (x, y) = (p.x * W / r.right.max(1), p.y * H / r.bottom.max(1));
        match (x, y) {
            _ if STAGE.load(Relaxed) == 1 => 0,
            (250..=470, 302..=354) => 1,
            (632..=672, 42..=82) => 2,
            _ => 0,
        }
    }
}
fn press(h: HWND) {
    if STAGE.load(Relaxed) == 2 {
        let _ = std::process::Command::new(target().join("prizma.exe")).spawn();
        let _ = unsafe { DestroyWindow(h) };
        return;
    }
    STAGE.store(1, Relaxed);
    let hwnd = h.0 as usize;
    std::thread::spawn(move || {
        let r = install(&DONE);
        let ok = r.is_ok();
        if let Err(e) = r {
            sorry(e);
        }
        STAGE.store(if ok { 2 } else { 0 }, Relaxed);
        let _ = unsafe { InvalidateRect(Some(HWND(hwnd as _)), None, false) };
    });
    let _ = unsafe { InvalidateRect(Some(h), None, false) };
}

unsafe extern "system" fn proc(h: HWND, m: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    unsafe {
        match m {
            WM_PAINT => {
                let mut ps = PAINTSTRUCT::default();
                let dc = BeginPaint(h, &mut ps);
                let mut r = RECT::default();
                let _ = GetClientRect(h, &mut r);
                let mem = CreateCompatibleDC(Some(dc));
                let bmp = CreateCompatibleBitmap(dc, r.right, r.bottom);
                let before = SelectObject(mem, bmp.into());
                let stage = STAGE.load(Relaxed) as usize;
                let info = BITMAPINFO { bmiHeader: BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: W * 2, biHeight: -H * 2, biPlanes: 1, biBitCount: 32, ..Default::default() }, ..Default::default() };
                let one = (W * H * 16) as usize;
                SetStretchBltMode(mem, HALFTONE);
                StretchDIBits(mem, 0, 0, r.right, r.bottom, 0, 0, W * 2, H * 2, Some(ART.get().unwrap()[stage * one..].as_ptr().cast()), &info, DIB_RGB_COLORS, SRCCOPY);
                if stage == 1 {
                    let s = |v: i32| v * r.right / W;
                    let to = 164 + 406 * DONE.load(Relaxed) as i32 / 1000;
                    let (brush, pen) = (CreateSolidBrush(COLORREF(0x00ff_d8c8)), GetStockObject(NULL_PEN));
                    let (b0, p0) = (SelectObject(mem, brush.into()), SelectObject(mem, pen));
                    let _ = RoundRect(mem, s(150), s(322), s(to) + 1, s(336) + 1, s(14), s(14));
                    (SelectObject(mem, b0), SelectObject(mem, p0));
                    let _ = DeleteObject(brush.into());
                }
                let _ = BitBlt(dc, 0, 0, r.right, r.bottom, Some(mem), 0, 0, SRCCOPY);
                SelectObject(mem, before);
                let _ = (DeleteObject(bmp.into()), DeleteDC(mem), EndPaint(h, &ps));
                LRESULT(0)
            }
            WM_ERASEBKGND => LRESULT(1),
            WM_TIMER => {
                if STAGE.load(Relaxed) == 1 {
                    let _ = InvalidateRect(Some(h), None, false);
                }
                LRESULT(0)
            }
            // everything but the buttons drags the window
            WM_NCHITTEST => LRESULT(if hit(h, l, true) > 0 { HTCLIENT } else { HTCAPTION } as isize),
            WM_LBUTTONUP => {
                match hit(h, l, false) {
                    1 => press(h),
                    2 => _ = DestroyWindow(h),
                    _ => {}
                }
                LRESULT(0)
            }
            WM_KEYDOWN if STAGE.load(Relaxed) != 1 && w.0 == 0x0d => { press(h); LRESULT(0) }
            WM_KEYDOWN if STAGE.load(Relaxed) != 1 && w.0 == 0x1b => { let _ = DestroyWindow(h); LRESULT(0) }
            WM_CLOSE if STAGE.load(Relaxed) == 1 => LRESULT(0), // not halfway through
            WM_DESTROY => { PostQuitMessage(0); LRESULT(0) }
            _ => DefWindowProcW(h, m, w, l),
        }
    }
}

fn window() -> Result<()> {
    // the first screen in every language, then the second and the third
    let (mut all, mut art, mut one) = (lzma_rust2::XzReader::new(&include_bytes!("../art.xz")[..], false), vec![], vec![0; (W * H * 16) as usize]);
    for i in 0..3 * LANGS.len() {
        all.read_exact(&mut one).expect("art");
        if i % LANGS.len() == lang() {
            art.extend_from_slice(&one);
        }
    }
    let _ = ART.set(art);
    unsafe {
        let inst: HINSTANCE = GetModuleHandleW(None)?.into();
        let class = WNDCLASSW { lpfnWndProc: Some(proc), hInstance: inst, lpszClassName: w!("PrizmaSetup"), hCursor: LoadCursorW(None, IDC_HAND)?, hIcon: LoadIconW(Some(inst), PCWSTR(1 as _))?, ..Default::default() };
        RegisterClassW(&class);
        let dpi = GetDpiForSystem() as i32;
        let (w, h) = (W * dpi / 96, H * dpi / 96);
        let (x, y) = ((GetSystemMetrics(SM_CXSCREEN) - w) / 2, (GetSystemMetrics(SM_CYSCREEN) - h) / 2);
        let hwnd = CreateWindowExW(WS_EX_APPWINDOW, w!("PrizmaSetup"), w!("Prizma"), WS_POPUP | WS_SYSMENU | WS_MINIMIZEBOX, x, y, w, h, None, None, Some(inst), None)?;
        let round = DWMWCP_ROUND;
        let _ = DwmSetWindowAttribute(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, (&raw const round).cast(), 4);
        SetTimer(Some(hwnd), 1, 33, None);
        let _ = ShowWindow(hwnd, SW_SHOW);
        let _ = SetForegroundWindow(hwnd);
        let mut m = MSG::default();
        while GetMessageW(&mut m, None, 0, 0) != BOOL(0) {
            DispatchMessageW(&m);
        }
    }
    Ok(())
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let has = |k: &str| args.iter().any(|a| a.eq_ignore_ascii_case(k));
    let quiet = has("/s");
    let r = match args.first().map(String::as_str) {
        Some("--uninstall") => uninstall(quiet),
        Some("--stamp") => stamp(&args[1]).map_err(io::Error::other),
        _ if quiet && has("/update") => {
            for _ in 0..300 {
                if not_running().is_ok() {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(200));
            }
            let r = install(&DONE);
            if has("/restart") {
                let _ = std::process::Command::new(target().join("prizma.exe")).spawn(); // the old one if the swap failed
            }
            if let Err(e) = r {
                fail(e);
            }
            Ok(())
        }
        _ if quiet => install(&DONE),
        _ => window().map_err(io::Error::other),
    };
    if let Err(e) = r {
        if quiet || args.first().is_some_and(|a| a == "--stamp") {
            let _ = writeln!(io::stderr(), "{e}");
            std::process::exit(1);
        }
        fail(e);
    }
}
