# Mihrab

<img src="assets/logo.svg" width="96" alt="Mihrab" />

*(formerly called Suara Masjid — existing data and settings are kept after updating)*

A desktop app (Windows & Linux) that plays mosque audio automatically, with 3 priority levels:

| Level | Feature | Behaviour |
|---|---|---|
| 1 (lowest) | **Quran recitation (murotal)** — .mp3/.wav/.mp4 playlist | Repeat/shuffle; paused automatically when a higher level plays, then resumed from where it left off |
| 2 | **Audio schedules** | Fixed time or relative to a prayer time (e.g. tarhim 15 minutes before Fajr); every day / specific dates / date ranges; can be limited to weekdays (e.g. Monday & Friday 05:00) |
| 3 (highest) | Automatic **adhan** | Prayer times are calculated offline for the mosque's location anywhere in the world; you can set your own adhan file for each prayer |

**Iqamah pause & prayer mode**: after the adhan, recitation and schedules are held until the prayer is over, then resume automatically. Schedules that fall inside the pause are postponed. Minutes from adhan to iqamah and the prayer length are set per prayer (Friday: adhan → sermon → iqamah). There is an optional iqamah bell, and an "End pause" button for when the prayer finishes early.

**Reliability**:
- A *System health* card on the Home page. Checks run when the app opens, every 6 hours, and after the PC wakes from sleep. It checks:
  - missing or broken adhan files (each one is actually test-played)
  - missing recitation/schedule/poster files
  - the PC clock against internet time (NTP)
  - a disconnected output speaker
  - whether the PC slept, and any adhan it missed
  - the server being down
  - a nearly full disk
- New problems raise a Windows notification and also show in the phone panel.
- Choose the speaker/audio output in Settings, with a test button. If that speaker is unplugged, sound moves to the default speaker automatically.
- An event *history* is saved to disk (`riwayat.log` in the data folder): adhan/schedules played, failed files, sleep/wake, crashes.
- If the app window crashes or freezes, the app reloads itself.

**Phone admin panel**: Settings → Phone admin panel → create a PIN (6–12 digits), then scan the QR code with a phone on the mosque Wi-Fi. From the phone, caretakers can play/pause recitation, stop all sound, end the prayer pause, turn schedules on/off and play them, edit the scrolling text, fill in the Friday sermon roster, record cash entries, and upload posters from the gallery/camera. The panel runs on port 8788, only accepts the local network/Tailscale and the PC's own network (never the public internet URL), and locks for 5 minutes after 5 wrong PINs.

**Poster & mosque cash slides**: the public screen rotates between timetable → cash report (weekly Friday–Thursday or monthly) → posters (images with a display date range). Slides stop a few minutes before the adhan. Cash is recorded in the Mosque Cash menu and can be exported to CSV.

- **Poster size**: the Public Screen menu shows the real poster area for the chosen layout on a 1920×1080 TV (e.g. *Classic* 1805×553 px, about 3.3:1) and how much of it each uploaded poster fills. Turn on *Posters fill the screen* to hide the clock and prayer times while a poster shows; the poster area is then about 1874×986 px (close to 16:9), or 1054×1793 px on a portrait TV.
- **Background image** (optional): Public Screen → *Screen background image*. Choose *Faint behind the theme* with an opacity of 5–100 % (15–35 % usually works), or *Fully replace the theme's background*. The clock, prayer times, posters and scrolling text stay on top. Ideal size 1920×1080 px (or 1080×1920 for a portrait TV).

**Languages (English / Indonesian / العربية)**: Settings → General. New installs default to **English**; existing data keeps its language.
- *App language* covers the PC app, tray menu, notifications and health messages. The phone panel follows it, but each phone can pick its own language from the menu at the top.
- *Public screen language* is set separately (also in the Public Screen menu), e.g. the app in English while the TV shows Arabic.
- Arabic uses a right-to-left layout. Day and month names and the Hijri date follow the chosen language; clock digits stay 0–9.

**Works in any country**:
- *Location*: Adhan & Location → **Search city** (worldwide, needs internet once; only the typed city name is sent to the free Open-Meteo service). After that everything is calculated offline. Without internet: pick an Indonesian city from the list, or enter latitude/longitude manually.
- *Calculation method* is chosen automatically by country and can be changed: Kemenag RI, JAKIM, MUIS, Umm al-Qura, Dubai, Kuwait, Qatar, Diyanet (Turkey), Tehran, Egypt, Karachi, ISNA, Moonsighting Committee, UOIF (France), Russia, Algeria, Morocco, Tunisia, Muslim World League. Minute adjustments (ihtiyath) follow the method's defaults; a *Reset to method defaults* button is available.
- *High latitudes* (UK, Scandinavia, Canada, etc.): the Fajr/Isha rule for short nights can be chosen (automatic / middle of the night / seventh of the night / twilight angle). In polar regions the nearest safe latitude is used; compare with your local authority's timetable.
- *Time zone*: the Home page warns when the PC's time zone differs from the mosque location's time zone.
- *Clock format* 24-hour or 12-hour (AM/PM) — Settings → General; applies to the app, public screen and phone panel.
- *Cash currency*: Mosque Cash → Currency (IDR, MYR, SGD, USD, EUR, GBP, SAR, AED, TRY, PKR, INR, EGP, NGN and more). It follows the country automatically when a city is chosen, as long as there are no entries yet.
- *New installs* are in English. Outside Indonesia (based on the Windows/Linux country), the starting location is only an example (Makkah) and the Home page reminds you to search for the mosque's city.
- Text typed by caretakers (mosque name, scrolling text, preacher names, schedule names) is not translated.

**Themes**:
- *App appearance* (Settings → General): **Dark** (emerald, default), **Glass** (light, translucent cards over a soft blurred background, slim icon menu), **Night neon** (deep navy with blue & orange glow) or **Bright bento** (clean white cards, cobalt blue & yellow accents).
- *Public screen colour theme* (Public Screen): Emerald, Night blue, Wood brown, Light, **Glass**, **Night neon** or **Bright bento**. Every theme works with every layout.

### Public prayer-times screen
Open `http://PC-IP:8787` on any TV/phone on the same network. **One address covers every view** — it switches by itself with the clock:
- normal: prayer times + countdown to the next prayer (plus cash/poster slides when enabled);
- after the adhan: **countdown to iqamah** (large);
- on Friday (when sermon details are filled in) until Friday prayer ends: a **Friday view** with preacher (khatib), imam, muadhin and topic — empty fields are hidden; during the sermon all of them appear on the sermon screen;
- **prayer in progress**: the screen dims.

The sermon roster can be filled in for months ahead. An internet URL can be created with a Cloudflare Quick Tunnel (optional, needs `cloudflared`).

**Layouts** (Public Screen → Layout):

| Layout | URL value | Description |
|---|---|---|
| Classic | `klasik` | Countdown in the middle, prayer times along the bottom |
| List at the side | `samping` | Countdown on the left, prayer times as a list on the right |
| Vertical TV | `potret` | For TVs mounted in portrait (9:16) |
| Big clock | `besar` | Huge clock in the centre, readable from far away |
| Big cards (grid) | `kisi` | All seven times as large cards filling the screen |
| Minimal | `minimal` | Only the essentials: thin type, no boxes |
| Countdown ring | `cincin` | A ring that fills up from the previous prayer to the next |

Each TV can use its own layout by adding `?layout=<value>` to the address, e.g. `http://192.168.1.7:8787/?layout=kisi`.

**Which address to use**: the Public Screen menu labels each address — *Wi-Fi / wired LAN* (use this one on the mosque TVs & phones), *VPN* (e.g. Tailscale, for devices outside the mosque on the same VPN), *This computer only* (localhost), and *virtual adapter* (WSL/Hyper-V/Docker; hidden because other devices can't open it).

**Large networks (hotels, offices, campuses)**: Settings → *Network addresses (advanced)*.
- *Address other devices use for this PC*: one or more IPs or host names (comma-separated), e.g. the public IP a hotel network gives this PC. They are listed first among the public screen addresses and used for the phone panel QR code. The app does not change the network, so the address must really lead to this PC.
- *Phone panel may also be opened from*: extra IPs or CIDR ranges (e.g. `203.0.113.0/24`) allowed to open the phone panel. Ordinary private networks and the PC's own network are always allowed; the PIN is still required.

## Licence
Mihrab must be activated before use. On first start the app shows an **Activate Mihrab** screen; enter the licence code (`MHRB-XXXX-XXXX-XXXX`) issued by the provider. Until then no adhan, schedules, recitation, public screen or phone panel run.
- Each licence has an expiry date (or is lifetime) and a maximum number of PCs. The app checks with the licence server every 12 hours, so renewals and revocations apply automatically; Home shows a reminder 14 days before expiry.
- Without internet the app keeps working for up to 30 days since its last successful check.
- **Settings → Licence** shows the status, and has *Check now* and *Release licence from this PC* (to move it to another computer).
- Licences are issued from the provider's Sendora admin page. The server side is specified in [docs/sendora-license-server.md](docs/sendora-license-server.md); its public key goes into `src/license-key.js` (releases fail while it is empty).

## Install
Download from the **[Releases](https://github.com/AfinMuh/Murotal_Adzan/releases/latest)** page:
- **Windows**: `Mihrab-Setup-x.y.z.exe` (installer, **updates automatically**).
- **Linux**: `Mihrab-x.y.z-x86_64.AppImage` (`chmod +x`, then run) or `Mihrab-x.y.z-amd64.deb` (`sudo apt install ./…deb`); both update automatically.

The installer is not code-signed yet, so Windows SmartScreen may show a warning ("More info → Run anyway"). Also allow network access in the firewall so TVs/phones can open the public screen.

## Notes
- The time zone follows the computer's clock, so make sure the PC's time and time zone are correct.
- Audio files are played from their original location (they are not copied).
- The ✕ button hides the app to the tray; it keeps running. Quit from the tray menu.

## Automatic updates
The app checks [GitHub Releases](https://github.com/AfinMuh/Murotal_Adzan/releases) every 6 hours (first check 1 minute after opening). Updates download in the background and are **installed when the app is idle**: nothing playing and no adhan/schedule within the next 20 minutes. The app then reopens by itself. Settings and schedules are kept.
You can also check or install manually in **Settings → App updates**. There is also a field for your own update server, in case you stop using GitHub (a web folder containing `latest.yml` + the installer).

## Releasing a new version
1. Change `"version"` in `package.json` (e.g. `1.3.1` → `1.3.2`) and commit.
2. Create & push a tag with the same version prefixed by `v`:
   ```
   git tag v1.3.2
   git push origin main --tags
   ```
3. GitHub Actions (`.github/workflows/release.yml`) builds the .exe installer + AppImage/.deb and publishes them to Releases (about 10–15 minutes). Every installed PC then updates itself.

The tag version must always be **higher** than the previous one, and never delete `latest.yml` / `latest-linux.yml` from a Release.

## Development
```
npm install
npm start              # run
npm run dist:win       # build the .exe (on Windows)
npm run dist:linux     # build for Linux (on Linux, or via Docker electronuserland/builder:20)
npm run icon           # regenerate icons from assets/logo.svg
```
Automated test: set `SUARA_SELFTEST=1`, `SUARA_SELFTEST_DIR`, `SUARA_MEDIA`, `SUARA_OUT`, then run `npx electron . --disable-gpu`.

Translations live in `src/i18n.js` (one file for the app, public screen and phone panel). The keys are Indonesian sentences; untranslated text is shown in Indonesian. After adding or changing text, run `node tools/i18n-check.js` to list sentences that are missing an English/Arabic translation.
