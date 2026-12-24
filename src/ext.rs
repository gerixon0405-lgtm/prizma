//! Turns a Firefox .xpi or a Chrome .crx/.zip into an unpacked extension that works in Prizma.
use crate::lang::{self, tr1};
use base64::{Engine, prelude::BASE64_STANDARD as STANDARD};
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use std::{fs, io::Cursor, path::{Path, PathBuf}};

const SHIM: &str = include_str!("../ui/ext-shim.js");
const FF_SHIM: &str = include_str!("../ui/ff-shim.js");
/// Written next to the manifest: where the add-on is from, and the page Prizma keeps open as its background, as Firefox does.
const BG_FILE: &str = "prizma.json";
/// Add-ons converted by an older version are fetched again. Raise it with every change of the conversion or of the shims.
const VERSION: u32 = 1;
/// Folders converted by version 0.1 (the first one), whose background could not work: they need a fresh install.
pub fn outdated(root: &Path) -> Vec<String> {
    let dirs = std::fs::read_dir(root).into_iter().flatten().flatten().map(|e| e.path());
    dirs.filter(|d| d.join("prizma_bg.js").exists() && !d.join(BG_FILE).exists()).filter_map(|d| Some(d.file_name()?.to_str()?.to_string())).collect()
}

pub const BLOCKS_FILE: &str = "prizma-blocks";

pub struct Background {
    pub id: String,
    pub url: String,
    pub dir: PathBuf,
    /// It held requests back the last time it ran, so at startup they have to wait for it.
    pub blocks: bool,
}

pub fn background(dir: &Path) -> Option<Background> {
    let v = about(dir);
    let id = unpacked_id(dir);
    Some(Background { url: format!("chrome-extension://{id}/{}#prizma-bg", v["page"].as_str()?), id, dir: dir.into(), blocks: dir.join(BLOCKS_FILE).exists() })
}

fn about(dir: &Path) -> Value {
    fs::read(dir.join(BG_FILE)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

/// What the interface needs to ask for a newer version of an add-on: its store, its id there and its version. One converted before
/// 1.5 knows neither (all were from Firefox): then the name of its folder tells which it is.
pub fn origin(dir: &Path) -> Value {
    let v = about(dir);
    let old = v["v"].is_null() && dir.join("prizma_shim.js").exists();
    json!({ "from": if old { json!("firefox") } else { v["from"].clone() }, "ref": v["id"], "version": v["version"], "stale": v["v"] != VERSION, "folder": dir.file_name().and_then(|n| n.to_str()) })
}

/// Chromium derives the id of an extension from its key, or from its folder if it has none.
pub fn unpacked_id(dir: &Path) -> String {
    let m: Value = fs::read(dir.join("manifest.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    if let Some(key) = m["key"].as_str().and_then(decode) {
        return id_of(&key);
    }
    #[cfg(windows)]
    let bytes: Vec<u8> = { use std::os::windows::ffi::OsStrExt; dir.as_os_str().encode_wide().flat_map(u16::to_le_bytes).collect() };
    #[cfg(not(windows))]
    let bytes = dir.as_os_str().as_encoded_bytes().to_vec();
    id_of(&bytes)
}

pub fn decode(base64: &str) -> Option<Vec<u8>> {
    STANDARD.decode(base64.split_whitespace().collect::<String>()).ok()
}

fn id_of(key: &[u8]) -> String {
    Sha256::digest(key).iter().take(16).flat_map(|b| [b >> 4, b & 15]).map(|n| (b'a' + n) as char).collect()
}

/// The fields of a protobuf message that hold bytes, by their number; None if it is damaged.
fn fields(mut b: &[u8]) -> Option<Vec<(u64, &[u8])>> {
    fn int(b: &mut &[u8]) -> Option<u64> {
        let mut n = 0;
        for i in 0..10 {
            let (first, rest) = b.split_first()?;
            *b = rest;
            n |= u64::from(first & 127).checked_shl(7 * i)?;
            if first & 128 == 0 { return Some(n) }
        }
        None
    }
    let mut out = vec![];
    while !b.is_empty() {
        let tag = int(&mut b)?;
        let len = int(&mut b)? as usize;
        if tag & 7 != 2 { continue } // a number: that was it
        out.push((tag >> 3, b.get(..len)?));
        b = &b[len..];
    }
    Some(out)
}

/// The developer's key from the head of a .crx file: the one its own id was made of, not the store's.
fn crx_key(head: &[u8]) -> Option<Vec<u8>> {
    let all = fields(head)?;
    let signed = fields(all.iter().find(|f| f.0 == 10000)?.1)?;
    let id = signed.iter().find(|f| f.0 == 1)?.1;
    let keys = all.iter().filter(|f| f.0 == 2 || f.0 == 3).filter_map(|f| Some(fields(f.1)?.iter().find(|f| f.0 == 1)?.1.to_vec()));
    keys.into_iter().find(|k| id.len() == 16 && Sha256::digest(k).starts_with(id))
}

pub fn prepare(archive: &Path, root: &Path) -> Result<Value, String> {
    let err = |e: &dyn std::fmt::Display| tr1("It could not be unpacked: {0}", e);
    let mut bytes = fs::read(archive).map_err(|e| err(&e))?;
    let mut key = None;
    if bytes.starts_with(b"Cr24") && bytes.len() > 12 {
        let skip = 12 + u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize;
        key = crx_key(bytes.get(12..skip).ok_or("Damaged .crx file")?);
        bytes = bytes[skip..].to_vec();
    }
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|e| err(&e))?;
    let tmp = root.join("tmp");
    let _ = fs::remove_dir_all(&tmp);
    zip.extract(&tmp).map_err(|e| err(&e))?; // extract() refuses paths outside tmp
    finish(&tmp, root, key)
}

/// The same for an extension that Chromium has unpacked itself, straight from its store.
pub fn take_over(from: &Path, root: &Path) -> Result<Value, String> {
    fn copy(from: &Path, to: &Path) -> std::io::Result<()> {
        fs::create_dir_all(to)?;
        for e in fs::read_dir(from)?.flatten().filter(|e| e.file_name() != "_metadata") {
            let to = to.join(e.file_name());
            if e.file_type()?.is_dir() { copy(&e.path(), &to)? } else { fs::copy(e.path(), to).map(|_| ())? }
        }
        Ok(())
    }
    let tmp = root.join("tmp");
    let _ = fs::remove_dir_all(&tmp);
    copy(from, &tmp).map_err(|e| e.to_string())?;
    finish(&tmp, root, None)
}

fn finish(tmp: &Path, root: &Path, key: Option<Vec<u8>>) -> Result<Value, String> {
    let err = |e: &dyn std::fmt::Display| tr1("It could not be unpacked: {0}", e);
    let text = fs::read_to_string(tmp.join("manifest.json")).map_err(|_| "There is no manifest.json in it")?;
    let mut m = parse_manifest(&text)?;
    if let Some(k) = key {
        m["key"] = json!(STANDARD.encode(k));
    }
    let version = m["version"].clone();
    // some have a Firefox id in the Chrome copy too: the key tells which store this one is from
    let (from, id) = match (m["key"].is_string(), gecko_id(&m)) {
        (true, _) => (Some("chrome"), None),
        (_, Some(id)) => (Some("firefox"), Some(id)),
        _ => (None, m["name"].as_str().map(String::from)),
    };
    let mut notes = vec![];
    let mut shim = SHIM.to_string();
    if from == Some("firefox") || m["manifest_version"] == 2 {
        let was: Map<String, Value> = ["manifest_version", "browser_action", "page_action", "sidebar_action", "permissions", "background", "content_security_policy", "web_accessible_resources"].iter().filter_map(|k| Some((k.to_string(), m.get(*k)?.clone()))).collect();
        notes = convert(&mut m, tmp);
        shim += &FF_SHIM.replacen("/*WAS*/ {}", &Value::Object(was).to_string(), 1);
    }
    plain_texts(tmp);
    adapt(&mut m, tmp);
    let write = |name: &str, text: String| fs::write(tmp.join(name), text).map_err(|e| err(&e));
    write("prizma_shim.js", shim)?;
    write("prizma.html", "<!doctype html><html><head></head></html>".into())?;
    shim_html(tmp);
    write("manifest.json", m.to_string())?;

    let id = id.unwrap_or_else(|| unpacked_id(tmp));
    let dir = root.join(id.chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '_' }).collect::<String>());
    let perms: Vec<&Value> = ["permissions", "host_permissions"].iter().filter_map(|k| m[*k].as_array()).flatten().collect();
    let more = perms.iter().any(|p| !about(&dir)["perms"].as_array().is_some_and(|h| h.contains(p)));
    let mut about = about(tmp);
    if !about.is_object() { about = json!({}) } // it has no background page
    about.as_object_mut().into_iter().for_each(|a| a.extend([("from", json!(from)), ("id", json!(id)), ("version", version.clone()), ("perms", json!(perms)), ("v", json!(VERSION))].map(|(k, v)| (k.to_string(), v))));
    write(BG_FILE, about.to_string())?;
    let _ = fs::remove_dir_all(&dir);
    fs::rename(tmp, &dir).map_err(|e| err(&e))?;
    Ok(json!({ "dir": dir, "name": localized(&dir, &m), "version": version, "perms": perms, "notes": notes, "more": more }))
}

/// What every add-on needs in Prizma, wherever it is from: the shim first in its worker and a key of its own, see `ext_click` in lib.rs.
fn adapt(m: &mut Value, dir: &Path) {
    let Some(o) = m.as_object_mut() else { return };
    if let Some(Value::Object(c)) = Some(o.entry("commands").or_insert(json!({}))) {
        c.insert("prizma-click".into(), json!({ "description": "Prizma" }));
        if let Some(v) = c.remove("_execute_action") { // Chromium would press a button that is not there
            c.shift_insert(0, "prizma-action".into(), json!({ "description": "Open", "suggested_key": v["suggested_key"] }));
        }
        // it refuses the whole add-on for a key it does not like, or for more than four
        let mut left = 4;
        for v in c.values_mut().filter_map(Value::as_object_mut) {
            let mut key = v.remove("suggested_key").filter(|_| left > 0).unwrap_or_default();
            if key.is_string() { key = json!({ "default": key }) }
            let Some(k) = key.as_object_mut() else { continue };
            k.retain(|_, k| k.as_str().is_some_and(good_key));
            if !k.is_empty() {
                left -= 1;
                v.insert("suggested_key".into(), key);
            }
        }
    }
    // the shim asks the browser something, which a strict policy would not let it
    if let Some(p) = o.get_mut("content_security_policy").and_then(|p| p.get_mut("extension_pages")) && let Some(old) = p.as_str() {
        let part = |name: &str| old.split(';').map(str::trim).find_map(|d| d.strip_prefix(name).filter(|r| r.starts_with(' ')));
        if part("connect-src").is_some() {
            *p = json!(old.replacen("connect-src", "connect-src prizma-ext:", 1));
        } else if let Some(all) = part("default-src") {
            *p = json!(format!("{}; connect-src prizma-ext:{all}", old.trim_end_matches([';', ' '])));
        }
    }
    let bg = &mut o.entry("background").or_insert(json!({}))["service_worker"];
    if let Some(sw) = bg.as_str().map(|s| s.trim_start_matches(['.', '/']).to_string()) {
        // next to the real one, which looks for its other files from there
        let (path, name) = sw.rsplit_once('/').map_or((String::new(), sw.as_str()), |(p, n)| (format!("{p}/"), n));
        *bg = json!(format!("{path}prizma_sw.js"));
        let name = json!(format!("./{name}"));
        let module = o["background"]["type"] == "module";
        let _ = fs::write(dir.join(format!("{path}prizma_sw.js")), if module { format!("import '/prizma_shim.js';\nimport {name};\n") } else { format!("importScripts('/prizma_shim.js', {name});\n") });
    } else {
        o.remove("background");
    }
}

/// Whether Chromium takes this for a shortcut. Firefox knows more of them: F keys, and Ctrl+Alt.
fn good_key(k: &str) -> bool {
    let mut parts: Vec<&str> = k.split('+').map(str::trim).collect();
    let key = parts.pop().unwrap_or("");
    if key.starts_with("Media") {
        return parts.is_empty();
    }
    let one = key.len() == 1 && key.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit());
    (one || ["Comma", "Period", "Home", "End", "PageUp", "PageDown", "Space", "Insert", "Delete", "Up", "Down", "Left", "Right"].contains(&key))
        && matches!(parts[..], ["Ctrl" | "Alt" | "Command" | "MacCtrl"] | ["Ctrl" | "Alt" | "Command" | "MacCtrl", "Shift"] | ["Shift", "Ctrl" | "Alt" | "Command" | "MacCtrl"])
}

/// Chromium refuses names of texts with a sign like "-" in them (the shim's getMessage looks for them the same way), and texts with a `$variable$` nobody has explained.
fn plain_texts(dir: &Path) {
    let plain = |k: &str| k.chars().map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '@' { c } else { '_' }).collect::<String>();
    for l in fs::read_dir(dir.join("_locales")).into_iter().flatten().flatten().map(|l| l.path().join("messages.json")) {
        let Some(Value::Object(m)) = fs::read_to_string(&l).ok().and_then(|t| parse_manifest(&t).ok()) else { continue };
        let new: Map<String, Value> = m.iter().map(|(k, v)| {
            let (mut v, known) = (v.clone(), v["placeholders"].as_object().into_iter().flat_map(Map::keys).map(|k| k.to_lowercase()).collect::<Vec<_>>());
            if let Some(t) = v["message"].as_str().map(|t| known_only(t, &known)) {
                v["message"] = json!(t);
            }
            (plain(k), v)
        }).collect();
        if new != m {
            let _ = fs::write(&l, Value::Object(new).to_string());
        }
    }
}

/// Takes the signs off every `$variable$` that is not `known`.
fn known_only(text: &str, known: &[String]) -> String {
    let parts: Vec<&str> = text.split('$').collect();
    let (mut out, mut i) = (parts[0].to_string(), 1);
    while i < parts.len() {
        let name = parts[i];
        if i + 1 < parts.len() && !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '@') {
            let sign = if known.contains(&name.to_lowercase()) { "$" } else { "" };
            out += &format!("{sign}{name}{sign}{}", parts[i + 1]);
            i += 2;
        } else {
            out += &format!("${name}");
            i += 1;
        }
    }
    if out == text { out } else { known_only(&out, known) } // "$$name$$" becomes "$name$" first
}

/// Firefox allows a BOM and `//` comment lines in the manifest.
fn parse_manifest(text: &str) -> Result<Value, String> {
    let t = text.trim_start_matches('\u{feff}');
    serde_json::from_str(t)
        .or_else(|_| serde_json::from_str(&t.lines().filter(|l| !l.trim_start().starts_with("//")).collect::<Vec<_>>().join("\n")))
        .map_err(|e| tr1("Faulty manifest.json: {0}", &e))
}

fn gecko_id(m: &Value) -> Option<String> {
    ["browser_specific_settings", "applications"].iter().find_map(|k| m[*k]["gecko"]["id"].as_str()).map(Into::into)
}

/// Resolves a `__MSG_x__` name from the default locale.
pub fn localized(dir: &Path, m: &Value) -> String {
    let name = m["name"].as_str().unwrap_or("?");
    let Some(key) = name.strip_prefix("__MSG_").and_then(|s| s.strip_suffix("__")) else { return name.into() };
    let loc = |l: &str| -> Option<String> {
        let v: Value = parse_manifest(&fs::read_to_string(dir.join("_locales").join(l).join("messages.json")).ok()?).ok()?;
        let hit = v.as_object()?.iter().find(|(k, _)| k.eq_ignore_ascii_case(key))?.1["message"].as_str()?.to_string();
        Some(hit)
    };
    loc(lang::now().code).or_else(|| loc(m["default_locale"].as_str().unwrap_or("en"))).unwrap_or_else(|| name.into())
}

fn is_host(p: &Value) -> bool {
    p.as_str().is_some_and(|s| s.contains("://") || s == "<all_urls>")
}

fn convert(m: &mut Value, dir: &Path) -> Vec<&'static str> {
    let mut notes = vec![];
    let v2 = m["manifest_version"] == 2;
    let o = m.as_object_mut().expect("manifest object");
    for k in ["browser_specific_settings", "applications", "minimum_chrome_version", "update_url", "theme_experiment"] {
        o.remove(k);
    }
    o.insert("manifest_version".into(), json!(3));
    // Chromium wants 1-4 dot separated integers
    let ver = o.get("version").and_then(Value::as_str).unwrap_or("1");
    let ver: Vec<String> = ver.split('.').take(4).map(|p| p.chars().take_while(char::is_ascii_digit).take(5).collect::<String>()).map(|p| if p.is_empty() { "0".into() } else { p }).collect();
    o.insert("version".into(), json!(ver.join(".")));

    let mut action = ["browser_action", "action", "page_action"].iter().find_map(|k| o.remove(*k));
    if o.remove("sidebar_action").is_some() {
        action.get_or_insert(json!({}));
    }
    o.remove("page_action");
    if let Some(Value::Object(mut a)) = action {
        a.retain(|k, v| ["default_icon", "default_popup", "default_title"].contains(&k.as_str()) && !v.is_null());
        o.insert("action".into(), Value::Object(a));
    }
    if let Some(ui) = o.get_mut("options_ui").and_then(Value::as_object_mut) {
        ui.remove("browser_style");
    }
    if let Some(c) = o.get_mut("commands").and_then(Value::as_object_mut) {
        for old in ["_execute_browser_action", "_execute_page_action", "_execute_sidebar_action"] {
            if let Some(v) = c.remove(old) {
                c.entry("_execute_action").or_insert(v);
            }
        }
    }
    if v2 {
        for (from, to) in [("permissions", "host_permissions"), ("optional_permissions", "optional_host_permissions")] {
            if let Some(Value::Array(all)) = o.remove(from) {
                let (hosts, mut rest): (Vec<_>, Vec<_>) = all.into_iter().partition(is_host);
                if from == "permissions" {
                    rest.push(json!("scripting")); // the shim's tabs.executeScript needs it
                }
                o.insert(from.into(), json!(rest));
                o.insert(to.into(), json!(hosts));
            }
        }
        if let Some(Value::Array(w)) = o.remove("web_accessible_resources") {
            o.insert("web_accessible_resources".into(), json!([{ "resources": w, "matches": ["<all_urls>"] }]));
        }
        // MV3 forbids the loosened policies MV2 add-ons use, but has to be told about WebAssembly
        o.insert("content_security_policy".into(), json!({ "extension_pages": "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" }));
    }
    if let Some(Value::Array(p)) = o.get_mut("permissions") {
        p.retain(|p| !["webRequestBlocking", "webRequestFilterResponse", "webRequestFilterResponse.serviceWorkerScript"].iter().any(|f| p == f)); // the shim does the blocking
        for n in p.iter_mut().filter(|n| **n == "menus") {
            *n = json!("contextMenus");
        }
        p.push(json!("userScripts")); // the shim's contentScripts.register and executeScript({ code })
        if p.iter().any(|p| ["contextualIdentities", "theme", "browserSettings", "pkcs11", "proxy"].iter().any(|f| p == f)) {
            notes.push("It also uses a Firefox feature that Chromium does not have.");
        }
    }

    if let Some(bg) = o.remove("background") {
        let scripts: Vec<&str> = bg["scripts"].as_array().into_iter().flatten().filter_map(Value::as_str).collect();
        let page = if let Some(p) = bg["page"].as_str() {
            Some(p.trim_start_matches(['.', '/']).to_string())
        } else if !scripts.is_empty() {
            let kind = if bg["type"] == "module" { " type=\"module\"" } else { "" };
            let tags: String = scripts.iter().map(|s| format!("<script{kind} src=\"/{}\"></script>\n", s.trim_start_matches(['.', '/']))).collect();
            let _ = fs::write(dir.join("prizma_bg.html"), format!("<!doctype html><html><head><meta charset=\"utf-8\"></head><body>\n{tags}</body></html>"));
            Some("prizma_bg.html".into())
        } else {
            o.insert("background".into(), bg);
            None
        };
        if let Some(page) = page {
            let _ = fs::write(dir.join(BG_FILE), json!({ "page": page }).to_string());
        }
    }
    for cs in o.get_mut("content_scripts").and_then(Value::as_array_mut).into_iter().flatten() {
        if let Some(js) = cs["js"].as_array_mut() {
            js.insert(0, json!("prizma_shim.js"));
        }
    }
    drop_svg_icons(o);
    notes
}

/// Chromium refuses to load an extension whose manifest icons are SVG.
fn drop_svg_icons(o: &mut Map<String, Value>) {
    let svg = |v: &Value| v.as_str().is_some_and(|s| s.to_ascii_lowercase().ends_with(".svg"));
    let clean = |o: &mut Map<String, Value>, k: &str| {
        let drop = match o.get_mut(k) {
            Some(Value::Object(i)) => {
                i.retain(|size, v| !svg(v) && size.parse::<u32>().is_ok());
                i.is_empty()
            }
            Some(v) => svg(v),
            None => false,
        };
        if drop {
            o.remove(k);
        }
    };
    clean(o, "icons");
    if let Some(a) = o.get_mut("action").and_then(Value::as_object_mut) {
        clean(a, "default_icon");
    }
}

/// Loads the shim first in every extension page.
fn shim_html(dir: &Path) {
    for e in fs::read_dir(dir).into_iter().flatten().flatten() {
        let p = e.path();
        if p.is_dir() {
            shim_html(&p);
        } else if p.extension().is_some_and(|x| x == "html" || x == "htm") {
            let Ok(h) = fs::read_to_string(&p) else { continue };
            let tag = "<script src=\"/prizma_shim.js\"></script>";
            let at = h.to_ascii_lowercase().find("<head").and_then(|i| h[i..].find('>').map(|j| i + j + 1)).unwrap_or(0);
            // without <head> keep the doctype first so the page stays in standards mode
            let at = if at == 0 && h.trim_start().starts_with("<!") { h.find('>').map_or(0, |i| i + 1) } else { at };
            let _ = fs::write(&p, format!("{}{tag}{}", &h[..at], &h[at..]));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn remembers_the_store() {
        let root = std::env::temp_dir().join(format!("prizma-store-{}", std::process::id()));
        for (extra, from) in [(r#""key": "AAAA""#, json!("chrome")), (r#""browser_specific_settings": { "gecko": { "id": "a@b" } }"#, json!("firefox")), (r#""x": 1"#, json!(null))] {
            let tmp = root.join("tmp");
            fs::create_dir_all(&tmp).unwrap();
            fs::write(tmp.join("manifest.json"), format!(r#"{{ "manifest_version": 3, "name": "n", "version": "1.2", {extra} }}"#)).unwrap();
            let o = origin(Path::new(finish(&tmp, &root, None).unwrap()["dir"].as_str().unwrap()));
            assert_eq!((&o["from"], &o["version"], &o["stale"]), (&from, &json!("1.2"), &json!(false)));
        }
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn variables() {
        assert_eq!(known_only("$A$ costs $5, $b$c$A$, $$d$$ $$1", &["a".into()]), "$A$ costs $5, bc$A$, d $$1");
    }

    #[test]
    fn keys() {
        assert!(["Ctrl+Shift+Y", "Alt+1", "Ctrl+Comma", "MediaStop"].into_iter().all(good_key));
        assert!(!["Ctrl+Alt+S", "F2", "Shift+A", "Ctrl+a", ""].into_iter().any(good_key));
    }

    #[test]
    fn converts_mv2() {
        let dir = std::env::temp_dir().join(format!("prizma-test-{}", std::process::id()));
        fs::create_dir_all(dir.join("bg")).unwrap();
        fs::write(dir.join("bg/page.html"), "<!doctype html><script src=\"a.js\"></script><script type='module' src='/lib/b.js'></script>").unwrap();
        let mut m = parse_manifest("\u{feff}{\n// comment\n\"manifest_version\":2,\"name\":\"x\",\"version\":\"1.2b3.4.5.6\",\"applications\":{\"gecko\":{\"id\":\"a@b\"}},\
            \"permissions\":[\"tabs\",\"https://x.hu/*\",\"<all_urls>\",\"webRequestBlocking\",\"menus\"],\"browser_action\":{\"default_popup\":\"p.html\",\"browser_style\":true,\"default_icon\":\"i.svg\"},\
            \"icons\":{\"48\":\"a.png\",\"96\":\"b.svg\"},\"background\":{\"page\":\"bg/page.html\"},\"content_scripts\":[{\"matches\":[\"*://*/*\"],\"js\":[\"c.js\"]}],\"web_accessible_resources\":[\"w.png\"]}").unwrap();
        assert_eq!(gecko_id(&m).as_deref(), Some("a@b"));
        let notes = convert(&mut m, &dir);
        assert_eq!(m["manifest_version"], 3);
        assert_eq!(m["version"], "1.2.4.5");
        assert_eq!(m["permissions"], json!(["tabs", "contextMenus", "scripting", "userScripts"]));
        assert_eq!(m["host_permissions"], json!(["https://x.hu/*", "<all_urls>"]));
        assert_eq!(m["action"], json!({ "default_popup": "p.html" }));
        assert_eq!(m["icons"], json!({ "48": "a.png" }));
        assert_eq!(m["content_scripts"][0]["js"], json!(["prizma_shim.js", "c.js"]));
        assert_eq!(m["web_accessible_resources"][0]["resources"], json!(["w.png"]));
        assert!(notes.is_empty() && m.get("background").is_none());
        adapt(&mut m, &dir);
        assert!(m.get("background").is_none() && m["commands"]["prizma-click"].is_object());
        let bg = background(&dir).unwrap();
        assert!(!bg.blocks && bg.url == format!("chrome-extension://{}/bg/page.html#prizma-bg", bg.id));
        let mut m = json!({ "manifest_version": 3, "name": "y", "version": "1", "background": { "scripts": ["./a.js", "b.js"], "type": "module" } });
        convert(&mut m, &dir);
        assert!(fs::read_to_string(dir.join("prizma_bg.html")).unwrap().contains("<script type=\"module\" src=\"/a.js\"></script>\n<script type=\"module\" src=\"/b.js\">"));
        assert_eq!(unpacked_id(Path::new("/tmp/x")).len(), 32);
        assert!(m.get("applications").is_none());
        // a worker of a Chrome extension keeps its folder, and an extension its id
        let mut m = json!({ "manifest_version": 3, "name": "z", "version": "1", "background": { "service_worker": "/bg/w.js" }, "content_security_policy": { "extension_pages": "script-src 'self'; default-src https:;" }, "commands": { "_execute_action": { "suggested_key": { "default": "Alt+K" } } } });
        adapt(&mut m, &dir);
        assert_eq!(m["background"]["service_worker"], "bg/prizma_sw.js");
        assert_eq!(m["content_security_policy"]["extension_pages"], "script-src 'self'; default-src https:; connect-src prizma-ext: https:");
        assert_eq!(fs::read_to_string(dir.join("bg/prizma_sw.js")).unwrap(), "importScripts('/prizma_shim.js', \"./w.js\");\n");
        assert_eq!(m["commands"]["prizma-action"]["suggested_key"]["default"], "Alt+K");
        let key = b"the key of the developer".to_vec();
        let field = |n: u32, b: &[u8]| { let mut o = vec![]; let mut t = n << 3 | 2; while t > 127 { o.push(t as u8 | 128); t >>= 7 } o.extend([t as u8, b.len() as u8]); o.extend(b); o };
        let head = [field(2, &field(1, b"the key of the store")), field(2, &field(1, &key)), field(10000, &field(1, &Sha256::digest(&key)[..16]))].concat();
        assert_eq!(crx_key(&head), Some(key));
        assert_eq!(crx_key(&head[..head.len() - 3]), None);
        fs::remove_dir_all(dir).unwrap();
    }
    /// Converts what is in one folder into another, to try real add-ons: PACK=from:to cargo test pack -- --ignored
    #[test]
    #[ignore]
    fn pack() {
        let all = std::env::var("PACK").unwrap();
        let (from, to) = all.split_once(':').unwrap();
        for e in fs::read_dir(from).unwrap().flatten() {
            println!("{} {}", e.file_name().display(), prepare(&e.path(), Path::new(to)).map_or_else(|e| e, |v| v["dir"].to_string()));
        }
    }
}
