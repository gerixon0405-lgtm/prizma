//! Turns a Firefox .xpi (or a .crx/.zip) into an unpacked extension Chromium can load.
use crate::lang::{self, tr1};
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use std::{fs, io::Cursor, path::{Path, PathBuf}};

const SHIM: &str = include_str!("../ui/ff-shim.js");
/// Written next to the manifest: the page Prizma keeps open as the add-on's background, as Firefox does.
const BG_FILE: &str = "prizma.json";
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
    let v: Value = serde_json::from_slice(&fs::read(dir.join(BG_FILE)).ok()?).ok()?;
    let id = unpacked_id(dir);
    Some(Background { url: format!("chrome-extension://{id}/{}#prizma-bg", v["page"].as_str()?), id, dir: dir.into(), blocks: dir.join(BLOCKS_FILE).exists() })
}

/// Chromium derives the id of an unpacked extension from its folder.
pub fn unpacked_id(dir: &Path) -> String {
    #[cfg(windows)]
    let bytes: Vec<u8> = { use std::os::windows::ffi::OsStrExt; dir.as_os_str().encode_wide().flat_map(u16::to_le_bytes).collect() };
    #[cfg(not(windows))]
    let bytes = dir.as_os_str().as_encoded_bytes().to_vec();
    Sha256::digest(bytes).iter().take(16).flat_map(|b| [b >> 4, b & 15]).map(|n| (b'a' + n) as char).collect()
}

pub fn prepare(archive: &Path, root: &Path) -> Result<Value, String> {
    let err = |e: &dyn std::fmt::Display| tr1("It could not be unpacked: {0}", e);
    let mut bytes = fs::read(archive).map_err(|e| err(&e))?;
    if bytes.starts_with(b"Cr24") && bytes.len() > 12 {
        let skip = 12 + u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize;
        bytes = bytes.get(skip..).ok_or("Damaged .crx file")?.to_vec();
    }
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|e| err(&e))?;
    let tmp = root.join("tmp");
    let _ = fs::remove_dir_all(&tmp);
    zip.extract(&tmp).map_err(|e| err(&e))?; // extract() refuses paths outside tmp

    let text = fs::read_to_string(tmp.join("manifest.json")).map_err(|_| "There is no manifest.json in it")?;
    let mut m = parse_manifest(&text)?;
    let id = gecko_id(&m).unwrap_or_else(|| m["name"].as_str().unwrap_or("ext").into());
    let from_firefox = gecko_id(&m).is_some() || m["manifest_version"] == 2;
    let mut notes = vec![];
    if from_firefox {
        let was: Map<String, Value> = ["manifest_version", "browser_action", "page_action", "permissions", "background", "content_security_policy"].iter().filter_map(|k| Some((k.to_string(), m.get(*k)?.clone()))).collect();
        notes = convert(&mut m, &tmp);
        fs::write(tmp.join("prizma_shim.js"), SHIM.replacen("/*WAS*/ {}", &Value::Object(was).to_string(), 1)).map_err(|e| err(&e))?;
        shim_html(&tmp);
    }
    fs::write(tmp.join("manifest.json"), serde_json::to_vec_pretty(&m).unwrap()).map_err(|e| err(&e))?;

    let slug: String = id.chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '_' }).collect();
    let dir = root.join(slug);
    let _ = fs::remove_dir_all(&dir);
    fs::rename(&tmp, &dir).map_err(|e| err(&e))?;
    let perms: Vec<&Value> = ["permissions", "host_permissions"].iter().filter_map(|k| m[*k].as_array()).flatten().collect();
    Ok(json!({ "dir": dir, "name": localized(&dir, &m), "version": m["version"], "perms": perms, "notes": notes }))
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
    if let Some(side) = o.remove("sidebar_action") {
        notes.push("Its sidebar opens when you click the add-on’s icon.");
        let a = action.get_or_insert(json!({}));
        if a["default_popup"].is_null() {
            a["default_popup"] = side["default_panel"].clone();
        }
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
                c.insert("_execute_action".into(), v);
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
        let bg = background(&dir).unwrap();
        assert!(!bg.blocks && bg.url == format!("chrome-extension://{}/bg/page.html#prizma-bg", bg.id));
        let mut m = json!({ "manifest_version": 3, "name": "y", "version": "1", "background": { "scripts": ["./a.js", "b.js"], "type": "module" } });
        convert(&mut m, &dir);
        assert!(fs::read_to_string(dir.join("prizma_bg.html")).unwrap().contains("<script type=\"module\" src=\"/a.js\"></script>\n<script type=\"module\" src=\"/b.js\">"));
        assert_eq!(unpacked_id(Path::new("/tmp/x")).len(), 32);
        assert!(m.get("applications").is_none());
        fs::remove_dir_all(dir).unwrap();
    }
}
