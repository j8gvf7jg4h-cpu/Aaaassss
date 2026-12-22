// Baton engine tests — run with:  TZ=UTC node --test tests/engine.test.mjs tests/static_audit.mjs
// (or ./tests/run.sh). Uses only node:test and node:assert. TZ=UTC keeps the formatted clock strings predictable.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const E = require("../engine.js");

const T0 = "2026-12-20T00:00:00.000Z";

function fresh() {
  return E.defaultState(T0);
}

function start(state, iso) {
  const res = E.startRound(state, iso);
  assert.equal(res.ok, true, res.error);
  return { state: res.state, roundId: res.roundId };
}

function rec(state, roundId, pointId, input, iso) {
  const res = E.recordEntry(state, roundId, pointId, input, iso);
  assert.equal(res.ok, true, res.error);
  return res;
}

function fillRound(state, roundId, baseIso, values) {
  const hour = 3600 * 1000;
  const t = Date.parse(baseIso);
  const pts = state.sheet.points;
  let s = state;
  pts.forEach((p, i) => {
    const at = new Date(t + Math.round((i + 1) * 60 * 1000)).toISOString();
    const v = values[p.id] !== undefined ? values[p.id] : (p.kind === "check" ? { choice: "ok" } : { value: String((p.min ?? 0) + ((p.max ?? 10) - (p.min ?? 0)) / 2) });
    const input = p.kind === "check" ? { choice: v.choice || "ok", note: v.note || "" } : { value: v.value !== undefined ? v.value : v, note: v.note || "" };
    s = rec(s, roundId, p.id, input, at).state;
  });
  return s;
}

/* ------------------------------------------------------------------ */
/* readings, limits, text                                              */
/* ------------------------------------------------------------------ */

test("parseReading accepts plain numbers, comma decimals and signs", () => {
  assert.deepEqual(E.parseReading("1.2"), { ok: true, value: 1.2 });
  assert.deepEqual(E.parseReading(" 0,4 "), { ok: true, value: 0.4 });
  assert.deepEqual(E.parseReading("-3"), { ok: true, value: -3 });
  assert.deepEqual(E.parseReading(".5"), { ok: true, value: 0.5 });
  assert.deepEqual(E.parseReading("+2"), { ok: true, value: 2 });
  assert.deepEqual(E.parseReading(1.23456), { ok: true, value: 1.235 });
});

test("parseReading rejects text, blanks, exponents and absurd values", () => {
  for (const bad of ["", "  ", "abc", "1.2.3", "1e3", "1 2", "--4", "100000", NaN, Infinity]) {
    const r = E.parseReading(bad);
    assert.equal(r.ok, false, `should reject ${JSON.stringify(bad)}`);
    assert.equal(typeof r.error, "string");
  }
  assert.equal(E.parseReading("100000").error, "That number is too large.");
});

test("evaluateReading: limits are inclusive and messages name the gap", () => {
  const steam = { unit: "bar", min: 0.5, max: 1.5 };
  assert.deepEqual(E.evaluateReading(steam, 1.0), { status: "ok", relation: "in", message: "In range (0.5–1.5 bar)" });
  assert.equal(E.evaluateReading(steam, 0.5).status, "ok");
  assert.equal(E.evaluateReading(steam, 1.5).status, "ok");
  assert.deepEqual(E.evaluateReading(steam, 0.4), { status: "issue", relation: "below", message: "Below min 0.5 bar by 0.1 bar" });
  assert.deepEqual(E.evaluateReading(steam, 1.8), { status: "issue", relation: "above", message: "Above max 1.5 bar by 0.3 bar" });

  const flue = { unit: "°C", min: null, max: 220 };
  assert.equal(E.evaluateReading(flue, 236).message, "Above max 220 °C by 16 °C");

  const tank = { unit: "%", min: 20, max: null };
  assert.equal(E.evaluateReading(tank, 18).message, "Below min 20% by 2%");

  const open = { unit: "rpm", min: null, max: null };
  assert.deepEqual(E.evaluateReading(open, 1500), { status: "ok", relation: "none", message: "Logged (no range set)" });
});

test("evaluateReading rounds away floating point noise", () => {
  const res = E.evaluateReading({ unit: "bar", min: 0.5, max: 1.5 }, 0.4);
  assert.equal(res.message, "Below min 0.5 bar by 0.1 bar");
  assert.equal(E.evaluateReading({ unit: "°C", min: null, max: 220 }, 220.1).message, "Above max 220 °C by 0.1 °C");
});

test("rangeText and fmtValue", () => {
  assert.equal(E.rangeText({ unit: "bar", min: 0.5, max: 1.5 }), "0.5–1.5 bar");
  assert.equal(E.rangeText({ unit: "°C", min: null, max: 220 }), "max 220 °C");
  assert.equal(E.rangeText({ unit: "%", min: 20, max: null }), "min 20%");
  assert.equal(E.rangeText({ unit: "", min: null, max: null }), "no range");
  assert.equal(E.fmtValue(46, "%"), "46%");
  assert.equal(E.fmtValue(0.4, "bar"), "0.4 bar");
  assert.equal(E.fmtValue(70, "°C"), "70 °C");
  assert.equal(E.formatNumber(1.0), "1");
  assert.equal(E.formatNumber(-0.0001), "0");
});

test("clock and day formatting", () => {
  assert.equal(E.formatClock("2026-12-22T15:52:00.000Z"), "15:52");
  assert.equal(E.formatDay("2026-12-22T15:52:00.000Z"), "Tue 22 Dec");
  assert.equal(E.formatDayLong("2026-12-22T15:52:00.000Z"), "Tue 22 Dec 2026");
  assert.equal(E.sinceText("2026-12-21T20:03:00.000Z", "2026-12-22T15:52:00.000Z"), "since yesterday 20:03");
  assert.equal(E.sinceText("2026-12-22T09:05:00.000Z", "2026-12-22T15:52:00.000Z"), "since 09:05 today");
  assert.equal(E.sinceText("2026-12-20T19:52:00.000Z", "2026-12-22T15:52:00.000Z"), "since Sun 20 Dec 19:52");
});

test("escapeHtml neutralises the five characters that matter", () => {
  assert.equal(E.escapeHtml(`<img src=x onerror="a&'b">`), "&lt;img src=x onerror=&quot;a&amp;&#39;b&quot;&gt;");
  assert.equal(E.escapeHtml(null), "");
});

/* ------------------------------------------------------------------ */
/* state, sheet, settings                                             */
/* ------------------------------------------------------------------ */

test("defaultState starts with the 8-point boiler house sheet and nothing else", () => {
  const s = fresh();
  assert.equal(s.version, 1);
  assert.equal(s.sheet.points.length, 8);
  assert.deepEqual(s.rounds, []);
  assert.deepEqual(s.issues, []);
  assert.equal(E.activeRound(s), null);
  assert.equal(E.latestFinishedRound(s), null);
  assert.equal(s.sheet.points.filter((p) => p.kind === "reading").length, 5);
  assert.equal(s.sheet.points.filter((p) => p.kind === "check").length, 3);
});

test("addPoint validates and assigns sequential ids", () => {
  let s = fresh();
  let res = E.addPoint(s, { name: "", kind: "reading" }, T0);
  assert.equal(res.ok, false);
  assert.equal(res.error, "Give the point a name.");
  res = E.addPoint(s, { name: "Stack draft", kind: "reading", unit: "Pa", min: "30", max: "20" }, T0);
  assert.equal(res.ok, false);
  assert.equal(res.error, "Minimum must be below maximum.");
  res = E.addPoint(s, { name: "Stack draft", kind: "reading", unit: "Pa", min: "abc", max: "20" }, T0);
  assert.equal(res.ok, false);
  assert.match(res.error, /^Minimum: /);
  res = E.addPoint(s, { name: "Stack draft", kind: "reading", unit: "Pa", min: "20", max: "60", hint: "  Probe   port  " }, T0);
  assert.equal(res.ok, true);
  assert.equal(res.pointId, "p-9");
  s = res.state;
  const added = E.pointById(s, "p-9");
  assert.deepEqual(added, { id: "p-9", name: "Stack draft", kind: "reading", unit: "Pa", min: 20, max: 60, hint: "Probe port" });
  // a check-only point keeps no limits or unit
  res = E.addPoint(s, { name: "Door seal", kind: "check", unit: "bar", min: "1", max: "2" }, T0);
  assert.equal(res.pointId, "p-10");
  assert.deepEqual(E.pointById(res.state, "p-10"), { id: "p-10", name: "Door seal", kind: "check", unit: "", min: null, max: null, hint: "" });
});

test("a round sheet is capped at 30 points", () => {
  let s = fresh();
  for (let k = 0; k < 22; k++) {
    const res = E.addPoint(s, { name: "Extra " + k, kind: "check" }, T0);
    assert.equal(res.ok, true, res.error);
    s = res.state;
  }
  assert.equal(s.sheet.points.length, 30);
  const over = E.addPoint(s, { name: "One too many", kind: "check" }, T0);
  assert.equal(over.ok, false);
  assert.match(over.error, /up to 30 points/);
});

test("updatePoint, deletePoint and movePoint change the sheet immutably", () => {
  const s = fresh();
  const before = JSON.stringify(s);
  const up = E.updatePoint(s, "p-1", { name: "Steam pressure", kind: "reading", unit: "bar", min: "0.6", max: "1.4", hint: "Gauge at eye level" }, T0);
  assert.equal(up.ok, true);
  assert.equal(E.pointById(up.state, "p-1").min, 0.6);
  assert.equal(JSON.stringify(s), before, "original state must not change");
  assert.equal(E.updatePoint(s, "p-404", { name: "x", kind: "check" }, T0).ok, false);

  const moved = E.movePoint(s, "p-3", "up");
  assert.deepEqual(moved.sheet.points.map((p) => p.id).slice(0, 3), ["p-1", "p-3", "p-2"]);
  assert.deepEqual(E.movePoint(s, "p-1", "up").sheet.points.map((p) => p.id), s.sheet.points.map((p) => p.id));
  assert.deepEqual(E.movePoint(s, "p-8", "down").sheet.points.map((p) => p.id), s.sheet.points.map((p) => p.id));

  const del = E.deletePoint(s, "p-2");
  assert.equal(del.ok, true);
  assert.equal(del.state.sheet.points.length, 7);
  assert.equal(E.pointById(del.state, "p-2"), null);
  assert.equal(s.sheet.points.length, 8);
});

test("renameSheet and updateSettings trim and bound their input", () => {
  const s = fresh();
  assert.equal(E.renameSheet(s, "   ", T0).ok, false);
  const renamed = E.renameSheet(s, "  Night round — boiler house  ", T0);
  assert.equal(renamed.state.sheet.name, "Night round — boiler house");
  const set = E.updateSettings(s, { preparer: "  Hae Yong  ", textSize: "large" });
  assert.equal(set.settings.preparer, "Hae Yong");
  assert.equal(set.settings.textSize, "large");
  assert.equal(E.updateSettings(s, { textSize: "huge" }).settings.textSize, "standard");
  assert.equal(E.updateSettings(s, { preparer: "x".repeat(80) }).settings.preparer.length, E.MAX_PREPARER);
});

/* ------------------------------------------------------------------ */
/* rounds, issues, handover                                           */
/* ------------------------------------------------------------------ */

function twoRoundStory() {
  // Round 1 (21 Dec 06:00 UTC): flue gas too hot and expansion tank low -> two open items.
  let s = fresh();
  let r = start(s, "2026-12-21T06:00:00.000Z");
  s = r.state;
  const r1 = r.roundId;
  s = fillRound(s, r1, "2026-12-21T06:00:00.000Z", {
    "p-1": { value: "0.9" },
    "p-2": { value: "71" },
    "p-3": { value: "230", note: "Climbing through the round." },
    "p-4": { choice: "ok" },
    "p-5": { choice: "ok" },
    "p-6": { choice: "ok" },
    "p-7": { value: "46" },
    "p-8": { value: "0.7", note: "Needle below the green band." }
  });
  const f1 = E.finishRound(s, r1, "2026-12-21T06:40:00.000Z");
  assert.equal(f1.ok, true, f1.error);
  s = f1.state;

  // Round 2 (22 Dec 06:00 UTC): steam low and pump knocking are new; flue still hot (carried);
  // expansion is back in range and closes its issue.
  r = start(s, "2026-12-22T06:00:00.000Z");
  s = r.state;
  const r2 = r.roundId;
  s = fillRound(s, r2, "2026-12-22T06:00:00.000Z", {
    "p-1": { value: "0.4", note: "Gauge needle sitting low." },
    "p-2": { value: "70" },
    "p-3": { value: "236", note: "" },
    "p-4": { choice: "ok" },
    "p-5": { choice: "issue", note: "Light knocking when it starts." },
    "p-6": { choice: "ok" },
    "p-7": { value: "52" },
    "p-8": { value: "0.9" }
  });
  const f2 = E.finishRound(s, r2, "2026-12-22T06:45:00.000Z");
  assert.equal(f2.ok, true, f2.error);
  s = f2.state;
  return { state: s, r1, r2 };
}

test("startRound refuses a second active round and finishRound needs every point", () => {
  let s = fresh();
  let r = start(s, "2026-12-21T06:00:00.000Z");
  s = r.state;
  const again = E.startRound(s, "2026-12-21T06:05:00.000Z");
  assert.equal(again.ok, false);
  assert.equal(again.error, "A round is already in progress.");
  const early = E.finishRound(s, r.roundId, "2026-12-21T06:10:00.000Z");
  assert.equal(early.ok, false);
  assert.equal(early.error, "8 points are still to check.");
  // a 6-point round gives the plural-free message
  let s2 = fresh();
  s2 = E.deletePoint(s2, "p-6").state;
  s2 = E.deletePoint(s2, "p-7").state;
  const r2 = start(s2, "2026-12-21T06:00:00.000Z");
  assert.equal(E.finishRound(r2.state, r2.roundId, "2026-12-21T06:10:00.000Z").error, "6 points are still to check.");
  assert.equal(E.finishRound(E.cancelRound(r2.state, r2.roundId), r2.roundId, "2026-12-21T06:10:00.000Z").ok, false);
});

test("recordEntry validates readings and notes", () => {
  let s = fresh();
  const r = start(s, "2026-12-21T06:00:00.000Z");
  s = r.state;
  assert.equal(E.recordEntry(s, r.roundId, "p-1", { value: "abc" }, "2026-12-21T06:01:00.000Z").ok, false);
  assert.equal(E.recordEntry(s, r.roundId, "p-1", { value: "" }, "2026-12-21T06:01:00.000Z").ok, false);
  // check points need a choice, and a note when something is off
  let res = E.recordEntry(s, r.roundId, "p-4", {}, "2026-12-21T06:01:00.000Z");
  assert.equal(res.ok, false);
  assert.equal(res.error, "Choose Looks fine or Something's off.");
  res = E.recordEntry(s, r.roundId, "p-4", { choice: "issue", note: "   " }, "2026-12-21T06:01:00.000Z");
  assert.equal(res.ok, false);
  assert.equal(res.error, "Add a short note so the next shift knows what to look for.");
  res = E.recordEntry(s, r.roundId, "p-5", { choice: "issue", note: "Knocking on start" }, "2026-12-21T06:01:00.000Z");
  assert.equal(res.ok, true);
  assert.equal(res.outcome.createdIssue, true);
  assert.equal(res.state.issues.length, 1);
  assert.equal(res.state.issues[0].note, "Knocking on start");
  assert.equal(E.recordEntry(s, r.roundId, "p-404", { value: "1" }, "2026-12-21T06:01:00.000Z").ok, false);
  assert.equal(E.recordEntry(s, "r-404", { value: "1" }, "2026-12-21T06:01:00.000Z").ok, false);
});

test("an issue opened earlier in the same round is withdrawn when the point is corrected", () => {
  let s = fresh();
  const r = start(s, "2026-12-21T06:00:00.000Z");
  s = r.state;
  let res = rec(s, r.roundId, "p-1", { value: "0.2" }, "2026-12-21T06:01:00.000Z");
  s = res.state;
  assert.equal(s.issues.length, 1);
  const created = s.issues[0].id;
  res = rec(s, r.roundId, "p-1", { value: "1.0" }, "2026-12-21T06:02:00.000Z");
  s = res.state;
  assert.equal(s.issues.length, 0, "the mistaken finding is withdrawn, not resolved");
  assert.equal(res.outcome.closedIssue.id, created);
  assert.equal(res.outcome.closedIssue.withdrawn, true);
  // skipping the point also withdraws a same-round finding
  res = rec(s, r.roundId, "p-1", { value: "0.2" }, "2026-12-21T06:03:00.000Z");
  s = res.state;
  assert.equal(s.issues.length, 1);
  const skip = E.skipPoint(s, r.roundId, "p-1", "2026-12-21T06:04:00.000Z");
  assert.equal(skip.ok, true);
  assert.equal(skip.state.issues.length, 0);
  assert.equal(skip.state.rounds[0].entries["p-1"].status, "skipped");
  assert.equal(E.progress(skip.state, skip.state.rounds[0]).skipped, 1);
});

test("two rounds: open items carry, close on a range reading, and a handover card tells the story", () => {
  const { state: s, r1, r2 } = twoRoundStory();
  assert.equal(E.activeRound(s), null);
  assert.equal(E.latestFinishedRound(s).id, r2);

  const card1 = E.buildHandover(s, r1, "2026-12-21T06:40:00.000Z", { historical: true });
  assert.equal(card1.status, "attention");
  assert.equal(card1.headline, "2 things need attention");
  assert.equal(card1.subline, "for the next shift");
  assert.deepEqual(card1.open.map((o) => o.name), ["Flue gas temperature", "Expansion tank pressure"]);
  assert.deepEqual(card1.open.map((o) => o.carryText), ["New this round", "New this round"]);
  assert.equal(card1.open[0].detail, "230 °C, above max 220 °C");
  assert.equal(card1.open[1].detail, "0.7 bar, below min 0.8 bar");
  assert.equal(card1.open[0].sinceText, "since 06:03 today");
  assert.equal(card1.changes.length, 0);
  assert.equal(card1.closed.length, 0);
  assert.equal(card1.hasPrev, false);
  assert.equal(card1.isLatest, false);

  const card2 = E.buildHandover(s, r2, "2026-12-22T06:45:00.000Z");
  assert.equal(card2.status, "attention");
  assert.equal(card2.headline, "3 things need attention");
  assert.equal(card2.isLatest, true);
  assert.deepEqual(card2.open.map((o) => o.name), ["Flue gas temperature", "Steam pressure", "Circulation pump"]);
  assert.deepEqual(card2.open.map((o) => o.carryText), ["Carried for 1 round", "New this round", "New this round"]);
  assert.equal(card2.open[0].detail, "236 °C, above max 220 °C");
  assert.equal(card2.open[0].note, "Climbing through the round.", "an empty new note keeps the old one");
  assert.equal(card2.open[0].sinceText, "since yesterday 06:03");
  assert.equal(card2.open[1].detail, "0.4 bar, below min 0.5 bar");
  assert.equal(card2.open[2].detail, "Something's off");
  assert.equal(card2.open[2].note, "Light knocking when it starts.");

  // changes: only what moved by 10% of the span or changed status
  assert.deepEqual(card2.changes.map((c) => c.name), ["Steam pressure", "Expansion tank pressure"]);
  assert.equal(card2.changes[0].text, "Steam pressure 0.9 bar → 0.4 bar (down 0.5)");
  assert.equal(card2.changes[1].text, "Expansion tank pressure 0.7 bar → 0.9 bar (up 0.2)");
  assert.equal(card2.changes[1].direction, "up");
  assert.equal(card2.changes[1].deltaText, "0.2");
  assert.ok(!card2.changes.some((c) => c.name === "Flue gas temperature"), "still flagged at both ends and only 6 °C apart: it is already in Needs attention");
  assert.ok(!card2.changes.some((c) => c.name === "Make-up water tank level"), "46 -> 52 is under 10% of the 20-100 span");
  assert.ok(!card2.changes.some((c) => c.name === "Supply water temperature"), "71 -> 70 is under 10% of the 60-80 span");

  assert.deepEqual(card2.closed, [{ issueId: "i-2", name: "Expansion tank pressure", text: "back in range at 0.9 bar (was 0.7 bar)" }]);
  assert.deepEqual(card2.counts, { total: 8, ok: 5, issue: 3, skipped: 0, checked: 8 });
  assert.deepEqual(card2.covered.map((c) => c.status), ["issue", "ok", "issue", "ok", "issue", "ok", "ok", "ok"]);
  assert.equal(card2.covered[0].readingText, "0.4 bar");
  assert.equal(card2.covered[3].readingText, "Fine");
  assert.equal(card2.covered[6].readingText, "52%");
});

test("handoverText is a paste-ready message for the team chat", () => {
  const { state: s, r2 } = twoRoundStory();
  const card = E.buildHandover(s, r2, "2026-12-22T06:45:00.000Z");
  const text = E.handoverText(card);
  const lines = text.split("\n");
  assert.equal(lines[0], "BATON HANDOVER · Boiler house — daily round");
  assert.equal(lines[1], "Tue 22 Dec 2026, 06:45");
  assert.ok(text.includes("\nNEEDS ATTENTION · 3 open\n"));
  assert.ok(text.includes('1. Flue gas temperature — 236 °C, above max 220 °C (carried for 1 round)\n   "Climbing through the round."\n   Open since yesterday 06:03\n'));
  assert.ok(text.includes("2. Steam pressure — 0.4 bar, below min 0.5 bar (new this round)"));
  assert.ok(text.includes("3. Circulation pump — Something's off (new this round)"));
  assert.ok(text.includes("CHANGED SINCE LAST ROUND\n- Steam pressure: 0.9 bar → 0.4 bar (down 0.5)\n"));
  assert.ok(text.includes("CLOSED THIS ROUND\n- Expansion tank pressure — back in range at 0.9 bar (was 0.7 bar)\n"));
  assert.ok(text.endsWith("\nCOVERED 8 of 8"));
  assert.equal(E.handoverText(null), "");
});

test("an all-clear round reads as one calm line", () => {
  let s = fresh();
  const r = start(s, "2026-12-21T06:00:00.000Z");
  s = fillRound(r.state, r.roundId, "2026-12-21T06:00:00.000Z", {
    "p-1": { value: "1.0" }, "p-2": { value: "70" }, "p-3": { value: "200" },
    "p-4": { choice: "ok" }, "p-5": { choice: "ok" }, "p-6": { choice: "ok" },
    "p-7": { value: "50" }, "p-8": { value: "1.0" }
  });
  s = E.finishRound(s, r.roundId, "2026-12-21T06:30:00.000Z").state;
  const card = E.buildHandover(s, r.roundId, "2026-12-21T06:30:00.000Z");
  assert.equal(card.status, "clear");
  assert.equal(card.headline, "All clear");
  assert.equal(card.subline, "Nothing open for the next shift");
  assert.deepEqual(card.open, []);
  const text = E.handoverText(card);
  assert.ok(text.includes("ALL CLEAR — nothing open for the next shift"));
  assert.ok(!text.includes("NEEDS ATTENTION"));
  assert.ok(text.endsWith("COVERED 8 of 8"));
});

test("a skipped point finishes the round and is named on the card and in the text", () => {
  const { state: s0, r2: _ } = twoRoundStory();
  let s = s0;
  const r = start(s, "2026-12-23T06:00:00.000Z");
  s = r.state;
  s = fillRound(s, r.roundId, "2026-12-23T06:00:00.000Z", {
    "p-1": { value: "1.0" }, "p-2": { value: "70" }, "p-3": { value: "200" },
    "p-4": { choice: "ok" }, "p-5": { choice: "issue", note: "Still knocking." }, "p-6": { choice: "ok" },
    "p-7": { value: "50" }, "p-8": { value: "1.0" }
  });
  s = E.skipPoint(s, r.roundId, "p-2", "2026-12-23T06:10:00.000Z").state;
  const fin = E.finishRound(s, r.roundId, "2026-12-23T06:30:00.000Z");
  assert.equal(fin.ok, true, fin.error);
  s = fin.state;
  const card = E.buildHandover(s, r.roundId, "2026-12-23T06:30:00.000Z");
  assert.deepEqual(card.counts, { total: 8, ok: 6, issue: 1, skipped: 1, checked: 7 });
  assert.equal(card.covered[1].status, "skipped");
  assert.equal(card.covered[1].readingText, "Skipped");
  assert.deepEqual(card.closed.map((c) => c.name).sort(), ["Flue gas temperature", "Steam pressure"]);
  assert.equal(card.open.length, 1);
  assert.equal(card.open[0].name, "Circulation pump");
  assert.equal(card.open[0].carryText, "Carried for 1 round");
  const text = E.handoverText(card);
  assert.ok(text.endsWith("COVERED 7 of 8 · 1 skipped"));
});

test("historical cards show what was open when that round was handed over", () => {
  const { state: s, r1, r2 } = twoRoundStory();
  const old = E.buildHandover(s, r1, "2026-12-22T06:45:00.000Z", { historical: true });
  // At 06:40 on 21 Dec: flue and expansion were open. Steam and pump were not yet found.
  assert.deepEqual(old.open.map((o) => o.name), ["Flue gas temperature", "Expansion tank pressure"]);
  assert.ok(old.open.every((o) => o.isNew));
  assert.equal(old.closed.length, 0);
  assert.equal(old.isLatest, false);
  // The latest round is unchanged by the flag once it is current.
  const latest = E.buildHandover(s, r2, "2026-12-22T06:45:00.000Z");
  assert.equal(latest.open.length, 3);
});

test("resolveIssue records a closing note and refuses a second resolve", () => {
  const { state: s, r2 } = twoRoundStory();
  const openIssue = E.openIssues(s).find((i) => i.name === "Steam pressure");
  assert.ok(openIssue);
  const res = E.resolveIssue(s, openIssue.id, "2026-12-22T07:00:00.000Z", "  Gauge re-seated  ", r2);
  assert.equal(res.ok, true);
  const issue = res.state.issues.find((i) => i.id === openIssue.id);
  assert.equal(issue.status, "resolved");
  assert.equal(issue.resolvedNote, "Gauge re-seated");
  assert.equal(issue.resolvedRoundId, r2);
  const card = E.buildHandover(res.state, r2, "2026-12-22T07:00:00.000Z");
  assert.equal(card.open.length, 2);
  assert.ok(card.closed.some((c) => c.name === "Steam pressure" && c.text === "Gauge re-seated"));
  assert.equal(E.resolveIssue(res.state, openIssue.id, "2026-12-22T07:05:00.000Z", "", r2).ok, false);
  assert.equal(E.resolveIssue(s, "i-404", "2026-12-22T07:05:00.000Z", "", r2).ok, false);
  // with no note the default stands in
  const other = E.openIssues(s).find((i) => i.name === "Circulation pump");
  const bare = E.resolveIssue(s, other.id, "2026-12-22T07:00:00.000Z", "", r2);
  assert.equal(bare.state.issues.find((i) => i.id === other.id).resolvedNote, "marked resolved by hand");
});

test("a back-in-range reading on a previously flagged point closes the issue", () => {
  const { state: s, r1 } = twoRoundStory();
  const expIssue = s.issues.find((i) => i.name === "Expansion tank pressure");
  assert.equal(expIssue.status, "resolved");
  assert.equal(expIssue.resolvedRoundId, "r-2");
  assert.equal(expIssue.resolvedNote, "back in range at 0.9 bar (was 0.7 bar)");
  // history: on round 1's own card the expansion issue was still open
  const old = E.buildHandover(s, r1, "2026-12-22T06:45:00.000Z", { historical: true });
  assert.ok(old.open.some((o) => o.name === "Expansion tank pressure"));
});

test("re-recording a point updates it instead of adding a second entry", () => {
  let s = fresh();
  const r = start(s, "2026-12-21T06:00:00.000Z");
  s = r.state;
  s = rec(s, r.roundId, "p-1", { value: "0.4" }, "2026-12-21T06:01:00.000Z").state;
  const res = rec(s, r.roundId, "p-1", { value: "1.1", note: "Re-read after bleeding" }, "2026-12-21T06:03:00.000Z");
  assert.equal(res.state.issues.length, 0);
  assert.equal(E.progress(res.state, res.state.rounds[0]).done, 1);
  assert.equal(res.state.rounds[0].entries["p-1"].value, 1.1);
  assert.equal(res.state.rounds[0].entries["p-1"].note, "Re-read after bleeding");
});

test("cancelRound removes only an open round", () => {
  const { state: s } = twoRoundStory();
  const r = start(s, "2026-12-22T08:00:00.000Z");
  const cancelled = E.cancelRound(r.state, r.roundId);
  assert.equal(cancelled.rounds.length, s.rounds.length);
  assert.equal(E.activeRound(cancelled), null);
  assert.equal(E.cancelRound(s, "r-2"), s, "a finished round is left alone");
});

test("lastFinishedEntry points at the newest non-skipped entry", () => {
  const { state: s, r2 } = twoRoundStory();
  const last = E.lastFinishedEntry(s, "p-1", "r-3");
  assert.equal(last.round.id, r2);
  assert.equal(last.entry.value, 0.4);
  assert.equal(E.lastFinishedEntry(s, "p-9", null), null);
});

/* ------------------------------------------------------------------ */
/* sample shift, persistence                                          */
/* ------------------------------------------------------------------ */

test("loadSample builds three consistent sample rounds", () => {
  const s = E.loadSample("2026-12-22T06:45:00.000Z");
  assert.equal(s.rounds.length, 3);
  assert.ok(s.rounds.every((r) => r.finishedAt && r.sample));
  assert.equal(E.activeRound(s), null);
  assert.equal(E.openIssues(s).length, 1);
  assert.equal(E.openIssues(s)[0].name, "Flue gas temperature");
  assert.equal(s.issues.filter((i) => i.status === "resolved").length, 1);
  assert.equal(s.issues.find((i) => i.status === "resolved").resolvedNote, "back in range at 0.9 bar (was 0.7 bar)");
  const latest = E.latestFinishedRound(s);
  const card = E.buildHandover(s, latest.id, "2026-12-22T06:45:00.000Z");
  assert.equal(card.status, "attention");
  assert.equal(card.headline, "1 thing needs attention");
  assert.equal(card.sample, true);
  assert.equal(card.by, "Hae Yong");
  assert.equal(card.open[0].carryText, "Carried for 1 round");
  assert.equal(card.changes.length, 3);
  assert.equal(card.closed.length, 1);
  // the oldest round had nothing open at the time
  const oldest = E.buildHandover(s, "r-1", "2026-12-22T06:45:00.000Z", { historical: true });
  assert.equal(oldest.open.length, 0);
  assert.equal(oldest.headline, "All clear");
  const middle = E.buildHandover(s, "r-2", "2026-12-22T06:45:00.000Z", { historical: true });
  assert.equal(middle.open.length, 2);
  // the latest round carries the sample flag, and a fresh round after it does not
  const w = E.openIssues(s)[0];
  assert.ok(w.note.length > 0);
});

test("loadState round-trips, rejects junk, and fills defaults", () => {
  const { state: s } = twoRoundStory();
  const raw = E.serialize(s);
  assert.deepEqual(E.loadState(raw, T0), s);
  assert.equal(E.loadState("{not json", T0), null);
  assert.equal(E.loadState("{}", T0), null);
  assert.equal(E.loadState(JSON.stringify(Object.assign({}, s, { version: 2 })), T0), null);
  assert.equal(E.loadState(JSON.stringify(Object.assign({}, s, { rounds: "no" })), T0), null);
  assert.equal(E.loadState("", T0), null);
  // a state with a missing settings block is invalid
  const noSettings = JSON.parse(raw);
  delete noSettings.settings;
  assert.equal(E.isValidState(noSettings), false);
  // two open rounds at once is not a valid saved state
  const twoOpen = JSON.parse(raw);
  twoOpen.rounds.push({ id: "r-9", startedAt: T0, finishedAt: null, entries: {} });
  twoOpen.rounds.push({ id: "r-10", startedAt: T0, finishedAt: null, entries: {} });
  assert.equal(E.isValidState(twoOpen), false);
  // normalization fills optional fields
  const sparse = JSON.parse(raw);
  sparse.settings = { preparer: "Kim" };
  sparse.sheet.points[0] = { id: "p-1", name: "Steam pressure", kind: "reading" };
  const loaded = E.loadState(JSON.stringify(sparse), T0);
  assert.equal(loaded.settings.textSize, "standard");
  assert.equal(loaded.sheet.points[0].unit, "");
  assert.equal(loaded.sheet.points[0].min, null);
  assert.equal(loaded.sheet.points[0].hint, "");
});

test("issues keep a snapshot of the point so later edits do not rewrite history", () => {
  let { state: s, r2 } = twoRoundStory();
  s = E.updatePoint(s, "p-1", { name: "Steam header pressure", kind: "reading", unit: "bar", min: "0.6", max: "1.4" }, "2026-12-22T09:00:00.000Z").state;
  s = E.deletePoint(s, "p-5").state;
  const card = E.buildHandover(s, r2, "2026-12-22T09:00:00.000Z");
  const steam = card.open.find((o) => o.pointId === "p-1");
  assert.equal(steam.name, "Steam pressure", "the issue keeps the name it was opened with");
  assert.equal(steam.detail, "0.4 bar, below min 0.5 bar");
  // the deleted point's entry is still reported on its old round
  assert.ok(card.covered.some((c) => c.name === "Circulation pump"));
});
