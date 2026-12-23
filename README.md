# Baton — the shift handover, in twenty seconds

Baton is a mobile-first web app for people who hand responsibility to someone else at a shift change:
facility crews, plant operators, security, anyone who walks a round and has to tell the next person what
needs watching. You tap through your round on the phone; Baton compares each reading with your limits and
with the last round, keeps anything out of range open across shifts until it is resolved, and turns the whole
round into a one-screen **handover card** you can send as text or show full screen at shift change.

Built for **plus — Plus Mobile Hackathon** (Devpost, 18–24 December 2026) by **Park Hae Yong**. Solo entry.
All code and assets were written during the hackathon's building window (22 December 2026).

| What | Where |
|---|---|
| Live app | _deployed URL — added when the hackathon entry is submitted_ |
| Source | this repository, MIT (`LICENSE`) |
| Demo video | [Baton — the shift handover, in twenty seconds (2:30)](https://youtu.be/JMDM9I8MoPo) |

## Run it

No build step, no dependencies, no network calls.

```bash
# option A: open the file
open index.html                      # macOS  (xdg-open on Linux, double-click on Windows)

# option B: serve the folder (needed for the service worker / offline mode)
python3 -m http.server 8080          # then http://localhost:8080
```

To deploy, publish this folder as static files — GitHub Pages from the repository root, or Netlify Drop with
the repository root as the publish directory. The service worker (offline support) and PWA install prompt need
HTTPS or localhost; the app itself works from `file://` too.

**Try it in ten seconds:** on the first screen tap **Or open a sample handover** — three realistic boiler-house
shifts load — then go to **Round → Start round** and record a round yourself. Or press **Load a sample shift** on
the desktop side panel.

## What is in the box

```
index.html              the app shell, inline SVG icon sprite
styles.css              light "shift logbook" theme; rem type scale; large-text mode
engine.js               pure logic: readings, limits, issues, handover card + text (no DOM/storage/network)
app.js                  UI: three tabs (Round, Handover, Sheet), dialogs, glance mode, share/copy, persistence
sw.js                   service worker: caches the shell so a round works with no signal
manifest.webmanifest    installable PWA manifest
icons/                  app icons (drawn by tools/make_icons.py)
tests/                  engine.test.mjs · static_audit.mjs · run.sh
tools/                  make_icons.py · verify_ui.py · fonts.conf (capture-only)
docs/                   DEMO_SCRIPT.md · TEST_REPORT.md
deliverables/           Playwright screenshots (375×812 and 1440×900), verify_report.json, sample handover text
```

The whole app is six text files (~137 KB) plus icons; it ships **no libraries, no web fonts and no remote
requests** (the static audit fails the build if an external URL or network API appears).

## What it does

**Round sheet (Sheet tab).** A starter sheet — *Boiler house — daily round* — with 8 points drawn from real
boiler-room rounds: five numeric readings with limits (steam pressure 0.5–1.5 bar, supply water 60–80 °C,
flue gas max 220 °C, make-up tank 20–100 %, expansion tank 0.8–1.5 bar) and three checks (gauge glass,
circulation pump, gas leak alarm panel). Add, edit, reorder and delete points; each has a unit, lowest and
highest OK value, and a hint shown while you check it.

**A round (Round tab).** Tap **Start round**. Each point is one row with a state glyph and a progress ribbon.
Tap a point:
- a **reading** opens a big numeric field. As you type, Baton says *In range (0.5–1.5 bar)* or
  *Below min 0.5 bar by 0.1 bar* — and what that means: it will be logged for the next shift, it updates an
  open item, or it will close one. A note is optional.
- a **check** is two big buttons: *Looks fine* or *Something's off*. "Something's off" asks for a one-line note
  before it can be saved, so the next shift knows what to look for.
- **Skip this point** is explicit and shows as skipped on the handover.

**Issues that travel with the shift.** Anything out of range or marked off opens an item. It does **not**
disappear when the round ends. It stays open on every handover, marked *New this round* or *Carried for N
rounds*, with its note and how long it has been open, until someone closes it: a later round reading back in
range closes it automatically (with the before/after values), or you tap **Resolve** on the card with an
optional closing note. If you fix a mis-tapped reading inside the same round, the mistaken finding is simply
withdrawn.

**The handover (Handover tab).** Finishing a round lands on a stamped card built only from that round:
- a one-line status — *3 things need attention · for the next shift*, or *All clear · Nothing open for the
  next shift*;
- **Needs attention**: every open item, newest last, with value and limit (*0.4 bar, below min 0.5 bar*), the
  note, *New this round* / *Carried for 1 round*, and *open since 15:58 today*;
- **Changed since last round**: only meaningful moves — a reading that changed status, or moved by at least
  10 % of its range (e.g. *Steam pressure 0.8 bar → 0.4 bar ▼ 0.4*). A 1 °C wobble is left out;
- **Closed this round** and **Covered 8 of 8** (every point with its reading, fine, off or skipped).

**Share or show.** *Share handover* uses the phone's share sheet (Web Share) and falls back to copying a
plain-text message formatted for a team chat; *Copy as text* always copies it; *Show to next shift* turns the
card into a full-screen, high-contrast glance screen (dark, 40 px headline) meant to be read together across
the shift change.

**History.** Every finished round keeps its own card in *Past handovers*. A past card shows what was open at
the moment it was handed over, not today's issues. Past cards can be shared and shown, not resolved.

**Data.** Everything lives in this browser's `localStorage` (`baton.state.v1`). *Export* downloads a JSON
backup, *Import* restores one, *Reset everything* returns to the starter sheet. There is no account, no
server, no analytics and no sync between devices — the hand-off between two people is the shared text or the
shared screen.

**Offline / installable.** A service worker caches the shell on first load, so a reload with no signal still
opens the app with your data. On a phone, add it to the home screen to open it like an app (standalone
display, own icon).

## How the handover rules work

These are the decisions that shape the card; all of them are in `engine.js` and pinned by tests.

| Rule | What Baton does |
|---|---|
| Limits | inclusive: 0.5 and 1.5 are in range for 0.5–1.5 bar; a point may have only a min, only a max, or no limits |
| Reading parsing | accepts `1.2`, `1,2`, signs and a leading dot; rejects text, exponents and values over ±99999 |
| Opening an item | any out-of-range reading, or a check marked *Something's off*; a second finding on the same point updates the open item instead of duplicating it (an empty new note keeps the old one) |
| Closing an item | a later reading back in range (or a check that is fine) resolves it with the before/after values; *Resolve* on the card resolves it with a note; a finding opened and then corrected inside the same round is withdrawn silently |
| "Changed" threshold | a reading is listed when its status changed, or when it moved by ≥ 10 % of its range (max−min, or the single limit); any move for a point with no limits |
| Card status | *attention* while at least one item is open anywhere, otherwise *All clear* |
| Historical cards | an item is on a past card if it was opened before that round finished and was still open when it did; the finding is read from that round's own entry |
| Text handover | fixed layout: header, `NEEDS ATTENTION · n open` (or `ALL CLEAR — …`), items with note and time open, `CHANGED SINCE LAST ROUND`, `CLOSED THIS ROUND`, `COVERED x of y` (+ `· n skipped`) |

## Accessibility

- Text contrast is at least 4.5:1 for every pair in the palette (most are 6–15:1); control borders and the
  focus ring at least 3:1. The numbers are asserted in `tests/static_audit.mjs`.
- Every control is at least 44 × 44 px (measured in the browser walk-through and asserted statically).
- **Large** text size in Sheet → Settings grows the base size from 16 px to 18.5 px in rem units; the 375 px
  layout is checked with no horizontal overflow in both sizes.
- Zoom is never blocked (no `maximum-scale`, no `user-scalable=no`).
- Full keyboard path: Tab/Shift+Tab (trapped inside dialogs), Enter saves a reading, Escape closes dialogs
  and the glance screen, focus returns to the point you came from.
- Screen readers: landmarks, labelled dialogs (`aria-modal`, `role="alertdialog"` for confirmations), live
  regions for the reading verdict, progress and toasts, `aria-pressed` on choices, `aria-current` on the tab.
- Colour is never the only signal: every state has an icon and a word (Fine / Flagged / Skipped), and
  `prefers-reduced-motion` turns the stamp and sheet animations off.

## Test it

Needs Node 20+ and nothing else (no `npm install`):

```bash
./tests/run.sh          # same as: TZ=UTC node --test tests/engine.test.mjs tests/static_audit.mjs
```

44 tests pass: 28 engine tests (parsing, limits, the issue lifecycle, carried items, change threshold,
historical cards, the sample shift, persistence round-trip and rejection of corrupt or impossible saved
state, immutability, snapshot behaviour) and 16 static audits (English only, no external requests, pure
engine, zoom allowed, accessible markup, 44 px targets, every emitted action handled, escaping, contrast
ratios, size).

Browser walk-through and screenshots (needs Python + Playwright with a working Chromium):

```bash
python3 tools/verify_ui.py
```

It serves the folder on 127.0.0.1, runs the judge path on a 375 × 812 phone viewport (load the sample, start
a round, record readings and checks, finish, share, glance, resolve, history, add/edit/delete a point, rename,
large text, export, offline reload) and a 1440 × 900 desktop one, checks **68 assertions**, and rewrites
`deliverables/*.png`, `deliverables/verify_report.json` and `deliverables/handover_text_sample.txt`.
In this container Chromium needed the bundled system libraries:
`LD_LIBRARY_PATH=/workspace/tmp/pwlibs/usr/lib/x86_64-linux-gnu python3 tools/verify_ui.py`.

See `docs/TEST_REPORT.md` for the full result and the list of screenshots.

## Privacy

Baton has no backend. Round data, names and notes stay in this browser's `localStorage` and are never sent
anywhere; *Export* is the only way data leaves the device, and only when you tap it. Clearing site data or
*Reset everything* removes it.

## AI disclosure

AI coding assistants were used to help write, test and document the code. Every number shown on screen and
in these documents is produced by the code in this repository, and the test suites are the evidence. No AI
generated images are used: the icons are drawn by `tools/make_icons.py` and the UI icons are hand-written
inline SVG. The starter boiler-house sheet and the sample shift are original content written for this
project (from the kinds of checks done on a small boiler house), not copied from any third-party source.

## Licence

MIT — see `LICENSE`. No third-party code, fonts, images or data are included. The app icons were
pre-generated with Pillow (a build-time tool only, used under its own HPND licence; not shipped in the app).
