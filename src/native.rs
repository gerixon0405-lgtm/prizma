//! Places the tab windows (native children of the main window) and clips them to
//! rounded cards, with holes where the glass menus show through.
use cef::sys::cef_window_handle_t as Handle;

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Rc4 {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

/// Horizontal inset of a rounded corner on pixel row `y` of a shape `h` tall.
fn inset(y: i32, h: i32, r: i32) -> i32 {
    let d = y.min(h - 1 - y);
    if d >= r {
        return 0;
    }
    let dy = r as f32 - d as f32 - 0.5;
    (r as f32 - ((r * r) as f32 - dy * dy).max(0.0).sqrt()).round() as i32
}

/// Rounded rectangle `w`×`h` minus rounded `holes`, as non-overlapping rectangles.
pub fn region(w: i32, h: i32, r: i32, holes: &[(Rc4, i32)]) -> Vec<Rc4> {
    let mut out: Vec<Rc4> = vec![];
    let mut prev: Vec<(i32, i32)> = vec![];
    let mut start = 0; // index in `out` where the previous row's band begins
    for y in 0..h {
        let i = inset(y, h, r.min(w / 2).min(h / 2));
        let mut spans = vec![(i, w - i)];
        for (hole, hr) in holes {
            if y < hole.y || y >= hole.y + hole.h {
                continue;
            }
            let hi = inset(y - hole.y, hole.h, (*hr).min(hole.w / 2).min(hole.h / 2));
            let (a, b) = (hole.x + hi, hole.x + hole.w - hi);
            spans = spans.iter().flat_map(|&(s, e)| [(s, e.min(a)), (s.max(b), e)]).filter(|(s, e)| s < e).collect();
        }
        if !spans.is_empty() && spans == prev {
            out[start..].iter_mut().for_each(|b| b.h += 1);
        } else {
            start = out.len();
            out.extend(spans.iter().map(|&(s, e)| Rc4 { x: s, y, w: e - s, h: 1 }));
        }
        prev = spans;
    }
    out
}

#[cfg(target_os = "linux")]
mod os {
    use super::*;
    use libloading::{Library, Symbol};
    use std::{collections::{HashMap, HashSet}, ffi::c_void, sync::{LazyLock, Mutex, OnceLock}};
    static LIBS: OnceLock<(Library, Library)> = OnceLock::new();
    macro_rules! x {
        ($lib:tt, $name:literal, ($($t:ty),*), $($a:expr),*) => { unsafe {
            let l = LIBS.get_or_init(|| (Library::new("libX11.so.6").expect("libX11"), Library::new("libXext.so.6").expect("libXext")));
            let f: Symbol<unsafe extern "C" fn($($t),*) -> i32> = l.$lib.get($name).expect("X symbol");
            f($($a),*)
        } };
    }
    #[repr(C)]
    struct XRect(i16, i16, u16, u16);
    type D = *mut c_void;
    fn dpy() -> D {
        cef::get_xdisplay().cast()
    }
    pub fn place(win: Handle, b: Rc4, reg: &[Rc4]) {
        PLACED.lock().unwrap().insert(win);
        let rects: Vec<XRect> = reg.iter().map(|r| XRect(r.x as i16, r.y as i16, r.w as u16, r.h as u16)).collect();
        let d = dpy();
        x!(0, b"XMoveResizeWindow", (D, Handle, i32, i32, u32, u32), d, win, b.x, b.y, b.w as u32, b.h as u32);
        // ShapeBounding = 0, ShapeSet = 0, YXBanded = 3
        x!(1, b"XShapeCombineRectangles", (D, Handle, i32, i32, i32, *const XRect, i32, i32, i32), d, win, 0, 0, 0, rects.as_ptr(), rects.len() as i32, 0, 3);
        minimized(win, false);
        x!(0, b"XMapRaised", (D, Handle), d, win);
        x!(0, b"XFlush", (D), d);
    }
    /// Moves a page into another window, out of sight until it is placed there.
    pub fn adopt(win: Handle, top: Handle) {
        x!(0, b"XUnmapWindow", (D, Handle), dpy(), win);
        x!(0, b"XReparentWindow", (D, Handle, Handle, i32, i32), dpy(), win, top, -20000, 0);
        x!(0, b"XFlush", (D), dpy());
    }
    extern "C" fn ignore(_: D, _: *mut c_void) -> i32 {
        0
    }
    /// A window may vanish between our call and the server's answer; Xlib would exit the browser for that.
    pub fn init() {
        x!(0, b"XSetErrorHandler", (extern "C" fn(D, *mut c_void) -> i32), ignore);
    }
    /// The desktop finds the launcher, with its name and icon, by this. Chromium drops the one given to it for a window without a frame.
    pub fn name(win: Handle) {
        let atom = |n: &'static [u8]| x!(0, b"XInternAtom", (D, *const u8, i32), dpy(), n.as_ptr(), 0) as Handle;
        let class = b"prizma\0prizma\0"; // as StartupWMClass in telepites.sh
        x!(0, b"XChangeProperty", (D, Handle, Handle, Handle, i32, i32, *const u8, i32),
            dpy(), win, atom(b"WM_CLASS\0"), atom(b"STRING\0"), 8, 0, class.as_ptr(), class.len() as i32);
    }
    /// The news that a window has the keyboard. While the keyboard goes from the outer window to a page, X takes away what the page
    /// had by the pointer before it gives it the real thing; a page that has been told first does not see the gap, and closes no list.
    fn focus_in(win: Handle) -> [u64; 24] {
        let mut ev = [0; 24]; // XFocusChangeEvent: type, serial, sent, display, window, mode and detail
        (ev[0], ev[4], ev[5]) = (9, win as u64, 3 << 32); // FocusIn, NotifyNormal, NotifyNonlinear
        ev
    }
    /// Keyboard to this window: Chromium leaves it with the child window that had it last.
    pub fn focus(win: Handle) {
        x!(0, b"XSendEvent", (D, Handle, i32, i64, *const u64), dpy(), win, 0, 0, focus_in(win).as_ptr());
        x!(0, b"XSetInputFocus", (D, Handle, i32, u64), dpy(), win, 2, 0); // 2 = RevertToParent
        x!(0, b"XFlush", (D), dpy());
    }
    fn focused() -> Handle {
        let (mut now, mut revert): (Handle, i32) = (0, 0);
        x!(0, b"XGetInputFocus", (D, *mut Handle, *mut i32), dpy(), &mut now, &mut revert);
        now
    }
    pub fn has_focus(win: Handle) -> bool {
        focused() == win
    }
    /// Whether the keyboard is at a window that is none of these; 0 and 1 mean nobody has it.
    pub fn focus_elsewhere(ours: &[Handle]) -> bool {
        let now = focused();
        now > 1 && !ours.contains(&now)
    }
    /// The tab window under the pointer, if any.
    pub fn under_pointer(top: Handle) -> Handle {
        let (mut root, mut child): (Handle, Handle) = (0, 0);
        let (mut p, mut mask) = ([0i32; 4], 0u32);
        let q = p.as_mut_ptr();
        x!(0, b"XQueryPointer", (D, Handle, *mut Handle, *mut Handle, *mut i32, *mut i32, *mut i32, *mut i32, *mut u32),
            dpy(), top, &mut root, &mut child, q, q.add(1), q.add(2), q.add(3), &mut mask);
        child
    }
    static KEYS: LazyLock<Mutex<HashMap<Handle, Handle>>> = LazyLock::new(Default::default);
    /// Which page owns the keyboard in a window, if any; see `watch`.
    pub fn keys(top: Handle, page: Option<Handle>) {
        let mut all = KEYS.lock().unwrap();
        match page {
            Some(page) => all.insert(top, page),
            None => all.remove(&top),
        };
    }
    /// A page that crashes must end at once. The system would first write all its memory to the disk, for a minute or more, with the page
    /// frozen on the screen and nobody told. 1 is what switches that off when a program collects the dumps; 0 does not.
    pub fn no_core_dump() {
        unsafe extern "C" {
            fn setrlimit(what: i32, limit: *const [u64; 2]) -> i32;
        }
        unsafe { setrlimit(4, &[1, 1]) }; // RLIMIT_CORE
    }
    static TOPS: LazyLock<Mutex<HashSet<Handle>>> = LazyLock::new(Default::default);
    static PLACED: LazyLock<Mutex<HashSet<Handle>>> = LazyLock::new(Default::default);
    /// Resizing makes Chromium's GPU process open a new drawing surface in the window, above the tabs.
    /// This sends every such surface to the bottom, on a connection and thread of its own. And whenever the window
    /// itself gets the keyboard, which the window manager gives it at every click, it hands that to its page at once: a drop-down list
    /// that opens while the page is without it closes again.
    pub fn watch(top: Handle) {
        TOPS.lock().unwrap().insert(top);
        std::thread::spawn(move || unsafe {
            let Ok(x) = Library::new("libX11.so.6") else { return };
            let open: Symbol<unsafe extern "C" fn(*const u8) -> D> = x.get(b"XOpenDisplay").unwrap();
            let select: Symbol<unsafe extern "C" fn(D, Handle, std::ffi::c_long) -> i32> = x.get(b"XSelectInput").unwrap();
            let next: Symbol<unsafe extern "C" fn(D, *mut u64) -> i32> = x.get(b"XNextEvent").unwrap();
            let lower: Symbol<unsafe extern "C" fn(D, Handle) -> i32> = x.get(b"XLowerWindow").unwrap();
            let focus: Symbol<unsafe extern "C" fn(D, Handle, i32, u64) -> i32> = x.get(b"XSetInputFocus").unwrap();
            let tell: Symbol<unsafe extern "C" fn(D, Handle, i32, i64, *const u64) -> i32> = x.get(b"XSendEvent").unwrap();
            let flush: Symbol<unsafe extern "C" fn(D) -> i32> = x.get(b"XFlush").unwrap();
            let close: Symbol<unsafe extern "C" fn(D) -> i32> = x.get(b"XCloseDisplay").unwrap();
            let d = open(std::ptr::null());
            if d.is_null() {
                return;
            }
            select(d, top, 1 << 17 | 1 << 19 | 1 << 21); // StructureNotify, SubstructureNotify, FocusChange
            let mut ev = [0u64; 24]; // XEvent; all of these keep the window in the sixth slot, but FocusIn its mode and detail
            loop {
                next(d, ev.as_mut_ptr());
                match (ev[0] as i32, ev[5] as Handle) {
                    (17, w) if w == top => break, // DestroyNotify
                    (9, how) if how as u32 == 0 && how >> 32 <= 4 => if let Some(page) = KEYS.lock().unwrap().get(&top) { // FocusIn: a real one, not by the pointer
                        tell(d, *page, 0, 0, focus_in(*page).as_ptr());
                        focus(d, *page, 2, 0);
                        flush(d);
                    },
                    (16 | 19 | 21, w) if w != top && !PLACED.lock().unwrap().contains(&w) => _ = lower(d, w), // Create, Map, Reparent
                    _ => {}
                }
            }
            close(d);
            TOPS.lock().unwrap().remove(&top);
            KEYS.lock().unwrap().remove(&top);
        });
    }
    /// Calls `f` (on its own thread) after every mouse click. X11 gives a child window the keyboard by
    /// hovering, so Chromium cannot tell us about the click that should really move the focus. The page under the
    /// pointer has it by then: from the moment the button goes down, or a list that opens there would close at once.
    pub fn on_click(f: fn()) {
        #[repr(C)]
        struct Mask(i32, i32, *const u8);
        #[repr(C)]
        struct Cookie(i32, std::ffi::c_ulong, i32, D, i32, i32, u32, *const Raw);
        #[repr(C)]
        struct Raw(i32, std::ffi::c_ulong, i32, D, i32, i32, std::ffi::c_ulong, i32, i32, i32);
        std::thread::spawn(move || unsafe {
            let (Ok(x), Ok(xi)) = (Library::new("libX11.so.6"), Library::new("libXi.so.6")) else { return };
            let open: Symbol<unsafe extern "C" fn(*const u8) -> D> = x.get(b"XOpenDisplay").unwrap();
            let root: Symbol<unsafe extern "C" fn(D) -> Handle> = x.get(b"XDefaultRootWindow").unwrap();
            let next: Symbol<unsafe extern "C" fn(D, *mut Cookie) -> i32> = x.get(b"XNextEvent").unwrap();
            let get: Symbol<unsafe extern "C" fn(D, *mut Cookie) -> i32> = x.get(b"XGetEventData").unwrap();
            let free: Symbol<unsafe extern "C" fn(D, *mut Cookie)> = x.get(b"XFreeEventData").unwrap();
            let version: Symbol<unsafe extern "C" fn(D, *mut i32, *mut i32) -> i32> = xi.get(b"XIQueryVersion").unwrap();
            let select: Symbol<unsafe extern "C" fn(D, Handle, *const Mask, i32) -> i32> = xi.get(b"XISelectEvents").unwrap();
            let under: Symbol<unsafe extern "C" fn(D, Handle, *mut Handle, *mut Handle, *mut i32, *mut i32, *mut i32, *mut i32, *mut u32) -> i32> = x.get(b"XQueryPointer").unwrap();
            let tell: Symbol<unsafe extern "C" fn(D, Handle, i32, i64, *const u64) -> i32> = x.get(b"XSendEvent").unwrap();
            let focus: Symbol<unsafe extern "C" fn(D, Handle, i32, u64) -> i32> = x.get(b"XSetInputFocus").unwrap();
            let flush: Symbol<unsafe extern "C" fn(D) -> i32> = x.get(b"XFlush").unwrap();
            let d = open(std::ptr::null());
            if d.is_null() || version(d, &mut 2, &mut 2) != 0 {
                return;
            }
            let bits = [0u8, 0x80, 1]; // XI_RawButtonPress = 15, XI_RawButtonRelease = 16
            select(d, root(d), &Mask(1, 3, bits.as_ptr()), 1); // 1 = XIAllMasterDevices
            let mut ev = [0u64; 24]; // XEvent
            loop {
                let c = ev.as_mut_ptr().cast::<Cookie>();
                next(d, c);
                if get(d, c) != 0 {
                    let (down, button) = ((*c).5 == 15, (*(*c).7).9);
                    free(d, c);
                    if button > 3 {
                        continue; // the wheel
                    }
                    if !down {
                        f();
                        continue;
                    }
                    let tops: Vec<Handle> = TOPS.lock().unwrap().iter().copied().collect();
                    for top in tops {
                        let (mut root, mut page): (Handle, Handle) = (0, 0);
                        let (mut p, mut mask) = ([0i32; 4], 0u32);
                        let q = p.as_mut_ptr();
                        under(d, top, &mut root, &mut page, q, q.add(1), q.add(2), q.add(3), &mut mask);
                        if page != 0 && PLACED.lock().unwrap().contains(&page) && KEYS.lock().unwrap().insert(top, page) != Some(page) {
                            tell(d, page, 0, 0, focus_in(page).as_ptr());
                            focus(d, page, 2, 0);
                            flush(d);
                        }
                    }
                }
            }
        });
    }
    /// Chromium keeps drawing an unmapped window at full speed. Told that it is minimized, as a window
    /// manager would do, it treats the page as hidden: no frames, slow timers, sound goes on.
    fn minimized(win: Handle, on: bool) {
        let atom = |n: &'static [u8]| x!(0, b"XInternAtom", (D, *const u8, i32), dpy(), n.as_ptr(), 0) as Handle;
        let hidden = atom(b"_NET_WM_STATE_HIDDEN\0");
        x!(0, b"XChangeProperty", (D, Handle, Handle, Handle, i32, i32, *const Handle, i32),
            dpy(), win, atom(b"_NET_WM_STATE\0"), atom(b"ATOM\0"), 32, 0, &hidden, on as i32);
    }
    pub fn hide(win: Handle) {
        minimized(win, true);
        x!(0, b"XUnmapWindow", (D, Handle), dpy(), win);
        x!(0, b"XFlush", (D), dpy());
    }
}

#[cfg(windows)]
mod os {
    use super::*;
    use windows_sys::Win32::{Foundation::RECT, Graphics::Gdi::*, UI::WindowsAndMessaging::*};
    pub fn place(win: Handle, b: Rc4, reg: &[Rc4]) {
        let rects: Vec<RECT> = reg.iter().map(|r| RECT { left: r.x, top: r.y, right: r.x + r.w, bottom: r.y + r.h }).collect();
        let hd = RGNDATAHEADER {
            dwSize: size_of::<RGNDATAHEADER>() as u32,
            iType: RDH_RECTANGLES,
            nCount: rects.len() as u32,
            nRgnSize: 0,
            rcBound: RECT { left: 0, top: 0, right: b.w, bottom: b.h },
        };
        let (hs, rs) = (size_of::<RGNDATAHEADER>(), size_of_val(&rects[..]));
        let mut buf = vec![0u32; (hs + rs) / 4]; // u32 for RGNDATA alignment
        unsafe {
            let p = buf.as_mut_ptr().cast::<u8>();
            std::ptr::copy_nonoverlapping((&raw const hd).cast(), p, hs);
            std::ptr::copy_nonoverlapping(rects.as_ptr().cast(), p.add(hs), rs);
            let rgn = if rects.is_empty() { CreateRectRgn(0, 0, 0, 0) } else { ExtCreateRegion(std::ptr::null(), (hs + rs) as u32, p.cast()) };
            SetWindowRgn(win.0.cast(), rgn, 1); // the window owns rgn from here
            SetWindowPos(win.0.cast(), std::ptr::null_mut(), b.x, b.y, b.w, b.h, SWP_NOACTIVATE | SWP_SHOWWINDOW); // null = HWND_TOP
        }
        moved(win);
    }
    /// Windows does not tell a page that the window around it has moved: its drop-down lists would open where it was before.
    pub fn moved(win: Handle) {
        unsafe { SendMessageW(win.0.cast(), WM_MOVE, 0, 0) };
    }
    pub fn adopt(win: Handle, top: Handle) {
        unsafe {
            ShowWindow(win.0.cast(), SW_HIDE);
            SetParent(win.0.cast(), top.0.cast());
        }
    }
    pub fn init() {}
    pub fn focus(win: Handle) {
        unsafe { windows_sys::Win32::UI::Input::KeyboardAndMouse::SetFocus(win.0.cast()) };
    }
    /// Windows tells about the activation while it happens, so there is nothing to doubt.
    pub fn focus_elsewhere(_: &[Handle]) -> bool {
        false
    }
    pub fn has_focus(win: Handle) -> bool {
        unsafe { windows_sys::Win32::UI::Input::KeyboardAndMouse::GetFocus() == win.0.cast() }
    }
    pub fn hide(win: Handle) {
        unsafe { ShowWindow(win.0.cast(), SW_HIDE) };
    }
    /// Where the pointer is, and whether a button is held down.
    pub fn pointer() -> (i32, i32, bool) {
        use windows_sys::Win32::{Foundation::POINT, UI::Input::KeyboardAndMouse::*};
        let mut p = POINT { x: 0, y: 0 };
        unsafe { GetCursorPos(&mut p) };
        (p.x, p.y, [VK_LBUTTON, VK_RBUTTON].iter().any(|b| unsafe { GetAsyncKeyState(*b as i32) } < 0)) // the user may have swapped them
    }
    pub fn destroy(win: usize) {
        unsafe { DestroyWindow(win as _) };
    }
}
pub use os::{adopt, focus, focus_elsewhere, has_focus, hide, init, place};

/// Ends the process at once, without the clean-up that may be what hangs.
pub fn exit() {
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::System::Threading::{GetCurrentProcess, TerminateProcess};
        TerminateProcess(GetCurrentProcess(), 0);
    }
    #[cfg(target_os = "linux")]
    {
        unsafe extern "C" {
            safe fn _exit(code: i32) -> !;
        }
        _exit(0)
    }
}
#[cfg(windows)]
pub use os::{destroy, moved, pointer};
#[cfg(target_os = "linux")]
pub use os::{keys, name, no_core_dump, on_click, under_pointer, watch};

/// What a default browser opens; pictures and the like stay with the programs made for them.
#[cfg(target_os = "linux")]
const PAGES: [&str; 4] = ["text/html", "application/xhtml+xml", "x-scheme-handler/http", "x-scheme-handler/https"];

#[cfg(target_os = "linux")]
fn ask(program: &str, args: &[&str]) -> std::io::Result<String> {
    let o = std::process::Command::new(program).args(args).output()?;
    if o.status.success() { Ok(String::from_utf8_lossy(&o.stdout).trim().into()) } else { Err(std::io::Error::other(String::from_utf8_lossy(&o.stderr).to_string())) }
}

/// Whether links from other programs come here. It waits for other programs, so not for the main thread.
#[cfg(target_os = "linux")]
pub fn is_default() -> bool {
    ask("xdg-mime", &["query", "default", "x-scheme-handler/https"]).is_ok_and(|b| b == "prizma.desktop")
}
/// On Linux it can be set; `pdf` is about the PDF files alone.
#[cfg(target_os = "linux")]
pub fn make_default(pdf: bool) -> std::io::Result<()> {
    if pdf {
        return ask("xdg-mime", &["default", "prizma.desktop", "application/pdf"]).map(|_| ());
    }
    let _ = ask("xdg-settings", &["set", "default-web-browser", "prizma.desktop"]); // some desktops keep it in a place of their own too
    ask("xdg-mime", &[&["default", "prizma.desktop"], &PAGES[..]].concat())?;
    if is_default() { Ok(()) } else { Err(std::io::Error::other("the desktop kept the other browser")) }
}

#[cfg(windows)]
pub fn is_default() -> bool {
    use windows_sys::{Win32::System::Registry::*, core::w};
    let (mut id, mut size) = ([0u16; 64], 128u32);
    let r = unsafe { RegGetValueW(HKEY_CURRENT_USER, w!(r"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice"), w!("ProgId"), RRF_RT_REG_SZ, std::ptr::null_mut(), id.as_mut_ptr().cast(), &mut size) };
    r == 0 && String::from_utf16_lossy(&id).trim_end_matches('\0') == "PrizmaHTML"
}
/// Windows lets only the user choose: this opens the page of its settings with Prizma on it.
#[cfg(windows)]
pub fn make_default(_pdf: bool) -> std::io::Result<()> {
    std::process::Command::new("explorer").arg("ms-settings:defaultapps?registeredAppUser=Prizma").spawn().map(|_| ())
}

/// Something has come for somebody who is in another program: the desktop's own notification, or on Windows the button of the window that flashes.
#[cfg(target_os = "linux")]
pub fn news(_: Handle, title: &str, body: &str) {
    let plain = |s: &str| s.replace('&', "&amp;").replace('<', "&lt;"); // the body may hold tags
    if let Ok(mut c) = std::process::Command::new("notify-send").args(["-a", "Prizma", "-i", "prizma", "--", title, &plain(body)]).spawn() {
        std::thread::spawn(move || c.wait());
    }
}
#[cfg(windows)]
pub fn news(win: Handle, _title: &str, _body: &str) {
    use windows_sys::Win32::UI::WindowsAndMessaging::*;
    unsafe { FlashWindowEx(&FLASHWINFO { cbSize: size_of::<FLASHWINFO>() as u32, hwnd: win.0.cast(), dwFlags: FLASHW_ALL | FLASHW_TIMERNOFG, uCount: 0, dwTimeout: 0 }) };
}

#[cfg(test)]
mod tests {
    use super::*;
    fn area(v: &[Rc4]) -> i32 {
        v.iter().map(|r| r.w * r.h).sum()
    }
    #[test]
    fn region_shapes() {
        assert_eq!(region(10, 8, 0, &[]), vec![Rc4 { x: 0, y: 0, w: 10, h: 8 }]);
        let hole = (Rc4 { x: 2, y: 3, w: 4, h: 2 }, 0);
        assert_eq!(area(&region(10, 8, 0, &[hole])), 80 - 8);
        // a hole hanging over the edge only removes what is inside
        assert_eq!(area(&region(10, 8, 0, &[(Rc4 { x: 8, y: -2, w: 9, h: 4 }, 0)])), 80 - 4);
        let round = area(&region(100, 100, 20, &[]));
        assert!((round - (10000 - 343)).abs() < 25, "{round}"); // 400*(4-pi) = 343
        assert!(region(10, 8, 0, &[(Rc4 { x: 0, y: 0, w: 10, h: 8 }, 0)]).is_empty());
    }
}
