# Test report — Baton

Last run: **22 December 2026, 16:02 KST** (suites 16:02; browser walk-through 16:02:38).

| Suite | Command | Result |
|---|---|---|
| Engine + static audit | `./tests/run.sh` (`TZ=UTC node --test tests/engine.test.mjs tests/static_audit.mjs`) | **44 passed, 0 failed** (28 engine, 16 audit), 0.2 s |
| Browser walk-through | `python3 tools/verify_ui.py` | **68 passed, 0 failed**, 26 screenshots |

Full browser log: `deliverables/verify_report.json` (each check with pass/fail and detail).
Screenshots: `deliverables/*.png`. Copied handover text: `deliverables/handover_text_sample.txt`.

Environment: Node v24.24.0; Python 3.12 with Playwright; headless Chromium (`chromium_headless_shell`
1259) with the container's bundled libraries (`LD_LIBRARY_PATH=/workspace/tmp/pwlibs/usr/lib/x86_64-linux-gnu`).
The capture-only fontconfig in `tools/fonts.conf` maps the app's system font stack to Roboto / Liberation Mono
so screenshots do not fall back to a serif; it is not shipped in the app.

## 1. Engine suite (`tests/engine.test.mjs`, 28 tests)

Runs the shipped `engine.js` in Node — the same file the browser loads. `TZ=UTC` fixes the clock strings.

- **Readings and limits**: `parseReading` accepts plain numbers, comma decimals, signs, a leading dot and
  numbers; rejects blanks, text, `1.2.3`, exponents, inner spaces, over ±99999. `evaluateReading` treats
  limits as inclusive, names the gap (`Below min 0.5 bar by 0.1 bar`, `Above max 220 °C by 16 °C`,
  `Below min 20% by 2%`), handles single-sided and no-range points, and rounds away float noise. `rangeText`
  and `fmtValue` formats (`0.5–1.5 bar`, `max 220 °C`, `min 20%`, `46%`).
- **Clock text**: `formatClock`, `formatDay`, `formatDayLong`, `sinceText` for today / yesterday / older.
- **Escaping**: the five HTML-significant characters.
- **Sheet**: starter state (8 points: 5 readings, 3 checks; empty rounds and issues); `addPoint` validation
  and sequential ids, check points drop unit/limits; 30-point cap; `updatePoint` / `deletePoint` /
  `movePoint` immutability; `renameSheet` and `updateSettings` trim and bound input.
- **Round lifecycle**: a second active round is refused; finishing needs every point (`8 points are still to
  check.`); validation of readings, choices and the required note for an "off" check; an item opened and then
  corrected (or skipped) inside the same round is withdrawn; re-recording a point updates it without adding
  a second entry; `cancelRound` only removes an open round.
- **Two-round story** (the core behaviour, pinned in full): round 1 opens flue gas and expansion tank items;
  round 2 carries flue gas (*Carried for 1 round*), closes expansion automatically (*back in range at 0.9 bar
  (was 0.7 bar)*), opens steam pressure and circulation pump (*New this round*), keeps the old note when the
  new note is empty, lists only the two meaningful changes (status or ≥ 10 % of range), keeps the 46 → 52 %
  tank move out, counts 8 covered with 5 fine / 3 flagged, and produces the exact pasted text message.
- **All clear** round reads `All clear` / `Nothing open for the next shift` and `ALL CLEAR — nothing open for
  the next shift`, with no `NEEDS ATTENTION` line.
- **Skipped point**: still finishes, is named on the card (`Skipped`), count line becomes
  `COVERED 7 of 8 · 1 skipped`.
- **Historical cards**: a past card lists what was open when it was handed over — items opened later do not
  leak back, items resolved later still count as open then, and the finding is read from that round's entry
  (230 °C, not the later 236 °C).
- **Resolve**: closing note stored, default note when empty, second resolve and unknown id refused.
- **Sample shift**: 3 finished sample rounds, 1 open issue (flue gas, carried for one round), 1 resolved
  (expansion tank), latest card `1 thing needs attention`, 3 change lines, 1 closed line; the oldest round
  reads `All clear`.
- **Persistence**: serialize → load round-trip is identical; corrupt JSON, wrong version, non-array rounds,
  missing settings, empty string and states with two open rounds are rejected (`null` / invalid); sparse
  saved points are normalised with defaults.
- **Snapshots**: renaming or deleting a point later does not rewrite an issue's name or an old round's
  covered list.

## 2. Static audit (`tests/static_audit.mjs`, 16 tests)

- **English only**: no Hangul in any shipped text file; `<html lang="en">`, title and description set.
- **No external requests**: no remote URL (other than the SVG namespace) or network API in `index.html`,
  `styles.css`, `engine.js`, `app.js`; every `src`/`href` in the page is local and exists; the service worker
  only handles same-origin files and every asset in its list exists.
- **Installable PWA**: manifest name, short name, standalone, `start_url`, `lang`, 192 and 512 icons plus a
  maskable one, all files present.
- **Pure engine**: no `document`/`window`/`localStorage`/`navigator`, timers, network or `require`/`import`.
- **Zoom never blocked**: viewport has `width=device-width`, no `maximum-scale`, no `user-scalable=no`;
  `viewport-fit=cover` for the home indicator.
- **Large text**: `html[data-textsize="large"]` font-size rule and the script that sets it.
- **Accessible markup**: `<main>`, labelled `<nav>`, ≥ 25 aria attributes, `aria-modal`, `role="alertdialog"`,
  `role="alert"`, live regions, `aria-pressed`, `:focus-visible` outline, reduced-motion media query,
  `.sr-only`, Escape handling and a Tab trap.
- **Targets**: `.btn`, `.link-btn`, `.icon-btn`, `.icon-btn.sm`, `.tab`, `.point-row`, `.history-row`,
  `.choice`, `.seg`, `.btn-small`, `.btn-xl` all declare 44 px or more.
- **Actions**: every `data-action` the markup emits has a `case` in `app.js` (and at least 25 actions exist).
- **Escaping**: every render line that puts a point name, note, sheet name, preparer, issue name, change
  name or closing text into HTML goes through `esc(`.
- **Contrast (measured)**: 19 palette text pairs all ≥ 4.5:1 (e.g. ink on paper 13.9, muted on paper 5.6,
  warn on warn-soft 5.9, ok on ok-tint 6.3), 16 literal pairs (primary button 15.6, disabled button 4.9,
  placeholder 5.4, side panel 7.8–14.4, glance screen 6.4–13.5); borders and focus ring ≥ 3:1 (control
  border 3.4–3.8, focus ring 5.8).
- **Size and cleanliness**: text files under 150 KB, whole app with icons under 240 KB, no TODO/FIXME/lorem.
- **Anchors**: the page has every id the script looks for (`view`, `layer`, `toast`, `tab-badge`,
  `top-date`, `frame`).

## 3. Browser walk-through (`tools/verify_ui.py`, 68 checks)

A local HTTP server serves the folder; headless Chromium runs the judge path.

**Phone context — 375 × 812, DPR 2, touch, `en-US`, `Asia/Seoul`** (58 checks):

1. Title; first screen is *Today's round*; no horizontal overflow; touch targets ≥ 44 px.
2. Handover tab empty state (`No handover yet`); *Load a sample shift* asks first (`role="alertdialog"`),
   then the sample card appears: *1 thing needs attention*, flue gas carried, expansion closed.
3. Round tab lists the open item from last shift; **Start round** → *Round in progress*, 8 points, finish
   disabled until every point is done.
4. Steam pressure `0.4` → live `Below min 0.5 bar by 0.1 bar. This will be logged for the next shift.`;
   hint shown; note saved → row flagged.
5. Supply water `70` → live `In range (60–80 °C)`; saved.
6. Flue gas `236` → live `Above max 220 °C by 16 °C. Updates the open issue.`; the open-issue note from
   yesterday is shown in the dialog; saved.
7. A check (*Water level*) offers both choices; *Looks fine* saves.
8. *Circulation pump* → *Something's off* disables Save; typing a note enables it; saves.
9. Remaining points; finish enables; progress line reads *3 points flagged. Finish to hand over.*
10. **Finish round** → lands on Handover with `3 things need attention`; the three issues in order (flue gas,
    steam pressure, circulation pump); *New this round*; changes list holds the single meaningful change
    (steam pressure 0.8 → 0.4 bar); the stamp is on the card.
11. **Show to next shift** → dark glance overlay names all three issues; Escape closes it.
12. **Copy as text** → the clipboard begins `BATON HANDOVER · Boiler house — daily round`, contains
    `NEEDS ATTENTION · 3 open` and `CHANGED SINCE LAST ROUND`, ends `COVERED 8 of 8`; toast confirms;
    *Share handover* responds (in Chromium it copies, as it has no Web Share).
13. **Resolve** on steam pressure → drops to `2 things need attention`, item moves to *Closed this round*
    with its note, leaves *Needs attention*.
14. **Past handovers** lists 4; a past card has a *Latest* link and no Resolve buttons; back to latest works.
15. **Sheet tab**: 8 points; *Add point* (name, limits, unit, hint → switch to check → save) → 9 points; edit →
    delete asks first → confirm → 8 points; rename sheet; your name saved to `settings.preparer`.
16. **Large text**: no horizontal overflow on the sheet tab or the handover card at 375 px.
17. **Export**: downloads `baton-backup-2026-12-22.json`, version 1, 4 rounds.
18. **Offline**: the service worker is active; with the network turned off, a reload still renders the app
    and keeps the saved data (sheet renamed to *night round*).
19. No page errors and no console errors in the whole walk-through.

**Desktop context — 1440 × 900, DPR 1** (7 checks, plus the phone context's 3 shared-path checks): the side
panel is visible, the app sits in a 412 px phone-width frame, the side panel's *Load a sample shift* lands on
the handover card, and below 1060 px the side panel hides. No page or console errors.

## 4. What the walk-through cannot prove

- Real-device behaviour (iOS Safari Web Share sheet, home-screen install, safe-area insets, system fonts) is
  not exercised here — it was built for and should be checked on a phone before submission.
- The service worker is tested on `127.0.0.1` (a secure context); HTTPS hosting provides the same conditions.
- No automated screen-reader session was run; labels, roles and live regions are verified statically and in
  the accessibility tree only as far as Chromium exposes them.
