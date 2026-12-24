<div align="center">

<img src="packaging/logo.svg" width="150" alt="">

# Prizma

**A liquid glass web browser that you shape. Written in Rust, on Chromium's engine.**

[**Download for Windows and Linux**](https://github.com/greggiee/prizma/releases/latest)

English · Magyar · Deutsch · Español · Français

![The start page of Prizma](docs/start.jpg)

</div>

## Features

- **Browse together, live.** Share a tab with a friend: they see it exactly as it is on your screen, with sound, and if you allow it they can click, scroll and type in it too.
- **Reshape any page.** Press `Ctrl + E` on any website, then move, recolor, rewrite or paint over anything, or replace the whole page with your own. It stays that way.
- **Chrome and Firefox add-ons.** Both stores work. Firefox add-ons are converted while they install; uBlock Origin works too.
- **Yours down to the details.** Themes, light and dark mode, glass effect, tabs on any side, buttons, keys, animations, your own CSS.
- **Websites in the browser's style.** One switch gives YouTube, Twitch, Reddit, Kick and Instagram the browser's background, glass, colors and animations.
- **Tabs go where you drag them.** Pull a tab out of the strip and it becomes a window of its own, on another monitor too. Drop it on another window's strip and it moves there, without reloading.
- **Friends.** See who is online and what they are looking at. You decide what each friend sees of you.
- **Light on memory.** Tabs you have not used for a while go to sleep and give their memory back, unless they play something or hold text you have typed.
- **Videos and live streams.** YouTube Live, Twitch and other H.264 videos play.
- **Profiles, private windows, two pages side by side, a sidebar for your favorite sites.**

![Browsing together: the shared tab is live on both sides](docs/together.jpg)

![Edit mode on a website](docs/edit.jpg)

<sub>The page in the pictures is Wikipedia’s [Prism (optics)](https://en.wikipedia.org/wiki/Prism_(optics)), CC BY-SA 4.0.</sub>

## Install

- **Windows 10/11 (64-bit):** download and run `PrizmaSetup.exe`. No administrator rights needed. The installer is not signed, so SmartScreen may warn you: choose *More info → Run anyway*.
- **Linux (x86-64):** download `prizma-linux-x64.tar.xz`, then:

  ```bash
  tar -xJf prizma-linux-x64.tar.xz && prizma/telepites.sh
  ```

  To remove it: `~/.local/opt/prizma/telepites.sh --remove`. Your profiles stay.

Prizma looks for a new version when it starts and every six hours. If there is one, it tells you, and one click downloads, verifies and installs it.

The first start shows a short introduction where you pick the language and the look. You can change both any time under *Settings → Appearance*.

## Friends and privacy

- Until you turn friends on, Prizma does not connect anywhere because of them.
- Nothing is ever shown from private windows, and you cannot enter a room from one.
- Messages are end-to-end encrypted (X25519, AES-256-GCM). Free public MQTT relays carry them (HiveMQ, EMQX, Mosquitto). They cannot read the content, but they do see your IP address and when there is traffic. Nobody guarantees that they stay available.
- Friends get links without the part after the `?`. Excluded sites (Gmail, for example, by default), addresses on your local network and your own files are never shown.
- In a room, only the one shared tab is visible to the others. Its picture and sound travel directly between the browsers (WebRTC, encrypted), so the participants' browsers learn each other's IP addresses. Google's and Cloudflare's STUN servers help them find the way.
- Clicking and typing is off until you allow it, separately for each person. Whatever they do in the shared tab happens with your accounts.
- Anybody with the room code can enter, so only send it to people you want there.
- If both networks are very strict, the two browsers may not reach each other. There is no server in between that could carry the picture instead.

## Building from source

- Linux: `packaging/install-linux.sh` builds and installs it. Tests: `cargo test --release --lib`
- Windows installer, built on Linux: `packaging/build-windows.sh` (the tools it needs are listed at the top of the script)
- The build scripts download the engine with `packaging/motor.sh`. It is the CEF package of [anomalyco/cef-builds](https://github.com/anomalyco/cef-builds): the same version as the official one, but with H.264 and AAC decoders. The script only accepts files with the SHA-256 fingerprints written in it.
- H.264 and AAC are patented formats. If you distribute Prizma, it is up to you to find out whether you need a license for them.
- Releasing: `packaging/release.sh 1.4.0 "What is new"`. Everybody gets it as an update.

| File | What it is for |
|---|---|
| `src/lib.rs` | windows, tabs, profiles, downloads, settings, updates |
| `src/native.rs` | placing and cutting out the page windows (X11, Win32) |
| `src/lang.rs`, `ui/lang/` | languages |
| `src/ext.rs`, `ui/ff-shim.js` | converting Firefox add-ons |
| `ui/app.js`, `ui/style.css` | the browser's interface and themes |
| `ui/look*.js`, `ui/look*.css` | the browser's style on websites |
| `ui/friends.js` | friends and rooms |
| `ui/cast/`, `ui/room.js` | filming the shared tab, and what runs inside it |
| `ui/editor.js`, `ui/page.js` | the page editor, and applying the saved changes |
| `packaging/` | installers and releasing |

**Adding a language:** the texts are in English in the source. Copy a file in `ui/lang/`, translate its right-hand side, then add the language to `LANGS` in `src/lang.rs` and `ui/app.js`, and its `.pak` file to the two build scripts.

Profiles are stored in `~/.local/share/prizma`, on Windows in `%LOCALAPPDATA%\Prizma`.
