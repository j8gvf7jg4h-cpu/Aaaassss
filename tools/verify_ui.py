#!/usr/bin/env python3
"""Walk through Baton in headless Chromium and capture the gallery screenshots.

  python3 tools/verify_ui.py

Serves this folder on 127.0.0.1, runs the whole judge path on a 375x812 phone
viewport (and a 1440x900 desktop one), checks what happened, and writes:

  deliverables/verify_report.json      every check with pass/fail and detail
  deliverables/*.png                   screenshots of the real app
  deliverables/handover_text_sample.txt  the text the Share / Copy button puts on the clipboard

Exit code 0 only when every check passes. Needs playwright + a Chromium that can
start in this environment (see README: LD_LIBRARY_PATH may be needed here).
"""
from __future__ import annotations

import json
import os
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "deliverables"
OUT.mkdir(exist_ok=True)

os.environ.setdefault("FONTCONFIG_FILE", str(ROOT / "tools" / "fonts.conf"))

from playwright.sync_api import sync_playwright  # noqa: E402

SHOTS: list[str] = []
RESULTS: list[dict] = []


def check(name: str, cond, detail="") -> None:
    ok = bool(cond)
    RESULTS.append({"name": name, "ok": ok, "detail": str(detail)[:400]})
    print(("PASS  " if ok else "FAIL  ") + name + ((" :: " + str(detail)[:200]) if detail else ""))


def shot(page, name: str, toast: bool = False) -> None:
    if not toast:
        try:
            page.wait_for_function("() => !document.querySelector('#toast').classList.contains('show')", timeout=4500)
            page.wait_for_timeout(240)  # let the 160ms fade finish before the capture
        except Exception:
            pass
    page.screenshot(path=str(OUT / name))
    SHOTS.append(name)


def wait(ms: int) -> None:
    time.sleep(ms / 1000.0)


def free_port() -> int:
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


def start_server():
    port = free_port()
    proc = subprocess.Popen(
        [sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1"],
        cwd=str(ROOT), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    url = f"http://127.0.0.1:{port}/"
    for _ in range(50):
        try:
            urllib.request.urlopen(url, timeout=0.5).read(10)
            break
        except Exception:
            time.sleep(0.1)
    return proc, url


def no_horizontal_overflow(page) -> tuple[bool, str]:
    vals = page.evaluate("() => ({doc: document.documentElement.scrollWidth, win: window.innerWidth, view: document.querySelector('#view').scrollWidth, vclient: document.querySelector('#view').clientWidth})")
    ok = vals["doc"] <= vals["win"] and vals["view"] <= vals["vclient"]
    return ok, vals


def audit_touch_targets(page, label: str) -> None:
    boxes = page.evaluate("""() => {
        const els = Array.from(document.querySelectorAll('#view button, #view [data-action], .tabs button'))
          .filter(el => el.offsetParent !== null && !el.disabled);
        return els.map(el => {
          const r = el.getBoundingClientRect();
          return {tag: el.tagName, action: el.getAttribute('data-action') || el.dataset.tab || '', w: Math.round(r.width), h: Math.round(r.height)};
        });
    }""")
    bad = [b for b in boxes if b["h"] < 44 or b["w"] < 44]
    check(f"touch targets >= 44px ({label})", not bad, bad[:5] if bad else f"{len(boxes)} controls")


def run_mobile(browser, base: str) -> list[str]:
    errors: list[str] = []
    ctx = browser.new_context(
        viewport={"width": 375, "height": 812}, device_scale_factor=2,
        is_mobile=True, has_touch=True, locale="en-US", timezone_id="Asia/Seoul",
        permissions=["clipboard-read", "clipboard-write"],
    )
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    page.on("console", lambda m: errors.append("console: " + m.text) if m.type == "error" else None)

    page.goto(base + "index.html")
    page.wait_for_timeout(500)
    check("title is set", page.title() == "Baton — Shift Handover", page.title())
    check("first screen: Today's round", page.inner_text("#view-title") == "Today\u2019s round", page.inner_text("#view-title"))
    ok, vals = no_horizontal_overflow(page)
    check("375px: no horizontal overflow (home)", ok, vals)
    shot(page, "01_round_home.png")
    audit_touch_targets(page, "home")

    # --- handover tab, empty, then load the sample shift
    page.click('.tab[data-tab="handover"]')
    page.wait_for_timeout(200)
    check("handover empty state", "No handover yet" in page.inner_text("#view"))
    shot(page, "02_handover_empty.png")
    page.click('[data-action="load-sample"]')
    page.wait_for_timeout(200)
    check("load sample asks first", page.query_selector('[role="alertdialog"]') is not None)
    shot(page, "03_confirm_load_sample.png")
    page.click('[data-action="cf-yes"]')
    page.wait_for_timeout(400)
    check("sample handover card is shown", page.inner_text("#view-title") == "Boiler house — daily round", page.inner_text("#view-title"))
    check("sample card: one open item", "1 thing needs attention" in page.inner_text(".status"))
    check("sample card: carried issue named", "Flue gas temperature" in page.inner_text(".issue-list"))
    check("sample card: closed this round", "Expansion tank pressure" in page.inner_text(".closed-list"))
    shot(page, "04_handover_card_sample.png")
    page.evaluate("document.querySelector('#view').scrollTop = 99999")
    page.wait_for_timeout(150)
    shot(page, "05_handover_card_sample_bottom.png")
    page.evaluate("document.querySelector('#view').scrollTop = 0")

    # --- round tab: open item shown, start round
    page.click('.tab[data-tab="round"]')
    page.wait_for_timeout(200)
    check("round tab lists the open item from last shift", "Open from last shift" in page.inner_text("#view") and "Flue gas temperature" in page.inner_text("#view"))
    shot(page, "06_round_home_open_items.png")
    page.click('[data-action="start-round"]')
    page.wait_for_timeout(300)
    check("round in progress", "Round in progress" in page.inner_text("#view-title"))
    check("finish disabled until every point is done", page.is_disabled('[data-action="finish-round"]'))
    check("8 points on the starter sheet", page.eval_on_selector_all(".point-row", "els => els.length") == 8)
    shot(page, "07_round_started.png")

    # --- 1: steam pressure below minimum
    page.click('[data-action="open-point"][data-id="p-1"]')
    page.wait_for_timeout(250)
    page.fill("#reading-input", "0.4")
    page.wait_for_timeout(120)
    fb = page.inner_text("#reading-feedback")
    check("live feedback: below min", "Below min 0.5 bar by 0.1 bar" in fb, fb)
    check("reading dialog shows the hint", "Read the gauge at eye level" in page.inner_text(".dialog"))
    page.fill("#note-input", "Gauge needle sitting low. Pump sounds normal.")
    page.wait_for_timeout(100)
    shot(page, "08_reading_below_min.png")
    page.click("#dlg-save")
    page.wait_for_timeout(250)
    check("steam pressure row is flagged", "state-issue" in (page.get_attribute('[data-action="open-point"][data-id="p-1"]', "class") or ""))

    # --- 2: supply water temperature in range
    page.click('[data-action="open-point"][data-id="p-2"]')
    page.wait_for_timeout(200)
    page.fill("#reading-input", "70")
    page.wait_for_timeout(120)
    check("live feedback: in range", "In range (60–80 °C)" in page.inner_text("#reading-feedback"), page.inner_text("#reading-feedback"))
    page.click("#dlg-save")
    page.wait_for_timeout(200)

    # --- 3: flue gas still above max -> updates the carried issue
    page.click('[data-action="open-point"][data-id="p-3"]')
    page.wait_for_timeout(200)
    page.fill("#reading-input", "236")
    page.wait_for_timeout(120)
    fb = page.inner_text("#reading-feedback")
    check("live feedback: above max updates open issue", "Above max 220 °C by 16 °C" in fb and "Updates the open issue" in fb, fb)
    check("open-issue note from yesterday is shown", page.query_selector(".dlg-note.open-issue") is not None and "Open issue" in page.inner_text(".dlg-note.open-issue"), page.inner_text(".dlg-note.open-issue") if page.query_selector(".dlg-note.open-issue") else "missing")
    shot(page, "08b_reading_updates_open_issue.png")
    page.fill("#note-input", "Still above 220 after reset. Watch list.")
    page.click("#dlg-save")
    page.wait_for_timeout(200)

    # --- check point: looks fine
    page.click('[data-action="open-point"][data-id="p-4"]')
    page.wait_for_timeout(200)
    check("check dialog offers two choices", page.query_selector('[data-action="dlg-choice"][data-choice="ok"]') is not None)
    shot(page, "09_check_dialog.png")
    page.click('[data-action="dlg-choice"][data-choice="ok"]')
    page.wait_for_timeout(150)
    page.click("#dlg-save")
    page.wait_for_timeout(200)

    # --- check point: something's off needs a note
    page.click('[data-action="open-point"][data-id="p-5"]')
    page.wait_for_timeout(200)
    page.click('[data-action="dlg-choice"][data-choice="issue"]')
    page.wait_for_timeout(150)
    check("issue choice disables save until a note is typed", page.is_disabled("#dlg-save"))
    page.fill("#note-input", "Light knocking when it starts.")
    page.wait_for_timeout(100)
    check("save enabled once the note is typed", not page.is_disabled("#dlg-save"))
    page.click("#dlg-save")
    page.wait_for_timeout(200)

    # --- remaining points
    page.click('[data-action="open-point"][data-id="p-6"]')
    page.wait_for_timeout(150)
    page.click('[data-action="dlg-choice"][data-choice="ok"]')
    page.wait_for_timeout(120)
    page.click("#dlg-save")
    page.wait_for_timeout(150)
    page.click('[data-action="open-point"][data-id="p-7"]')
    page.wait_for_timeout(150)
    page.fill("#reading-input", "52")
    page.wait_for_timeout(100)
    page.click("#dlg-save")
    page.wait_for_timeout(150)
    page.click('[data-action="open-point"][data-id="p-8"]')
    page.wait_for_timeout(150)
    page.fill("#reading-input", "0.9")
    page.wait_for_timeout(100)
    page.click("#dlg-save")
    page.wait_for_timeout(200)

    check("finish enabled after all 8 points", not page.is_disabled('[data-action="finish-round"]'))
    check("progress line counts 3 flagged", "3 points flagged" in page.inner_text(".page-head .lede"), page.inner_text(".page-head .lede"))
    page.evaluate("document.querySelector('#view').scrollTop = 99999")
    page.wait_for_timeout(120)
    shot(page, "10_round_all_checked.png")
    page.evaluate("document.querySelector('#view').scrollTop = 0")

    # --- finish round -> handover card
    page.click('[data-action="finish-round"]')
    page.wait_for_timeout(500)
    check("finish lands on the handover tab", page.get_attribute('.tab[data-tab="handover"]', "aria-current") == "page")
    check("new card: 3 things need attention", "3 things need attention" in page.inner_text(".status"), page.inner_text(".status"))
    issue_names = page.eval_on_selector_all(".issue-name", "els => els.map(e => e.textContent)")
    check("new card lists the 3 issues", issue_names == ["Flue gas temperature", "Steam pressure", "Circulation pump"], issue_names)
    check("new card marks the new issues", "New this round" in page.inner_text(".issue-list"))
    ch_count = page.eval_on_selector_all(".change", "els => els.length")
    ch_text = page.inner_text(".change-list") if page.query_selector(".change-list") else ""
    check("new card shows meaningful changes vs last round", ch_count == 1 and "Steam pressure" in ch_text and "0.8 bar" in ch_text and "0.4 bar" in ch_text, (ch_count, ch_text))
    check("stamp is on the new card", page.query_selector(".stamp") is not None)
    shot(page, "11_handover_card_new.png")
    page.evaluate("document.querySelector('#view').scrollTop = 99999")
    page.wait_for_timeout(150)
    shot(page, "12_handover_card_new_bottom.png")
    page.evaluate("document.querySelector('#view').scrollTop = 0")
    ok, vals = no_horizontal_overflow(page)
    check("375px: no horizontal overflow (card)", ok, vals)
    audit_touch_targets(page, "handover card")

    # --- show to next shift
    page.click('[data-action="show-glance"]')
    page.wait_for_timeout(300)
    check("glance overlay opens", page.query_selector(".glance.attention") is not None)
    gtxt = page.inner_text(".glance")
    check("glance names the issues", "Flue gas temperature" in gtxt and "Steam pressure" in gtxt and "Circulation pump" in gtxt)
    shot(page, "13_show_to_next_shift.png")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    check("Escape closes the glance", page.query_selector(".glance") is None)

    # --- copy as text -> clipboard
    page.click('[data-action="copy-handover"]')
    page.wait_for_timeout(350)
    try:
        clip = page.evaluate("navigator.clipboard.readText()")
    except Exception as exc:  # pragma: no cover
        clip = ""
        print("clipboard read failed:", exc)
    (OUT / "handover_text_sample.txt").write_text(clip or "(clipboard not readable in this context)\n", encoding="utf-8")
    check("copied text starts with the handover header", clip.startswith("BATON HANDOVER · Boiler house — daily round"), clip[:80])
    check("copied text has NEEDS ATTENTION · 3 open", "NEEDS ATTENTION · 3 open" in clip, ("NEEDS ATTENTION · 3 open" in clip))
    check("copied text has CHANGED SINCE LAST ROUND", "CHANGED SINCE LAST ROUND" in clip)
    check("copied text ends with COVERED 8 of 8", clip.rstrip().endswith("COVERED 8 of 8"), clip[-60:])
    check("toast confirms the copy", "copied" in page.inner_text("#toast").lower(), page.inner_text("#toast"))
    shot(page, "14_copy_toast.png", toast=True)

    # --- share button (falls back to copy in Chromium)
    page.click('[data-action="share-handover"]')
    page.wait_for_timeout(300)
    check("share button responds", page.inner_text("#toast") != "")

    # --- resolve the steam pressure issue by hand
    page.locator(".issue-card").filter(has_text="Steam pressure").locator('[data-action="resolve-issue"]').click()
    page.wait_for_timeout(200)
    check("resolve dialog opens", page.query_selector('[role="dialog"]') is not None)
    shot(page, "15_resolve_dialog.png")
    page.fill("#rs-note", "Gauge re-seated, needle steady at 1.0 bar.")
    page.click('[data-action="rs-save"]')
    page.wait_for_timeout(350)
    check("resolving drops the count to 2", "2 things need attention" in page.inner_text(".status"), page.inner_text(".status"))
    check("resolved item moves to Closed this round", "Steam pressure" in page.inner_text(".closed-list") and "Gauge re-seated" in page.inner_text(".closed-list"), page.inner_text(".closed-list"))
    check("resolved item leaves Needs attention", "Steam pressure" not in (page.inner_text(".issue-list") if page.query_selector(".issue-list") else ""))

    # --- past handovers
    page.click('[data-action="open-history"]')
    page.wait_for_timeout(250)
    check("history lists 4 handovers", page.eval_on_selector_all(".history-row", "els => els.length") == 4, page.eval_on_selector_all(".history-row", "els => els.length"))
    shot(page, "16_past_handovers.png")
    rows = page.query_selector_all(".history-row")
    rows[1].click()  # yesterday's evening round
    page.wait_for_timeout(250)
    check("past card opens with a Latest link", page.query_selector('[data-action="back-latest"]') is not None)
    check("past card has no Resolve buttons", page.query_selector('[data-action="resolve-issue"]') is None)
    shot(page, "17_past_handover_card.png")
    page.click('[data-action="back-latest"]')
    page.wait_for_timeout(200)
    check("back to latest card", page.inner_text("#view-title") == "Boiler house — daily round")

    # --- sheet tab: add, edit, delete a point
    page.click('.tab[data-tab="sheet"]')
    page.wait_for_timeout(250)
    check("sheet tab lists 8 points", page.eval_on_selector_all(".sheet-row", "els => els.length") == 8)
    shot(page, "18_sheet.png")
    page.click('[data-action="add-point"]')
    page.wait_for_timeout(200)
    page.fill("#pt-name", "Standby pump")
    page.fill("#pt-min", "0.2")
    page.fill("#pt-max", "6.5")
    page.fill("#pt-unit", "bar")
    page.fill("#pt-hint", "Suction pressure on the standby unit.")
    page.wait_for_timeout(120)
    shot(page, "19_point_edit_dialog.png")
    page.click('[data-action="pt-kind"][data-kind="check"]')
    page.wait_for_timeout(150)
    page.fill("#pt-hint", "Listen for knocking, check the seal.")
    page.click('[data-action="pt-save"]')
    page.wait_for_timeout(300)
    check("added point appears on the sheet", "Standby pump" in page.inner_text(".sheet-list") and page.eval_on_selector_all(".sheet-row", "els => els.length") == 9)
    # edit -> delete it again
    names = page.eval_on_selector_all(".sheet-row .sheet-name", "els => els.map(e => e.textContent)")
    idx = names.index("Standby pump")
    page.click(f'.sheet-row:nth-child({idx + 1}) [data-action="edit-point"]')
    page.wait_for_timeout(200)
    page.click('[data-action="pt-delete"]')
    page.wait_for_timeout(200)
    check("delete asks first", page.query_selector('[role="alertdialog"]') is not None)
    page.click('[data-action="cf-yes"]')
    page.wait_for_timeout(300)
    check("point deleted", "Standby pump" not in page.inner_text(".sheet-list") and page.eval_on_selector_all(".sheet-row", "els => els.length") == 8)

    # rename the sheet
    page.click('[data-action="rename-sheet"]')
    page.wait_for_timeout(200)
    page.fill("#sheet-name-input", "Boiler house — night round")
    page.click('[data-action="rn-save"]')
    page.wait_for_timeout(300)
    check("sheet renamed", page.inner_text("#view-title") == "Boiler house — night round")

    # your name
    page.fill("#preparer", "Hae Yong")
    page.keyboard.press("Tab")
    page.wait_for_timeout(200)
    stored = page.evaluate("JSON.parse(localStorage.getItem('baton.state.v1')).settings")
    check("preparer name saved", stored.get("preparer") == "Hae Yong", stored)

    # large text
    page.click('[data-action="set-textsize"][data-v="large"]')
    page.wait_for_timeout(250)
    ok, vals = no_horizontal_overflow(page)
    check("large text: no horizontal overflow (sheet)", ok, vals)
    shot(page, "20_large_text_sheet.png")
    page.click('.tab[data-tab="handover"]')
    page.wait_for_timeout(250)
    ok, vals = no_horizontal_overflow(page)
    check("large text: no horizontal overflow (card)", ok, vals)
    shot(page, "21_large_text_card.png")
    page.click('.tab[data-tab="sheet"]')
    page.wait_for_timeout(200)
    page.click('[data-action="set-textsize"][data-v="standard"]')
    page.wait_for_timeout(200)

    # export
    with page.expect_download() as dl_info:
        page.click('[data-action="export-data"]')
    dl = dl_info.value
    dl_path = OUT / "_backup_check.json"
    dl.save_as(str(dl_path))
    backup = json.loads(dl_path.read_text(encoding="utf-8"))
    check("export downloads a Baton backup", dl.suggested_filename.startswith("baton-backup-") and backup.get("version") == 1 and len(backup.get("rounds", [])) == 4, dl.suggested_filename)
    dl_path.unlink(missing_ok=True)

    # offline: service worker serves the app after a reload with the network off
    try:
        state = page.evaluate("() => navigator.serviceWorker.ready.then(r => r.active ? r.active.state : 'none')")
        page.wait_for_timeout(600)
        check("service worker is active", state in ("activated", "activating"), state)
        ctx.set_offline(True)
        page.reload()
        page.wait_for_timeout(700)
        check("offline reload still renders the app", page.inner_text("#view-title") != "", page.inner_text("#view-title") if page.query_selector("#view-title") else "no title")
        check("offline reload kept the saved data", "night round" in page.inner_text("body"))
        shot(page, "22_offline_reload.png")
        ctx.set_offline(False)
    except Exception as exc:  # pragma: no cover
        check("offline reload still renders the app", False, repr(exc))

    check("no page errors or console errors (mobile)", not errors, errors[:6])
    ctx.close()
    return errors


def run_desktop(browser, base: str) -> None:
    errors: list[str] = []
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=1, locale="en-US", timezone_id="Asia/Seoul")
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    page.on("console", lambda m: errors.append("console: " + m.text) if m.type == "error" else None)
    page.goto(base + "index.html")
    page.wait_for_timeout(600)
    desk_box = page.query_selector(".desk").bounding_box()
    frame_box = page.query_selector(".frame").bounding_box()
    check("desktop: side panel is visible", desk_box is not None and desk_box["width"] > 300, desk_box)
    check("desktop: app sits in a phone-width frame", frame_box is not None and 380 <= frame_box["width"] <= 440, frame_box)
    shot(page, "30_desktop_home.png")
    # the side panel's own button loads the sample, then the frame shows the card
    page.click('.desk [data-action="load-sample"]')
    page.wait_for_timeout(250)
    page.click('[data-action="cf-yes"]')
    page.wait_for_timeout(500)
    check("desktop: side-panel sample button lands on the handover card", "1 thing needs attention" in page.inner_text(".status"))
    shot(page, "31_desktop_handover.png")
    # a narrower laptop hides the side panel
    page.set_viewport_size({"width": 1024, "height": 768})
    page.wait_for_timeout(200)
    hidden = page.evaluate("getComputedStyle(document.querySelector('.desk')).display === 'none'")
    check("desktop: side panel hides below 1060px", hidden)
    shot(page, "32_desktop_narrow.png")
    check("no page errors or console errors (desktop)", not errors, errors[:6])
    ctx.close()


def main() -> int:
    proc, base = start_server()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            run_mobile(browser, base)
            run_desktop(browser, base)
            browser.close()
    finally:
        proc.terminate()

    failed = [r for r in RESULTS if not r["ok"]]
    report = {
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "passed": len(RESULTS) - len(failed),
        "failed": len(failed),
        "checks": RESULTS,
        "screenshots": SHOTS,
    }
    (OUT / "verify_report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\n{len(RESULTS) - len(failed)} passed, {len(failed)} failed, {len(SHOTS)} screenshots")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
