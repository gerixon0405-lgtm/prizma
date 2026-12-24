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
- **All your chats on one page.** Sign in to Instagram, Facebook, Discord, WhatsApp or Telegram on the page of messages (`Ctrl + Shift + M`), and every conversation is in one list, marked with where it comes from. You answer, and call, on the site itself, right beside the list.
- **Chat with your Prizma friends.** Messages, pictures, links, groups, voice and video calls. `Ctrl + Shift + S` sends the page you are on, with a picture of it if you like.
- **Reshape any page.** Press `Ctrl + E` on any website, then move, recolor, rewrite or paint over anything, or replace the whole page with your own. It stays that way.
- **Chrome and Firefox add-ons.** Both stores work. Firefox add-ons are converted while they install; uBlock Origin works too. They are kept up to date.
- **Your default browser, if you want.** Links from other programs, saved web pages, PDF files, pictures and videos open in it.
- **Yours down to the details.** Themes, light and dark mode, glass effect, tabs on any side, buttons, keys, animations, your own CSS.
- **Websites in the browser's style.** One switch gives YouTube, Twitch, Reddit, Kick and Instagram the browser's background, glass, colors and animations.
- **Tabs go where you drag them.** Pull a tab out of the strip and it becomes a window of its own, on another monitor too. Drop it on another window's strip and it moves there, without reloading.
- **See your friends.** Who is online and what they are looking at. You decide what each friend sees of you.
- **Light on memory.** Tabs you have not used for a while go to sleep and give their memory back, unless they play something or hold text you have typed.
- **Videos and live streams.** YouTube Live, Twitch and other H.264 videos play.
- **Profiles, private windows, two pages side by side, a sidebar for your favorite sites.**

![Browsing together: the shared tab is live on both sides](docs/together.jpg)

![The page of messages](docs/messages.jpg)

![Edit mode on a website](docs/edit.jpg)

<sub>The page in the pictures is Wikipedia’s [Prism (optics)](https://en.wikipedia.org/wiki/Prism_(optics)), CC BY-SA 4.0. The people and messages are made up.</sub>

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
- Messages to somebody who is away wait at the relays, encrypted, until that person’s browser fetches them. The relays are free services and may drop them; one tick means sent, two mean arrived. Until then your browser sends them again whenever it connects, for 30 days.
- Conversations are stored on your computer only, in your profile, unencrypted like the rest of it.
- Calls are for two people and go directly between the two browsers, like rooms.
- On the page of messages you sign in on the sites themselves. Prizma reads the list of chats from the open page, on your computer, and sends it nowhere. The sites are open only while that page is.
- What friends see of your browsing has links without the part after the `?`; a page you send goes with its full address. Excluded sites (Gmail, for example, by default), addresses on your local network and your own files are never shown.
- In a room, only the one shared tab is visible to the others. Its picture and sound travel directly between the browsers (WebRTC, encrypted), so the participants' browsers learn each other's IP addresses, the one in the local network too. Google's and Cloudflare's STUN servers help them find the way.
- Clicking and typing is off until you allow it, separately for each person. Whatever they do in the shared tab happens with your accounts.
- Anybody with the room code can enter, so only send it to people you want there.
- If both networks are very strict, the two browsers may not reach each other. There is no server in between that could carry the picture instead.

## Building from source

- Linux: `packaging/install-linux.sh` builds and installs it. Tests: `cargo test --release --lib` and `node tests/ago.js`
- Windows installer, built on Linux: `packaging/build-windows.sh` (the tools it needs are listed at the top of the script)
- The build scripts download the engine with `packaging/motor.sh`. It is the CEF package of [anomalyco/cef-builds](https://github.com/anomalyco/cef-builds): the same version as the official one, but with H.264 and AAC decoders. The script only accepts files with the SHA-256 fingerprints written in it.
- H.264 and AAC are patented formats. If you distribute Prizma, it is up to you to find out whether you need a license for them.
- Releasing: `packaging/release.sh 1.5.0 "What is new"`. Everybody gets it as an update.

| File | What it is for |
|---|---|
| `src/lib.rs` | windows, tabs, profiles, downloads, settings, updates |
| `src/native.rs` | placing and cutting out the page windows (X11, Win32) |
| `src/lang.rs`, `ui/lang/` | languages |
| `src/ext.rs`, `ui/ff-shim.js`, `ui/ext-shim.js` | installing add-ons, converting the ones for Firefox |
| `ui/app.js`, `ui/style.css` | the browser's interface and themes |
| `ui/look*.js`, `ui/look*.css` | the browser's style on websites |
| `ui/friends.js` | friends and rooms |
| `ui/chat.js`, `ui/hub.js` | messages, groups and calls, and reading the lists of the chat websites |
| `ui/cast/`, `ui/room.js` | filming the shared tab, and what runs inside it |
| `ui/editor.js`, `ui/page.js` | the page editor, and applying the saved changes |
| `packaging/` | installers and releasing |

**Adding a language:** the texts are in English in the source. Copy a file in `ui/lang/`, translate its right-hand side, then add the language to `LANGS` in `src/lang.rs` and `ui/app.js`, and its `.pak` file to the two build scripts.

Profiles are stored in `~/.local/share/prizma`, on Windows in `%LOCALAPPDATA%\Prizma`.
