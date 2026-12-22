/*! Baton engine — MIT License — Copyright (c) 2026 Park Hae Yong
 *
 *  Pure logic for Baton: the round sheet, readings and tolerances, open
 *  issues that travel from shift to shift, and the handover card/text.
 *  No DOM, no storage, no network, no timers. Every function takes the
 *  state it needs and returns a new result, so the same code runs in the
 *  browser (window.BatonEngine) and in the Node test suite.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.BatonEngine = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var VERSION = 1;
  var STORAGE_KEY = "baton.state.v1";
  var MAX_POINTS = 30;
  var MAX_NAME = 48;
  var MAX_UNIT = 8;
  var MAX_NOTE = 280;
  var MAX_PREPARER = 40;

  var DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  /* ------------------------------------------------------------------ *
   * Time and number formatting
   * ------------------------------------------------------------------ */

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function toDate(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) throw new Error("Invalid date: " + iso);
    return d;
  }

  function formatClock(iso) {
    var d = toDate(iso);
    return pad2(d.getHours()) + ":" + pad2(d.getMinutes());
  }

  function formatDay(iso) {
    var d = toDate(iso);
    return DAYS[d.getDay()] + " " + d.getDate() + " " + MONTHS[d.getMonth()];
  }

  function formatDayLong(iso) {
    var d = toDate(iso);
    return DAYS[d.getDay()] + " " + d.getDate() + " " + MONTHS[d.getMonth()] + " " + d.getFullYear();
  }

  function dayStartMs(iso) {
    var d = toDate(iso);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function daysBetweenLocalDays(laterIso, earlierIso) {
    return Math.round((dayStartMs(laterIso) - dayStartMs(earlierIso)) / 86400000);
  }

  /** "since 14:20 today" / "since yesterday 16:38" / "since Mon 21 Dec 16:38" */
  function sinceText(openedAt, refIso) {
    var diff = daysBetweenLocalDays(refIso, openedAt);
    if (diff <= 0) return "since " + formatClock(openedAt) + " today";
    if (diff === 1) return "since yesterday " + formatClock(openedAt);
    return "since " + formatDay(openedAt) + " " + formatClock(openedAt);
  }

  function round2(n) {
    var r = Math.round(n * 100) / 100;
    return Object.is(r, -0) ? 0 : r;
  }

  function round3(n) {
    var r = Math.round(n * 1000) / 1000;
    return Object.is(r, -0) ? 0 : r;
  }

  function formatNumber(n) {
    if (typeof n !== "number" || !isFinite(n)) return "";
    var r = round2(n);
    return String(r);
  }

  /** 0.4 + "bar" -> "0.4 bar"; 46 + "%" -> "46%"; 70 + "°C" -> "70 °C" */
  function fmtValue(value, unit) {
    var u = (unit == null ? "" : String(unit)).trim();
    if (u === "%") return formatNumber(value) + "%";
    return formatNumber(value) + (u ? " " + u : "");
  }

  /* ------------------------------------------------------------------ *
   * Text cleaning and escaping
   * ------------------------------------------------------------------ */

  function cleanText(raw, limit) {
    var s = String(raw == null ? "" : raw).replace(/\s+/g, " ").trim();
    if (s.length > limit) s = s.slice(0, limit - 1).trimEnd() + "…";
    return s;
  }

  function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (ch) {
      switch (ch) {
        case "&": return "&amp;";
        case "<": return "&lt;";
        case ">": return "&gt;";
        case '"': return "&quot;";
        default: return "&#39;";
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * Readings and tolerances
   * ------------------------------------------------------------------ */

  function hasLimit(v) {
    return typeof v === "number" && isFinite(v);
  }

  /** Accepts "1,2", " 1.2 ", "0", "-3.5". Rejects text, empty, absurd numbers. */
  function parseReading(raw) {
    if (typeof raw === "number") {
      if (!isFinite(raw)) return { ok: false, error: "Enter a number." };
      if (Math.abs(raw) > 99999) return { ok: false, error: "That number is too large." };
      return { ok: true, value: round3(raw) };
    }
    var s = String(raw == null ? "" : raw).trim().replace(",", ".");
    if (s === "") return { ok: false, error: "Enter a number." };
    if (!/^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(s)) return { ok: false, error: "Enter a number, like 1.2." };
    var v = Number(s);
    if (!isFinite(v)) return { ok: false, error: "Enter a number." };
    if (Math.abs(v) > 99999) return { ok: false, error: "That number is too large." };
    return { ok: true, value: round3(v) };
  }

  /** "0.5–1.5 bar" · "max 220 °C" · "min 20%" · "no range" */
  function rangeText(point) {
    var min = point.min, max = point.max, unit = point.unit;
    if (hasLimit(min) && hasLimit(max)) return formatNumber(min) + "–" + fmtValue(max, unit);
    if (hasLimit(max)) return "max " + fmtValue(max, unit);
    if (hasLimit(min)) return "min " + fmtValue(min, unit);
    return "no range";
  }

  /** Compares a reading against the point's limits. Limits are inclusive. */
  function evaluateReading(point, value) {
    var min = point.min, max = point.max, unit = point.unit;
    if (hasLimit(min) && value < min) {
      return {
        status: "issue",
        relation: "below",
        message: "Below min " + fmtValue(min, unit) + " by " + fmtValue(round3(min - value), unit)
      };
    }
    if (hasLimit(max) && value > max) {
      return {
        status: "issue",
        relation: "above",
        message: "Above max " + fmtValue(max, unit) + " by " + fmtValue(round3(value - max), unit)
      };
    }
    if (hasLimit(min) || hasLimit(max)) {
      return { status: "ok", relation: "in", message: "In range (" + rangeText(point) + ")" };
    }
    return { status: "ok", relation: "none", message: "Logged (no range set)" };
  }

  /* ------------------------------------------------------------------ *
   * Defaults
   * ------------------------------------------------------------------ */

  function defaultSheet(nowIso) {
    return {
      id: "sheet-1",
      name: "Boiler house — daily round",
      points: [
        { id: "p-1", name: "Steam pressure", kind: "reading", unit: "bar", min: 0.5, max: 1.5, hint: "Read the gauge at eye level with the burner off." },
        { id: "p-2", name: "Supply water temperature", kind: "reading", unit: "°C", min: 60, max: 80, hint: "Thermometer on the outlet header." },
        { id: "p-3", name: "Flue gas temperature", kind: "reading", unit: "°C", min: null, max: 220, hint: "Panel readout after five minutes of firing." },
        { id: "p-4", name: "Water level in the gauge glass", kind: "check", unit: "", min: null, max: null, hint: "Between the two marks and steady." },
        { id: "p-5", name: "Circulation pump", kind: "check", unit: "", min: null, max: null, hint: "No knocking and no leak at the seal." },
        { id: "p-6", name: "Gas leak alarm panel", kind: "check", unit: "", min: null, max: null, hint: "Green lamp, no fault light." },
        { id: "p-7", name: "Make-up water tank level", kind: "reading", unit: "%", min: 20, max: 100, hint: "Sight tube on the tank." },
        { id: "p-8", name: "Expansion tank pressure", kind: "reading", unit: "bar", min: 0.8, max: 1.5, hint: "Gauge on the tank, unit cold." }
      ],
      updatedAt: nowIso
    };
  }

  function defaultState(nowIso) {
    return {
      version: VERSION,
      settings: { preparer: "", textSize: "standard" },
      sheet: defaultSheet(nowIso),
      rounds: [],
      issues: []
    };
  }

  function nextId(prefix, ids) {
    var max = 0;
    var re = new RegExp("^" + prefix + "-(\\d+)$");
    for (var k = 0; k < ids.length; k++) {
      var m = re.exec(String(ids[k]));
      if (m) max = Math.max(max, parseInt(m[1], 10));
    }
    return prefix + "-" + (max + 1);
  }

  /* ------------------------------------------------------------------ *
   * Validation and persistence
   * ------------------------------------------------------------------ */

  function isValidState(obj) {
    if (!obj || typeof obj !== "object" || obj.version !== VERSION) return false;
    if (!obj.settings || typeof obj.settings !== "object") return false;
    if (!obj.sheet || typeof obj.sheet !== "object" || typeof obj.sheet.name !== "string" || !Array.isArray(obj.sheet.points)) return false;
    if (!Array.isArray(obj.rounds) || !Array.isArray(obj.issues)) return false;
    for (var a = 0; a < obj.sheet.points.length; a++) {
      var p = obj.sheet.points[a];
      if (!p || typeof p.id !== "string" || typeof p.name !== "string" || (p.kind !== "reading" && p.kind !== "check")) return false;
    }
    var active = 0;
    for (var b = 0; b < obj.rounds.length; b++) {
      var r = obj.rounds[b];
      if (!r || typeof r.id !== "string" || typeof r.startedAt !== "string" || !r.entries || typeof r.entries !== "object") return false;
      if (!("finishedAt" in r)) return false;
      if (!r.finishedAt) active++;
    }
    if (active > 1) return false;
    for (var c = 0; c < obj.issues.length; c++) {
      var i = obj.issues[c];
      if (!i || typeof i.id !== "string" || typeof i.pointId !== "string" || (i.status !== "open" && i.status !== "resolved")) return false;
    }
    return true;
  }

  function normalizeState(obj) {
    var s = JSON.parse(JSON.stringify(obj));
    s.settings = s.settings || {};
    s.settings.preparer = typeof s.settings.preparer === "string" ? s.settings.preparer.slice(0, MAX_PREPARER) : "";
    s.settings.textSize = s.settings.textSize === "large" ? "large" : "standard";
    s.sheet.points = s.sheet.points.map(function (p) {
      return {
        id: p.id,
        name: p.name,
        kind: p.kind,
        unit: typeof p.unit === "string" ? p.unit : "",
        min: hasLimit(p.min) ? p.min : null,
        max: hasLimit(p.max) ? p.max : null,
        hint: typeof p.hint === "string" ? p.hint : ""
      };
    });
    s.rounds = s.rounds.map(function (r) {
      return {
        id: r.id,
        startedAt: r.startedAt,
        finishedAt: r.finishedAt || null,
        by: typeof r.by === "string" ? r.by : "",
        sample: !!r.sample,
        entries: r.entries || {}
      };
    });
    s.issues = s.issues.map(function (i) {
      return {
        id: i.id,
        pointId: i.pointId,
        name: typeof i.name === "string" ? i.name : "",
        kind: i.kind === "check" ? "check" : "reading",
        unit: typeof i.unit === "string" ? i.unit : "",
        min: hasLimit(i.min) ? i.min : null,
        max: hasLimit(i.max) ? i.max : null,
        value: hasLimit(i.value) ? i.value : null,
        note: typeof i.note === "string" ? i.note : "",
        openedAt: i.openedAt,
        openedRoundId: i.openedRoundId,
        lastSeenAt: i.lastSeenAt || i.openedAt,
        status: i.status,
        resolvedAt: i.resolvedAt || null,
        resolvedRoundId: i.resolvedRoundId || null,
        resolvedNote: typeof i.resolvedNote === "string" ? i.resolvedNote : ""
      };
    });
    return s;
  }

  /** Parses saved JSON. Returns null when missing, corrupt or from another version. */
  function loadState(raw, _nowIso) {
    if (typeof raw !== "string" || raw.trim() === "") return null;
    var obj;
    try { obj = JSON.parse(raw); } catch (e) { return null; }
    if (!isValidState(obj)) return null;
    return normalizeState(obj);
  }

  function serialize(state) {
    return JSON.stringify(state);
  }

  /* ------------------------------------------------------------------ *
   * Round sheet (points)
   * ------------------------------------------------------------------ */

  function normalizePointInput(input) {
    input = input || {};
    var name = cleanText(input.name, MAX_NAME);
    if (!name) return { ok: false, error: "Give the point a name." };
    var kind = input.kind === "check" ? "check" : input.kind === "reading" ? "reading" : null;
    if (!kind) return { ok: false, error: "Choose Reading or Check only." };
    var unit = kind === "reading" ? cleanText(input.unit, MAX_UNIT) : "";
    var hint = cleanText(input.hint, MAX_NOTE);
    var min = null, max = null;
    if (kind === "reading") {
      if (String(input.min == null ? "" : input.min).trim() !== "") {
        var pmin = parseReading(input.min);
        if (!pmin.ok) return { ok: false, error: "Minimum: " + pmin.error };
        min = pmin.value;
      }
      if (String(input.max == null ? "" : input.max).trim() !== "") {
        var pmax = parseReading(input.max);
        if (!pmax.ok) return { ok: false, error: "Maximum: " + pmax.error };
        max = pmax.value;
      }
      if (min !== null && max !== null && min >= max) {
        return { ok: false, error: "Minimum must be below maximum." };
      }
    }
    return { ok: true, point: { name: name, kind: kind, unit: unit, min: min, max: max, hint: hint } };
  }

  function addPoint(state, input, nowIso) {
    if (state.sheet.points.length >= MAX_POINTS) {
      return { ok: false, state: state, error: "A round sheet can hold up to " + MAX_POINTS + " points." };
    }
    var norm = normalizePointInput(input);
    if (!norm.ok) return { ok: false, state: state, error: norm.error };
    var id = nextId("p", state.sheet.points.map(function (p) { return p.id; }));
    var point = { id: id, name: norm.point.name, kind: norm.point.kind, unit: norm.point.unit, min: norm.point.min, max: norm.point.max, hint: norm.point.hint };
    var next = Object.assign({}, state, {
      sheet: Object.assign({}, state.sheet, { points: state.sheet.points.concat([point]), updatedAt: nowIso })
    });
    return { ok: true, state: next, pointId: id };
  }

  function updatePoint(state, pointId, input, nowIso) {
    var idx = state.sheet.points.findIndex(function (p) { return p.id === pointId; });
    if (idx < 0) return { ok: false, state: state, error: "That point is no longer on the sheet." };
    var norm = normalizePointInput(input);
    if (!norm.ok) return { ok: false, state: state, error: norm.error };
    var point = { id: pointId, name: norm.point.name, kind: norm.point.kind, unit: norm.point.unit, min: norm.point.min, max: norm.point.max, hint: norm.point.hint };
    var points = state.sheet.points.slice();
    points[idx] = point;
    var next = Object.assign({}, state, {
      sheet: Object.assign({}, state.sheet, { points: points, updatedAt: nowIso })
    });
    return { ok: true, state: next, pointId: pointId };
  }

  function deletePoint(state, pointId) {
    var idx = state.sheet.points.findIndex(function (p) { return p.id === pointId; });
    if (idx < 0) return { ok: false, state: state, error: "That point is no longer on the sheet." };
    var points = state.sheet.points.filter(function (p) { return p.id !== pointId; });
    var next = Object.assign({}, state, {
      sheet: Object.assign({}, state.sheet, { points: points })
    });
    return { ok: true, state: next };
  }

  function movePoint(state, pointId, dir) {
    var points = state.sheet.points.slice();
    var idx = points.findIndex(function (p) { return p.id === pointId; });
    if (idx < 0) return state;
    var other = dir === "up" ? idx - 1 : idx + 1;
    if (other < 0 || other >= points.length) return state;
    var tmp = points[idx];
    points[idx] = points[other];
    points[other] = tmp;
    return Object.assign({}, state, { sheet: Object.assign({}, state.sheet, { points: points }) });
  }

  function renameSheet(state, name, nowIso) {
    var n = cleanText(name, 60);
    if (!n) return { ok: false, state: state, error: "Give the round sheet a name." };
    var next = Object.assign({}, state, {
      sheet: Object.assign({}, state.sheet, { name: n, updatedAt: nowIso || state.sheet.updatedAt })
    });
    return { ok: true, state: next };
  }

  function updateSettings(state, patch) {
    patch = patch || {};
    var settings = Object.assign({}, state.settings);
    if (typeof patch.preparer === "string") settings.preparer = cleanText(patch.preparer, MAX_PREPARER);
    if (patch.textSize === "large" || patch.textSize === "standard") settings.textSize = patch.textSize;
    return Object.assign({}, state, { settings: settings });
  }

  /* ------------------------------------------------------------------ *
   * Rounds
   * ------------------------------------------------------------------ */

  function roundById(state, roundId) {
    return state.rounds.find(function (r) { return r.id === roundId; }) || null;
  }

  function activeRound(state) {
    return state.rounds.find(function (r) { return !r.finishedAt; }) || null;
  }

  function finishedRounds(state) {
    return state.rounds.filter(function (r) { return !!r.finishedAt; });
  }

  function latestFinishedRound(state) {
    var list = finishedRounds(state);
    return list.length ? list[list.length - 1] : null;
  }

  function pointById(state, pointId) {
    return state.sheet.points.find(function (p) { return p.id === pointId; }) || null;
  }

  function startRound(state, nowIso) {
    if (activeRound(state)) {
      return { ok: false, state: state, error: "A round is already in progress." };
    }
    if (state.sheet.points.length === 0) {
      return { ok: false, state: state, error: "Add at least one point to the round sheet first." };
    }
    var id = nextId("r", state.rounds.map(function (r) { return r.id; }));
    var round = { id: id, startedAt: nowIso, finishedAt: null, by: (state.settings.preparer || "").trim(), sample: false, entries: {} };
    return { ok: true, state: Object.assign({}, state, { rounds: state.rounds.concat([round]) }), roundId: id };
  }

  function cancelRound(state, roundId) {
    var round = roundById(state, roundId);
    if (!round || round.finishedAt) return state;
    return Object.assign({}, state, { rounds: state.rounds.filter(function (r) { return r.id !== roundId; }) });
  }

  function snapshotEntry(point, status, value, note, at) {
    return {
      status: status,
      value: value,
      kind: point.kind,
      unit: point.unit || "",
      name: point.name,
      min: hasLimit(point.min) ? point.min : null,
      max: hasLimit(point.max) ? point.max : null,
      note: note || "",
      at: at,
      issueId: null
    };
  }

  function openIssueIndex(issues, pointId) {
    for (var k = 0; k < issues.length; k++) {
      if (issues[k].pointId === pointId && issues[k].status === "open") return k;
    }
    return -1;
  }

  /**
   * Records a reading or a check for one point of the active round.
   *  - reading: input.value (string or number), input.note optional
   *  - check:   input.choice ("ok" | "issue"), input.note required when issue
   * Side effects on issues, all inside the returned state:
   *  - out of range / "something's off" opens an issue, or updates the open one
   *    for that point (last seen time, value, note)
   *  - back in range (or fine) resolves the open issue for that point; an issue
   *    opened earlier in this same round is withdrawn instead (it was a slip).
   */
  function recordEntry(state, roundId, pointId, input, nowIso) {
    var round = roundById(state, roundId);
    if (!round || round.finishedAt) return { ok: false, state: state, error: "That round is not open." };
    var point = pointById(state, pointId);
    if (!point) return { ok: false, state: state, error: "This point is no longer on the round sheet." };
    input = input || {};

    var status, value = null, note = "";
    if (point.kind === "reading") {
      var parsed = parseReading(input.value);
      if (!parsed.ok) return { ok: false, state: state, error: parsed.error };
      value = parsed.value;
      status = evaluateReading(point, value).status;
      note = cleanText(input.note, MAX_NOTE);
    } else {
      if (input.choice !== "ok" && input.choice !== "issue") {
        return { ok: false, state: state, error: "Choose Looks fine or Something's off." };
      }
      status = input.choice;
      note = status === "issue" ? cleanText(input.note, MAX_NOTE) : "";
      if (status === "issue" && !note) {
        return { ok: false, state: state, error: "Add a short note so the next shift knows what to look for." };
      }
    }

    var entry = snapshotEntry(point, status, value, note, nowIso);
    var issues = state.issues.map(function (i) { return Object.assign({}, i); });
    var openIdx = openIssueIndex(issues, pointId);
    var closedIssue = null;
    var issueId = null;
    var createdIssue = false;

    if (status === "issue") {
      if (openIdx >= 0) {
        issues[openIdx] = Object.assign({}, issues[openIdx], {
          name: entry.name, kind: entry.kind, unit: entry.unit, min: entry.min, max: entry.max,
          value: value, note: note || issues[openIdx].note, lastSeenAt: nowIso
        });
        issueId = issues[openIdx].id;
      } else {
        createdIssue = true;
        issueId = nextId("i", issues.map(function (i) { return i.id; }));
        issues.push({
          id: issueId, pointId: pointId, name: entry.name, kind: entry.kind,
          unit: entry.unit, min: entry.min, max: entry.max, value: value, note: note,
          openedAt: nowIso, openedRoundId: roundId, lastSeenAt: nowIso,
          status: "open", resolvedAt: null, resolvedRoundId: null, resolvedNote: ""
        });
      }
    } else if (openIdx >= 0) {
      var iss = issues[openIdx];
      if (iss.openedRoundId === roundId) {
        issues.splice(openIdx, 1);
        closedIssue = { id: iss.id, withdrawn: true };
      } else {
        var wasText = iss.kind === "reading" && hasLimit(iss.value) ? fmtValue(iss.value, iss.unit) : "open";
        var resolvedNote = entry.kind === "reading"
          ? "back in range at " + fmtValue(value, entry.unit) + " (was " + wasText + ")"
          : "checked and fine now (was: " + (iss.note || "flagged") + ")";
        issues[openIdx] = Object.assign({}, iss, {
          status: "resolved", resolvedAt: nowIso, resolvedRoundId: roundId, resolvedNote: resolvedNote
        });
        closedIssue = issues[openIdx];
      }
    }
    entry.issueId = issueId;

    var entries = Object.assign({}, round.entries);
    entries[pointId] = entry;
    var rounds = state.rounds.map(function (r) {
      return r.id === roundId ? Object.assign({}, r, { entries: entries }) : r;
    });
    return {
      ok: true,
      state: Object.assign({}, state, { rounds: rounds, issues: issues }),
      outcome: { status: status, issueId: issueId, createdIssue: createdIssue, closedIssue: closedIssue }
    };
  }

  function skipPoint(state, roundId, pointId, nowIso) {
    var round = roundById(state, roundId);
    if (!round || round.finishedAt) return { ok: false, state: state, error: "That round is not open." };
    var point = pointById(state, pointId);
    if (!point) return { ok: false, state: state, error: "This point is no longer on the round sheet." };
    var entry = snapshotEntry(point, "skipped", null, "", nowIso);
    var issues = state.issues.map(function (i) { return Object.assign({}, i); });
    var openIdx = openIssueIndex(issues, pointId);
    if (openIdx >= 0 && issues[openIdx].openedRoundId === roundId) issues.splice(openIdx, 1);
    var entries = Object.assign({}, round.entries);
    entries[pointId] = entry;
    var rounds = state.rounds.map(function (r) {
      return r.id === roundId ? Object.assign({}, r, { entries: entries }) : r;
    });
    return { ok: true, state: Object.assign({}, state, { rounds: rounds, issues: issues }) };
  }

  function progress(state, round) {
    var p = { total: state.sheet.points.length, done: 0, ok: 0, issue: 0, skipped: 0, left: 0 };
    for (var k = 0; k < state.sheet.points.length; k++) {
      var e = round.entries[state.sheet.points[k].id];
      if (!e) { p.left++; continue; }
      p.done++;
      if (e.status === "ok") p.ok++;
      else if (e.status === "issue") p.issue++;
      else p.skipped++;
    }
    return p;
  }

  function finishRound(state, roundId, nowIso) {
    var round = roundById(state, roundId);
    if (!round) return { ok: false, state: state, error: "That round no longer exists." };
    if (round.finishedAt) return { ok: false, state: state, error: "That round is already finished." };
    if (state.sheet.points.length === 0) return { ok: false, state: state, error: "Add at least one point to the round sheet first." };
    var missing = state.sheet.points.filter(function (p) { return !round.entries[p.id]; });
    if (missing.length) {
      return { ok: false, state: state, error: missing.length + (missing.length === 1 ? " point is" : " points are") + " still to check." };
    }
    var rounds = state.rounds.map(function (r) {
      return r.id === roundId ? Object.assign({}, r, { finishedAt: nowIso }) : r;
    });
    return { ok: true, state: Object.assign({}, state, { rounds: rounds }) };
  }

  function resolveIssue(state, issueId, nowIso, note, roundId) {
    var idx = state.issues.findIndex(function (i) { return i.id === issueId; });
    if (idx < 0) return { ok: false, state: state, error: "That item no longer exists." };
    if (state.issues[idx].status !== "open") return { ok: false, state: state, error: "Already resolved." };
    var issues = state.issues.slice();
    issues[idx] = Object.assign({}, issues[idx], {
      status: "resolved",
      resolvedAt: nowIso,
      resolvedRoundId: roundId || null,
      resolvedNote: cleanText(note, MAX_NOTE) || "marked resolved by hand"
    });
    return { ok: true, state: Object.assign({}, state, { issues: issues }) };
  }

  function openIssues(state) {
    return state.issues.filter(function (i) { return i.status === "open"; })
      .sort(function (a, b) { return a.openedAt < b.openedAt ? -1 : a.openedAt > b.openedAt ? 1 : (a.id < b.id ? -1 : 1); });
  }

  /** The most recent saved entry for a point on a finished round (for "last round" hints). */
  function lastFinishedEntry(state, pointId, exceptRoundId) {
    var list = finishedRounds(state);
    for (var k = list.length - 1; k >= 0; k--) {
      var r = list[k];
      if (r.id === exceptRoundId) continue;
      var e = r.entries[pointId];
      if (e && e.status !== "skipped") return { entry: e, round: r };
    }
    return null;
  }

  /* ------------------------------------------------------------------ *
   * Handover card and text
   * ------------------------------------------------------------------ */

  function relationLabel(issue) {
    if (issue.kind !== "reading" || !hasLimit(issue.value)) return "";
    var ev = evaluateReading({ unit: issue.unit, min: issue.min, max: issue.max }, issue.value);
    if (ev.relation === "below") return "below min " + fmtValue(issue.min, issue.unit);
    if (ev.relation === "above") return "above max " + fmtValue(issue.max, issue.unit);
    return "back within range";
  }

  function orderedEntries(state, round) {
    var out = [];
    var seen = {};
    state.sheet.points.forEach(function (p) {
      if (round.entries[p.id]) { out.push({ pointId: p.id, entry: round.entries[p.id] }); seen[p.id] = true; }
    });
    Object.keys(round.entries).forEach(function (pid) {
      if (!seen[pid]) out.push({ pointId: pid, entry: round.entries[pid] });
    });
    return out;
  }

  function spanOf(point) {
    var min = point.min, max = point.max;
    if (hasLimit(min) && hasLimit(max)) return max - min;
    if (hasLimit(max)) return Math.abs(max);
    if (hasLimit(min)) return Math.abs(min);
    return null;
  }

  function buildHandover(state, roundId, nowIso, opts) {
    opts = opts || {};
    var round = roundById(state, roundId);
    if (!round || !round.finishedAt) return null;
    var finished = finishedRounds(state);
    var idx = finished.findIndex(function (r) { return r.id === roundId; });
    var prev = idx > 0 ? finished[idx - 1] : null;
    var refIso = opts.historical ? round.finishedAt : (nowIso || round.finishedAt);

    var ordered = orderedEntries(state, round);
    var counts = { total: ordered.length, ok: 0, issue: 0, skipped: 0, checked: 0 };
    var covered = [];
    ordered.forEach(function (o) {
      var e = o.entry;
      if (e.status === "ok") counts.ok++;
      else if (e.status === "issue") counts.issue++;
      else counts.skipped++;
      var readingText;
      if (e.status === "skipped") readingText = "Skipped";
      else if (e.kind === "reading") readingText = hasLimit(e.value) ? fmtValue(e.value, e.unit) : "—";
      else readingText = e.status === "ok" ? "Fine" : "Off";
      covered.push({ pointId: o.pointId, name: e.name, status: e.status, readingText: readingText });
    });
    counts.checked = counts.ok + counts.issue;

    var openSource = state.issues.filter(function (i) {
      // An item cannot be on a card from before it was opened.
      if (i.openedAt > round.finishedAt) return false;
      if (i.status === "open") return true;
      if (!opts.historical) return false;
      // A past card shows what was still open at the moment it was handed over.
      return !!(i.resolvedAt && i.resolvedAt > round.finishedAt);
    }).sort(function (a, b) {
      return a.openedAt < b.openedAt ? -1 : a.openedAt > b.openedAt ? 1 : (a.id < b.id ? -1 : 1);
    });
    var open = openSource.map(function (iss) {
      var openedIdx = finished.findIndex(function (r) { return r.id === iss.openedRoundId; });
      var isNew = iss.openedRoundId === roundId;
      var carryText;
      if (isNew) carryText = "New this round";
      else if (openedIdx < 0) carryText = "Carried";
      else {
        var n = Math.max(1, idx - openedIdx);
        carryText = "Carried for " + n + " round" + (n === 1 ? "" : "s");
      }
      // A past card reads the finding as it was recorded on that round.
      var kind = iss.kind, value = iss.value, unit = iss.unit, min = iss.min, max = iss.max, note = iss.note || "";
      if (opts.historical) {
        var ent = round.entries[iss.pointId];
        if (ent && ent.status === "issue") {
          kind = ent.kind; value = ent.value; unit = ent.unit; min = ent.min; max = ent.max;
          note = ent.note || iss.note || "";
        }
      }
      var detail;
      if (kind === "reading" && hasLimit(value)) {
        detail = fmtValue(value, unit) + ", " + relationLabel({ kind: kind, value: value, unit: unit, min: min, max: max });
      } else {
        detail = "Something's off";
      }
      return {
        issueId: iss.id,
        pointId: iss.pointId,
        name: iss.name,
        kind: kind,
        value: value,
        unit: unit,
        detail: detail,
        note: note,
        sinceText: sinceText(iss.openedAt, refIso),
        carryText: carryText,
        isNew: isNew
      };
    });

    var changes = [];
    if (prev) {
      ordered.forEach(function (o) {
        var e = o.entry;
        if (e.kind !== "reading" || e.status === "skipped" || !hasLimit(e.value)) return;
        var pe = prev.entries[o.pointId];
        if (!pe || pe.kind !== "reading" || pe.status === "skipped" || !hasLimit(pe.value)) return;
        var delta = round3(e.value - pe.value);
        if (delta === 0) return;
        var statusChanged = pe.status !== e.status;
        var span = spanOf(e);
        var threshold = span === null ? null : span * 0.1;
        var meaningful = statusChanged || threshold === null || Math.abs(delta) >= threshold - 1e-9;
        if (!meaningful) return;
        var direction = delta > 0 ? "up" : "down";
        var deltaText = formatNumber(Math.abs(delta));
        changes.push({
          pointId: o.pointId,
          name: e.name,
          fromText: fmtValue(pe.value, pe.unit),
          toText: fmtValue(e.value, e.unit),
          direction: direction,
          deltaText: deltaText,
          statusChanged: statusChanged,
          text: e.name + " " + fmtValue(pe.value, pe.unit) + " → " + fmtValue(e.value, e.unit) + " (" + direction + " " + deltaText + ")"
        });
      });
    }

    var closed = state.issues
      .filter(function (i) { return i.status === "resolved" && i.resolvedRoundId === roundId; })
      .map(function (i) { return { issueId: i.id, name: i.name, text: i.resolvedNote || "marked resolved by hand" }; });

    var attention = open.length > 0;
    return {
      roundId: roundId,
      sheetName: state.sheet.name,
      startedAt: round.startedAt,
      finishedAt: round.finishedAt,
      by: round.by || "",
      sample: !!round.sample,
      status: attention ? "attention" : "clear",
      headline: attention
        ? open.length + (open.length === 1 ? " thing needs attention" : " things need attention")
        : "All clear",
      subline: attention ? "for the next shift" : "Nothing open for the next shift",
      counts: counts,
      open: open,
      changes: changes,
      closed: closed,
      covered: covered,
      hasPrev: !!prev,
      prevFinishedAt: prev ? prev.finishedAt : null,
      isLatest: latestFinishedRound(state) ? latestFinishedRound(state).id === roundId : false
    };
  }

  function handoverText(card) {
    if (!card) return "";
    var lines = [];
    lines.push("BATON HANDOVER · " + card.sheetName);
    var meta = formatDayLong(card.finishedAt) + ", " + formatClock(card.finishedAt);
    if (card.by) meta += " · Prepared by " + card.by;
    lines.push(meta);
    lines.push("");
    if (card.status === "attention") {
      lines.push("NEEDS ATTENTION · " + card.open.length + " open");
      card.open.forEach(function (it, k) {
        lines.push((k + 1) + ". " + it.name + " — " + it.detail + " (" + it.carryText.toLowerCase() + ")");
        if (it.note) lines.push('   "' + it.note + '"');
        lines.push("   Open " + it.sinceText);
      });
    } else {
      lines.push("ALL CLEAR — nothing open for the next shift");
    }
    if (card.changes.length) {
      lines.push("");
      lines.push("CHANGED SINCE LAST ROUND");
      card.changes.forEach(function (ch) {
        lines.push("- " + ch.name + ": " + ch.fromText + " → " + ch.toText + " (" + ch.direction + " " + ch.deltaText + ")");
      });
    }
    if (card.closed.length) {
      lines.push("");
      lines.push("CLOSED THIS ROUND");
      card.closed.forEach(function (cl) {
        lines.push("- " + cl.name + " — " + cl.text);
      });
    }
    lines.push("");
    var cov = "COVERED " + card.counts.checked + " of " + card.counts.total;
    if (card.counts.skipped > 0) cov += " · " + card.counts.skipped + " skipped";
    lines.push(cov);
    return lines.join("\n");
  }

  /* ------------------------------------------------------------------ *
   * Sample shift (one tap fills the app with a realistic day)
   * ------------------------------------------------------------------ */

  function loadSample(nowIso) {
    var now = toDate(nowIso).getTime();
    var iso = function (ms) { return new Date(ms).toISOString(); };
    var s = defaultState(nowIso);

    function run(startMs, durMin, by, values) {
      var start = iso(startMs);
      var res = startRound(s, start);
      if (!res.ok) throw new Error(res.error);
      s = res.state;
      var rid = res.roundId;
      s = Object.assign({}, s, {
        rounds: s.rounds.map(function (r) { return r.id === rid ? Object.assign({}, r, { by: by, sample: true }) : r; })
      });
      var points = s.sheet.points.slice();
      for (var k = 0; k < points.length; k++) {
        var p = points[k];
        var v = values[p.id];
        var at = iso(startMs + Math.round((durMin * 60 * 1000 * (k + 1)) / (points.length + 1)));
        var out;
        if (p.kind === "reading") {
          out = recordEntry(s, rid, p.id, { value: v.value, note: v.note || "" }, at);
        } else {
          out = recordEntry(s, rid, p.id, { choice: v.choice || "ok", note: v.note || "" }, at);
        }
        if (!out.ok) throw new Error(out.error);
        s = out.state;
      }
      var fin = finishRound(s, rid, iso(startMs + durMin * 60 * 1000));
      if (!fin.ok) throw new Error(fin.error);
      s = fin.state;
    }

    var H = 3600 * 1000;
    // Two days ago, morning: an unremarkable round.
    run(now - 44 * H, 35, "J. Kim", {
      "p-1": { value: "1.0" }, "p-2": { value: "71" }, "p-3": { value: "198" },
      "p-4": { choice: "ok" }, "p-5": { choice: "ok" }, "p-6": { choice: "ok" },
      "p-7": { value: "44" }, "p-8": { value: "1.1" }
    });
    // Yesterday, evening: flue gas climbed and the expansion tank lost pressure.
    run(now - 20 * H, 33, "J. Kim", {
      "p-1": { value: "1.2" }, "p-2": { value: "74" },
      "p-3": { value: "248", note: "Reading kept climbing during the round. Burner fired for 40 minutes straight." },
      "p-4": { choice: "ok" }, "p-5": { choice: "ok" }, "p-6": { choice: "ok" },
      "p-7": { value: "46" }, "p-8": { value: "0.7", note: "Needle sits below the green band." }
    });
    // This morning: flue gas still high (carried), expansion tank back in range (closed).
    run(now - 3 * H, 32, s.settings.preparer || "Hae Yong", {
      "p-1": { value: "0.8" }, "p-2": { value: "70" },
      "p-3": { value: "241", note: "Still above 220. Kept on the watch list." },
      "p-4": { choice: "ok" }, "p-5": { choice: "ok" }, "p-6": { choice: "ok" },
      "p-7": { value: "52" }, "p-8": { value: "0.9" }
    });
    return s;
  }

  return {
    VERSION: VERSION,
    STORAGE_KEY: STORAGE_KEY,
    MAX_POINTS: MAX_POINTS,
    MAX_NAME: MAX_NAME,
    MAX_NOTE: MAX_NOTE,
    MAX_PREPARER: MAX_PREPARER,

    // time & numbers
    formatClock: formatClock,
    formatDay: formatDay,
    formatDayLong: formatDayLong,
    daysBetweenLocalDays: daysBetweenLocalDays,
    sinceText: sinceText,
    formatNumber: formatNumber,
    fmtValue: fmtValue,
    parseReading: parseReading,
    rangeText: rangeText,
    evaluateReading: evaluateReading,

    // text
    cleanText: cleanText,
    escapeHtml: escapeHtml,

    // state
    defaultState: defaultState,
    defaultSheet: defaultSheet,
    isValidState: isValidState,
    loadState: loadState,
    serialize: serialize,

    // sheet & settings
    addPoint: addPoint,
    updatePoint: updatePoint,
    deletePoint: deletePoint,
    movePoint: movePoint,
    renameSheet: renameSheet,
    updateSettings: updateSettings,
    pointById: pointById,

    // rounds & issues
    roundById: roundById,
    activeRound: activeRound,
    finishedRounds: finishedRounds,
    latestFinishedRound: latestFinishedRound,
    startRound: startRound,
    cancelRound: cancelRound,
    recordEntry: recordEntry,
    skipPoint: skipPoint,
    finishRound: finishRound,
    progress: progress,
    resolveIssue: resolveIssue,
    openIssues: openIssues,
    lastFinishedEntry: lastFinishedEntry,

    // handover
    buildHandover: buildHandover,
    handoverText: handoverText,
    loadSample: loadSample
  };
});
