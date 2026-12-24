# Prizma

Saját böngésző Rustban, Chromium-motorral (CEF 158), folyékonyüveg-felülettel. Magyarul.

![Közös böngészés a Prizmában](kepek/kozos-bongeszes.png)

## Letöltés

**[A legfrissebb verzió letöltése](https://github.com/gerixon0405-lgtm/prizma/releases/latest)**

- **Windows 10/11 (64 bites):** töltsd le és futtasd a `PrizmaSetup.exe` fájlt. Nem kell hozzá rendszergazda. A telepítő nincs aláírva, ezért a SmartScreen figyelmeztethet: *További információ → Futtatás mindenképpen*.
- **Linux (x86-64):** töltsd le a `prizma-linux-x64.tar.xz` csomagot, majd:

  ```bash
  tar -xJf prizma-linux-x64.tar.xz && prizma/telepites.sh
  ```

  Eltávolítás: `~/.local/opt/prizma/telepites.sh --remove`. A profiljaid megmaradnak.

A Prizma induláskor és hatóránként megnézi, van-e új verzió. Ha van, szól, és egy kattintással letölti, ellenőrzi és telepíti.

## Mit tud?

- **Firefox- és Chrome-bővítmények.** A Firefox-kiegészítőket telepítéskor átalakítja, a uBlock Origin is működik.
- **Barátok.** Láthatjátok, ki van itt és mit néz. Minden barátnál külön te döntöd el, mit lát belőled: semmit, csak azt, hogy online vagy, a webhely nevét vagy az oldal címét és linkjét is.
- **Közös böngészés.** Hívj meg bárkit egy kóddal: együtt navigáltok, görgettek, látjátok egymás egérmutatóját, a videó mindenkinél ugyanott tart, és cseveghettek.
- **Élő adások és videók.** A YouTube-közvetítések, a Twitch és minden más H.264-es videó is megy.
- **YouTube a böngésző stílusában.** Egy kapcsolóval a YouTube is megkapja a böngésző hátterét, üvegét, színeit és animációit (*Beállítások → Megjelenés*).
- **Edit mód.** Bármelyik oldalt átszabhatod: áthelyezés, színek, szövegek, képek, rajzolás, saját oldal.
- **Testreszabás.** Témák, üveghatás, lapok fent, lent, balra vagy jobbra, gombok, billentyűk, animációk, saját CSS.
- **Profilok, privát ablak, egymás melletti oldalak, oldalsáv.**

## Barátok és adatvédelem

- Amíg nem kapcsolod be a barátokat, a Prizma egyáltalán nem csatlakozik sehova emiatt.
- Privát ablakból soha semmi nem látszik, és onnan szobába sem lehet lépni.
- Az üzenetek végpontok között titkosítottak (X25519, AES-256-GCM). Nyilvános, ingyenes MQTT-közvetítők továbbítják őket (HiveMQ, EMQX, Mosquitto): ezek a tartalmat nem látják, az IP-címedet és a forgalom idejét igen. Működésükre nincs garancia.
- A barátok a linket a `?` utáni rész nélkül kapják meg. A kizárt webhelyek (alapból például a Gmail), a helyi hálózat címei és a saját fájljaid soha nem látszanak.
- Közös szobában csak az az egy lap közös, annak viszont a teljes címét megkapják a többiek. Mindenki a saját fiókjával nézi az oldalt. A leütéseid és a jelszavaid nem mennek át, és mások nem tudnak a nevedben kattintani.
- A szobakóddal bárki beléphet, ezért csak annak küldd el, akit várnak.

## Fordítás forráskódból

- Linux: `packaging/install-linux.sh` lefordítja és telepíti. Tesztek: `cargo test --release --lib`
- Windows-telepítő Linuxon: `packaging/build-windows.sh` (a szükséges eszközök a szkript elején)
- A motort a `packaging/motor.sh` tölti le, a fordító szkriptek maguktól meghívják. Ez az [anomalyco/cef-builds](https://github.com/anomalyco/cef-builds) CEF-csomagja: ugyanaz a verzió, mint a hivatalos, de H.264- és AAC-dekóderrel. A szkript csak a benne rögzített SHA-256 ujjlenyomatú fájlokat fogadja el.
- A H.264 és az AAC szabadalmaztatott formátum. Ha továbbadod a Prizmát, neked kell utánajárnod, kell-e hozzá licenc.
- Új verzió kiadása: `packaging/release.sh 1.2.0 "Mi változott"`. Ezt kapja meg mindenki frissítésként.

| Fájl | Mire való |
|---|---|
| `src/lib.rs` | ablakok, lapok, profilok, letöltések, beállítások, frissítés |
| `src/native.rs` | a lapok elhelyezése és kivágása (X11, Win32) |
| `src/ext.rs`, `ui/ff-shim.js` | Firefox-kiegészítők átalakítása |
| `ui/app.js`, `ui/style.css` | a böngésző felülete és témái |
| `ui/friends.js`, `ui/room.js` | barátok és szobák, illetve ami a közös lapban fut |
| `ui/editor.js`, `ui/page.js` | az oldalszerkesztő, illetve a mentett átalakítások alkalmazása |
| `packaging/` | telepítők és kiadás |

A profilok helye: `~/.local/share/prizma`, Windowson `%LOCALAPPDATA%\Prizma`.
