//! Prizma: a thin Rust shell around Chromium (CEF).
//!
//! The interface is an HTML page (`ui/`) filling the window. It owns the tab model and
//! talks to this side through one CDP binding (`native`); this side owns the windows, the
//! tab browsers and the files. Every tab is a real Chrome-style browser, so extensions,
//! the Web Store, DevTools and chrome:// pages work.
mod ext;
mod lang;
mod native;

use cef::{args::Args, wrapper::stream_resource_handler::StreamResourceHandler, *};
use lang::{tr, tr1};
use native::Rc4;
use serde_json::{Map, Value, json};
use std::{
    cell::RefCell,
    collections::{HashMap, HashSet},
    ffi::c_void,
    fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, AtomicI64, Ordering::Relaxed},
    time::Instant,
};

#[derive(Clone, Copy, PartialEq, Debug)]
enum Kind {
    /// The HTML interface.
    Ui,
    Tab,
    /// Hidden chrome://extensions page: the only place with the extension management API.
    Host,
    /// An extension's action popup.
    Popup,
    /// The background page of a Firefox add-on, never shown.
    Bg,
    /// The page of our own built-in extension that films the common tab of a room and sends it to the others, see ui/cast.
    Cast,
    /// A window Chromium opens by itself: the developer tools, or one asked for by an add-on, whose page moves into one of our tabs.
    Stray,
}

#[derive(Clone, Copy)]
struct Role {
    kind: Kind,
    win: i32,
    id: i64,
}
impl Role {
    /// As things are now: a tab may have moved to another window since its browser was made.
    fn now(self) -> Role {
        Role { win: st(|s| s.tabs.get(&self.id).map_or(self.win, |t| t.win)), ..self }
    }
    fn win(self) -> i32 {
        self.now().win
    }
}

/// Where new tabs are created until the interface places them, so nothing flashes up.
const OFFSCREEN: i32 = -20000;

type Reply = Box<dyn FnOnce(Value)>;

struct Win {
    window: Window,
    ui: Option<Browser>,
    ready: bool,
    closing: bool,
    layout: Value,
    /// Scripts for the `Kind::Cast` page while it loads; None once it runs.
    cast_queue: Option<Vec<String>>,
    /// Who gets the keys: a tab or extension popup, or the UI (`None`).
    focus: Option<i64>,
}

struct Tab {
    win: i32,
    /// The window it was made in, see `State::husks`.
    born: i32,
    browser: Browser,
    _observer: Option<Registration>,
    /// Page script registered for the current site, see `prepare_page`.
    script: Option<String>,
    placed: Option<(Rc4, Vec<Rc4>)>,
    crashed: Option<Instant>,
    /// Open the editor again once the page has reloaded.
    /// Counts the scripts asked for, see `prepare_page`.
    turn: u32,
    reopen: bool,
    /// The common tab of a room: its registered script, and the world it runs in once the page is there.
    room: Option<(String, i64)>,
}

#[derive(Default)]
struct State {
    root: PathBuf,
    profile: String,
    incognito: bool,
    wins: HashMap<i32, Win>,
    tabs: HashMap<i64, Tab>,
    ui_observers: Vec<Registration>,
    next: i32,
    keys: HashSet<String>,
    edits: Map<String, Value>,
    /// How YouTube should look, see `look()` in app.js; null: as it is.
    look: Value,
    replies: HashMap<i32, Reply>,
    /// The hidden page of `on_host` is there, and what waits until it is. One is enough for all windows.
    host_ready: bool,
    host_queue: Vec<(String, Reply)>,
    /// Scripts it was given, and those that have answered.
    host_calls: (u32, u32),
    hwvideo: bool,
    /// Browsers asked for but not there yet, with their window: it must not go away under them.
    creating: HashMap<i64, i32>,
    first_url: HashMap<i64, String>,
    /// What the pages of sleeping tabs had, see `NAP_JS`.
    naps: HashMap<i64, Value>,
    /// The next download asks where to go.
    save_as: bool,
    popups: HashMap<i64, Value>,
    /// Tabs with an add-on's side panel: to Chromium they are no tabs, so the add-on goes on looking at the page next to it.
    panels: HashSet<i64>,
    load_dirs: std::collections::VecDeque<String>,
    /// Add-ons being downloaded, and whether they are new versions nobody has to be asked about.
    xpi: HashMap<String, bool>,
    /// Files add-ons want to have saved: under what name, and whether to ask where.
    names: HashMap<String, (String, bool)>,
    /// Add-ons that wait for the end of a sign-in on a page.
    auths: HashSet<String>,
    /// The running ones, with the tab each is from: it dies with that page, so a tab closed meanwhile (`leaving`) goes on out of sight.
    downloads: HashMap<u32, (DownloadItemCallback, i64)>,
    leaving: HashSet<i64>,
    /// The tab on the pointer, see `Drag`.
    drag: Option<Drag>,
    /// Windows opened for a tab: what it is, and where they go.
    adopt: HashMap<i32, (Value, Rect)>,
    /// Closed windows, kept hidden and empty: a page that has moved away from one still belongs to it and would die with it.
    husks: HashMap<i32, Window>,
    /// The windows, the one used last at the end.
    recent: Vec<i32>,
    /// Background pages by extension id, and the folder of the extension.
    bgs: HashMap<String, (i64, PathBuf)>,
    /// Background pages that decide about requests.
    judges: Vec<i64>,
    /// Requests waiting for them, see `judge`.
    asks: HashMap<i32, Ask>,
    /// Blockers still starting, and the requests made meanwhile.
    starting: HashSet<i64>,
    held: Vec<(Ask, Value)>,
    /// The new version being downloaded: address and SHA-256.
    update: Option<(String, String)>,
    /// Its installer, run when this process ends, and whether it should start Prizma again.
    installer: Option<PathBuf>,
    restart: bool,
    browsers: i32,
}

/// A tab pulled out of its strip: the window that travels with the pointer, and where in that window the pointer holds it.
struct Drag {
    win: i32,
    id: i64,
    tab: Value,
    grip: (i32, i32),
    /// The window whose tab strip is under the pointer.
    over: Option<i32>,
    /// The system is asked where the pointer is, see `Job::Follow`.
    asked: bool,
}

/// Neither shown nor hidden yet: differs from every layout, so the next one acts on it.
const UNPLACED: Option<(Rc4, Vec<Rc4>)> = Some((Rc4 { x: 0, y: 0, w: 0, h: 0 }, vec![]));

/// A request held back until the add-ons have decided.
struct Ask {
    req: Request,
    cb: Callback,
    left: usize,
}

/// Set while some add-on wants to decide about requests, so that others cost nothing.
static JUDGED: AtomicBool = AtomicBool::new(false);

thread_local!(static STATE: RefCell<State> = RefCell::default());

/// Short borrow of the state. Never call into CEF inside: it can call straight back.
fn st<R>(f: impl FnOnce(&mut State) -> R) -> R {
    STATE.with(|s| f(&mut s.borrow_mut()))
}

fn s(v: Option<&CefString>) -> String {
    v.map(|v| v.to_string()).unwrap_or_default()
}
fn us(v: &CefStringUserfree) -> String {
    CefString::from(v).to_string()
}
/// Takes the list instead of cloning it: the crate's clone of a borrowed list is empty.
fn first_of(l: &mut CefStringList) -> Option<String> {
    std::mem::take(l).into_iter().next()
}
const HOST: i64 = -1;
fn popup_id(win: i32) -> i64 {
    -(win as i64) * 10 - 2
}
fn cast_id(win: i32) -> i64 {
    -(win as i64) * 10 - 3
}
fn tab(id: i64) -> Option<Browser> {
    st(|s| s.tabs.get(&id).map(|t| t.browser.clone()))
}
fn window(win: i32) -> Option<Window> {
    st(|s| s.wins.get(&win).map(|w| w.window.clone()))
}

// ---------------------------------------------------------------- files

fn base_dir() -> PathBuf {
    let env = |k| std::env::var_os(k).map(PathBuf::from);
    if cfg!(windows) {
        env("LOCALAPPDATA").unwrap_or_else(std::env::temp_dir).join("Prizma")
    } else {
        env("XDG_DATA_HOME").or_else(|| env("HOME").map(|h| h.join(".local/share"))).unwrap_or_else(std::env::temp_dir).join("prizma")
    }
}

fn profile_dir() -> PathBuf {
    st(|s| s.root.join(&s.profile))
}

fn slug(name: &str) -> String {
    let s: String = name.to_lowercase().chars().filter_map(|c| match c {
        'a'..='z' | '0'..='9' => Some(c),
        'á' => Some('a'),
        'é' => Some('e'),
        'í' => Some('i'),
        'ó' | 'ö' | 'ő' => Some('o'),
        'ú' | 'ü' | 'ű' => Some('u'),
        ' ' | '-' | '_' => Some('-'),
        _ => None,
    }).take(40).collect();
    s.trim_matches('-').to_string()
}

fn read_json(p: &Path) -> Value {
    fs::read(p).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(Value::Null)
}

/// Write to a temp file and rename, so a crash never leaves half a settings file.
fn write_json(p: &Path, v: &Value) {
    let tmp = p.with_extension("tmp");
    let done = fs::write(&tmp, serde_json::to_vec(v).unwrap()).and_then(|_| {
        #[cfg(unix)] // friends.json holds a secret key
        fs::set_permissions(&tmp, std::os::unix::fs::PermissionsExt::from_mode(0o600))?;
        fs::rename(&tmp, p)
    });
    if let Err(e) = done {
        eprintln!("prizma: {} could not be saved: {e}", p.display());
    }
}

fn profiles() -> Vec<Value> {
    let root = st(|s| s.root.clone());
    let mut all: Vec<Value> = fs::read_dir(root).into_iter().flatten().flatten().filter_map(|e| {
        let mut v = read_json(&e.path().join("profile.json"));
        v.as_object_mut()?.insert("id".into(), json!(e.file_name().to_str()?));
        Some(v)
    }).collect();
    all.sort_by_key(|v| v["id"].as_str().map(String::from));
    all
}

fn spawn_self(args: &[String]) {
    if let Ok(exe) = std::env::current_exe() {
        if let Err(e) = std::process::Command::new(exe).args(args).spawn() {
            eprintln!("prizma: a new process could not be started: {e}");
        }
    }
}

// ---------------------------------------------------------------- UI + CDP plumbing

/// Sends an event to the interface of window `win`.
fn ui(win: i32, ev: Value) {
    let b = st(|s| s.wins.get(&win).filter(|w| w.ready).and_then(|w| w.ui.clone()));
    if let Some(f) = b.and_then(|b| b.main_frame()) {
        f.execute_java_script(Some(&format!("P.on({ev})").as_str().into()), None, 0);
    }
}

fn cdp(b: &Browser, method: &str, params: Value, reply: Option<Reply>) {
    let id = st(|s| {
        s.next += 1;
        let id = s.next;
        if let Some(r) = reply {
            s.replies.insert(id, r);
        }
        id
    });
    let msg = json!({ "id": id, "method": method, "params": params }).to_string();
    if let Some(h) = b.host() {
        h.send_dev_tools_message(Some(msg.as_bytes()));
    }
}

/// The native windows of a window: its own and those of its pages.
fn handles(win: i32) -> Vec<sys::cef_window_handle_t> {
    let (w, tabs) = st(|s| (s.wins.get(&win).map(|w| w.window.clone()), s.tabs.values().filter(|t| t.win == win).map(|t| t.browser.clone()).collect::<Vec<_>>()));
    w.iter().map(|w| w.window_handle()).chain(tabs.iter().filter_map(|b| b.host()).map(|h| h.window_handle())).collect()
}

/// Gives the keyboard to whoever owns it in this window.
fn refocus(win: i32) {
    let Some((w, b)) = st(|s| {
        let w = s.wins.get(&win)?;
        Some((w.window.clone(), w.focus.and_then(|id| s.tabs.get(&id)).map(|t| t.browser.clone()).or(w.ui.clone())))
    }) else { return };
    let Some(h) = b.and_then(|b| b.host()) else { return };
    let child = st(|s| s.wins.get(&win).is_some_and(|w| w.focus.is_some_and(|id| s.tabs.contains_key(&id))));
    let target = if child { h.window_handle() } else { w.window_handle() };
    #[cfg(target_os = "linux")]
    native::keys(w.window_handle(), child.then_some(target));
    // Setting it again would blur the page in the middle of a click. And by now another window may have it: two would take it
    // from each other for ever. If this one gets it back, its activation leads here again
    if native::has_focus(target) || native::focus_elsewhere(&handles(win)) {
        return;
    }
    native::focus(target);
    h.set_focus(1);
}

/// The user clicked somewhere: a click on a page moves the keyboard there.
#[cfg(target_os = "linux")]
fn clicked() {
    let tops: Vec<_> = st(|s| s.wins.iter().map(|(i, w)| (*i, w.window.clone())).collect());
    for (win, w) in tops {
        let child = native::under_pointer(w.window_handle());
        let tabs: Vec<_> = st(|s| s.tabs.iter().filter(|(_, t)| t.win == win).map(|(id, t)| (*id, t.browser.clone())).collect());
        let hit = tabs.into_iter().find(|(_, b)| child != 0 && b.host().is_some_and(|h| h.window_handle() == child));
        let Some((id, _)) = hit else { continue };
        if st(|s| s.wins.get_mut(&win).is_some_and(|w| w.focus.replace(id) == Some(id))) {
            continue; // it has the keyboard already; taking it again would blur the page
        }
        refocus(win);
        if id > 0 {
            ui(win, json!({ "t": "focus", "id": id }));
        }
    }
}
#[cfg(target_os = "linux")]
wrap_task! {
    struct Clicked { _p: () }
    impl Task {
        fn execute(&self) { clicked() }
    }
}

/// Runs JS in the hidden chrome://extensions page, creating it on first use.
fn on_host(win: i32, js: String, reply: Reply) {
    let ready = st(|s| s.host_ready).then(|| tab(HOST)).flatten();
    if let Some(b) = ready {
        st(|s| s.host_calls.0 += 1);
        let p = json!({ "expression": js, "awaitPromise": true, "returnByValue": true, "userGesture": true });
        return cdp(&b, "Runtime.evaluate", p, Some(Box::new(move |v| {
            let calls = st(|s| { s.host_calls.1 += 1; s.host_calls.0 });
            post_delayed_task(ThreadId::UI, Some(&mut Later::new(Job::Rest(calls))), 30_000);
            let err = v["exceptionDetails"]["exception"]["description"].as_str().map(|e| json!({ "error": e }));
            reply(err.unwrap_or_else(|| v["result"]["value"].clone()))
        })));
    }
    let first = st(|s| {
        s.host_queue.push((js, reply));
        s.host_queue.len() == 1 && !s.tabs.contains_key(&HOST)
    });
    if first {
        open_host(win);
    }
}

fn open_host(win: i32) {
    create(Role { kind: Kind::Host, win, id: HOST }, "chrome://extensions/", Rect { x: OFFSCREEN, y: 0, width: 800, height: 600 });
}

/// The folder of the extension that may film tabs. Its key in the manifest fixes its id, whatever the folder.
const CAST_ID: &str = "kgmkckdmoemhkehjgejdhaafpdefggip";
fn cast_dir() -> Option<PathBuf> {
    let dir = st(|s| (!s.incognito && !s.profile.is_empty()).then(|| s.root.join("kozos")))?;
    fs::create_dir_all(&dir).ok()?;
    let files = [("manifest.json", include_str!("../ui/cast/manifest.json")), ("cast.html", "<!doctype html><script src=cast.js></script>"), ("cast.js", include_str!("../ui/cast/cast.js"))];
    files.iter().all(|(name, text)| { let f = dir.join(name); fs::read(&f).is_ok_and(|b| b == text.as_bytes()) || fs::write(f, text).is_ok() }).then_some(dir)
}

/// Runs a script in the page that films, opening it first if asked to.
fn cast(win: i32, js: String, open: bool) {
    if let Some(b) = tab(cast_id(win)) && st(|s| s.wins.get(&win).is_some_and(|w| w.cast_queue.is_none())) {
        return cdp(&b, "Runtime.evaluate", json!({ "expression": js, "userGesture": true }), None);
    }
    let first = st(|s| {
        let w = s.wins.get_mut(&win)?;
        let q = w.cast_queue.get_or_insert_default();
        if open || !q.is_empty() { q.push(js) }
        Some(open && q.len() == 1)
    });
    if first == Some(true) {
        create(Role { kind: Kind::Cast, win, id: cast_id(win) }, &format!("chrome-extension://{CAST_ID}/cast.html"), Rect { x: OFFSCREEN, y: 0, width: 800, height: 600 });
    }
}

fn from_cast(win: i32, m: Value) {
    let id = m["id"].as_i64().unwrap_or(0);
    match m["t"].as_str() {
        Some("in") => if let (Some(b), Some(what)) = (tab(id), m["m"].as_str().filter(|w| w.starts_with("Input."))) { cdp(&b, what, m["p"].clone(), None) },
        Some("mark") => room(id, json!({ "d": m["d"] })),
        _ => ui(win, json!({ "t": "cast", "d": m })),
    }
}

fn create(role: Role, url: &str, r: Rect) {
    if st(|s| s.wins.get(&role.win).is_none_or(|w| w.closing)) {
        return; // closing a tab wakes the next one, which would keep the window open
    }
    let Some(w) = window(role.win) else { return };
    let style = if matches!(role.kind, Kind::Popup | Kind::Bg) || st(|s| s.panels.contains(&role.id)) { RuntimeStyle::ALLOY } else { RuntimeStyle::CHROME };
    let info = WindowInfo { runtime_style: style, ..Default::default() }.set_as_child(w.window_handle(), &r);
    // our script must be registered before the page starts, so such a tab opens blank first
    let wait = role.kind == Kind::Tab && (page_script(role.id, &host_of(url)).is_some() || st(|s| s.naps.contains_key(&role.id)));
    if wait {
        st(|s| s.first_url.insert(role.id, url.into()));
    }
    let url = if wait { "about:blank" } else { url };
    st(|s| s.creating.insert(role.id, role.win));
    let asked = browser_host_create_browser(Some(&info), Some(&mut PClient::new(role)), Some(&url.into()), Some(&BrowserSettings::default()), None, None);
    if asked == 0 {
        st(|s| s.creating.remove(&role.id));
    }
}

/// Everything Chromium takes for a tab, in its order: add-ons know tabs by other numbers than CEF does, but both count upwards.
fn in_order() -> Vec<(i64, i32)> {
    let mut all: Vec<(i64, i32, Browser)> = st(|s| s.tabs.iter().filter(|(id, _)| (**id > 0 || **id == HOST || s.wins.keys().any(|w| cast_id(*w) == **id)) && !s.panels.contains(id)).map(|(id, t)| (*id, t.win, t.browser.clone())).collect());
    all.sort_by_key(|t| t.2.identifier());
    all.into_iter().map(|t| (t.0, t.1)).collect()
}

/// The place of the tab in front in that order, for add-ons: Chromium itself only knows which one had the keyboard last.
static FRONT: AtomicI64 = AtomicI64::new(-1);
fn tell_front() {
    let id = st(|s| s.recent.last().or(s.wins.keys().min()).and_then(|w| s.wins.get(w)).and_then(|w| w.layout["front"].as_i64()));
    FRONT.store(in_order().iter().position(|t| Some(t.0) == id).map_or(-1, |i| i as i64), Relaxed);
}

/// Shows the tabs the interface laid out, hides every other one.
fn apply_layout(win: i32) {
    tell_front();
    let int = |v: &Value| v.as_f64().unwrap_or(0.0).round() as i32;
    let rect = |v: &Value| Rc4 { x: int(&v["x"]), y: int(&v["y"]), w: int(&v["w"]), h: int(&v["h"]) };
    let jobs: Vec<(cef::sys::cef_window_handle_t, Option<(Rc4, Vec<Rc4>)>)> = st(|s| {
        let Some(layout) = s.wins.get(&win).map(|w| w.layout.clone()) else { return vec![] };
        let panes = layout["panes"].as_array().cloned().unwrap_or_default();
        let holes: Vec<(Rc4, i32)> = layout["holes"].as_array().into_iter().flatten().map(|h| (rect(h), int(&h["r"]))).collect();
        let bgs: HashSet<i64> = s.bgs.values().map(|b| b.0).chain([cast_id(win)]).collect(); // hiding one would slow its timers down
        s.tabs.iter_mut().filter(|(id, t)| t.win == win && !bgs.contains(id)).filter_map(|(id, t)| {
            let want = panes.iter().find(|p| p["id"].as_i64() == Some(*id)).map(|p| (rect(p), int(&p["r"]))).filter(|(b, _)| b.w > 0 && b.h > 0).map(|(b, r)| {
                let own = *id == popup_id(win); // the extension popup sits above the holes
                let local: Vec<_> = holes.iter().filter(|_| !own).map(|(h, hr)| (Rc4 { x: h.x - b.x, y: h.y - b.y, ..*h }, *hr)).collect();
                (b, native::region(b.w, b.h, r, &local))
            });
            if want == t.placed {
                return None;
            }
            t.placed = want.clone();
            Some((t.browser.host()?.window_handle(), want))
        }).collect()
    });
    for (h, want) in jobs {
        match want {
            Some((b, reg)) => native::place(h, b, &reg),
            None => native::hide(h),
        }
    }
}

// ---------------------------------------------------------------- page scripts (edits, Goryon)

const PAGE_JS: &str = include_str!("../ui/page.js");
const EDITOR_JS: &str = include_str!("../ui/editor.js");
const HUB_JS: &str = include_str!("../ui/hub.js");
const ROOM_JS: &str = include_str!("../ui/room.js");
const BASE_JS: &str = include_str!("../ui/base.js");
const LOOK_JS: &str = include_str!("../ui/look.js");
const LOOK_CSS: &str = include_str!("../ui/look.css");
/// The websites that can wear the browser's style.
const LOOKS: [(&str, &str, &str); 5] = [
    ("youtube", "youtube.com", include_str!("../ui/look-youtube.css")),
    ("twitch", "twitch.tv", include_str!("../ui/look-twitch.css")),
    ("reddit", "reddit.com", include_str!("../ui/look-reddit.css")),
    ("kick", "kick.com", include_str!("../ui/look-kick.css")),
    ("instagram", "instagram.com", include_str!("../ui/look-instagram.css")),
];
const GORYON_JS: &str = include_str!("../ui/goryon-yt.js");
const GORYON_CSS: &str = include_str!("../ui/goryon-yt.css");
const LOGO: &[u8] = include_bytes!("../ui/goryon.webp");
const ICON: &[u8] = include_bytes!("../ui/goryon-o.webp");
const WORLD: &str = "prizma";
/// What a page needs to go on after a sleep, or null if it must not be put to sleep: it plays something (`this`: its audio contexts), tells
/// the user things, talks to the page that opened it, or holds text the user has typed.
const NAP_JS: &str = r#"function () {
    const all = q => [...document.querySelectorAll(q)];
    const typed = i => i.value && (i.matches(':user-valid, :user-invalid') || i.matches('textarea, input:not([type]), [type=text], [type=email], [type=number], [type=password], [type=tel], [type=url]') && i.value !== i.defaultValue && i.checkVisibility())
        && !i.closest('[role=search], [action*=search]') && !/search|^q$/i.test(i.name + i.type + i.id);
    if (document.visibilityState !== 'hidden' || opener || Notification.permission === 'granted' || navigator.mediaSession.playbackState === 'playing' || document.pictureInPictureElement
        || this.some(c => c.state === 'running') || all('video, audio').some(m => !m.paused && !m.ended) || all('iframe[allow*=autoplay], iframe[allow*=camera]').some(f => f.offsetWidth > 1)
        || all('input:not([type=hidden], [type=submit], [type=button]), textarea, select').some(typed) || all('[contenteditable=true], [contenteditable=""]').some(e => e.textContent.trim())) return null;
    const leave = document.createEvent('BeforeUnloadEvent'); leave.initEvent('beforeunload', false, true);
    return dispatchEvent(leave) ? { y: scrollY, at: location.origin, kept: { ...sessionStorage } } : null;
}"#;

/// Puts a tab to sleep if its page allows it: the page ends, the tab stays, and loads it again when it is wanted.
fn nap(win: i32, id: i64, b: &Browser) {
    fn call(b: &Browser, method: &str, params: Value, next: impl FnOnce(&Browser, Value) + 'static) {
        let b2 = b.clone();
        cdp(b, method, params, Some(Box::new(move |v| next(&b2, v))));
    }
    // sound made by a script has no element in the page: the engine has to look for its source
    call(b, "Runtime.evaluate", json!({ "expression": "AudioContext.prototype" }), move |b, v| {
        call(b, "Runtime.queryObjects", json!({ "prototypeObjectId": v["result"]["objectId"] }), move |b, v| {
            call(b, "Runtime.callFunctionOn", json!({ "objectId": v["objects"]["objectId"], "functionDeclaration": NAP_JS, "returnByValue": true }), move |b, v| {
                let had = v["result"]["value"].clone();
                if had.is_null() {
                    return;
                }
                call(b, "Page.getNavigationHistory", json!({}), move |b, v| {
                    let at = v["currentIndex"].as_u64().unwrap_or(0) as usize;
                    if v["entries"][at]["transitionType"] == "form_submit" {
                        return; // its address alone may not bring the same page back
                    }
                    let back: Vec<_> = v["entries"].as_array().into_iter().flatten().take(at).filter_map(|e| e["url"].as_str()).filter(|u| *u != "about:blank").collect();
                    st(|s| s.naps.insert(id, had));
                    ui(win, json!({ "t": "nap", "id": id, "back": back }));
                    if let Some(h) = b.host() { h.close_browser(1) }
                });
            });
        });
    });
}

/// The page of a tab that slept is there again: scrolls it to where it was, unless the user is faster.
fn woken(id: i64, b: &Browser) {
    let Some(had) = st(|s| (!s.first_url.contains_key(&id)).then(|| s.naps.remove(&id)).flatten()) else { return };
    cdp(b, "Page.removeScriptToEvaluateOnNewDocument", json!({ "identifier": had["script"] }), None);
    let js = format!("(() => {{ let n = 20; for (const e of ['wheel', 'pointerdown', 'keydown']) addEventListener(e, () => n = 0, {{ once: true }});
        (function f() {{ if (n-- > 0) {{ scrollTo(0, {0}); if (Math.abs(scrollY - {0}) > 2) setTimeout(f, 150); }} }})(); }})()", had["y"]);
    cdp(b, "Runtime.evaluate", json!({ "expression": js }), None);
}

fn data_url(mime: &str, bytes: &[u8]) -> String {
    format!("data:{mime};base64,{}", us(&base64_encode(Some(bytes))))
}

fn host_of(url: &str) -> String {
    let rest = url.split_once("://").map_or("", |(_, r)| r);
    rest.split(['/', '?', '#']).next().unwrap_or("").rsplit('@').next().unwrap_or("").to_string()
}

fn is_youtube(host: &str) -> bool {
    host == "youtube.com" || host.ends_with(".youtube.com")
}

/// Name and stylesheet of the look a site can have. Apart from YouTube, only the main site: the others under the same name are built differently.
fn look_of(host: &str) -> Option<(&'static str, &'static str)> {
    LOOKS.iter().find(|(_, d, _)| host.strip_prefix("www.").unwrap_or(host) == *d || *d == "youtube.com" && is_youtube(host)).map(|(name, _, css)| (*name, *css))
}

/// The call that puts the look on a page, or takes it off.
fn look_js(id: i64, name: &str, css: &str, look: &Value) -> String {
    format!("(({LOOK_JS}))({}, {look}, {id}, '{name}');\n", json!(format!("{LOOK_CSS}{css}")))
}

/// Where a link on YouTube leads. YouTube's own page in between stays empty for some signed-in users and asks everybody else whether they are sure.
/// Only for links clicked there: from anywhere else that page may be a trick, and its question stays.
fn past_youtube(url: &str, from: &str) -> Option<String> {
    let (page, query) = url.split_once('?')?;
    if !is_youtube(&host_of(from)) || !is_youtube(&host_of(page)) || !page.ends_with("/redirect") {
        return None;
    }
    let raw = query.split(['&', '#']).find_map(|p| p.strip_prefix("q="))?.as_bytes();
    let (mut to, mut i) = (vec![], 0);
    while i < raw.len() {
        let hex = (raw[i] == b'%').then(|| raw.get(i + 1..i + 3)).flatten().and_then(|h| u8::from_str_radix(std::str::from_utf8(h).ok()?, 16).ok());
        to.push(hex.unwrap_or(raw[i]));
        i += if hex.is_some() { 3 } else { 1 };
    }
    String::from_utf8(to).ok().filter(|u| u.starts_with("https://") || u.starts_with("http://"))
}

/// The script a site gets before its own code runs; None (zero cost) for untouched sites.
fn page_script(id: i64, host: &str) -> Option<String> {
    let style = look_of(host).zip(Some(st(|s| s.look.clone())).filter(|l| !l.is_null()));
    let site = st(|s| s.edits.get(host).cloned());
    if site.is_none() && style.is_none() {
        return None;
    }
    let chat = if style.is_some() && is_youtube(host) { " || location.pathname.startsWith('/live_chat')" } else { "" }; // the chat is a frame, but gets the theme too
    // the host: a redirect can be faster than the removal of the script made for the page before
    let mut js = format!("if (location.host === {} && (top === self{chat})) {{ {PAGE_JS}\nPZ.start(top === self ? {} : null);\n", json!(host), site.unwrap_or(Value::Null));
    let gory = is_youtube(host) && style.as_ref().is_some_and(|(_, look)| look["kind"] == "goryon");
    if let Some(((name, css), look)) = style {
        js += &look_js(id, name, css, &look);
    }
    if gory {
        js += &format!("(({GORYON_JS}))({}, {}, {});\n", json!(GORYON_CSS), json!(data_url("image/webp", LOGO)), json!(data_url("image/webp", ICON)));
    }
    Some(js + "}")
}

fn prepare_page(id: i64, url: &str, then: impl FnOnce() + 'static) {
    let Some(b) = tab(id) else { return };
    let remove = |b: &Browser, script: Option<String>| if let Some(i) = script {
        cdp(b, "Page.removeScriptToEvaluateOnNewDocument", json!({ "identifier": i }), None);
    };
    let (old, turn) = st(|s| s.tabs.get_mut(&id).map(|t| { t.turn += 1; (t.script.take(), t.turn) })).unwrap_or_default();
    remove(&b, old);
    let host = host_of(url);
    // YouTube loads itself anew at every click when it is not as dark or light as the system, and the others follow the system too:
    // show them the look's own mode as the system's
    let dark = st(|s| s.look["dark"].as_bool()).filter(|_| look_of(&host).is_some());
    let features: Vec<_> = dark.iter().map(|d| json!({ "name": "prefers-color-scheme", "value": if *d { "dark" } else { "light" } })).collect();
    cdp(&b, "Emulation.setEmulatedMedia", json!({ "features": features }), None);
    let Some(js) = page_script(id, &host) else { return then() };
    cdp(&b.clone(), "Page.addScriptToEvaluateOnNewDocument", json!({ "source": js, "worldName": WORLD }), Some(Box::new(move |v| {
        let mut new = v["identifier"].as_str().map(String::from);
        st(|s| if let Some(t) = s.tabs.get_mut(&id) && t.turn == turn { t.script = new.take() });
        remove(&b, new); // another one was asked for meanwhile
        then();
    })));
}

/// Runs a script once, now, in the page and its frames.
fn run_now(b: &Browser, js: String) {
    let b2 = b.clone();
    cdp(b, "Page.addScriptToEvaluateOnNewDocument", json!({ "source": js, "worldName": WORLD, "runImmediately": true }), Some(Box::new(move |v| {
        cdp(&b2, "Page.removeScriptToEvaluateOnNewDocument", json!({ "identifier": v["identifier"] }), None);
    })));
}

/// Injects the editor into the open page, in an isolated world the page cannot reach.
fn start_editor(id: i64) {
    let Some(b) = tab(id) else { return };
    let host = host_of(&b.main_frame().map(|f| us(&f.url())).unwrap_or_default());
    let site = st(|s| s.edits.get(&host).cloned()).unwrap_or(Value::Null);
    cdp(&b, "Runtime.enable", json!({}), None); // V8 adds bindings to new worlds only while this is on
    cdp(&b, "Runtime.addBinding", json!({ "name": "pzSend", "executionContextName": WORLD }), None);
    run_now(&b, format!("if (top === self) {{ {PAGE_JS}\n{EDITOR_JS}\nPZ.dict = {};\nPZ.edit({site}); }}", lang::words()));
}

/// Starts or stops reporting from the tab a room watches together, or shows in it what a friend points at.
fn room(id: i64, m: Value) {
    let Some(b) = tab(id) else { return };
    let run = |world: i64, js: String| cdp(&b, "Runtime.evaluate", json!({ "contextId": world, "expression": js, "userGesture": true }), None);
    let now = st(|s| s.tabs.get(&id).and_then(|t| t.room.clone()));
    match (m["a"].as_str(), now) {
        (Some("on"), None) => {
            cdp(&b, "Runtime.enable", json!({}), None);
            cdp(&b, "Emulation.setFocusEmulationEnabled", json!({ "enabled": true }), None); // a friend may type while the keyboard is elsewhere here
            cdp(&b, "Runtime.addBinding", json!({ "name": "pzSend", "executionContextName": WORLD }), None);
            let js = format!("if (top === self) {{ {ROOM_JS} }}");
            cdp(&b, "Page.addScriptToEvaluateOnNewDocument", json!({ "source": js, "worldName": WORLD, "runImmediately": true }), Some(Box::new(move |v| {
                st(|s| if let Some(t) = s.tabs.get_mut(&id) {
                    t.room = Some((v["identifier"].as_str().unwrap_or("").into(), t.room.as_ref().map_or(0, |r| r.1)));
                });
            })));
        }
        (Some("off"), Some((script, world))) => {
            run(world, "globalThis.PZR?.stop()".into());
            cdp(&b, "Emulation.setFocusEmulationEnabled", json!({ "enabled": false }), None);
            cdp(&b, "Page.removeScriptToEvaluateOnNewDocument", json!({ "identifier": script }), None);
            cdp(&b, "Runtime.disable", json!({}), None);
            st(|s| if let Some(t) = s.tabs.get_mut(&id) { t.room = None });
        }
        (None, Some((_, world))) if world != 0 => run(world, format!("globalThis.PZR?.on({})", m["d"])),
        _ => {}
    }
}

fn from_page(role: Role, msg: Value, world: i64) {
    if role.kind != Kind::Tab {
        return;
    }
    if msg["t"] == "room" {
        if msg["d"]["k"] == "up" {
            st(|s| if let Some(t) = s.tabs.get_mut(&role.id) { t.room = Some((t.room.take().map_or(String::new(), |r| r.0), world)) });
        }
        return cast(role.win(), format!("C.seen({})", msg["d"]), false);
    }
    if msg["t"] == "save" {
        let Some(url) = tab(role.id).and_then(|b| b.main_frame()).map(|f| us(&f.url())) else { return };
        let host = host_of(&url); // from the browser, never from the page
        let (all, keep) = st(|s| {
            if msg["site"].as_object().is_some_and(|o| !o.is_empty()) {
                s.edits.insert(host, msg["site"].clone());
            } else {
                s.edits.shift_remove(&host);
            }
            (Value::Object(s.edits.clone()), !s.incognito)
        });
        if keep {
            write_json(&profile_dir().join("edits.json"), &all);
        }
        prepare_page(role.id, &url, || {});
        if msg["reopen"] == true {
            st(|s| if let Some(t) = s.tabs.get_mut(&role.id) { t.reopen = true });
            if let Some(b) = tab(role.id) {
                b.reload();
            }
        }
    }
    if msg["t"] == "closed" && st(|s| s.tabs.get(&role.id).is_some_and(|t| t.room.is_none())) && let Some(b) = tab(role.id) {
        cdp(&b, "Runtime.disable", json!({}), None);
    }
    ui(role.win(), json!({ "t": "page", "id": role.id, "msg": msg["t"] }));
}

// ---------------------------------------------------------------- extensions

/// Adds what only the manifest knows: popup, options page, icon.
fn describe_ext(list: Value) -> Value {
    let store = profile_dir().join("engine/Default/Extensions");
    let mut out = vec![];
    for e in list.as_array().into_iter().flatten() {
        let id = e["id"].as_str().unwrap_or("");
        let dir = e["path"].as_str().map(PathBuf::from).or_else(|| fs::read_dir(store.join(id)).ok()?.flatten().map(|d| d.path()).max());
        let Some(dir) = dir else { continue };
        let m = read_json(&dir.join("manifest.json"));
        let page = |p: &Value| p.as_str().map(|p| format!("chrome-extension://{id}/{}", p.trim_start_matches('/')));
        let action = &m["action"]["default_icon"];
        let icon = m["icons"].as_object().or(action.as_object()).and_then(|i| i.iter().max_by_key(|(k, _)| k.parse::<u32>().ok().filter(|s| *s <= 128))).and_then(|(_, v)| v.as_str()).or(action.as_str());
        let icon = icon.and_then(|p| fs::read(dir.join(p.trim_start_matches('/'))).ok()).map(|b| data_url("image/png", &b));
        // the page has to be opened up to it before its window opens; the others may see every page anyway
        let asks = |k: &str, l: &[&str]| m[k].as_array().is_some_and(|a| a.iter().any(|p| p.as_str().is_some_and(|p| l.contains(&p))));
        let press = asks("permissions", &["tabCapture"]) || asks("permissions", &["activeTab"]) && !asks("host_permissions", &["<all_urls>"]);
        out.push(json!({ "id": id, "name": e["name"], "enabled": e["state"] == "ENABLED", "icon": icon, "button": m["action"].is_object(), "press": press, "origin": ext::origin(&dir), "newtab": page(&m["chrome_url_overrides"]["newtab"]),
            "popup": page(&m["action"]["default_popup"]), "options": page(&m["options_ui"]["page"]).or_else(|| page(&m["options_page"])) }));
    }
    json!(out)
}

fn list_ext(win: i32) {
    let js = "chrome.developerPrivate.getExtensionsInfo().then(l => l.filter(e => e.type === 'EXTENSION' && e.id !== OWN).map(e => ({ id: e.id, name: e.name, state: e.state, path: e.path, store: e.location === 'FROM_STORE' })))";
    on_host(win, js.replace("OWN", &json!(CAST_ID).to_string()), Box::new(move |v| {
        for id in v.as_array().into_iter().flatten().filter(|e| e["state"] == "ENABLED") {
            if let Some(bg) = id["path"].as_str().and_then(|p| ext::background(Path::new(p))).filter(|b| !st(|s| s.bgs.contains_key(&b.id))) {
                open_background(win, bg);
            }
        }
        // Chromium's store has put it in by itself: ours takes its place, with the same id and data
        let store = profile_dir().join("engine/Default/Extensions");
        for e in v.as_array().into_iter().flatten().filter(|e| e["state"] == "ENABLED") {
            if let Some(from) = newest(&store, e["id"].as_str().unwrap_or("")).filter(|_| e["path"].is_null() && e["store"] == true) {
                match ext::take_over(&from, &profile_dir().join("ext")) {
                    Ok(x) => load_ext(win, PathBuf::from(x["dir"].as_str().unwrap_or("")), true),
                    Err(e) => eprintln!("prizma: {}: {e}", from.display()),
                }
            }
        }
        ui(win, json!({ "t": "exts", "list": describe_ext(v) }))
    }));
}

fn newest(store: &Path, id: &str) -> Option<PathBuf> {
    fs::read_dir(store.join(id)).ok()?.flatten().map(|d| d.path()).max()
}

/// Gives a converted add-on to Chromium, also in the place of its older self.
fn load_ext(win: i32, dir: PathBuf, quiet: bool) {
    let js = "(async () => { const d = chrome.developerPrivate; await d.updateProfileConfiguration({ inDeveloperMode: true }); \
        const e = await d.loadUnpacked({ failQuietly: true, populateError: true }); if (e) return { error: e.error }; \
        const x = (await d.getExtensionsInfo()).find(x => x.path === PATH); \
        if (x) { const back = new Promise(f => { d.onItemStateChanged.addListener(e => e.item_id === x.id && e.event_type === 'LOADED' && f()); setTimeout(f, 2000); }); \
            await d.updateExtensionConfiguration({ extensionId: x.id, userScriptsAccess: true }).then(() => back, () => {}); } return x ? { ok: true } : { error: 'Chromium did not take it.' }; })().catch(e => ({ error: String(e.message || e) }))";
    let js = js.replace("PATH", &json!(dir).to_string());
    // a reinstalled add-on gets a new background page
    if let Some(h) = st(|s| s.bgs.get(&ext::unpacked_id(&dir)).map(|b| b.0)).and_then(tab).and_then(|b| b.host()) {
        h.close_browser(1);
    }
    st(|s| s.load_dirs.push_back(dir.to_string_lossy().into())); // answered in PDialog, one after the other
    on_host(win, js, Box::new(move |v| {
        let err = v["error"].as_str().map(|e| tr1("It was not installed: {0}", &e.lines().next().unwrap_or(e)));
        match err {
            Some(e) if quiet => eprintln!("prizma: {e}"),
            e if !quiet => ui(win, json!({ "t": "toast", "text": e.unwrap_or("The add-on is installed ✓".into()) })),
            _ => {}
        }
        list_ext(win);
    }));
}

/// An add-on wants something that only Prizma can do, see ui/ext-shim.js.
fn from_ext(win: i32, ext: &str, v: Value) {
    if let Some(n) = v["go"].as_u64() {
        if let Some((id, win)) = in_order().get(n as usize).copied().filter(|t| t.0 > 0) {
            ui(win, json!({ "t": "go", "id": id }));
        }
    } else if let Some(url) = v["save"].as_str() {
        st(|s| s.names.insert(url.into(), (v["name"].as_str().unwrap_or("").into(), v["as"] == true)));
        if let Some(h) = st(|s| s.wins.get(&win).and_then(|w| w.ui.clone())).and_then(|b| b.host()) { h.start_download(Some(&url.into())) }
    } else {
        if v["auth"] == true { st(|s| s.auths.insert(ext.into())); }
        ui(win, json!({ "t": "fromExt", "ext": ext, "ask": v }));
    }
}

/// The press of an add-on's button. Chromium lets an add-on into a page only by a key or a button of its own, and our pages have no toolbar:
/// so every add-on gets a key (see `ext::adapt`) which nobody can press but us. `then` runs once the add-on may see the page.
fn ext_click(win: i32, id: i64, ext: String, then: impl FnOnce() + 'static) {
    let js = format!("chrome.developerPrivate.updateExtensionCommand({{ extensionId: {}, commandName: 'prizma-click', keybinding: 'Ctrl+Shift+Insert' }})", json!(ext));
    on_host(win, js, Box::new(move |_| {
        if let Some(h) = tab(id).and_then(|b| b.host()) {
            for type_ in [KeyEventType::RAWKEYDOWN, KeyEventType::KEYUP] {
                h.send_key_event(Some(&KeyEvent { type_, modifiers: 0b110, windows_key_code: CLICK_KEY, native_key_code: if cfg!(windows) { 0x152 } else { 118 }, ..Default::default() }));
            }
        }
        then();
    }));
}

/// Opens the background page of every enabled Firefox add-on that has none yet.
fn start_backgrounds(win: i32) {
    let dir = profile_dir();
    let engine = dir.join("engine/Default");
    let known: Vec<Value> = ["Secure Preferences", "Preferences"].iter().map(|f| read_json(&engine.join(f))["extensions"]["settings"].take()).collect();
    for e in fs::read_dir(dir.join("ext")).into_iter().flatten().flatten() {
        let Some(bg) = ext::background(&e.path()) else { continue };
        let on = known.iter().any(|k| k[&bg.id].is_object() && k[&bg.id]["disable_reasons"].as_array().is_none_or(|r| r.is_empty()));
        if on && !st(|s| s.bgs.contains_key(&bg.id)) {
            open_background(win, bg);
        }
    }
}

fn open_background(win: i32, bg: ext::Background) {
    let id = st(|s| {
        s.next += 1;
        let id = -1_000_000 - s.next as i64;
        s.bgs.insert(bg.id, (id, bg.dir));
        if bg.blocks {
            s.starting.insert(id); // nothing loads unfiltered meanwhile
        }
        id
    });
    if bg.blocks {
        JUDGED.store(true, Relaxed);
        post_delayed_task(ThreadId::UI, Some(&mut Later::new(Job::Started(id))), 4000);
    }
    create(Role { kind: Kind::Bg, win, id }, &bg.url, Rect { x: OFFSCREEN, y: 0, width: 800, height: 600 });
}

/// Asks the blocking add-ons about a request; `answer` lets it go or stops it.
fn judge(ask: Ask, details: Value) {
    if st(|s| !s.starting.is_empty()) {
        return st(|s| s.held.push((ask, details)));
    }
    let judges: Vec<Browser> = st(|s| s.judges.iter().filter_map(|id| s.tabs.get(id)).map(|t| t.browser.clone()).collect());
    if judges.is_empty() {
        return ask.cb.cont();
    }
    let n = st(|s| {
        s.next += 1;
        s.asks.insert(s.next, Ask { left: judges.len(), ..ask });
        s.next
    });
    for f in judges.iter().filter_map(|b| b.main_frame()) {
        f.execute_java_script(Some(&format!("prizmaJudge({n},{details})").as_str().into()), None, 0);
    }
    post_delayed_task(ThreadId::UI, Some(&mut Later::new(Job::Allow(n))), 8000); // a stuck add-on must not stop the web
}

fn answer(v: &Value) {
    let n = v["n"].as_i64().unwrap_or(0) as i32;
    if v["cancel"] == true {
        if let Some(a) = st(|s| s.asks.remove(&n)) {
            a.cb.cancel();
        }
        return;
    }
    let Some(req) = st(|s| s.asks.get(&n).map(|a| a.req.clone())) else { return };
    if let Some(url) = v["url"].as_str() {
        req.set_url(Some(&url.into()));
    }
    for (k, h) in v["headers"].as_object().into_iter().flatten() {
        req.set_header_by_name(Some(&k.as_str().into()), Some(&h.as_str().unwrap_or("").into()), 1);
    }
    let done = st(|s| {
        s.asks.get_mut(&n)?.left -= 1;
        if s.asks[&n].left == 0 { s.asks.remove(&n) } else { None }
    });
    if let Some(a) = done {
        a.cb.cont();
    }
}

/// This add-on listens now, or did not start in time.
fn started(id: i64) {
    let held = st(|s| { s.starting.remove(&id); if s.starting.is_empty() { std::mem::take(&mut s.held) } else { vec![] } });
    for (ask, d) in held {
        judge(ask, d);
    }
}

#[derive(Clone)]
enum Job {
    Judge(Request, Callback, Value),
    Allow(i32),
    Started(i64),
    /// Ends the hidden extension page if nobody has needed it since; it costs as much memory as a website.
    Rest(u32),
    Awake(i32),
    Close(Browser),
    Load(Frame, String),
    /// Looks at the installed add-ons.
    Exts(i32),
    /// Something another thread has found out for the interface.
    Tell(i32, Value),
    /// The checked installer of a new version, or what went wrong.
    Update(i32, Result<PathBuf, String>),
    #[cfg(windows)]
    Destroy(usize),
    /// Windows may stop telling the interface about the pointer once the window of the tab on it shows up.
    #[cfg(windows)]
    Follow,
}
wrap_task! {
    struct Later { job: Job }
    impl Task {
        fn execute(&self) {
            match self.job.clone() {
                Job::Judge(req, cb, v) => judge(Ask { req, cb, left: 0 }, v),
                #[cfg(windows)]
                Job::Follow => {
                    let (x, y, down) = native::pointer();
                    let p = display_convert_screen_point_from_pixels(Some(&Point { x, y }));
                    drag(0, &json!({ "c": if down { "follow" } else { "drop" }, "x": p.x, "y": p.y, "asked": true }));
                    if down {
                        post_delayed_task(ThreadId::UI, Some(&mut Later::new(Job::Follow)), 8);
                    }
                }
                // Chromium cancels every download when the last page is closed, and the interface is none for it: the hidden page stays while there are any
                Job::Awake(win) => on_host(win, "1".into(), Box::new(|_| {})),
                Job::Rest(n) if st(|s| !s.downloads.is_empty()) => { post_delayed_task(ThreadId::UI, Some(&mut Later::new(Job::Rest(n))), 30_000); }
                Job::Rest(n) => if st(|s| s.host_calls == (n, n) && std::mem::take(&mut s.host_ready))
                    && let Some(h) = tab(HOST).and_then(|b| b.host()) {
                    h.close_browser(1);
                },
                Job::Allow(n) => if let Some(a) = st(|s| s.asks.remove(&n)) {
                    st(|s| s.judges.clear()); // no answer in time: stop asking until it does answer
                    a.cb.cont();
                },
                Job::Update(win, r) => {
                    let error = r.as_ref().err().cloned();
                    st(|s| s.installer = r.ok());
                    ui(win, json!({ "t": "update", "ready": error.is_none(), "error": error }));
                }
                Job::Started(id) => started(id),
                Job::Exts(win) => list_ext(win),
                Job::Tell(win, v) => ui(win, v),
                Job::Load(f, url) => f.load_url(Some(&url.as_str().into())),
                Job::Close(b) => if let Some(h) = b.host() { h.close_browser(1) },
                #[cfg(windows)]
                Job::Destroy(h) => native::destroy(h),
            }
        }
    }
}

wrap_resource_request_handler! {
    struct PResource { tab: i64, initiator: String }
    impl ResourceRequestHandler {
        /// Runs on the IO thread.
        fn on_before_resource_load(&self, _b: Option<&mut Browser>, f: Option<&mut Frame>, req: Option<&mut Request>, cb: Option<&mut Callback>) -> ReturnValue {
            let (Some(req), Some(cb)) = (req, cb) else { return ReturnValue::CONTINUE };
            let url = us(&req.url());
            if !url.starts_with("http") && !url.starts_with("ws") {
                return ReturnValue::CONTINUE;
            }
            // Chromium's resource types by their number, in the words of the WebExtension API
            const TYPES: [&str; 20] = ["main_frame", "sub_frame", "stylesheet", "script", "image", "font", "other", "object", "media", "script",
                "script", "other", "image", "xmlhttprequest", "ping", "script", "csp_report", "object", "other", "main_frame"];
            let kind = TYPES.get(req.resource_type().get_raw() as usize).copied().unwrap_or("other");
            let head: Map<String, Value> = ["User-Agent", "Accept", "Referer", "DNT"].iter().map(|k| (k.to_string(), us(&req.header_by_name(Some(&(*k).into()))))).filter(|(_, v)| !v.is_empty()).map(|(k, v)| (k, json!(v))).collect();
            let v = json!({ "url": url, "type": kind, "method": us(&req.method()), "tab": self.tab, "from": self.initiator,
                "frame": f.as_ref().is_some_and(|f| f.is_main() == 0), "doc": f.map(|f| us(&f.url())), "headers": head });
            post_task(ThreadId::UI, Some(&mut Later::new(Job::Judge(req.clone(), cb.clone(), v))));
            ReturnValue::CONTINUE_ASYNC
        }
    }
}

// ---------------------------------------------------------------- updates

/// Any owner is fine: the address comes from the list of our repository's number (REPO_ID in app.js), and the owner can be renamed.
fn is_release(url: &str) -> bool {
    let path = url.strip_prefix("https://github.com/").and_then(|u| u.split_once('/')).map(|(_, path)| path);
    path.is_some_and(|p| p.starts_with("prizma/releases/download/")) && !url.contains("..")
}

/// Only a copy put in place by the installer may replace itself.
fn updatable() -> bool {
    let dir = std::env::current_exe().ok().and_then(|e| e.parent().map(PathBuf::from)).unwrap_or_default();
    if cfg!(windows) {
        dir.join("eltavolitas.exe").exists()
    } else {
        std::env::var_os("HOME").is_some_and(|h| dir == Path::new(&h).join(".local/opt/prizma"))
    }
}

/// Checks the downloaded package and returns its installer, ready to run.
fn unpack_update(file: &Path, sha: &str) -> Result<PathBuf, String> {
    let mut hash = sha2::Sha256::default();
    fs::File::open(file).and_then(|mut f| std::io::copy(&mut f, &mut hash)).map_err(|e| e.to_string())?;
    if format!("{:x}", sha2::Digest::finalize(hash)) != sha {
        let _ = fs::remove_file(file);
        return Err("the downloaded package is damaged".into());
    }
    if cfg!(windows) {
        return Ok(file.into());
    }
    let dir = PathBuf::from(std::env::var_os("HOME").ok_or("no HOME")?).join(".local/opt/prizma.uj");
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let ok = std::process::Command::new("tar").arg("-xJf").arg(file).arg("--strip-components=1").arg("-C").arg(&dir).status().map_err(|e| e.to_string())?.success();
    let _ = fs::remove_file(file);
    let run = dir.join("telepites.sh");
    if ok && run.exists() { Ok(run) } else { Err("it could not be unpacked".into()) }
}

/// The new version's own installer waits for this process to end, then swaps the program folder.
fn install_update(installer: PathBuf, restart: bool) {
    let mut c = std::process::Command::new(installer);
    c.args(if cfg!(windows) { &["/S", "/update"][..] } else { &["--update"] });
    if restart {
        c.arg(if cfg!(windows) { "/restart" } else { "--restart" });
    }
    if let Err(e) = c.stdin(std::process::Stdio::null()).spawn() {
        eprintln!("prizma: the update did not start: {e}");
    }
}

/// The address Chrome gets its extensions and the news about them from.
const CRX: &str = "https://clients2.google.com/service/update2/crx";

fn prepare_ext(win: i32, file: &Path, quiet: bool) {
    let root = profile_dir().join("ext");
    let r = fs::create_dir_all(&root).map_err(|e| e.to_string()).and_then(|_| ext::prepare(file, &root));
    match r {
        // a new version that wants more than the one before is a question again
        Ok(v) if quiet && v["more"] != true => load_ext(win, PathBuf::from(v["dir"].as_str().unwrap_or("")), true),
        Ok(v) => ui(win, json!({ "t": "xpi", "ext": v })),
        Err(e) if quiet => eprintln!("prizma: {}: {e}", file.display()),
        Err(e) => ui(win, json!({ "t": "toast", "text": e })),
    }
}

// ---------------------------------------------------------------- commands from the interface

fn command(win: i32, m: Value) {
    let txt = |k: &str| m[k].as_str().unwrap_or("").to_string();
    let id = m["id"].as_i64().unwrap_or(0);
    let browser = tab(id);
    let host = browser.as_ref().and_then(|b| b.host());
    match m["c"].as_str().unwrap_or("") {
        "ready" => ready(win),
        "open" | "popup" => {
            let r = &m["rect"];
            let n = |k: &str| r[k].as_f64().unwrap_or(0.0) as i32;
            let r = Rect { x: OFFSCREEN, y: 0, width: n("w").max(50), height: n("h").max(50) };
            if m["c"] == "open" {
                if m["panel"] == true { st(|s| s.panels.insert(id)); }
                create(Role { kind: Kind::Tab, win, id }, &txt("url"), r);
                return;
            }
            let url = txt("url");
            let show = move || if let Some((h, f)) = tab(popup_id(win)).and_then(|b| b.host().zip(b.main_frame())) {
                // as big as it may get: some choose their layout by the room they find when they start (Bitwarden)
                native::place(h.window_handle(), Rc4 { x: r.x, y: r.y, w: r.width, h: r.height }, &native::region(r.width, r.height, 0, &[]));
                f.load_url(Some(&url.as_str().into()));
            } else {
                create(Role { kind: Kind::Popup, win, id: popup_id(win) }, &url, r);
            };
            // it needs a moment to hear that it may see the page
            if m["ext"].is_string() { ext_click(win, id, txt("ext"), show) } else { show() }
        }
        "layout" => {
            st(|s| if let Some(w) = s.wins.get_mut(&win) { w.layout = m });
            apply_layout(win);
        }
        "close" => {
            st(|s| s.naps.remove(&id));
            if st(|s| id > 0 && s.downloads.values().any(|d| d.1 == id) && s.leaving.insert(id)) && let Some(f) = browser.as_ref().and_then(|b| b.main_frame()) {
                f.load_url(Some(&"about:blank".into()));
                return ui(win, json!({ "t": "closed", "id": id }));
            }
            if let Some(h) = host { h.close_browser(0) }
        }
        "load" => if let Some(f) = browser.and_then(|b| b.main_frame()) { f.load_url(Some(&txt("url").as_str().into())) },
        "focus" => {
            st(|s| if let Some(w) = s.wins.get_mut(&win) { w.focus = host.is_some().then_some(id) });
            refocus(win);
        }
        "nav" => {
            let (Some(b), Some(h)) = (browser, host) else { return };
            let chrome = |c| h.execute_chrome_command(c, WindowOpenDisposition::CURRENT_TAB);
            match m["a"].as_str().unwrap_or("") {
                "back" => b.go_back(),
                "replace" => cdp(&b, "Runtime.evaluate", json!({ "expression": format!("location.replace({})", m["url"]) }), None),
                "forward" => b.go_forward(),
                "reload" => b.reload(),
                "hard" => b.reload_ignore_cache(),
                "stop" => b.stop_load(),
                "print" => h.print(),
                "find" => chrome(37000),      // IDC_FIND
                "devtools" => chrome(40004),  // IDC_DEV_TOOLS_TOGGLE
                "source" => chrome(35002),    // IDC_VIEW_SOURCE
                "savepage" => chrome(35004),  // IDC_SAVE_PAGE
                "in" => h.zoom(ZoomCommand::IN),
                "out" => h.zoom(ZoomCommand::OUT),
                "reset" => h.zoom(ZoomCommand::RESET),
                "mute" => h.set_audio_muted((h.is_audio_muted() == 0) as i32),
                _ => {}
            }
        }
        "shot" => if let Some(b) = browser {
            let p = json!({ "format": "webp", "quality": 80, "optimizeForSpeed": true });
            cdp(&b, "Page.captureScreenshot", p, Some(Box::new(move |v| ui(win, json!({ "t": "shot", "id": id, "for": m["for"], "data": v["data"] })))));
        },
        "nap" => if let Some(b) = browser { nap(win, id, &b) },
        "hub" => if let Some(b) = browser {
            let (js, read) = (format!("({HUB_JS})({}, {}, {})", m["app"], m["a"], m["arg"]), m["a"] == "read");
            cdp(&b.clone(), "Page.getFrameTree", json!({}), Some(Box::new(move |v| {
                cdp(&b.clone(), "Page.createIsolatedWorld", json!({ "frameId": v["frameTree"]["frame"]["id"], "worldName": WORLD }), Some(Box::new(move |v| {
                    cdp(&b, "Runtime.evaluate", json!({ "contextId": v["executionContextId"], "expression": js, "returnByValue": true, "userGesture": true }), read.then(|| -> Reply {
                        Box::new(move |v| ui(win, json!({ "t": "hub", "id": id, "v": v["result"]["value"] })))
                    }));
                })));
            })));
        },
        // the page as it moves; the engine waits with the next picture until this one is on the screen
        "live" => if let Some(b) = browser {
            if m["on"] == true {
                cdp(&b, "Page.startScreencast", json!({ "format": "jpeg", "quality": 80 }), None);
            } else {
                cdp(&b, "Page.stopScreencast", json!({}), None);
            }
        },
        "shown" => if let Some(b) = browser { cdp(&b, "Page.screencastFrameAck", json!({ "sessionId": m["n"] }), None) },
        "zoom" => if let Some(h) = st(|s| s.wins.get(&win).and_then(|w| w.ui.clone())).and_then(|b| b.host()) {
            h.set_zoom_level(m["z"].as_f64().unwrap_or(1.0).clamp(0.5, 3.0).log(1.2));
        },
        "edit" => start_editor(id),
        "room" => room(id, m),
        "cast" => match (m["a"].as_str(), browser) {
            (Some("film"), Some(b)) => cdp(&b, "Target.getTargetInfo", json!({}), Some(Box::new(move |v| cast(win, format!("C.film({}, {id})", v["targetInfo"]["targetId"]), true)))),
            (Some(a), _) if a.bytes().all(|c| c.is_ascii_lowercase()) => cast(win, format!("C.{a}(...{})", m["x"]), true),
            _ => {}
        },
        "friends" => ui(win, json!({ "t": "friends", "data": read_json(&profile_dir().join("friends.json")) })),
        "win" => {
            let Some(w) = window(win) else { return };
            match m["a"].as_str().unwrap_or("") {
                "min" => w.minimize(),
                "max" => if w.is_maximized() == 1 { w.restore() } else { w.maximize() },
                "bounds" => ui(win, bounds(&w)),
                "full" => w.set_fullscreen((w.is_fullscreen() == 0) as i32),
                "close" => w.close(),
                "new" => new_window(),
                "incognito" => spawn_self(&[format!("--prizma-profile={}", st(|s| s.profile.clone())), "--prizma-incognito".into()]),
                _ => {}
            }
        }
        // the interface has news: the system shows it too when the user is in another program
        "news" => if !st(|s| s.wins.values().map(|w| w.window.clone()).collect::<Vec<_>>()).iter().any(|w| w.is_active() == 1) && let Some(w) = window(win) {
            native::news(w.window_handle(), &txt("title"), &txt("body"));
        },
        "tear" | "follow" | "drop" => drag(win, &m),
        "title" => if let Some(w) = window(win) { w.set_title(Some(&txt("text").as_str().into())) },
        "save" => {
            let key = txt("key");
            if ["settings", "favs", "history", "session", "wallpaper", "friends"].contains(&key.as_str()) && !st(|s| s.incognito) {
                write_json(&profile_dir().join(format!("{key}.json")), &m["value"]);
                if ["settings", "favs", "history"].contains(&key.as_str()) { // or the other windows would undo it with their next change
                    for w in st(|s| s.wins.keys().copied().filter(|w| *w != win).collect::<Vec<_>>()) {
                        ui(w, json!({ "t": "saved", "key": key, "value": m["value"] }));
                    }
                }
            }
        }
        "keys" => st(|s| s.keys = m["list"].as_array().into_iter().flatten().filter_map(|k| k.as_str().map(Into::into)).collect()),
        "look" => {
            let now = m["look"].clone();
            let was = st(|s| std::mem::replace(&mut s.look, now.clone()));
            if was == now {
                return; // sent on every settings change
            }
            let open: Vec<_> = st(|s| s.tabs.iter().map(|(id, t)| (*id, t.browser.clone())).collect());
            for (id, b) in open {
                let url = b.main_frame().map(|f| us(&f.url())).unwrap_or_default();
                if let Some((name, css)) = look_of(&host_of(&url)) {
                    prepare_page(id, &url, || {});
                    if name == "youtube" && was["kind"] != now["kind"] && (was["kind"] == "goryon" || now["kind"] == "goryon") {
                        b.reload();
                    } else {
                        run_now(&b, format!("if (top === self || location.pathname.startsWith('/live_chat')) {{ {PAGE_JS}\n{} }}", look_js(id, name, css, &now)));
                    }
                }
            }
        }
        "profiles" => ui(win, json!({ "t": "profiles", "list": profiles() })),
        "lang" => {
            lang::set(&txt("code"));
            lang::save(&st(|s| s.root.clone()));
            for w in st(|s| s.wins.keys().copied().collect::<Vec<_>>()) {
                ui(w, json!({ "t": "lang", "lang": lang::now().code, "dict": lang::words() }));
            }
        }
        "profile" => {
            let root = st(|s| s.root.clone());
            let pid = slug(&txt("pid"));
            match m["a"].as_str().unwrap_or("") {
                "save" => {
                    // a new profile gets a free folder name, an existing one keeps its own
                    let base = slug(&txt("name"));
                    let base = if base.is_empty() { "profil".into() } else { base };
                    let pid = if !pid.is_empty() { pid } else {
                        (0..).map(|n| if n == 0 { base.clone() } else { format!("{base}-{n}") }).find(|p| !root.join(p).exists()).unwrap()
                    };
                    let _ = fs::create_dir_all(root.join(&pid));
                    write_json(&root.join(&pid).join("profile.json"), &json!({ "name": m["name"], "color": m["color"], "emoji": m["emoji"] }));
                }
                "open" => spawn_self(&[format!("--prizma-profile={pid}")]),
                "delete" => {
                    let dir = root.join(&pid);
                    // SingletonLock is a dangling symlink while that profile runs (Linux); on Windows the rename fails
                    let busy = pid.is_empty() || pid == st(|s| s.profile.clone()) || dir.join("engine/SingletonLock").symlink_metadata().is_ok();
                    let gone = root.join(format!(".torolt-{pid}"));
                    if busy || !dir.join("profile.json").exists() || fs::rename(&dir, &gone).is_err() {
                        ui(win, json!({ "t": "toast", "text": "This profile is running, close its window first." }));
                    } else {
                        let _ = fs::remove_dir_all(gone);
                    }
                }
                _ => {}
            }
            ui(win, json!({ "t": "profiles", "list": profiles() }));
        }
        "exts" => list_ext(win),
        "update" => match m["a"].as_str() {
            Some("get") => {
                let (url, sha) = (txt("url"), txt("sha"));
                let ui = st(|s| s.wins.get(&win).and_then(|w| w.ui.clone())).and_then(|b| b.host());
                if let Some(h) = ui.filter(|_| updatable() && is_release(&url)) {
                    st(|s| s.update = Some((url.clone(), sha)));
                    h.start_download(Some(&url.as_str().into()));
                }
            }
            _ => {
                st(|s| s.restart = true);
                for w in st(|s| s.wins.values().map(|w| w.window.clone()).collect::<Vec<_>>()) {
                    w.close();
                }
            }
        },
        "extGet" => if let Some(h) = host.or_else(|| st(|s| s.wins.get(&win).and_then(|w| w.ui.clone())).and_then(|b| b.host())) {
            let url = txt("url");
            if url.starts_with("https://addons.mozilla.org/") || url.starts_with(CRX) {
                st(|s| s.xpi.insert(url.clone(), m["quiet"] == true));
                h.start_download(Some(&url.as_str().into()));
            }
        },
        "extClick" => ext_click(win, id, txt("ext"), || {}),
        // which versions the store has; it lets no page read this, and the interface is one
        "extNew" => if let Some(b) = st(|s| s.wins.get(&win).and_then(|w| w.ui.clone())) {
            let url = format!("{CRX}?response=updatecheck&acceptformat=crx3{}", txt("q"));
            cdp(&b.clone(), "Page.getFrameTree", json!({}), Some(Box::new(move |v| {
                cdp(&b.clone(), "Network.loadNetworkResource", json!({ "frameId": v["frameTree"]["frame"]["id"], "url": url, "options": { "disableCache": true, "includeCredentials": false } }), Some(Box::new(move |v| {
                    cdp(&b, "IO.read", json!({ "handle": v["resource"]["stream"], "size": 1 << 20 }), Some(Box::new(move |v| ui(win, json!({ "t": "extNew", "xml": v["data"] })))));
                })));
            })));
        },
        "extFile" => if let Some(h) = st(|s| s.wins.get(&win).and_then(|w| w.ui.clone())).and_then(|b| b.host()) {
            let mut filters = CefStringList::new();
            filters.append(&format!("{}|.xpi;.crx;.zip", tr("Add-on")));
            h.run_file_dialog(FileDialogMode::OPEN, Some(&tr("Install an add-on from a file").as_str().into()), None, Some(&mut filters), Some(&mut PickedFile::new(win, true)));
        },
        "openFile" => if let Some(h) = st(|s| s.wins.get(&win).and_then(|w| w.ui.clone())).and_then(|b| b.host()) {
            h.run_file_dialog(FileDialogMode::OPEN_MULTIPLE, Some(&tr("Open a file").as_str().into()), None, None, Some(&mut PickedFile::new(win, false)));
        },
        "default" => {
            let (set, pdf) = (m["a"] == "set", m["pdf"] == true);
            std::thread::spawn(move || {
                let error = if set { native::make_default(pdf).err().map(|e| e.to_string()) } else { None };
                post_task(ThreadId::UI, Some(&mut Later::new(Job::Tell(win, json!({ "t": "default", "on": native::is_default(), "set": set, "error": error })))));
            });
        }
        "extLoad" => {
            let dir = PathBuf::from(txt("dir"));
            if !dir.starts_with(profile_dir().join("ext")) {
                return;
            }
            load_ext(win, dir, false);
        }
        "dl" => {
            let cb = st(|s| s.downloads.get(&(id as u32)).map(|d| d.0.clone()));
            match (m["a"].as_str().unwrap_or(""), cb) {
                ("pause", Some(c)) => c.pause(),
                ("resume", Some(c)) => c.resume(),
                ("cancel", Some(c)) => c.cancel(),
                ("reveal", _) => reveal(&txt("path")),
                _ => {}
            }
        }
        _ => {}
    }
}

/// The user's Downloads folder.
fn downloads() -> PathBuf {
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::{System::Com::CoTaskMemFree, UI::Shell::*};
        let mut p: *mut u16 = std::ptr::null_mut();
        if SHGetKnownFolderPath(&FOLDERID_Downloads, 0, std::ptr::null_mut(), &mut p) == 0 {
            let dir = String::from_utf16_lossy(std::slice::from_raw_parts(p, (0..).take_while(|&i| *p.add(i) != 0).count()));
            CoTaskMemFree(p.cast());
            return dir.into();
        }
    }
    #[cfg(target_os = "linux")]
    if let Ok(o) = std::process::Command::new("xdg-user-dir").arg("DOWNLOAD").output() {
        let dir = PathBuf::from(String::from_utf8_lossy(&o.stdout).trim());
        if dir.is_absolute() {
            return dir;
        }
    }
    PathBuf::from(std::env::var(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).unwrap_or_default()).join("Downloads")
}

/// `name` in `dir`, numbered like "a (1).txt" when it is taken.
fn free_name(dir: &Path, name: &str) -> PathBuf {
    let name = Path::new(name).file_name().map(Path::new).unwrap_or(Path::new("letoltes"));
    let part = |o: Option<&std::ffi::OsStr>| o.unwrap_or_default().to_string_lossy().to_string();
    let (stem, ext) = (part(name.file_stem()), name.extension().map(|e| format!(".{}", part(Some(e)))).unwrap_or_default());
    let taken = |p: &PathBuf| p.exists() || dir.join(format!("{}.crdownload", p.file_name().unwrap_or_default().to_string_lossy())).exists();
    std::iter::once(dir.join(name)).chain((1..).map(|n| dir.join(format!("{stem} ({n}){ext}")))).find(|p| !taken(p)).unwrap()
}

fn reveal(path: &str) {
    let p = Path::new(path);
    if !p.exists() {
        return;
    }
    let r = if cfg!(windows) {
        std::process::Command::new("explorer").arg(format!("/select,{path}")).spawn()
    } else {
        std::process::Command::new("xdg-open").arg(p.parent().unwrap_or(p)).spawn()
    };
    if let Err(e) = r {
        eprintln!("prizma: the folder could not be opened: {e}");
    }
}

/// What a file manager or another program wants to open: the address of an existing file or of any full path, everything else as it is.
fn to_open(arg: &str, cwd: &Path) -> String {
    let p = cwd.join(arg);
    if arg.contains("://") || arg.starts_with("file:") || !(Path::new(arg).is_absolute() || p.exists()) { arg.into() } else { file_url(&p) }
}

fn file_url(p: &Path) -> String {
    let p = p.as_os_str().as_encoded_bytes();
    let p: Vec<u8> = if cfg!(windows) { p.iter().map(|b| if *b == b'\\' { b'/' } else { *b }).collect() } else { p.into() };
    let path: String = p.iter().map(|b| if b.is_ascii_alphanumeric() || b"/-._~:".contains(b) { (*b as char).to_string() } else { format!("%{b:02X}") }).collect();
    // C:/a, //server/share/a or /a
    format!("file:{}{path}", if path.starts_with("//") { "" } else if path.starts_with('/') { "//" } else { "///" })
}

fn cli_urls() -> Vec<String> {
    let cwd = std::env::current_dir().unwrap_or_default();
    std::env::args().skip(1).filter(|a| !a.starts_with('-')).map(|a| to_open(&a, &cwd)).collect()
}

fn bounds(w: &Window) -> Value {
    json!({ "t": "bounds", "max": w.is_maximized() == 1, "full": w.is_fullscreen() == 1 })
}

fn ready(win: i32) {
    start_backgrounds(win);
    let dir = profile_dir();
    // the interface starts again after a crash of its own: its pages have gone on without it
    let open: Vec<_> = st(|s| s.tabs.iter().filter(|(id, t)| **id > 0 && t.win == win).map(|(id, t)| (*id, t.browser.clone())).collect());
    let mut alive: Vec<_> = open.into_iter().map(|(id, b)| {
        let at = b.host().and_then(|h| h.visible_navigation_entry()).map(|e| (us(&e.url()), us(&e.title()))).unwrap_or_default();
        json!({ "id": id, "url": at.0, "title": at.1, "back": b.can_go_back() == 1, "fwd": b.can_go_forward() == 1 })
    }).collect();
    alive.sort_by_key(|t| t["id"].as_i64());
    let (incognito, first, profile) = st(|s| {
        if let Some(w) = s.wins.get_mut(&win) {
            w.ready = true;
        }
        (s.incognito, s.wins.keys().min() == Some(&win), s.profile.clone())
    });
    let get = |k: &str| read_json(&dir.join(format!("{k}.json")));
    let adopt = st(|s| s.adopt.remove(&win)).map(|a| a.0);
    if let Some(id) = adopt.as_ref().and_then(|t| t["id"].as_i64()) {
        move_tab(id, win);
    }
    ui(win, json!({
        "t": "init", "alive": alive, "adopt": adopt, "lang": lang::now().code, "dict": lang::words(), "win": win, "settings": get("settings"), "favs": get("favs"), "wallpaper": get("wallpaper"),
        "history": if incognito { Value::Null } else { get("history") },
        "friends": if incognito { Value::Null } else { get("friends") },
        "updatable": updatable(), "oldExts": if incognito { vec![] } else { ext::outdated(&dir.join("ext")) },
        "session": if incognito || !first { Value::Null } else { get("session") },
        "profile": profile, "profiles": profiles(), "incognito": incognito, "first": first,
        "urls": if first { cli_urls() } else { vec![] }, "windows": cfg!(windows), "version": env!("CARGO_PKG_VERSION"),
        "logo": data_url("image/webp", LOGO), "face": data_url("image/webp", ICON),
    }));
}

fn new_window() {
    window_create_top_level(Some(&mut PWindow::new(st(|s| { s.next += 1; s.next }))));
}

/// A tab is dragged out of its strip, along, and dropped; positions are on the screen.
fn drag(win: i32, m: &Value) {
    let n = |k: &str| m[k].as_f64().unwrap_or(0.0).round() as i32;
    let (x, y) = (n("x"), n("y"));
    if m["c"] == "tear" {
        let Some(w) = window(win) else { return };
        let grip = (n("gx"), n("gy"));
        let own = if m["solo"] == true {
            if w.is_maximized() == 1 { w.restore() }
            win // the only tab takes its window along
        } else {
            let r = if w.is_maximized() == 1 { Rect { width: w.bounds().width * 3 / 4, height: w.bounds().height * 3 / 4, ..w.bounds() } } else { w.bounds() };
            let new = st(|s| {
                s.next += 1;
                s.adopt.insert(s.next, (m["tab"].clone(), Rect { x: x - grip.0, y: y - grip.1, ..r }));
                s.next
            });
            window_create_top_level(Some(&mut PWindow::new(new)));
            new
        };
        st(|s| s.drag = Some(Drag { win: own, id: m["id"].as_i64().unwrap_or(0), tab: m["tab"].clone(), grip, over: None, asked: false }));
        #[cfg(windows)]
        if native::pointer().2 { // not when a finger pulls it
            st(|s| if let Some(d) = s.drag.as_mut() { d.asked = true });
            post_task(ThreadId::UI, Some(&mut Later::new(Job::Follow)));
        }
    }
    let Some((own, grip, was, asked)) = st(|s| s.drag.as_ref().map(|d| (d.win, d.grip, d.over, d.asked))) else { return };
    if asked && m["asked"].is_null() && m["c"] != "tear" {
        return;
    }
    if let Some(w) = window(own) {
        w.set_position(Some(&Point { x: x - grip.0, y: y - grip.1 }));
    }
    // the uppermost of the other windows there, if the pointer is on its tab strip
    let others: Vec<_> = st(|s| s.recent.iter().rev().filter(|i| **i != own).filter_map(|i| s.wins.get(i).map(|w| (*i, w.window.clone(), w.layout["strip"].clone()))).collect());
    let over = others.into_iter().map(|(i, w, strip)| (i, w.bounds_in_screen(), strip)).find(|(_, r, _)| x >= r.x && y >= r.y && x < r.x + r.width && y < r.y + r.height).filter(|(_, r, strip)| {
        let at = |k: &str| strip[k].as_f64().unwrap_or(0.0) as i32;
        x >= r.x + at("x") && y >= r.y + at("y") && x < r.x + at("x") + at("w") && y < r.y + at("y") + at("h")
    }).map(|(i, r, _)| (i, x - r.x, y - r.y));
    let now = over.map(|o| o.0);
    if m["c"] != "drop" {
        if was != now {
            st(|s| if let Some(d) = s.drag.as_mut() { d.over = now });
            for (w, on) in [(was, false), (now, true)] {
                if let Some(w) = w { ui(w, json!({ "t": "over", "on": on })) }
            }
        }
        return;
    }
    let Some(d) = st(|s| s.drag.take()) else { return };
    if let Some((to, x, y)) = over {
        st(|s| s.adopt.remove(&own));
        move_tab(d.id, to);
        ui(to, json!({ "t": "adopt", "tab": d.tab, "x": x, "y": y }));
        if let Some(w) = window(to) { w.activate() }
        if let Some(w) = window(own) { w.close() }
    }
}

/// Puts the page of a tab into another window as it is: it does not load again, a video in it plays on.
fn move_tab(id: i64, win: i32) {
    let (Some(h), Some(w)) = (tab(id).and_then(|b| b.host()), window(win)) else { return };
    st(|s| {
        for w in s.wins.values_mut().filter(|w| w.focus == Some(id)) { w.focus = None }
        if let Some(t) = s.tabs.get_mut(&id) { (t.win, t.placed) = (win, UNPLACED) }
    });
    native::adopt(h.window_handle(), w.window_handle());
}

/// Insert, see `ext_click`.
const CLICK_KEY: i32 = 0x2d;
/// "ctrl+shift+t" style name of a key press.
fn combo(e: &KeyEvent) -> Option<String> {
    let key = match e.windows_key_code {
        c @ (0x30..=0x39 | 0x41..=0x5a) => (c as u8 as char).to_ascii_lowercase().to_string(),
        c @ 0x70..=0x7b => format!("f{}", c - 0x6f),
        0x09 => "tab".into(),
        0x1b => "escape".into(),
        0x25 => "left".into(),
        0x27 => "right".into(),
        0xbc => ",".into(),
        _ => return None,
    };
    let on = |bit: u32| e.modifiers & (1 << bit) != 0;
    let mods = [(on(2) || on(7), "ctrl+"), (on(3), "alt+"), (on(1), "shift+")];
    Some(mods.iter().filter(|m| m.0).map(|m| m.1).collect::<String>() + &key)
}

// ---------------------------------------------------------------- CEF handlers

wrap_app! {
    struct PApp;
    impl App {
        fn on_before_command_line_processing(&self, process_type: Option<&CefString>, cmd: Option<&mut CommandLine>) {
            let Some(cmd) = cmd.filter(|_| s(process_type).is_empty()) else { return };
            for k in ["no-first-run", "no-default-browser-check", "hide-crash-restore-bubble"] {
                cmd.append_switch(Some(&k.into()));
            }
            if let Some(dir) = cast_dir() {
                // that one extension may film a tab without its button being pressed on it
                cmd.append_switch_with_value(Some(&"load-extension".into()), Some(&dir.to_string_lossy().as_ref().into()));
                cmd.append_switch_with_value(Some(&"allowlisted-extension-id".into()), Some(&CAST_ID.into()));
            }
            // tabs are native child windows, which Wayland has no notion of
            if cfg!(target_os = "linux") {
                cmd.append_switch_with_value(Some(&"ozone-platform".into()), Some(&"x11".into()));
                // Wayland gives a covered or minimized window one frame a second, and waiting for it would stop every window, and the picture in a room.
                // It puts whole pictures together itself, so nothing tears without the wait
                if std::env::var_os("WAYLAND_DISPLAY").is_some() {
                    cmd.append_switch(Some(&"disable-gpu-vsync".into()));
                }
                // An add-on or page that reaches past its WebAssembly memory should get an exception. The engine leaves that to a crash
                // reporter, which does not run here, and the whole page died of it; with this off the code checks its addresses itself
                let off = format!("{},WebAssemblyTrapHandler", us(&cmd.switch_value(Some(&"disable-features".into()))));
                cmd.append_switch_with_value(Some(&"disable-features".into()), Some(&off.trim_start_matches(',').into()));
                // with two GPUs the decoded frames can sit on the wrong one, which crashes the GPU process
                if !st(|s| s.hwvideo) {
                    cmd.append_switch(Some(&"disable-accelerated-video-decode".into()));
                }
            }
        }
        fn on_register_custom_schemes(&self, r: Option<&mut SchemeRegistrar>) {
            // standard | display-isolated | secure | cors | fetch: web pages can neither open nor embed it
            let r = r.unwrap();
            r.add_custom_scheme(Some(&"prizma".into()), 1 | 4 | 8 | 16 | 64);
            r.add_custom_scheme(Some(&"prizma-ext".into()), 1 | 8 | 16 | 64); // for add-ons, see `Assets`
        }
        fn browser_process_handler(&self) -> Option<BrowserProcessHandler> {
            Some(PProcess::new())
        }
    }
}

wrap_browser_process_handler! {
    struct PProcess;
    impl BrowserProcessHandler {
        fn on_context_initialized(&self) {
            for scheme in ["prizma", "prizma-ext"] {
                register_scheme_handler_factory(Some(&scheme.into()), None, Some(&mut Assets::new()));
            }
            // WebRTC gives friends this computer's address in the local network, not a made up name for it, which firewalls and routers often keep from being found; websites get the name
            if let (Some(c), Some(mut v), Some(mut l)) = (request_context_get_global_context(), value_create(), list_value_create()) {
                l.set_string(0, Some(&"prizma://ui".into()));
                v.set_list(Some(&mut l));
                c.set_preference(Some(&"webrtc.local_ips_allowed_urls".into()), Some(&mut v), Some(&mut " ".into())); // without a place for the error text it does nothing
            }
            new_window();
        }
        fn default_client(&self) -> Option<Client> {
            Some(PClient::new(Role { kind: Kind::Stray, win: st(|s| s.wins.keys().min().copied()).unwrap_or(0), id: 0 }))
        }
        fn on_already_running_app_relaunch(&self, cmd: Option<&mut CommandLine>, cwd: Option<&CefString>) -> i32 {
            let mut args = CefStringList::new();
            cmd.unwrap().arguments(Some(&mut args));
            let cwd = PathBuf::from(s(cwd));
            let urls: Vec<_> = args.into_iter().map(|a| to_open(&a, &cwd)).collect();
            let Some(win) = st(|s| s.recent.last().or(s.wins.keys().min()).copied()).filter(|_| !urls.is_empty()) else { new_window(); return 1 };
            for url in urls {
                ui(win, json!({ "t": "open", "url": url }));
            }
            if let Some(w) = window(win) {
                if w.is_minimized() == 1 { w.restore() }
                w.activate();
            }
            1
        }
    }
}

// Tells an add-on which tab is in front. Chromium lets nobody but that add-on read the answer, whoever has asked.
wrap_resource_handler! {
    struct Front { who: String, text: std::sync::Arc<str>, done: std::sync::Arc<AtomicBool> }
    impl ResourceHandler {
        fn open(&self, _r: Option<&mut Request>, now: Option<&mut i32>, _cb: Option<&mut Callback>) -> i32 {
            now.into_iter().for_each(|n| *n = 1);
            1
        }
        fn response_headers(&self, r: Option<&mut Response>, len: Option<&mut i64>, _to: Option<&mut CefString>) {
            let (Some(r), Some(len)) = (r, len) else { return };
            r.set_status(200);
            r.set_mime_type(Some(&"application/json".into()));
            r.set_header_by_name(Some(&"Access-Control-Allow-Origin".into()), Some(&self.who.as_str().into()), 1);
            *len = self.text.len() as i64;
        }
        fn read(&self, out: *mut u8, room: i32, got: Option<&mut i32>, _cb: Option<&mut ResourceReadCallback>) -> i32 {
            let n = if self.done.swap(true, Relaxed) { 0 } else { self.text.len().min(room as usize) }; // a few digits always fit
            unsafe { std::ptr::copy_nonoverlapping(self.text.as_ptr(), out, n) };
            got.into_iter().for_each(|g| *g = n as i32);
            (n > 0) as i32
        }
    }
}

wrap_scheme_handler_factory! {
    struct Assets;
    impl SchemeHandlerFactory {
        fn create(&self, _b: Option<&mut Browser>, _f: Option<&mut Frame>, _s: Option<&CefString>, req: Option<&mut Request>) -> Option<ResourceHandler> {
            let req = req?;
            let url = us(&req.url());
            if let Some(ext) = url.strip_prefix("prizma-ext://tab/front?") {
                return Some(Front::new(format!("chrome-extension://{ext}"), FRONT.load(Relaxed).to_string().into(), AtomicBool::new(false).into()));
            }
            let (mime, body): (&str, &'static [u8]) = match url.trim_start_matches("prizma://ui/") {
                "" => ("text/html", include_bytes!("../ui/index.html")),
                "style.css" => ("text/css", include_bytes!("../ui/style.css")),
                "app.js" => ("text/javascript", include_bytes!("../ui/app.js")),
                "logo.svg" => ("image/svg+xml", include_bytes!("../packaging/logo.svg")),
                "friends.js" => ("text/javascript", include_bytes!("../ui/friends.js")),
                "chat.js" => ("text/javascript", include_bytes!("../ui/chat.js")),
                _ => return None,
            };
            let stream = stream_reader_create_for_data(body.as_ptr().cast_mut(), body.len())?;
            Some(StreamResourceHandler::new_with_stream(mime.into(), stream))
        }
    }
}

wrap_client! {
    struct PClient { role: Role }
    impl Client {
        fn life_span_handler(&self) -> Option<LifeSpanHandler> { Some(PLife::new(self.role)) }
        fn display_handler(&self) -> Option<DisplayHandler> { Some(PDisplay::new(self.role)) }
        fn load_handler(&self) -> Option<LoadHandler> { Some(PLoad::new(self.role)) }
        fn keyboard_handler(&self) -> Option<KeyboardHandler> { Some(PKeys::new(self.role)) }
        fn request_handler(&self) -> Option<RequestHandler> { Some(PRequest::new(self.role)) }
        fn focus_handler(&self) -> Option<FocusHandler> { Some(PFocus::new(self.role)) }
        fn download_handler(&self) -> Option<DownloadHandler> { Some(PDownload::new(self.role)) }
        fn context_menu_handler(&self) -> Option<ContextMenuHandler> { Some(PMenu::new(self.role)) }
        fn command_handler(&self) -> Option<CommandHandler> { Some(PCommand::new(self.role)) }
        fn permission_handler(&self) -> Option<PermissionHandler> { (self.role.kind == Kind::Ui).then(PCalls::new) }
        fn drag_handler(&self) -> Option<DragHandler> { (self.role.kind == Kind::Ui).then(|| PDrag::new(self.role)) }
        fn dialog_handler(&self) -> Option<DialogHandler> { (self.role.kind == Kind::Host).then(|| PDialog::new(self.role)) }
    }
}

// The interface may use the microphone and the camera: it does only in a call somebody has started or answered. Pages ask as in every browser.
wrap_permission_handler! {
    struct PCalls;
    impl PermissionHandler {
        fn on_request_media_access_permission(&self, _b: Option<&mut Browser>, _f: Option<&mut Frame>, _origin: Option<&CefString>, what: u32, cb: Option<&mut MediaAccessCallback>) -> i32 {
            cb.inspect(|cb| cb.cont(what)).is_some() as i32
        }
    }
}

wrap_life_span_handler! {
    struct PLife { role: Role }
    impl LifeSpanHandler {
        fn on_before_popup(&self, _b: Option<&mut Browser>, _f: Option<&mut Frame>, _pid: i32, url: Option<&CefString>, _name: Option<&CefString>,
            disposition: WindowOpenDisposition, _gesture: i32, _features: Option<&PopupFeatures>, info: Option<&mut WindowInfo>,
            client: Option<&mut Option<Client>>, _settings: Option<&mut BrowserSettings>, _extra: Option<&mut Option<DictionaryValue>>, _nojs: Option<&mut i32>) -> i32 {
            let Role { win, id: opener, kind } = self.role.now();
            let (Some(info), Some(client)) = (info, client) else { return 0 };
            if kind == Kind::Ui {
                return 1;
            }
            if kind != Kind::Tab {
                ui(win, json!({ "t": "open", "url": s(url) }));
                return 1;
            }
            let Some(w) = window(win) else { return 1 };
            // keep the real popup (and window.opener), but host it as one of our tabs
            let target = s(url);
            let id = st(|s| {
                s.next += 1;
                let id = s.next as i64;
                s.popups.insert(id, json!({ "t": "popup", "id": id, "opener": opener, "url": target, "bg": disposition == WindowOpenDisposition::NEW_BACKGROUND_TAB }));
                id
            });
            let near = st(|s| s.tabs.get(&opener).and_then(|t| t.placed.as_ref()).map(|p| p.0)).unwrap_or(Rc4 { x: 0, y: 0, w: 800, h: 600 });
            *info = WindowInfo { runtime_style: RuntimeStyle::CHROME, ..Default::default() }.set_as_child(w.window_handle(), &Rect { x: OFFSCREEN, y: 0, width: near.w, height: near.h });
            *client = Some(PClient::new(Role { kind: Kind::Tab, win, id }));
            0
        }
        fn on_before_dev_tools_popup(&self, _b: Option<&mut Browser>, _info: Option<&mut WindowInfo>, client: Option<&mut Option<Client>>, _settings: Option<&mut BrowserSettings>, _extra: Option<&mut Option<DictionaryValue>>, _use_default: Option<&mut i32>) {
            if let Some(c) = client { // with the tab's own they would take its place
                *c = Some(PClient::new(Role { kind: Kind::Stray, win: self.role.win(), id: 0 }));
            }
        }
        fn on_after_created(&self, b: Option<&mut Browser>) {
            let (Some(b), Role { kind, win, id }) = (b, self.role.now()) else { return };
            st(|s| { s.browsers += 1; s.creating.remove(&id) });
            if kind == Kind::Stray {
                return;
            }
            let observer = b.host().and_then(|h| h.add_dev_tools_message_observer(Some(&mut PObserver::new(self.role))));
            if kind == Kind::Ui {
                st(|s| {
                    s.ui_observers.extend(observer);
                    if let Some(w) = s.wins.get_mut(&win) { w.ui = Some(b.clone()) }
                });
                return cdp(b, "Runtime.addBinding", json!({ "name": "native" }), None);
            }
            st(|s| s.tabs.insert(id, Tab { crashed: None, win, born: win, browser: b.clone(), _observer: observer, script: None, placed: UNPLACED, turn: 0, reopen: false, room: None }));
            if st(|s| s.wins.get(&win).is_none_or(|w| w.closing)) {
                if let Some(h) = b.host() { h.close_browser(1) } // was still being created when its window began to close
                return;
            }
            if kind == Kind::Tab {
                cdp(b, "Page.enable", json!({}), None);
                cdp(b, "Page.addScriptToEvaluateOnNewDocument", json!({ "source": BASE_JS, "worldName": WORLD, "runImmediately": true }), None);
                if let Some(url) = st(|s| s.first_url.get(&id).cloned())
                    && let Some(f) = b.main_frame() {
                    let load = move || prepare_page(id, &url.clone(), move || f.load_url(Some(&url.as_str().into())));
                    if let Some(had) = st(|s| s.naps.get(&id).cloned()) {
                        // many sites keep their sign-in or the state of the page here, and it ended with the page
                        let js = format!("if (top === self && location.origin === {} && !sessionStorage.length) Object.assign(sessionStorage, {})", had["at"], had["kept"]);
                        cdp(b, "Page.addScriptToEvaluateOnNewDocument", json!({ "source": js, "worldName": WORLD }), Some(Box::new(move |v| {
                            st(|s| if let Some(n) = s.naps.get_mut(&id) { n["script"] = v["identifier"].clone() });
                            load();
                        })));
                    } else {
                        load();
                    }
                }
                if let Some(ev) = st(|s| s.popups.remove(&id)) {
                    prepare_page(id, ev["url"].as_str().unwrap_or(""), || {});
                    ui(win, ev);
                }
                ui(win, json!({ "t": "created", "id": id }));
            } else if kind == Kind::Popup && let Some(h) = b.host() {
                h.set_auto_resize_enabled(1, Some(&Size { width: 25, height: 25 }), Some(&Size { width: 800, height: 600 }));
            }
            apply_layout(win);
        }
        /// Only add-on pages get here. On Windows the default would ask the whole window to close, not just the page in it.
        fn do_close(&self, _b: Option<&mut Browser>) -> i32 {
            #[cfg(windows)]
            if let Some(h) = _b.and_then(|b| b.host()) {
                post_task(ThreadId::UI, Some(&mut Later::new(Job::Destroy(h.window_handle().0 as usize))));
                return 1;
            }
            0
        }
        fn on_before_close(&self, _b: Option<&mut Browser>) {
            let Role { kind, win, id } = self.role.now();
            let left = st(|s| {
                s.browsers -= 1;
                if kind != Kind::Ui { s.tabs.remove(&id); }
                if let (Kind::Cast, Some(w)) = (kind, s.wins.get_mut(&win)) { w.cast_queue = None }
                if kind == Kind::Bg {
                    s.bgs.retain(|_, b| b.0 != id);
                    s.judges.retain(|j| *j != id);
                    JUDGED.store(!s.judges.is_empty() || !s.starting.is_empty(), Relaxed);
                }
                if let (Kind::Ui, Some(w)) = (kind, s.wins.get_mut(&win)) { w.ui = None }
                s.browsers
            });
            tell_front();
            if kind == Kind::Tab {
                ui(win, json!({ "t": "closed", "id": id }));
            }
            if kind == Kind::Host {
                let next = st(|s| { s.host_ready = false; s.host_calls = (0, 0); s.wins.iter().find(|(_, w)| !w.closing).map(|(i, _)| *i).filter(|_| !s.host_queue.is_empty()) });
                next.into_iter().for_each(open_host);
            }
            if kind == Kind::Bg && st(|s| s.wins.get(&win).is_some_and(|w| !w.closing)) {
                list_ext(win); // opens it again if the add-on is still on
            }
            finish_close(win);
            let husks: Vec<_> = st(|s| { let born: HashSet<i32> = s.tabs.values().map(|t| t.born).collect(); s.husks.extract_if(|w, _| !born.contains(w)).map(|h| h.1).collect() });
            husks.iter().for_each(|w| w.close());
            if left == 0 && st(|s| s.wins.is_empty() && s.husks.is_empty()) {
                quit_message_loop();
            }
        }
    }
}

/// The window is no longer there for the user: the others take over what it did.
fn window_gone(win: i32) {
    st(|s| { s.wins.remove(&win); s.recent.retain(|w| *w != win) });
    if let Some(other) = st(|s| s.wins.keys().min().copied()) {
        ui(other, json!({ "t": "first" })); // from now on it keeps the session
        start_backgrounds(other); // this window may have hosted them
    }
}

/// Second half of closing a window: its tabs are gone, now the window itself may go.
fn finish_close(win: i32) {
    let w = st(|s| (!s.tabs.values().any(|t| t.win == win) && !s.creating.values().any(|w| *w == win)).then(|| s.wins.get(&win).filter(|w| w.closing).map(|w| w.window.clone())).flatten());
    if let Some(w) = w {
        w.close();
    }
}

wrap_dev_tools_message_observer! {
    struct PObserver { role: Role }
    impl DevToolsMessageObserver {
        fn on_dev_tools_message(&self, _b: Option<&mut Browser>, msg: Option<&[u8]>) -> i32 {
            let Some(mut v) = msg.and_then(|m| serde_json::from_slice::<Value>(m).ok()) else { return 1 };
            if let Some(id) = v["id"].as_i64() {
                if let Some(cb) = st(|s| s.replies.remove(&(id as i32))) {
                    cb(v["result"].take());
                }
            } else if v["method"] == "Page.screencastFrame" {
                ui(self.role.win(), json!({ "t": "frame", "id": self.role.id, "n": v["params"]["sessionId"], "data": v["params"]["data"] }));
            } else if v["method"] == "Runtime.bindingCalled"
                && let Some(m) = v["params"]["payload"].as_str().and_then(|p| serde_json::from_str::<Value>(p).ok()) {
                match (self.role.kind, v["params"]["name"].as_str()) {
                    (Kind::Ui, Some("native")) => command(self.role.win(), m),
                    (Kind::Cast, Some("pzCast")) => from_cast(self.role.win(), m),
                    (_, Some("pzSend")) => from_page(self.role, m, v["params"]["executionContextId"].as_i64().unwrap_or(0)),
                    (Kind::Bg, Some("prizmaAnswer")) if m["listen"] == true => {
                        if let Some(dir) = st(|s| {
                            if !s.judges.contains(&self.role.id) { s.judges.push(self.role.id) }
                            s.bgs.values().find(|b| b.0 == self.role.id).map(|b| b.1.clone())
                        }) {
                            let _ = fs::write(dir.join(ext::BLOCKS_FILE), "");
                        }
                        JUDGED.store(true, Relaxed);
                        started(self.role.id);
                    }
                    // the add-on was reloaded or switched off, which leaves its page without the extension API
                    (Kind::Bg, Some("prizmaAnswer")) if m["gone"] == true => if let Some(h) = tab(self.role.id).and_then(|b| b.host()) { h.close_browser(1) },
                    (Kind::Bg, Some("prizmaAnswer")) => {
                        st(|s| if !s.judges.contains(&self.role.id) { s.judges.push(self.role.id) }); // it was only slow, see `Job::Allow`
                        answer(&m)
                    }
                    _ => {}
                }
            }
            1
        }
    }
}

wrap_display_handler! {
    struct PDisplay { role: Role }
    impl DisplayHandler {
        fn on_address_change(&self, b: Option<&mut Browser>, f: Option<&mut Frame>, url: Option<&CefString>) {
            if let (Kind::Bg, Some(b)) = (self.role.kind, &b) {
                return cdp(b, "Runtime.addBinding", json!({ "name": "prizmaAnswer" }), None); // earlier it would be lost with the first process
            }
            if let (Kind::Cast, Some(b)) = (self.role.kind, &b) {
                return cdp(b, "Runtime.addBinding", json!({ "name": "pzCast" }), None);
            }
            if let (Kind::Ui, Some(b)) = (self.role.kind, &b) {
                return cdp(b, "Runtime.addBinding", json!({ "name": "native" }), None); // again after a crash, the new process does not know it
            }
            if self.role.kind == Kind::Tab && f.is_some_and(|f| f.is_main() == 1) {
                if st(|s| s.first_url.contains_key(&self.role.id)) {
                    if s(url) == "about:blank" {
                        return;
                    }
                    st(|s| s.first_url.remove(&self.role.id));
                    b.inspect(|b| cdp(b, "Page.resetNavigationHistory", json!({}), None)); // no Back to the blank page
                }
                ui(self.role.win(), json!({ "t": "tab", "id": self.role.id, "url": s(url) }));
            }
        }
        fn on_title_change(&self, _b: Option<&mut Browser>, title: Option<&CefString>) {
            if self.role.kind == Kind::Tab {
                ui(self.role.win(), json!({ "t": "tab", "id": self.role.id, "title": s(title) }));
            }
        }
        fn on_favicon_urlchange(&self, _b: Option<&mut Browser>, urls: Option<&mut CefStringList>) {
            if self.role.kind == Kind::Tab {
                let first = urls.and_then(first_of);
                ui(self.role.win(), json!({ "t": "tab", "id": self.role.id, "icon": first }));
            }
        }
        fn on_fullscreen_mode_change(&self, _b: Option<&mut Browser>, on: i32) {
            if self.role.kind == Kind::Tab {
                if let Some(w) = window(self.role.win()) { w.set_fullscreen(on) }
                ui(self.role.win(), json!({ "t": "fullscreen", "id": self.role.id, "on": on == 1 }));
            }
        }
        fn on_auto_resize(&self, _b: Option<&mut Browser>, size: Option<&Size>) -> i32 {
            if let (Kind::Popup, Some(z)) = (self.role.kind, size) {
                ui(self.role.win(), json!({ "t": "popsize", "w": z.width, "h": z.height }));
            }
            1
        }
        fn on_console_message(&self, _b: Option<&mut Browser>, _l: LogSeverity, msg: Option<&CefString>, src: Option<&CefString>, line: i32) -> i32 {
            if self.role.kind == Kind::Ui {
                eprintln!("[ui] {} ({}:{line})", s(msg), s(src));
            }
            0
        }
    }
}

wrap_load_handler! {
    struct PLoad { role: Role }
    impl LoadHandler {
        fn on_loading_state_change(&self, b: Option<&mut Browser>, loading: i32, back: i32, fwd: i32) {
            let Role { kind, win, id } = self.role.now();
            // Chromium shows a new browser on its own after creation: hide it again if it is not laid out
            st(|s| if let Some(t) = s.tabs.get_mut(&id).filter(|t| t.placed.is_none()) { t.placed = UNPLACED });
            apply_layout(win);
            if kind == Kind::Tab {
                let woke = b.as_ref().map(|b| (**b).clone());
                let muted = b.and_then(|b| b.host()).is_some_and(|h| h.is_audio_muted() == 1);
                ui(win, json!({ "t": "tab", "id": id, "loading": loading == 1, "back": back == 1, "fwd": fwd == 1, "muted": muted }));
                if let Some(b) = woke.filter(|_| loading == 0) { woken(id, &b) }
                if loading == 0 && st(|s| s.tabs.get_mut(&id).is_some_and(|t| std::mem::take(&mut t.reopen))) {
                    start_editor(id);
                }
            } else if kind == Kind::Cast && loading == 0 {
                for js in st(|s| s.wins.get_mut(&win).and_then(|w| w.cast_queue.take())).unwrap_or_default() {
                    cast(win, js, false);
                }
            } else if kind == Kind::Host && loading == 0 {
                for (js, reply) in st(|s| { s.host_ready = true; std::mem::take(&mut s.host_queue) }) {
                    on_host(win, js, reply);
                }
            }
        }
    }
}

wrap_keyboard_handler! {
    struct PKeys { role: Role }
    impl KeyboardHandler {
        fn on_pre_key_event(&self, _b: Option<&mut Browser>, e: Option<&KeyEvent>, _os: NativeEvent, _shortcut: Option<&mut i32>) -> i32 {
            let Some(e) = e else { return 0 };
            let down = e.type_ == KeyEventType::RAWKEYDOWN;
            if e.windows_key_code == CLICK_KEY && e.modifiers & 0b110 == 0b110 {
                return 0;
            }
            if let Some(k) = combo(e).filter(|k| down && st(|s| s.keys.contains(k))) {
                ui(self.role.win(), json!({ "t": "key", "k": k }));
                return 1;
            }
            let win = self.role.win();
            // X11 sends keys to the page under the pointer even when the UI is being typed into: pass them on
            let owner = st(|s| s.wins.get(&win).filter(|w| cfg!(target_os = "linux") && w.focus.is_none()).and_then(|w| w.ui.clone()));
            let Some(b) = owner.filter(|_| self.role.kind != Kind::Ui) else { return 0 };
            if let Some(h) = b.host() {
                h.send_key_event(Some(e));
            }
            // Ctrl and Alt combinations type nothing
            if down && e.character >= 32 && e.modifiers & 0b1100 == 0 {
                cdp(&b, "Input.insertText", json!({ "text": String::from_utf16_lossy(&[e.character]) }), None);
            }
            1
        }
    }
}

wrap_request_handler! {
    struct PRequest { role: Role }
    impl RequestHandler {
        fn on_before_browse(&self, _b: Option<&mut Browser>, f: Option<&mut Frame>, req: Option<&mut Request>, _gesture: i32, _redirect: i32) -> i32 {
            let main = f.as_ref().is_some_and(|f| f.is_main() == 1);
            let (url, from) = req.map(|r| (us(&r.url()), us(&r.referrer_url()))).unwrap_or_default();
            if self.role.kind == Kind::Ui {
                return !url.starts_with("prizma://ui/") as i32; // the interface never leaves its own page
            }
            if self.role.kind == Kind::Stray && !url.starts_with("devtools:") {
                if let Some((ext, ask)) = url.strip_prefix("chrome-extension://").and_then(|u| u.split_once("/prizma.html#")) {
                    from_ext(self.role.win(), ext, ext::decode(ask).and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default());
                } else if main && !url.starts_with("chrome://new") {
                    ui(self.role.win(), json!({ "t": "open", "url": url }));
                }
                post_task(ThreadId::UI, Some(&mut Later::new(Job::Close(_b.unwrap().clone()))));
                return 1;
            }
            if main && self.role.kind == Kind::Tab {
                let back = url.strip_prefix("https://").and_then(|u| u.split_once(".chromiumapp.org")).map(|u| u.0.to_string()).filter(|e| st(|s| s.auths.remove(e)));
                let back = back.map(|e| format!("chrome-extension://{e}/prizma.html#{}", us(&uriencode(Some(&url.as_str().into()), 0))));
                if let (Some(to), Some(f)) = (back.or_else(|| past_youtube(&url, &from)), f) {
                    post_task(ThreadId::UI, Some(&mut Later::new(Job::Load(f.clone(), to))));
                    return 1;
                }
                prepare_page(self.role.id, &url, || {});
            }
            0
        }
        fn resource_request_handler(&self, _b: Option<&mut Browser>, _f: Option<&mut Frame>, _r: Option<&mut Request>, _nav: i32, _dl: i32, from: Option<&CefString>, _d: Option<&mut i32>) -> Option<ResourceRequestHandler> {
            (self.role.kind == Kind::Tab && JUDGED.load(Relaxed)).then(|| PResource::new(self.role.id, s(from)))
        }
        fn on_open_urlfrom_tab(&self, _b: Option<&mut Browser>, f: Option<&mut Frame>, url: Option<&CefString>, d: WindowOpenDisposition, _gesture: i32) -> i32 {
            if d == WindowOpenDisposition::CURRENT_TAB {
                return 0;
            }
            let url = s(url);
            let url = past_youtube(&url, &f.map(|f| us(&f.url())).unwrap_or_default()).unwrap_or(url);
            ui(self.role.win(), json!({ "t": "open", "url": url, "bg": d == WindowOpenDisposition::NEW_BACKGROUND_TAB, "opener": self.role.id }));
            1
        }
        fn on_render_process_terminated(&self, b: Option<&mut Browser>, _st: TerminationStatus, _code: i32, _text: Option<&CefString>) {
            let Role { kind, win, id } = self.role.now();
            // once by itself; a page that crashes again within a minute would do so for ever
            let again = st(|s| match s.tabs.get_mut(&id) {
                Some(t) => t.crashed.replace(Instant::now()).is_none_or(|c| c.elapsed().as_secs() > 60),
                None => kind == Kind::Ui, // without it nothing can be done at all
            });
            if kind == Kind::Host { st(|s| { s.host_ready = false; s.host_calls = (0, 0) }) }
            if let Some(b) = b.filter(|_| again) { b.reload() }
            if kind == Kind::Tab {
                ui(win, json!({ "t": "toast", "text": if again { "The page crashed, it was loaded again." } else { "The page crashed, reload it." } }));
            }
        }
    }
}

wrap_focus_handler! {
    struct PFocus { role: Role }
    impl FocusHandler {
        fn on_got_focus(&self, _b: Option<&mut Browser>) {
            // on X11 hovering is enough to get here, see `native::on_click`
            if cfg!(windows) && matches!(self.role.kind, Kind::Tab | Kind::Popup) {
                let win = self.role.win();
                st(|s| if let Some(w) = s.wins.get_mut(&win) { w.focus = Some(self.role.id) });
                if self.role.kind == Kind::Tab {
                    ui(self.role.win(), json!({ "t": "focus", "id": self.role.id }));
                }
            }
        }
        fn on_set_focus(&self, _b: Option<&mut Browser>, source: FocusSource) -> i32 {
            // background tabs and the hidden host page must not grab focus while loading
            (self.role.kind != Kind::Ui && source == FocusSource::NAVIGATION) as i32
        }
    }
}

wrap_download_handler! {
    struct PDownload { role: Role }
    impl DownloadHandler {
        fn can_download(&self, _b: Option<&mut Browser>, _url: Option<&CefString>, _method: Option<&CefString>) -> i32 {
            1 // the C++ default; the Rust binding's default would refuse every download
        }
        fn on_before_download(&self, _b: Option<&mut Browser>, item: Option<&mut DownloadItem>, name: Option<&CefString>, cb: Option<&mut BeforeDownloadCallback>) -> i32 {
            let (Some(item), Some(cb)) = (item, cb) else { return 0 };
            // naming the target ourselves also keeps Chromium's own download bubble away
            let update = st(|s| s.update.as_ref().is_some_and(|u| u.0 == us(&item.original_url())));
            let p = if update {
                let dir = st(|s| s.root.join("frissites"));
                let _ = fs::create_dir_all(&dir);
                dir.join(if cfg!(windows) { "PrizmaSetup.exe" } else { "prizma.tar.xz" })
            } else if st(|s| s.xpi.contains_key(&us(&item.original_url()))) {
                std::env::temp_dir().join(format!("prizma-{}-{}.xpi", std::process::id(), item.id()))
            } else {
                let asked = st(|s| { let a = s.names.remove(&us(&item.original_url())); s.save_as |= a.as_ref().is_some_and(|a| a.1); a }).map(|a| a.0).filter(|n| !n.is_empty());
                free_name(&downloads(), Path::new(&asked.unwrap_or_else(|| s(name))).file_name().and_then(|n| n.to_str()).unwrap_or("download"))
            };
            cb.cont(Some(&p.to_string_lossy().as_ref().into()), st(|s| std::mem::take(&mut s.save_as)) as i32);
            1
        }
        fn on_download_updated(&self, _b: Option<&mut Browser>, item: Option<&mut DownloadItem>, cb: Option<&mut DownloadItemCallback>) {
            let (Some(d), Some(cb)) = (item, cb) else { return };
            let (id, done, dead) = (d.id(), d.is_complete() == 1, d.is_canceled() == 1 || d.is_interrupted() == 1);
            let path = us(&d.full_path());
            if path.contains("Webstore Downloads") { // an extension on its way to the installer, not the user's download
                if done { post_delayed_task(ThreadId::UI, Some(&mut Later::new(Job::Exts(self.role.win()))), 2500); }
                return;
            }
            let from = self.role.now().id;
            let first = st(|s| if done || dead { s.downloads.remove(&id); false } else { s.downloads.insert(id, (cb.clone(), from)).is_none() });
            if (done || dead) && st(|s| !s.downloads.values().any(|d| d.1 == from) && s.leaving.remove(&from)) && let Some(h) = tab(from).and_then(|b| b.host()) { h.close_browser(1); }
            if first { post_task(ThreadId::UI, Some(&mut Later::new(Job::Awake(self.role.win())))); }
            let win = self.role.win();
            if let Some((_, sha)) = st(|s| s.update.clone()).filter(|u| u.0 == us(&d.original_url())) {
                ui(win, json!({ "t": "update", "pct": d.percent_complete(), "error": if dead { Some("the download was interrupted") } else { None } }));
                if done || dead { st(|s| s.update = None) }
                if done {
                    std::thread::spawn(move || {
                        let r = unpack_update(Path::new(&path), &sha);
                        post_task(ThreadId::UI, Some(&mut Later::new(Job::Update(win, r))));
                    });
                }
                return;
            }
            if let Some(quiet) = st(|s| s.xpi.get(&us(&d.original_url())).copied()) {
                if dead {
                    eprintln!("prizma: {} was interrupted at {} of {} bytes ({:?})", us(&d.original_url()), d.received_bytes(), d.total_bytes(), d.interrupt_reason());
                }
                if done {
                    st(|s| s.xpi.remove(&us(&d.original_url())));
                    prepare_ext(self.role.win(), Path::new(&path), quiet);
                    let _ = fs::remove_file(&path);
                } else if !quiet {
                    ui(self.role.win(), if dead { json!({ "t": "toast", "text": "The add-on could not be downloaded." }) } else { json!({ "t": "extDl", "pct": d.percent_complete().max(0) }) });
                }
                return;
            }
            let name = Path::new(&path).file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| us(&d.suggested_file_name()));
            ui(self.role.win(), json!({ "t": "dl", "id": id, "name": name, "path": path, "pct": d.percent_complete(), "got": d.received_bytes(),
                "total": d.total_bytes(), "speed": d.current_speed(), "done": done, "dead": dead, "paused": d.is_paused() == 1 }));
        }
    }
}

const MENU_EDIT: i32 = 26501;
const MENU_SIDE: i32 = 26502;
const MENU_NEWTAB: i32 = 26503;

wrap_context_menu_handler! {
    struct PMenu { role: Role }
    impl ContextMenuHandler {
        fn on_before_context_menu(&self, _b: Option<&mut Browser>, _f: Option<&mut Frame>, params: Option<&mut ContextMenuParams>, menu: Option<&mut MenuModel>) {
            let (Some(p), Some(menu)) = (params, menu) else { return };
            if self.role.kind != Kind::Tab {
                if self.role.kind == Kind::Ui && p.is_editable() == 0 { menu.clear(); }
                return;
            }
            if us(&p.link_url()).is_empty() {
                menu.add_separator();
                menu.add_item(MENU_EDIT, Some(&tr("✨ Reshape page (Edit mode)").as_str().into()));
                return;
            }
            // Chromium's own versions would open a stock Chromium window
            while let Some(i) = (0..menu.count()).find(|i| (50100..=50102).contains(&menu.command_id_at(*i))) {
                menu.remove_at(i);
            }
            menu.insert_item_at(0, MENU_NEWTAB, Some(&tr("Open in new tab").as_str().into()));
            menu.insert_item_at(1, MENU_SIDE, Some(&tr("Open on the side").as_str().into()));
        }
        fn on_context_menu_command(&self, _b: Option<&mut Browser>, _f: Option<&mut Frame>, params: Option<&mut ContextMenuParams>, cmd: i32, _flags: EventFlags) -> i32 {
            let url = params.map(|p| { let u = us(&p.link_url()); past_youtube(&u, &us(&p.page_url())).unwrap_or(u) }).unwrap_or_default();
            let (win, id) = (self.role.win(), self.role.id);
            match cmd {
                MENU_EDIT => start_editor(id),
                50103 | 50120 => { // Chromium's "Save link/image as…"
                    st(|s| s.save_as = true);
                    return 0;
                }
                MENU_SIDE => ui(win, json!({ "t": "open", "url": url, "side": true })),
                MENU_NEWTAB => ui(win, json!({ "t": "open", "url": url, "bg": true, "opener": id })),
                _ => return 0,
            }
            1
        }
    }
}

wrap_command_handler! {
    struct PCommand { role: Role }
    impl CommandHandler {
        fn on_chrome_command(&self, _b: Option<&mut Browser>, cmd: i32, _d: WindowOpenDisposition) -> i32 {
            // IDC_NEW_WINDOW, IDC_NEW_INCOGNITO_WINDOW, IDC_NEW_TAB would open stock Chromium windows
            let a = match cmd { 34000 => "window", 34001 => "incognito", 34014 => "tab", _ => return 0 };
            ui(self.role.win(), json!({ "t": "do", "a": a }));
            1
        }
    }
}

wrap_drag_handler! {
    struct PDrag { role: Role }
    impl DragHandler {
        fn on_draggable_regions_changed(&self, _b: Option<&mut Browser>, _f: Option<&mut Frame>, regions: Option<&[DraggableRegion]>) {
            if let Some(w) = window(self.role.win()) {
                w.set_draggable_regions(regions);
            }
        }
    }
}

wrap_dialog_handler! {
    struct PDialog { role: Role }
    impl DialogHandler {
        /// Answers the "Load unpacked" folder picker with the add-on just approved in the interface.
        fn on_file_dialog(&self, _b: Option<&mut Browser>, _m: FileDialogMode, _t: Option<&CefString>, _p: Option<&CefString>, _f: Option<&mut CefStringList>,
            _e: Option<&mut CefStringList>, _d: Option<&mut CefStringList>, cb: Option<&mut FileDialogCallback>) -> i32 {
            let (Some(dir), Some(cb)) = (st(|s| s.load_dirs.pop_front()), cb) else { return 0 };
            let mut l = CefStringList::new();
            l.append(&dir);
            cb.cont(Some(&mut l));
            1
        }
    }
}

wrap_run_file_dialog_callback! {
    struct PickedFile { win: i32, addon: bool }
    impl RunFileDialogCallback {
        fn on_file_dialog_dismissed(&self, files: Option<&mut CefStringList>) {
            let Some(files) = files else { return };
            if self.addon {
                if let Some(f) = first_of(files) { prepare_ext(self.win, Path::new(&f), false) }
                return;
            }
            for f in std::mem::take(files) {
                ui(self.win, json!({ "t": "open", "url": file_url(Path::new(&f)) }));
            }
        }
    }
}

wrap_browser_view_delegate! {
    struct UiView { x: i32 }
    impl ViewDelegate {}
    impl BrowserViewDelegate {
        fn browser_runtime_style(&self) -> RuntimeStyle { RuntimeStyle::ALLOY }
    }
}

wrap_window_delegate! {
    struct PWindow { win: i32 }
    impl ViewDelegate {
        fn minimum_size(&self, _v: Option<&mut View>) -> Size { Size { width: 480, height: 360 } }
    }
    impl PanelDelegate {}
    impl WindowDelegate {
        fn window_runtime_style(&self) -> RuntimeStyle { RuntimeStyle::ALLOY }
        fn is_frameless(&self, _w: Option<&mut Window>) -> i32 { 1 }
        // true by default in C++, but the Rust binding's default would pin the window to its first size
        fn can_resize(&self, _w: Option<&mut Window>) -> i32 { 1 }
        fn can_maximize(&self, _w: Option<&mut Window>) -> i32 { 1 }
        fn can_minimize(&self, _w: Option<&mut Window>) -> i32 { 1 }
        fn initial_bounds(&self, _w: Option<&mut Window>) -> Rect {
            if let Some(r) = st(|s| s.adopt.get(&self.win).map(|a| a.1.clone())) {
                return r;
            }
            let v = read_json(&profile_dir().join("window.json"));
            let n = |k: &str, d: i64| v[k].as_i64().unwrap_or(d) as i32;
            Rect { x: n("x", 80), y: n("y", 60), width: n("w", 1360).max(480), height: n("h", 860).max(360) }
        }
        fn initial_show_state(&self, _w: Option<&mut Window>) -> ShowState {
            if !st(|s| s.adopt.contains_key(&self.win)) && read_json(&profile_dir().join("window.json"))["max"] == true { ShowState::MAXIMIZED } else { ShowState::NORMAL }
        }
        fn linux_window_properties(&self, _w: Option<&mut Window>, p: Option<&mut LinuxWindowProperties>) -> i32 {
            let Some(p) = p else { return 0 };
            for f in [&mut p.wayland_app_id, &mut p.wm_class_class, &mut p.wm_class_name] { *f = "prizma".into(); }
            1
        }
        fn on_window_created(&self, w: Option<&mut Window>) {
            let Some(w) = w else { return };
            st(|s| s.wins.insert(self.win, Win { window: w.clone(), ui: None, ready: false, closing: false, layout: Value::Null, cast_queue: None, focus: None }));
            let role = Role { kind: Kind::Ui, win: self.win, id: 0 };
            let settings = BrowserSettings { background_color: 0xff0b0d1a, ..Default::default() };
            let v = browser_view_create(Some(&mut PClient::new(role)), Some(&"prizma://ui/".into()), Some(&settings), None, None, Some(&mut UiView::new(0)));
            if let Some(v) = v {
                w.add_child_view(Some(&mut View::from(&v)));
            }
            w.set_title(Some(&"Prizma".into()));
            if let Some(mut icon) = image_create() {
                icon.add_png(1.0, Some(include_bytes!("../ui/icon.png")));
                w.set_window_icon(Some(&mut icon));
                w.set_window_app_icon(Some(&mut icon));
            }
            #[cfg(target_os = "linux")]
            {
                native::name(w.window_handle());
                native::watch(w.window_handle());
            }
            w.show();
        }
        fn on_window_activation_changed(&self, _w: Option<&mut Window>, active: i32) {
            if active == 1 {
                st(|s| { s.recent.retain(|w| *w != self.win); s.recent.push(self.win) });
                tell_front();
                refocus(self.win); // the window manager only knows about the outer window
            }
        }
        fn on_window_bounds_changed(&self, w: Option<&mut Window>, _b: Option<&Rect>) {
            if let Some(w) = w {
                ui(self.win, bounds(w));
            }
            #[cfg(windows)]
            handles(self.win).into_iter().skip(1).for_each(native::moved);
        }
        fn can_close(&self, w: Option<&mut Window>) -> i32 {
            let Some(w) = w else { return 1 };
            let first = st(|s| s.wins.get_mut(&self.win).is_some_and(|w| !std::mem::replace(&mut w.closing, true)));
            st(|s| if s.tabs.get(&HOST).is_some_and(|t| t.win == self.win) { s.host_ready = false }); // it goes too: what others want of it now has to wait for the next
            if first && !st(|s| s.incognito) {
                let (r, max) = (w.bounds_in_screen(), w.is_maximized() == 1);
                let mut v = read_json(&profile_dir().join("window.json"));
                if max { v["max"] = json!(true) } else { v = json!({ "x": r.x, "y": r.y, "w": r.width, "h": r.height, "max": max }) }
                write_json(&profile_dir().join("window.json"), &v);
            }
            let tabs: Vec<_> = st(|s| s.tabs.values().filter(|t| t.win == self.win).map(|t| t.browser.clone()).collect());
            if !tabs.is_empty() {
                tabs.iter().filter_map(|b| b.host()).for_each(|h| h.close_browser(1)); // a second click on X tries again
                return 0;
            }
            if st(|s| s.creating.values().any(|w| *w == self.win)) {
                return 0; // it closes as soon as it is there, and the window after it
            }
            if st(|s| s.tabs.values().any(|t| t.born == self.win)) {
                if st(|s| s.husks.insert(self.win, w.clone())).is_none() {
                    w.hide();
                    w.remove_all_child_views(); // the interface ends with its view
                    window_gone(self.win);
                }
                return 0;
            }
            st(|s| s.wins.get(&self.win).and_then(|w| w.ui.clone())).and_then(|b| b.host()).map_or(1, |h| h.try_close_browser())
        }
        fn on_window_destroyed(&self, _w: Option<&mut Window>) {
            window_gone(self.win);
            let left = st(|s| (s.wins.len() + s.husks.len(), s.browsers));
            if left == (0, 0) {
                quit_message_loop();
            }
        }
    }
}

// ---------------------------------------------------------------- entry points

#[cfg(target_os = "linux")]
type NativeEvent<'a> = Option<&'a mut sys::XEvent>;
#[cfg(windows)]
type NativeEvent<'a> = Option<&'a mut sys::MSG>;

/// Runs the browser, or one of its child processes. `sandbox` comes from the Windows bootstrap.
pub fn run(sandbox: *mut c_void) -> i32 {
    let _ = api_hash(sys::CEF_API_VERSION_LAST, 0);
    #[cfg(target_os = "linux")]
    if std::env::args().any(|a| a.starts_with("--type=")) {
        native::no_core_dump();
    }
    let args = Args::new();
    let mut app = PApp::new();
    let code = execute_process(Some(args.as_main_args()), Some(&mut app), sandbox.cast());
    if code >= 0 {
        return code;
    }

    let root = base_dir();
    lang::start(&root);
    let arg = |k: &str| std::env::args().find_map(|a| a.strip_prefix(k).map(String::from));
    let incognito = std::env::args().any(|a| a == "--prizma-incognito");
    // on Linux Chromium takes its language from here, not from `Settings::locale`; no other thread runs yet
    unsafe { std::env::set_var("LANGUAGE", lang::now().engine.replace('-', "_")) };
    let last = fs::read_to_string(root.join("last")).unwrap_or_default();
    let mut profile = slug(&arg("--prizma-profile=").unwrap_or(last));
    if profile.is_empty() || !root.join(&profile).join("profile.json").exists() {
        profile = "alap".into();
    }
    let _ = fs::remove_file(root.join("frissites/PrizmaSetup.exe")); // of the last update; it could not delete itself
    let dir = root.join(&profile);
    if let Err(e) = fs::create_dir_all(&dir) {
        eprintln!("prizma: {} could not be created: {e}", dir.display());
        return 1;
    }
    if !dir.join("profile.json").exists() {
        write_json(&dir.join("profile.json"), &json!({ "name": tr("Default"), "color": "#7c9cff", "emoji": "💎" }));
    }
    if !incognito {
        let _ = fs::write(root.join("last"), &profile);
    }
    let settings = read_json(&dir.join("settings.json"));
    st(|s| {
        (s.root, s.profile, s.incognito) = (root, profile, incognito);
        s.edits = read_json(&dir.join("edits.json")).as_object().cloned().unwrap_or_default();
        s.look = if settings["theme"] == "goryon" { json!({ "kind": "goryon", "dark": false }) } else { Value::Null };
        s.hwvideo = settings["hwvideo"] == true;
    });

    // incognito: no cache path means Chromium keeps everything in memory
    let engine = if incognito { std::env::temp_dir().join(format!("prizma-privat-{}", std::process::id())) } else { dir.join("engine") };
    let path = |p: PathBuf| CefString::from(p.to_string_lossy().as_ref());
    let settings = Settings {
        root_cache_path: path(engine.clone()),
        cache_path: if incognito { "".into() } else { path(engine.join("Default")) },
        locale: lang::now().engine.into(),
        accept_language_list: lang::now().sites.into(),
        background_color: 0xffffffff,
        log_severity: LogSeverity::ERROR,
        log_file: path(engine.join("prizma.log")),
        ..Default::default()
    };
    if initialize(Some(args.as_main_args()), Some(&settings), Some(&mut app), sandbox.cast()) != 1 {
        return get_exit_code(); // also the normal path when this profile already runs and took over
    }
    native::init(); // after CEF, which installs a handler of its own
    #[cfg(target_os = "linux")]
    native::on_click(|| { post_task(ThreadId::UI, Some(&mut Clicked::new(()))); });
    run_message_loop();
    let last = STATE.with(|s| s.take()); // drop every browser reference before shutdown
    let (installer, restart) = (last.installer.clone(), last.restart);
    drop(last);
    let after = std::sync::Mutex::new(Some(move || {
        if let Some(i) = installer {
            install_update(i, restart);
        }
        if incognito {
            let _ = fs::remove_dir_all(engine);
        }
    }));
    let after = std::sync::Arc::new(after);
    let finish = move || if let Some(f) = after.lock().unwrap().take() { f() };
    let late = finish.clone();
    // Chromium may never come back from here if a tab was only just being created. Left running, it would hold up the update and the next start
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(8));
        late();
        native::exit();
    });
    shutdown();
    finish();
    0
}

/// Called by CEF's bootstrap.exe (shipped as prizma.exe), which sets up the sandbox first.
#[cfg(windows)]
#[unsafe(no_mangle)]
pub extern "C" fn RunWinMain(_inst: *mut c_void, _cmd: *const u16, _show: i32, sandbox: *mut c_void, _version: *mut c_void) -> i32 {
    run(sandbox)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn links_on_youtube_skip_the_page_in_between() {
        let r = "https://www.youtube.com/redirect?event=video_description&redir_token=x&q=https%3A%2F%2Fpélda.hu%2Fa%3Fb%3D1%26c&v=1";
        let from = "https://www.youtube.com/watch?v=1";
        assert_eq!(past_youtube(r, from).as_deref(), Some("https://példa.hu/a?b=1&c"));
        assert_eq!(past_youtube(r, "https://rossz.hu/"), None); // from elsewhere YouTube's question stays
        assert_eq!(past_youtube("https://www.youtube.com/redirect?q=javascript%3Aalert(1)", from), None);
        assert_eq!(past_youtube("https://www.youtube.com/redirect?q=https%3A%2F%2Fa.hu%2F%é", from).as_deref(), Some("https://a.hu/%é"));
        assert_eq!(past_youtube("https://www.youtube.com/watch?q=https://a.hu", from), None);
    }
    #[test]
    fn files_open_as_files() {
        let d = std::env::temp_dir();
        let f = d.join(format!("prizma tészt#{}.html", std::process::id()));
        fs::write(&f, "").unwrap();
        let name = f.file_name().unwrap().to_str().unwrap();
        assert!(to_open(name, &d).starts_with("file:///") && to_open(name, &d).ends_with(&format!("/prizma%20t%C3%A9szt%23{}.html", std::process::id())));
        assert_eq!(to_open(f.to_str().unwrap(), Path::new("/")), to_open(name, &d));
        fs::remove_file(f).unwrap();
        for same in ["https://a.hu/b?c=d", "file:///a%20b.pdf", "a.hu", "valami keresés"] {
            assert_eq!(to_open(same, &d), same);
        }
        #[cfg(windows)]
        assert_eq!((to_open(r"C:\a b\c.pdf", &d), to_open(r"\\gep\k\c.pdf", &d)), ("file:///C:/a%20b/c.pdf".into(), "file://gep/k/c.pdf".into()));
    }
    #[test]
    fn download_names() {
        let d = std::env::temp_dir().join(format!("prizma-teszt-{}", std::process::id()));
        fs::create_dir_all(&d).unwrap();
        assert_eq!(free_name(&d, "a.txt"), d.join("a.txt"));
        fs::write(d.join("a.txt"), "").unwrap();
        assert_eq!(free_name(&d, "a.txt"), d.join("a (1).txt"));
        assert_eq!(free_name(&d, "../../b"), d.join("b"));
        assert_eq!(free_name(&d, ".."), d.join("letoltes"));
        fs::remove_dir_all(d).unwrap();
    }
    #[test]
    fn updates_come_from_releases() {
        assert!(is_release("https://github.com/greggiee/prizma/releases/download/v1.3.1/PrizmaSetup.exe"));
        assert!(is_release("https://github.com/renamed/prizma/releases/download/v9.0.0/prizma-linux-x64.tar.xz"));
        for bad in ["https://github.com/a/prizma/releases/download/../../../b/x/raw/y", "https://github.com/a/b/prizma/releases/download/x", "https://github.com.evil.hu/a/prizma/releases/download/x", "http://github.com/a/prizma/releases/download/x"] {
            assert!(!is_release(bad), "{bad}");
        }
    }
    #[test]
    fn hosts_and_slugs() {
        assert_eq!(host_of("https://a@www.youtube.com/watch?v=1"), "www.youtube.com");
        assert_eq!(host_of("https://evil.hu/?x=https://youtube.com"), "evil.hu");
        assert_eq!(host_of("about:blank"), "");
        assert!(is_youtube("www.youtube.com") && !is_youtube("notyoutube.com"));
        let look = |h| look_of(h).map(|l| l.0);
        assert_eq!((look("m.youtube.com"), look("www.twitch.tv"), look("kick.com")), (Some("youtube"), Some("twitch"), Some("kick")));
        assert_eq!((look("old.reddit.com"), look("sidekick.com"), look("")), (None, None, None));
        assert_eq!(slug("../Őrült Üveg/.."), "orult-uveg");
    }
}
