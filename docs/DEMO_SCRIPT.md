# Demo video script — Baton (3:00 limit, target 2:52)

**Produced video:** https://youtu.be/JMDM9I8MoPo — 2:30 (149.9 s), 1920×1080 30 fps H.264, English narration and burned-in captions, public on YouTube (2026-12-23). Recorded with Playwright from the real app; narration is a local Piper TTS voice (CC0); no BGM.

The page allows **up to 3 minutes** and judges review only the first 3 minutes. Aim for **2:50–2:58**.

## How to record

- **Picture**: 1920×1080, 16:9, 30 fps, H.264 MP4. The cleanest source is the app itself in a desktop browser
  at 1440×900 — the phone-width frame sits beside the explainer panel, which reads well on YouTube
  (`deliverables/30_desktop_home.png` and `31_desktop_handover.png` show the framing). Record the browser
  window (or use a Playwright video of the same flow), then cut to a real phone recording for the glove /
  one-hand moment if you want one.
- **No dead air**: keep every shot under ~6 s except the deliberate hold on the glance screen at 2:15.
- **Captions**: burn in English captions for every narration line (bottom-lower third), or upload an SRT.
  YouTube auto-captions are not enough for brand names like "Baton".
- **Audio**: your own voice, or a free TTS (e.g. TTSMaker, Adobe Firefly voice). No copyrighted music;
  if you want a bed, pick one from the YouTube Audio Library (attribution-free) at −22 dB under the voice.
- **No unverified numbers**: this script makes no statistical claim, so no citation is needed. Do not add a
  "X % of errors happen at handover" line unless you can cite a source on screen.
- **Truthfulness**: say plainly that everything runs in the browser and that the hand-off between two people
  is the text you send or the screen you share. Do not say "syncs across devices".

## Shot list

| Time | Picture (record this) | On-screen caption | Narration |
|---|---|---|---|
| 0:00–0:08 | Cold open: `deliverables/13_show_to_next_shift.png` look — the dark glance screen, full frame, slow 3 % push-in. | — | "Six in the morning. The round is done. Now comes the part nobody built an app for: handing it over." |
| 0:08–0:20 | Cut to the desktop home (`01_round_home.png` in the frame). Cursor hovers **Start round**. | **Baton** — the shift handover, in twenty seconds | "This is Baton. A mobile-first round log that turns a walk-around into one screen the next shift actually reads." |
| 0:20–0:38 | Click **Or open a sample handover** → confirm → the sample card (`04_handover_card_sample.png`). Point at: *1 thing needs attention*, Flue gas temperature *Carried for 1 round*, *Changed since last round*, *Closed this round*. | Issues that travel with the shift | "Any round is only half the story. The flue gas reading was high yesterday too — so it's still open, marked carried for one round, with the note and the time it was first seen. Expansion tank came back in range this morning, so it closed itself." |
| 0:38–0:52 | Tap **Round** → *Open from last shift* card → **Start round** (`07_round_started.png`). Show the ribbon and the open-issue line on Flue gas temperature. | One row per point · 8 points · about 5 minutes | "Start today's round. Eight points: five readings with limits, three checks. Anything still open from last shift is already waiting on the row it belongs to." |
| 0:52–1:12 | Tap **Steam pressure** → type `0.4` → the orange verdict appears (`08_reading_below_min.png`); add the note; **Save reading**. | Live against the limit | "Tap a point, type what you see. Zero point four bar — below minimum zero point five, by zero point one. Baton says what that means: it will be logged for the next shift. Add a line about what you saw and save." |
| 1:12–1:26 | **Flue gas temperature** → type `236` → *Updates the open issue*; save. Then **Circulation pump** → tap **Something's off** → Save stays disabled → type "Light knocking when it starts." → Save enables (`09_check_dialog.png`). | An unexplained flag is worse than none | "Flue gas is still over — it updates the open item instead of opening a second one. On a check, 'Something's off' keeps Save locked until there is a note. The next shift needs to know what to look for." |
| 1:26–1:40 | Finish the remaining points quickly (Supply 70, gauge glass Looks fine, gas panel Looks fine, Make-up 52, Expansion 0.9). Ribbon fills (`10_round_all_checked.png`). | 3 points flagged | "The rest takes seconds: in range, fine, fine, in range." |
| 1:40–1:52 | Tap **Finish round** → card lands with the **HANDED OVER** stamp (`11_handover_card_new.png`). Hold on *3 things need attention*. | The handover card | "Finish the round and Baton builds the handover: three things need attention — one carried, two new." |
| 1:52–2:08 | Scroll the card (`12_handover_card_new_bottom.png`). Point at *Changed since last round* (one line) and *Covered 8 of 8*. | Only the changes that matter | "Only what changed enough to care about is listed here — a status change, or a move of at least ten percent of the range. Everything else stays in the covered list, so you can trust it was checked." |
| 2:08–2:20 | Tap **Copy as text** → toast (`14_copy_toast.png`); show the pasted message on a chat-like background (`deliverables/handover_text_sample.txt`). Then tap **Show to next shift** → the glance screen (`13_show_to_next_shift.png`); hold 4 s. | Share as text · or show it full screen | "Send it as a short message for the team chat — or turn the phone round at the shift change. This is the glance screen: three things, big enough to read from across the table." |
| 2:20–2:32 | Escape → tap **Resolve** on Steam pressure → note "Gauge re-seated…" → card drops to *2 things need attention*, item moves under **Closed this round** (`15_resolve_dialog.png`). | Resolved by hand, with a note | "If you fix something during your shift, resolve it on the card with a closing note. It moves to closed, and the count comes down." |
| 2:32–2:42 | **Past handovers** (`16_past_handovers.png`) → open yesterday's card (`17_past_handover_card.png`) → back. | Every past handover keeps its own card | "Every past handover keeps its own card, and shows what was open when it went out — not today's list." |
| 2:42–2:52 | Sheet tab (`18_sheet.png`) → **Large** text (`20_large_text_sheet.png`, `21_large_text_card.png`) → briefly show the phone in airplane mode reloading (`22_offline_reload.png` as a cut-away). End card: dark screen with the icon and wordmark, "Baton — the shift handover, in twenty seconds". | Works offline · no account · large text · 44 px targets · WCAG AA contrast · built solo by Park Hae Yong for the Plus Mobile Hackathon | "It works with no signal, no account and no server — everything stays on the phone. Big text, large targets, measured contrast. Baton: the handover is the easiest part of the shift." |

Total: about 2:52.

## YouTube upload settings

- **Visibility**: Public (the rules say public YouTube video; unlisted is not public).
- **Title**: `Baton — the shift handover, in twenty seconds | Plus Mobile Hackathon demo`
- **Description**: paste the block below.
- **Audience**: "No, it's not made for kids". Category: Science & Technology. Language: English.
- **Tags**: `shift handover, mobile web app, PWA, offline web app, facility maintenance, industrial safety, accessibility, plus hackathon`
- **Thumbnail**: `deliverables/thumbnail_1280x720.png` (1280×720).

### Description block

```
Baton is a mobile-first round log that turns a facility walk-around into a one-screen handover —
what is open, what changed, what was covered. Works offline, no account, no server.

Try it: <LIVE URL>
Source (MIT): <REPO URL>

Built solo by Park Hae Yong for the plus — Plus Mobile Hackathon (Devpost), December 2026.
Chapters:
00:00 The handover problem
00:20 The handover card
00:38 Start a round
00:52 Readings against limits
01:12 Notes on what's off
01:40 Finish and hand over
02:08 Share as text / show to next shift
02:20 Resolve an item
02:32 Past handovers
02:42 Offline, large text, accessibility
02:46 What it is not

AI disclosure: AI coding assistants were used to help write, test and document the code.
All numbers shown are produced by the app and reproduced by the test suite in the repository.
```
