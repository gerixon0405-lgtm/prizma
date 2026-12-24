//! The languages of the interface. The source is written in English, `ui/lang/` holds the translations of its texts.
use serde_json::{Value, json};
use std::{fs, path::Path, sync::RwLock};

pub struct Lang {
    pub code: &'static str,
    /// Chromium's name for it, whose .pak file has to be in the package.
    pub engine: &'static str,
    /// What websites are asked for.
    pub sites: &'static str,
    words: &'static str,
}

static LANGS: [Lang; 5] = [
    Lang { code: "en", engine: "en-US", sites: "en-US,en", words: "{}" },
    Lang { code: "hu", engine: "hu", sites: "hu-HU,hu,en-US,en", words: include_str!("../ui/lang/hu.json") },
    Lang { code: "de", engine: "de", sites: "de-DE,de,en-US,en", words: include_str!("../ui/lang/de.json") },
    Lang { code: "es", engine: "es", sites: "es-ES,es,en-US,en", words: include_str!("../ui/lang/es.json") },
    Lang { code: "fr", engine: "fr", sites: "fr-FR,fr,en-US,en", words: include_str!("../ui/lang/fr.json") },
];
static NOW: RwLock<(&Lang, Value)> = RwLock::new((&LANGS[0], Value::Null));

pub fn now() -> &'static Lang {
    NOW.read().unwrap().0
}

/// The dictionary of the current language, for the interface.
pub fn words() -> Value {
    NOW.read().unwrap().1.clone()
}

pub fn tr(s: &str) -> String {
    NOW.read().unwrap().1[s].as_str().unwrap_or(s).into()
}

/// For texts with a "{0}" in them.
pub fn tr1(s: &str, x: &dyn std::fmt::Display) -> String {
    tr(s).replace("{0}", &x.to_string())
}

/// `name` is a code like "de", or a system's name for a language like "de_AT.UTF-8" or "de-AT".
fn find(name: &str) -> Option<&'static Lang> {
    let code = name.trim().split(['_', '-', '.', '@']).next().unwrap_or("").to_ascii_lowercase();
    LANGS.iter().find(|l| l.code == code)
}

/// English if there is no such language.
pub fn set(name: &str) {
    let l = find(name).unwrap_or(&LANGS[0]);
    *NOW.write().unwrap() = (l, serde_json::from_str(l.words).unwrap_or(json!({})));
}

/// The language chosen earlier, or the system's on the first start.
pub fn start(root: &Path) {
    let file = root.join("lang");
    if let Ok(l) = fs::read_to_string(&file) {
        return set(&l);
    }
    // before 1.3 there was only Hungarian, so whoever has used it already stays with that
    set(&if root.join("last").exists() { "hu".into() } else { system() });
    save(root);
}

pub fn save(root: &Path) {
    let _ = fs::create_dir_all(root);
    let _ = fs::write(root.join("lang"), now().code);
}

#[cfg(not(windows))]
fn system() -> String {
    ["LC_ALL", "LC_MESSAGES", "LANG"].iter().find_map(|k| std::env::var(k).ok().filter(|v| !v.is_empty())).unwrap_or_default()
}

#[cfg(windows)]
fn system() -> String {
    let mut name = [0u16; 85]; // LOCALE_NAME_MAX_LENGTH
    let n = unsafe { windows_sys::Win32::Globalization::GetUserDefaultLocaleName(name.as_mut_ptr(), 85) };
    String::from_utf16_lossy(&name[..(n.max(1) - 1) as usize])
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn languages() {
        assert_eq!(find("de_AT.UTF-8").map(|l| l.code), Some("de"));
        assert_eq!(find("fr-CA").map(|l| l.code), Some("fr"));
        assert!(find("C.UTF-8").is_none() && find("").is_none());
        // every dictionary has the same texts with the same gaps
        let gaps = |s: &str| { let mut g: Vec<_> = s.match_indices('{').map(|(i, _)| s[i..].chars().take(3).collect::<String>()).collect(); g.sort(); g };
        for l in &LANGS[1..] {
            let d: serde_json::Map<String, Value> = serde_json::from_str(l.words).unwrap();
            for (k, v) in &d {
                assert_eq!(gaps(k), gaps(v.as_str().unwrap()), "{}: {k}", l.code);
            }
            assert!(d.contains_key("Settings") && d.contains_key("It was not installed: {0}"), "{}", l.code);
        }
        let root = std::env::temp_dir().join(format!("prizma-lang-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join("last"), "alap").unwrap();
        start(&root);
        assert_eq!((now().code, tr("Settings").as_str(), tr("no such text").as_str()), ("hu", "Beállítások", "no such text"));
        set("it_IT.UTF-8");
        assert!(now().code == "en" && words().is_object()); // the interface needs a dictionary, even an empty one
        save(&root);
        start(&root);
        assert_eq!((now().code, tr("Settings").as_str()), ("en", "Settings"));
        let _ = fs::remove_dir_all(root);
    }
}
