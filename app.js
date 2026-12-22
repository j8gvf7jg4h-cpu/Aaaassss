/* Baton — UI layer. Plain DOM, no framework, no network.
   All state lives in this browser's localStorage under E.STORAGE_KEY.
   MIT License — Copyright (c) 2026 Park Hae Yong */
(function () {
  "use strict";

  var E = window.BatonEngine;
  if (!E) return;

  var doc = document;
  var $ = function (sel, root) { return (root || doc).querySelector(sel); };
  var view = $("#view");
  var layer = $("#layer");
  var toastEl = $("#toast");

  function nowIso() { return new Date().toISOString(); }
  function esc(s) { return E.escapeHtml(s); }
  function icon(name) { return '<svg class="ico" aria-hidden="true"><use href="#i-' + name + '"></use></svg>'; }

  /* ---------------------------------------------------------- storage */

  var storageOk = true;
  function readRaw() {
    try { return window.localStorage.getItem(E.STORAGE_KEY); } catch (e) { storageOk = false; return null; }
  }
  function writeRaw(s) {
    try { window.localStorage.setItem(E.STORAGE_KEY, s); } catch (e) { storageOk = false; }
  }

  var state = E.loadState(readRaw(), nowIso()) || E.defaultState(nowIso());

  var ui = {
    tab: "round",
    historyOpen: false,
    viewRoundId: null,
    flashRoundId: null,
    focus: null,
    modal: null,
    modalOpener: null,
    glance: null,
    install: null
  };

  var toastTimer = null;
  function toast(msg, ms) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove("show"); }, ms || 2800);
  }

  function commit(next) {
    state = next;
    writeRaw(E.serialize(state));
    render();
  }

  /* ---------------------------------------------------------- derived helpers */

  function buildCard(roundId) {
    var latest = E.latestFinishedRound(state);
    var isLatest = !!(latest && latest.id === roundId);
    return E.buildHandover(state, roundId, nowIso(), { historical: !isLatest });
  }

  function issueSummary(iss) {
    if (iss.kind === "reading" && iss.value != null) {
      var ev = E.evaluateReading({ unit: iss.unit, min: iss.min, max: iss.max }, iss.value);
      var rel = ev.relation === "below" ? "below min " + E.fmtValue(iss.min, iss.unit)
        : ev.relation === "above" ? "above max " + E.fmtValue(iss.max, iss.unit)
          : "within range";
      return E.fmtValue(iss.value, iss.unit) + ", " + rel;
    }
    return "Something's off";
  }

  function glyph(status) {
    if (status === "ok") return icon("check");
    if (status === "issue") return icon("warn");
    if (status === "skipped") return icon("dash");
    return icon("circle");
  }

  /* ---------------------------------------------------------- rendering */

  function render() {
    doc.documentElement.dataset.textsize = state.settings.textSize;
    var topDate = $("#top-date");
    if (topDate) topDate.textContent = E.formatDay(nowIso());
    renderTabs();
    renderView();
    renderLayer();
  }

  function renderTabs() {
    var tabs = doc.querySelectorAll(".tab");
    for (var k = 0; k < tabs.length; k++) {
      if (tabs[k].dataset.tab === ui.tab) tabs[k].setAttribute("aria-current", "page");
      else tabs[k].removeAttribute("aria-current");
    }
    var badge = $("#tab-badge");
    var open = E.openIssues(state).length;
    if (badge) {
      badge.hidden = open === 0;
      badge.textContent = String(open);
    }
  }

  function renderView() {
    var html;
    if (ui.tab === "round") html = roundView();
    else if (ui.tab === "handover") {
      if (ui.historyOpen) html = historyView();
      else {
        var latest = E.latestFinishedRound(state);
        var rid = ui.viewRoundId || (latest ? latest.id : null);
        html = rid ? cardView(rid) : handoverHome();
      }
    } else html = sheetView();
    view.innerHTML = html;
    applyFocus();
  }

  function applyFocus() {
    if (!ui.focus) return;
    var f = ui.focus;
    ui.focus = null;
    var el = null;
    if (f.action === "view-title") el = $("#view-title");
    else if (f.action === "row") el = view.querySelector('[data-action="open-point"][data-id="' + f.id + '"]');
    else if (f.action === "selector") el = view.querySelector(f.selector);
    if (!el) el = $("#view-title");
    if (el && typeof el.focus === "function") el.focus({ preventScroll: false });
  }

  function renderLayer() {
    if (ui.modal) {
      layer.innerHTML = modalHtml(ui.modal);
      focusDialog();
    } else if (ui.glance) {
      layer.innerHTML = glanceHtml(ui.glance);
    } else {
      layer.innerHTML = "";
    }
  }

  function focusDialog() {
    if (!ui.modal) return;
    var sel = ui.modal.focusSel;
    ui.modal.focusSel = null;
    var el = sel ? layer.querySelector(sel) : null;
    if (!el) el = layer.querySelector(".dialog button:not([disabled]), .dialog input, .dialog textarea, .dialog .btn");
    if (el && typeof el.focus === "function") el.focus();
  }

  /* ---------------------------------------------------------- views: round */

  function roundView() {
    var active = E.activeRound(state);
    if (active) return activeRoundView(active);

    var sheet = state.sheet;
    var latest = E.latestFinishedRound(state);
    var card = latest ? buildCard(latest.id) : null;
    var opens = card ? card.open : [];
    var latestToday = latest && E.daysBetweenLocalDays(nowIso(), latest.finishedAt) === 0;

    var lede;
    if (sheet.points.length === 0) lede = "Your round sheet is empty. Add the points you check on a round.";
    else if (latestToday) lede = "Today's handover went out at " + E.formatClock(latest.finishedAt) + ". Start another round at the next shift change.";
    else if (latest) lede = "Last handover: " + E.formatDay(latest.finishedAt) + " at " + E.formatClock(latest.finishedAt) + ".";
    else lede = "Walk the route, tap each point, and Baton turns the round into the handover for the next shift.";

    var start = sheet.points.length
      ? '<button class="btn btn-primary btn-xl btn-block" type="button" data-action="start-round">' + icon("play") + " Start round</button>" +
        '<p class="hint-line">' + sheet.points.length + (sheet.points.length === 1 ? " point" : " points") + " · about 5 minutes</p>"
      : '<button class="btn btn-secondary btn-block" type="button" data-action="go-sheet">Add points in Sheet</button>';

    var openBlock = opens.length
      ? '<section class="block">' +
        '<div class="sec-head"><h2 class="sec-title">Open from last shift <span class="count-badge warn">' + opens.length + "</span></h2></div>" +
        '<ul class="mini-issues">' + opens.map(function (it) {
          return '<li class="mini-issue"><span class="mini-issue-name">' + esc(it.name) + '</span><span class="mini-issue-detail">' + esc(it.detail) + "</span></li>";
        }).join("") + "</ul>" +
        '<button class="btn btn-secondary btn-block" type="button" data-action="go-handover">View handover card ' + icon("chevron") + "</button>" +
        "</section>"
      : "";

    var howto = (!latest && sheet.points.length)
      ? '<section class="block howto">' +
          '<h2 class="sec-title">How it works</h2>' +
          '<ol class="steps">' +
            '<li><span class="step-no">1</span><span>Walk your round and tap each point. Readings are checked against your limits as you type.</span></li>' +
            '<li><span class="step-no">2</span><span>Anything out of range becomes an open item that stays on the handover until someone resolves it.</span></li>' +
            '<li><span class="step-no">3</span><span>Finish the round, then share the card as text or show it full screen at shift change.</span></li>' +
          "</ol>" +
          '<button class="link-btn" type="button" data-action="load-sample">' + icon("spark") + " Or open a sample handover</button>" +
        "</section>"
      : "";

    return '<header class="page-head">' +
      '<p class="sheet-label">' + esc(sheet.name) + "</p>" +
      '<h1 id="view-title" tabindex="-1">Today&rsquo;s round</h1>' +
      '<p class="lede">' + esc(lede) + "</p>" +
      "</header>" +
      '<section class="block hero-block">' + start + "</section>" +
      openBlock + howto;
  }

  function pointRow(pt, round) {
    var e = round.entries[pt.id];
    var last = e ? null : E.lastFinishedEntry(state, pt.id, round.id);
    var st = e ? e.status : "todo";
    var sub;
    if (pt.kind === "reading") {
      sub = E.rangeText(pt);
      if (e && e.status !== "skipped" && e.value != null) sub += " · " + E.fmtValue(e.value, pt.unit);
      else if (!e && last && last.entry.kind === "reading" && last.entry.value != null) sub += " · last " + E.fmtValue(last.entry.value, pt.unit);
    } else {
      sub = "Check";
      if (e && e.status !== "skipped") sub += e.status === "ok" ? " · fine" : " · off";
      else if (!e && last && last.entry.kind === "check") sub += last.entry.status === "ok" ? " · last fine" : " · last off";
    }
    var openIss = !e ? state.issues.find(function (i) { return i.pointId === pt.id && i.status === "open"; }) : null;
    var word = st === "todo" ? "Not checked" : st === "ok" ? "Fine" : st === "issue" ? "Flagged" : "Skipped";
    return '<li><button class="point-row state-' + st + '" type="button" data-action="open-point" data-id="' + esc(pt.id) + '" aria-label="' + esc(pt.name + ". " + word + ". " + sub) + '">' +
      '<span class="state-glyph ' + st + '" aria-hidden="true">' + glyph(st) + "</span>" +
      '<span class="point-text">' +
        '<span class="point-name">' + esc(pt.name) + "</span>" +
        '<span class="point-sub">' + esc(sub) + "</span>" +
        (openIss ? '<span class="point-open">' + icon("warn") + "Open issue: " + esc(issueSummary(openIss)) + (openIss.note ? " — \u201c" + esc(openIss.note) + "\u201d" : "") + "</span>" : "") +
      "</span>" +
      '<span class="point-end" aria-hidden="true">' + icon("chevron") + "</span>" +
      "</button></li>";
  }

  function activeRoundView(round) {
    var p = E.progress(state, round);
    var pts = state.sheet.points;
    var ribbon = pts.map(function (pt) {
      var e = round.entries[pt.id];
      var cls = e ? (e.status === "ok" ? "ok" : e.status === "issue" ? "issue" : "skipped") : "";
      return '<span class="tick ' + cls + '"></span>';
    }).join("");
    var rows = pts.map(function (pt) { return pointRow(pt, round); }).join("");

    var line;
    if (p.left > 0) line = p.done + " of " + p.total + " checked" + (p.issue ? " · " + p.issue + " flagged" : "") + (p.skipped ? " · " + p.skipped + " skipped" : "");
    else if (p.issue > 0) line = p.issue + (p.issue === 1 ? " point flagged" : " points flagged") + ". Finish to hand over.";
    else if (p.skipped > 0) line = p.skipped + (p.skipped === 1 ? " point skipped" : " points skipped") + ". Finish to hand over.";
    else line = "All checked. Finish to hand over.";

    var footHint = p.left > 0 ? p.left + (p.left === 1 ? " point" : " points") + " left to check" : "The handover is built from this round.";

    return '<header class="page-head">' +
      '<p class="sheet-label">' + esc(state.sheet.name) + "</p>" +
      '<div class="round-title-row"><h1 id="view-title" tabindex="-1">Round in progress</h1><span class="started">' + E.formatClock(round.startedAt) + "</span></div>" +
      '<div class="ribbon" role="img" aria-label="' + esc("Progress: " + p.done + " of " + p.total + " checked" + (p.issue ? ", " + p.issue + " flagged" : "") + (p.skipped ? ", " + p.skipped + " skipped" : "")) + '">' + ribbon + "</div>" +
      '<p class="lede" aria-live="polite">' + esc(line) + "</p>" +
      "</header>" +
      '<ul class="point-list">' + rows + "</ul>" +
      '<section class="round-foot">' +
        '<button class="btn btn-primary btn-xl btn-block" type="button" data-action="finish-round"' + (p.left ? " disabled" : "") + ">Finish round</button>" +
        '<p class="hint-line">' + esc(footHint) + "</p>" +
        '<button class="link-btn" type="button" data-action="cancel-round">Cancel round</button>' +
      "</section>";
  }

  /* ---------------------------------------------------------- views: handover */

  function handoverHome() {
    var active = E.activeRound(state);
    return '<header class="page-head">' +
      '<h1 id="view-title" tabindex="-1">Handover</h1>' +
      '<p class="lede">No handover yet. Finish a round and Baton turns it into a one-screen handover for the next shift.</p>' +
      "</header>" +
      '<section class="block empty-card">' +
        '<button class="btn btn-primary btn-xl btn-block" type="button" data-action="go-round">' + icon("play") + (active ? " Back to the round" : " Go to today&rsquo;s round") + "</button>" +
        '<button class="btn btn-secondary btn-block" type="button" data-action="load-sample">' + icon("spark") + " Load a sample shift</button>" +
        '<p class="hint-line">The sample adds three realistic shifts so you can try the handover straight away. It replaces what is on this device.</p>' +
      "</section>";
  }

  function cardView(roundId) {
    var card = buildCard(roundId);
    if (!card) return handoverHome();
    var historical = !card.isLatest;
    var flash = ui.flashRoundId === roundId;
    ui.flashRoundId = null;
    var histCount = E.finishedRounds(state).length;

    var top = historical
      ? '<div class="past-bar"><button class="back-btn" type="button" data-action="back-latest">' + icon("back") + 'Latest</button><span class="past-label">Past handover · ' + esc(E.formatDayLong(card.finishedAt)) + "</span></div>"
      : "";

    var opens = card.open.length
      ? '<section class="card-sec">' +
          '<h2 class="sec-title">Needs attention <span class="count-badge warn">' + card.open.length + "</span></h2>" +
          '<ul class="issue-list">' + card.open.map(function (it) {
            return '<li class="issue-card">' +
              '<div class="issue-body">' +
                '<p class="issue-name">' + esc(it.name) + "</p>" +
                '<p class="issue-detail">' + esc(it.detail) + "</p>" +
                (it.note ? '<p class="issue-note">\u201c' + esc(it.note) + "\u201d</p>" : "") +
                '<p class="issue-meta"><span class="carry-tag ' + (it.isNew ? "is-new" : "") + '">' + esc(it.carryText) + "</span><span>open " + esc(it.sinceText) + "</span></p>" +
              "</div>" +
              (historical ? "" : '<button class="btn btn-outline btn-small" type="button" data-action="resolve-issue" data-id="' + esc(it.issueId) + '">Resolve</button>') +
            "</li>";
          }).join("") + "</ul>" +
        "</section>"
      : "";

    var changes = card.changes.length
      ? '<section class="card-sec">' +
          '<h2 class="sec-title">Changed since last round</h2>' +
          '<ul class="change-list">' + card.changes.map(function (ch) {
            return '<li class="change">' +
              '<span class="change-name">' + esc(ch.name) + "</span>" +
              '<span class="change-nums"><span>' + esc(ch.fromText) + '</span><span class="arrow" aria-hidden="true">→</span><span>' + esc(ch.toText) + "</span></span>" +
              '<span class="change-delta"><span aria-hidden="true">' + (ch.direction === "up" ? "▲" : "▼") + "</span> " + esc(ch.deltaText) + '<span class="sr-only"> ' + ch.direction + "</span></span>" +
            "</li>";
          }).join("") + "</ul>" +
        "</section>"
      : "";

    var closed = card.closed.length
      ? '<section class="card-sec">' +
          '<h2 class="sec-title">Closed this round</h2>' +
          '<ul class="closed-list">' + card.closed.map(function (cl) {
            return '<li class="closed"><span class="state-glyph small ok" aria-hidden="true">' + icon("check") + "</span><span><strong>" + esc(cl.name) + "</strong> — " + esc(cl.text) + "</span></li>";
          }).join("") + "</ul>" +
        "</section>"
      : "";

    var covered = '<section class="card-sec">' +
      '<h2 class="sec-title">Covered <span class="sec-note">' + card.counts.checked + " of " + card.counts.total + (card.counts.skipped ? " · " + card.counts.skipped + " skipped" : "") + "</span></h2>" +
      '<ul class="covered-list">' + card.covered.map(function (cv) {
        return '<li class="covered ' + cv.status + '">' +
          '<span class="state-glyph small ' + cv.status + '" aria-hidden="true">' + glyph(cv.status) + "</span>" +
          '<span class="cv-name">' + esc(cv.name) + "</span>" +
          '<span class="cv-val">' + esc(cv.readingText) + "</span>" +
        "</li>";
      }).join("") + "</ul>" +
      "</section>";

    return top +
      '<article class="card" aria-labelledby="view-title">' +
        '<header class="card-head">' +
          '<div class="card-head-text">' +
            '<h1 id="view-title" tabindex="-1">' + esc(card.sheetName) + "</h1>" +
            '<p class="card-date"><span>' + esc(E.formatDayLong(card.finishedAt)) + " · " + E.formatClock(card.finishedAt) + "</span>" + (card.by ? "<span>Prepared by " + esc(card.by) + "</span>" : "") + "</p>" +
            (card.sample ? '<p class="sample-tag">Sample data</p>' : "") +
          "</div>" +
          '<div class="stamp ' + card.status + (flash ? " stamp-land" : "") + '" aria-hidden="true"><span>Handed over</span><strong>' + E.formatClock(card.finishedAt) + "</strong></div>" +
        "</header>" +
        '<div class="status ' + card.status + '" role="status">' +
          '<span class="status-icon" aria-hidden="true">' + (card.status === "attention" ? icon("warn") : icon("check")) + "</span>" +
          '<div class="status-text"><p class="status-title">' + esc(card.headline) + '</p><p class="status-sub">' + esc(card.subline) + "</p></div>" +
        "</div>" +
        '<div class="card-actions">' +
          '<button class="btn btn-primary" type="button" data-action="share-handover" data-round="' + esc(card.roundId) + '">' + icon("share") + " Share handover</button>" +
          '<button class="btn btn-secondary" type="button" data-action="show-glance" data-round="' + esc(card.roundId) + '">' + icon("expand") + " Show to next shift</button>" +
        "</div>" +
        opens + changes + closed + covered +
        '<footer class="card-foot">' +
          '<button class="link-btn" type="button" data-action="copy-handover" data-round="' + esc(card.roundId) + '">' + icon("copy") + " Copy as text</button>" +
          '<button class="link-btn" type="button" data-action="open-history">Past handovers (' + histCount + ") " + icon("chevron") + "</button>" +
        "</footer>" +
      "</article>";
  }

  function historyView() {
    var list = E.finishedRounds(state).slice().reverse();
    var rows = list.map(function (r) {
      var card = E.buildHandover(state, r.id, nowIso(), { historical: true });
      var openCount = card ? card.open.length : 0;
      var badge = openCount
        ? '<span class="count-badge warn">' + openCount + " open</span>"
        : '<span class="count-badge ok">Clear</span>';
      return '<li><button class="history-row" type="button" data-action="open-past" data-round="' + esc(r.id) + '">' +
        '<span class="history-main">' +
          '<span class="history-date">' + esc(E.formatDay(r.finishedAt)) + " · " + E.formatClock(r.startedAt) + "–" + E.formatClock(r.finishedAt) + "</span>" +
          '<span class="history-sub">' + (r.by ? "by " + esc(r.by) + " · " : "") + (card ? card.counts.checked + " of " + card.counts.total + " checked" : "") + (r.sample ? " · Sample" : "") + "</span>" +
        "</span>" + badge + icon("chevron") +
        "</button></li>";
    }).join("");
    return '<header class="page-head">' +
      '<div class="past-bar"><button class="back-btn" type="button" data-action="close-history">' + icon("back") + "Handover</button></div>" +
      '<h1 id="view-title" tabindex="-1">Past handovers</h1>' +
      '<p class="lede">' + list.length + (list.length === 1 ? " handover" : " handovers") + " on this device.</p>" +
      "</header>" +
      '<ul class="history-list">' + rows + "</ul>";
  }

  /* ---------------------------------------------------------- views: sheet */

  function sheetView() {
    var pts = state.sheet.points;
    var rows = pts.map(function (p, i) {
      return '<li class="sheet-row">' +
        '<span class="sheet-order">' +
          '<button class="icon-btn sm" type="button" data-action="move-up" data-id="' + esc(p.id) + '" aria-label="Move ' + esc(p.name) + ' up"' + (i === 0 ? " disabled" : "") + ">" + icon("up") + "</button>" +
          '<button class="icon-btn sm" type="button" data-action="move-down" data-id="' + esc(p.id) + '" aria-label="Move ' + esc(p.name) + ' down"' + (i === pts.length - 1 ? " disabled" : "") + ">" + icon("down") + "</button>" +
        "</span>" +
        '<span class="sheet-text"><span class="sheet-name">' + esc(p.name) + '</span><span class="sheet-sub">' + esc(p.kind === "reading" ? E.rangeText(p) : "Check only") + "</span></span>" +
        '<button class="icon-btn" type="button" data-action="edit-point" data-id="' + esc(p.id) + '" aria-label="Edit ' + esc(p.name) + '">' + icon("edit") + "</button>" +
        "</li>";
    }).join("");

    var install = ui.install
      ? '<button class="btn btn-secondary btn-block" type="button" data-action="install-app">' + icon("download") + " Install Baton on this device</button>"
      : "";

    return '<header class="page-head">' +
        '<p class="sheet-label">Round sheet</p>' +
        '<h1 id="view-title" tabindex="-1">' + esc(state.sheet.name) + "</h1>" +
        '<button class="link-btn" type="button" data-action="rename-sheet">' + icon("edit") + " Rename</button>" +
      "</header>" +
      "<section>" +
        '<div class="sec-head"><h2 class="sec-title">Points <span class="sec-note">' + pts.length + "</span></h2></div>" +
        '<ul class="sheet-list">' + rows + "</ul>" +
        '<button class="btn btn-secondary btn-block" type="button" data-action="add-point">' + icon("plus") + " Add point</button>" +
      "</section>" +
      '<section class="set-sec">' +
        '<h2 class="sec-title">Settings</h2>' +
        '<label class="field-label" for="preparer">Your name <span class="opt">shown as &ldquo;Prepared by&rdquo; on the handover</span></label>' +
        '<input id="preparer" class="text-input" type="text" maxlength="40" autocomplete="off" value="' + esc(state.settings.preparer) + '" placeholder="e.g. Hae Yong">' +
        '<div class="field-label" id="textsize-label">Text size</div>' +
        '<div class="segmented" role="group" aria-labelledby="textsize-label">' +
          '<button class="seg ' + (state.settings.textSize === "standard" ? "on" : "") + '" type="button" data-action="set-textsize" data-v="standard" aria-pressed="' + (state.settings.textSize === "standard") + '">Standard</button>' +
          '<button class="seg ' + (state.settings.textSize === "large" ? "on" : "") + '" type="button" data-action="set-textsize" data-v="large" aria-pressed="' + (state.settings.textSize === "large") + '">Large</button>' +
        "</div>" +
      "</section>" +
      '<section class="set-sec">' +
        '<h2 class="sec-title">Data</h2>' +
        '<div class="btn-grid">' +
          '<button class="btn btn-secondary" type="button" data-action="export-data">' + icon("download") + " Export</button>" +
          '<button class="btn btn-secondary" type="button" data-action="import-data">' + icon("upload") + " Import</button>" +
        "</div>" +
        '<input id="import-file" class="sr-only" type="file" accept="application/json,.json" tabindex="-1" aria-hidden="true">' +
        '<button class="btn btn-secondary btn-block" type="button" data-action="load-sample">' + icon("spark") + " Load a sample shift</button>" +
        install +
        '<button class="btn btn-danger-quiet btn-block" type="button" data-action="reset-all">Reset everything</button>' +
        '<p class="fine-print">Everything stays on this device: no account, no server, works offline. ' +
        (storageOk ? "" : "This browser is blocking local storage, so changes will not be kept after you close the tab. ") +
        "Add Baton to your home screen from the browser menu to open it like an app.</p>" +
      "</section>";
  }

  /* ---------------------------------------------------------- dialogs */

  function openModal(modal) {
    ui.modalOpener = doc.activeElement;
    ui.modal = modal;
    ui.glance = null;
    renderLayer();
  }

  function closeModal(restoreFocus) {
    var opener = ui.modalOpener;
    ui.modal = null;
    ui.modalOpener = null;
    renderLayer();
    if (restoreFocus !== false && opener && doc.contains(opener) && typeof opener.focus === "function") opener.focus();
  }

  function modalHtml(m) {
    if (m.type === "point") return pointDialogHtml(m);
    if (m.type === "pointEdit") return pointEditDialogHtml(m);
    if (m.type === "resolve") return resolveDialogHtml(m);
    if (m.type === "rename") return renameDialogHtml(m);
    if (m.type === "confirm") return confirmDialogHtml(m);
    return "";
  }

  function pointDialogHtml(m) {
    var pt = E.pointById(state, m.pointId);
    if (!pt) return "";
    var round = E.roundById(state, m.roundId);
    var entry = round ? round.entries[pt.id] : null;
    var openIss = state.issues.find(function (i) { return i.pointId === pt.id && i.status === "open"; });

    var head = '<div class="dlg-grab" aria-hidden="true"></div>' +
      '<div class="dlg-head">' +
        '<div><h2 id="dlg-title">' + esc(pt.name) + '</h2><p class="dlg-range">' + esc(pt.kind === "reading" ? E.rangeText(pt) : "Check only") + "</p></div>" +
        '<button class="icon-btn" type="button" data-action="dlg-close" aria-label="Close">' + icon("x") + "</button>" +
      "</div>";
    var hint = pt.hint ? '<p class="dlg-hint">' + esc(pt.hint) + "</p>" : "";
    var openNote = openIss
      ? '<div class="dlg-note open-issue"><strong>Open issue</strong> (' + esc(E.sinceText(openIss.openedAt, nowIso())) + "): " + esc(issueSummary(openIss)) + (openIss.note ? " — \u201c" + esc(openIss.note) + "\u201d" : "") + "</div>"
      : "";

    var body;
    if (pt.kind === "reading") {
      var value = entry && entry.status !== "skipped" && entry.value != null ? E.formatNumber(entry.value) : "";
      var note = entry ? entry.note : (m.note || "");
      body = head + hint + openNote +
        '<label class="field-label" for="reading-input">Reading</label>' +
        '<div class="reading-row">' +
          '<input id="reading-input" class="reading-input" type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" spellcheck="false" aria-describedby="reading-feedback" value="' + esc(value) + '">' +
          (pt.unit ? '<span class="reading-unit">' + esc(pt.unit) + "</span>" : "") +
        "</div>" +
        '<p id="reading-feedback" class="feedback fb-neutral" aria-live="polite"></p>' +
        '<label class="field-label" for="note-input">Note <span class="opt">optional</span></label>' +
        '<textarea id="note-input" class="note-input" rows="2" maxlength="280" placeholder="What did you see?">' + esc(note) + "</textarea>" +
        '<p class="dlg-error" id="dlg-error" role="alert"' + (m.error ? "" : " hidden") + ">" + esc(m.error || "") + "</p>" +
        '<div class="dlg-actions">' +
          '<button class="btn btn-primary btn-big" type="button" id="dlg-save" data-action="dlg-save">Save reading</button>' +
          '<button class="link-btn" type="button" data-action="dlg-skip">Skip this point</button>' +
        "</div>";
    } else {
      var choice = m.choice;
      var canSaveCheck = choice === "ok" || (choice === "issue" && (m.note || "").trim().length > 0);
      body = head + hint + openNote +
        '<div class="choices" role="group" aria-label="What did you find?">' +
          '<button class="choice" type="button" data-action="dlg-choice" data-choice="ok" aria-pressed="' + (choice === "ok") + '">' + icon("check") + "Looks fine</button>" +
          '<button class="choice issue" type="button" data-action="dlg-choice" data-choice="issue" aria-pressed="' + (choice === "issue") + '">' + icon("warn") + "Something&rsquo;s off</button>" +
        "</div>" +
        (choice === "issue"
          ? '<label class="field-label" for="note-input">What&rsquo;s wrong?</label>' +
            '<textarea id="note-input" class="note-input" rows="2" maxlength="280" placeholder="e.g. knocking from the pump, leak at the seal">' + esc(m.note || "") + "</textarea>" +
            '<p class="helper">One line is enough. The next shift sees this note on the handover.</p>'
          : "") +
        (choice === "ok" && openIss
          ? '<p class="dlg-note plain">Saving will close the open issue (open ' + esc(E.sinceText(openIss.openedAt, nowIso())) + ").</p>"
          : "") +
        '<p class="dlg-error" id="dlg-error" role="alert"' + (m.error ? "" : " hidden") + ">" + esc(m.error || "") + "</p>" +
        '<div class="dlg-actions">' +
          '<button class="btn btn-primary btn-big" type="button" id="dlg-save" data-action="dlg-save"' + (canSaveCheck ? "" : " disabled") + ">Save check</button>" +
          '<button class="link-btn" type="button" data-action="dlg-skip">Skip this point</button>' +
        "</div>";
    }
    return '<div class="scrim" data-scrim="1"><section class="dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-title">' + body + "</section></div>";
  }

  function pointEditDialogHtml(m) {
    var d = m.draft;
    var editing = !!m.pointId;
    var reading = d.kind === "reading";
    return '<div class="scrim" data-scrim="1"><section class="dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-title">' +
      '<div class="dlg-grab" aria-hidden="true"></div>' +
      '<div class="dlg-head"><h2 id="dlg-title">' + (editing ? "Edit point" : "Add point") + '</h2><button class="icon-btn" type="button" data-action="dlg-close" aria-label="Close">' + icon("x") + "</button></div>" +
      '<label class="field-label" for="pt-name">Name</label>' +
      '<input id="pt-name" class="text-input" type="text" maxlength="48" autocomplete="off" value="' + esc(d.name) + '" placeholder="e.g. Boiler pressure">' +
      '<div class="field-label" id="pt-kind-label">Type</div>' +
      '<div class="segmented" role="group" aria-labelledby="pt-kind-label">' +
        '<button class="seg ' + (reading ? "on" : "") + '" type="button" data-action="pt-kind" data-kind="reading" aria-pressed="' + reading + '">Reading with limits</button>' +
        '<button class="seg ' + (!reading ? "on" : "") + '" type="button" data-action="pt-kind" data-kind="check" aria-pressed="' + (!reading) + '">Check only</button>' +
      "</div>" +
      (reading
        ? '<div class="field-row">' +
            '<div><label class="field-label" for="pt-min">Lowest OK</label><input id="pt-min" class="text-input" type="text" inputmode="decimal" autocomplete="off" value="' + esc(d.min) + '" placeholder="optional"></div>' +
            '<div><label class="field-label" for="pt-max">Highest OK</label><input id="pt-max" class="text-input" type="text" inputmode="decimal" autocomplete="off" value="' + esc(d.max) + '" placeholder="optional"></div>' +
          "</div>" +
          '<label class="field-label" for="pt-unit">Unit <span class="opt">optional, e.g. bar, °C, %</span></label>' +
          '<input id="pt-unit" class="text-input" type="text" maxlength="8" autocomplete="off" value="' + esc(d.unit) + '" placeholder="bar">'
        : "") +
      '<label class="field-label" for="pt-hint">Hint <span class="opt">optional, shown while checking</span></label>' +
      '<input id="pt-hint" class="text-input" type="text" maxlength="280" autocomplete="off" value="' + esc(d.hint) + '" placeholder="How to read it, or what to look for">' +
      '<p class="dlg-error" id="dlg-error" role="alert"' + (m.error ? "" : " hidden") + ">" + esc(m.error || "") + "</p>" +
      '<div class="dlg-actions">' +
        '<button class="btn btn-primary btn-big" type="button" data-action="pt-save">' + (editing ? "Save point" : "Add point") + "</button>" +
        (editing ? '<button class="link-btn" type="button" data-action="pt-delete">Delete this point</button>' : "") +
      "</div>" +
      "</section></div>";
  }

  function resolveDialogHtml(m) {
    var iss = state.issues.find(function (i) { return i.id === m.issueId; });
    if (!iss) return "";
    return '<div class="scrim" data-scrim="1"><section class="dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-title">' +
      '<div class="dlg-grab" aria-hidden="true"></div>' +
      '<div class="dlg-head"><div><h2 id="dlg-title">Resolve item</h2><p class="dlg-range">' + esc(iss.name) + " · " + esc(issueSummary(iss)) + '</p></div><button class="icon-btn" type="button" data-action="dlg-close" aria-label="Close">' + icon("x") + "</button></div>" +
      (iss.note ? '<p class="dlg-note plain">\u201c' + esc(iss.note) + "\u201d</p>" : "") +
      '<label class="field-label" for="rs-note">Closing note <span class="opt">optional</span></label>' +
      '<textarea id="rs-note" class="note-input" rows="2" maxlength="280" placeholder="e.g. Replaced the gauge, reading steady">' + esc(m.note || "") + "</textarea>" +
      '<p class="dlg-error" id="dlg-error" role="alert" hidden></p>' +
      '<div class="dlg-actions">' +
        '<button class="btn btn-primary btn-big" type="button" data-action="rs-save">Mark as resolved</button>' +
        '<button class="link-btn" type="button" data-action="dlg-close">Cancel</button>' +
      "</div>" +
      "</section></div>";
  }

  function renameDialogHtml(m) {
    return '<div class="scrim" data-scrim="1"><section class="dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-title">' +
      '<div class="dlg-grab" aria-hidden="true"></div>' +
      '<div class="dlg-head"><h2 id="dlg-title">Name this round sheet</h2><button class="icon-btn" type="button" data-action="dlg-close" aria-label="Close">' + icon("x") + "</button></div>" +
      '<label class="field-label" for="sheet-name-input">Sheet name</label>' +
      '<input id="sheet-name-input" class="text-input" type="text" maxlength="60" autocomplete="off" value="' + esc(m.value || "") + '" placeholder="e.g. Boiler house — daily round">' +
      '<p class="dlg-error" id="dlg-error" role="alert"' + (m.error ? "" : " hidden") + ">" + esc(m.error || "") + "</p>" +
      '<div class="dlg-actions">' +
        '<button class="btn btn-primary btn-big" type="button" data-action="rn-save">Save name</button>' +
        '<button class="link-btn" type="button" data-action="dlg-close">Cancel</button>' +
      "</div>" +
      "</section></div>";
  }

  function confirmDialogHtml(m) {
    return '<div class="scrim" data-scrim="1"><section class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dlg-title" aria-describedby="dlg-body">' +
      '<div class="dlg-grab" aria-hidden="true"></div>' +
      '<div class="dlg-head"><h2 id="dlg-title">' + esc(m.title) + "</h2></div>" +
      '<p class="confirm-body" id="dlg-body">' + esc(m.body) + "</p>" +
      '<div class="confirm-actions">' +
        '<button class="btn btn-secondary" type="button" data-action="cf-no">' + esc(m.cancelLabel) + "</button>" +
        '<button class="btn ' + (m.danger ? "btn-danger-solid" : "btn-primary") + '" type="button" data-action="cf-yes">' + esc(m.confirmLabel) + "</button>" +
      "</div>" +
      "</section></div>";
  }

  function openConfirm(title, body, confirmLabel, cancelLabel, onConfirm, danger) {
    openModal({ type: "confirm", title: title, body: body, confirmLabel: confirmLabel, cancelLabel: cancelLabel || "Cancel", onConfirm: onConfirm, danger: !!danger, focusSel: '[data-action="cf-no"]' });
  }

  function showDialogError(text) {
    var err = layer.querySelector("#dlg-error");
    if (err) { err.textContent = text; err.hidden = false; }
  }

  function openPointDialog(pointId) {
    var round = E.activeRound(state);
    if (!round) return;
    var pt = E.pointById(state, pointId);
    if (!pt) return;
    var entry = round.entries[pointId];
    var m = {
      type: "point", pointId: pointId, roundId: round.id,
      choice: entry && (entry.status === "ok" || entry.status === "issue") ? entry.status : null,
      note: entry ? entry.note : "", error: ""
    };
    openModal(m);
    if (pt.kind === "reading") {
      updateReadingFeedback();
      var inp = layer.querySelector("#reading-input");
      if (inp) { inp.focus(); var n = inp.value.length; try { inp.setSelectionRange(n, n); } catch (e) {} }
    } else {
      var target = m.choice ? layer.querySelector('[data-action="dlg-choice"][data-choice="' + m.choice + '"]') : layer.querySelector('[data-action="dlg-choice"][data-choice="ok"]');
      if (target) target.focus();
    }
  }

  function updateReadingFeedback() {
    var m = ui.modal;
    if (!m || m.type !== "point") return;
    var pt = E.pointById(state, m.pointId);
    if (!pt) return;
    var input = layer.querySelector("#reading-input");
    var fb = layer.querySelector("#reading-feedback");
    var save = layer.querySelector("#dlg-save");
    var noteEl = layer.querySelector("#note-input");
    if (!input || !fb) return;
    var raw = input.value;
    var trimmed = raw.trim();
    var openIss = state.issues.find(function (i) { return i.pointId === pt.id && i.status === "open"; });
    var parsed = E.parseReading(raw);
    var cls = "fb-neutral", text = "", canSave = false, isIssue = false;
    if (trimmed === "") {
      text = "Type the number you read, like " + (pt.min != null ? E.formatNumber(pt.min) : "1.2") + ".";
    } else if (!parsed.ok) {
      text = parsed.error;
    } else {
      var ev = E.evaluateReading(pt, parsed.value);
      canSave = true;
      isIssue = ev.status === "issue";
      if (isIssue) {
        cls = "fb-issue";
        text = ev.message + (openIss ? ". Updates the open issue." : ". This will be logged for the next shift.");
      } else if (openIss) {
        cls = "fb-ok";
        text = ev.message + ". Back in range: saving will close the open issue (open " + E.sinceText(openIss.openedAt, nowIso()) + ").";
      } else {
        cls = "fb-ok";
        text = ev.message + ".";
      }
    }
    fb.className = "feedback " + cls;
    fb.textContent = text;
    if (save) save.disabled = !canSave;
    if (noteEl) noteEl.placeholder = isIssue ? "What did you see? (optional)" : "Anything to add? (optional)";
    if (m.error) { m.error = ""; var err = layer.querySelector("#dlg-error"); if (err) err.hidden = true; }
  }

  function savePointEntry() {
    var m = ui.modal;
    if (!m || m.type !== "point") return;
    var pt = E.pointById(state, m.pointId);
    if (!pt) return;
    var noteEl = layer.querySelector("#note-input");
    var note = noteEl ? noteEl.value : (m.note || "");
    var input;
    if (pt.kind === "reading") {
      var inp = layer.querySelector("#reading-input");
      input = { value: inp ? inp.value : "", note: note };
    } else {
      if (!m.choice) { showDialogError("Choose Looks fine or Something's off."); return; }
      input = { choice: m.choice, note: note };
    }
    var res = E.recordEntry(state, m.roundId, m.pointId, input, nowIso());
    if (!res.ok) { m.error = res.error; showDialogError(res.error); return; }
    var msg;
    if (res.outcome.status === "issue") msg = res.outcome.createdIssue ? "Flagged. It is on the handover for the next shift." : "Flagged again — open issue updated.";
    else if (res.outcome.closedIssue && !res.outcome.closedIssue.withdrawn) msg = "Saved. Back in range — open issue closed.";
    else msg = pt.kind === "check" ? "Saved — looks fine." : "Saved — in range.";
    ui.modal = null;
    ui.modalOpener = null;
    ui.focus = { action: "row", id: m.pointId };
    commit(res.state);
    toast(msg);
  }

  function skipPointEntry() {
    var m = ui.modal;
    if (!m || m.type !== "point") return;
    var res = E.skipPoint(state, m.roundId, m.pointId, nowIso());
    if (!res.ok) { showDialogError(res.error); return; }
    ui.modal = null;
    ui.modalOpener = null;
    ui.focus = { action: "row", id: m.pointId };
    commit(res.state);
    toast("Skipped. It will show as skipped on the handover.");
  }

  function syncPointDraft() {
    var m = ui.modal;
    if (!m || m.type !== "pointEdit") return;
    var g = function (id) { var el = layer.querySelector("#" + id); return el ? el.value : null; };
    var v;
    v = g("pt-name"); if (v !== null) m.draft.name = v;
    v = g("pt-min"); if (v !== null) m.draft.min = v;
    v = g("pt-max"); if (v !== null) m.draft.max = v;
    v = g("pt-unit"); if (v !== null) m.draft.unit = v;
    v = g("pt-hint"); if (v !== null) m.draft.hint = v;
  }

  function openPointEditDialog(pointId) {
    var pt = pointId ? E.pointById(state, pointId) : null;
    var draft = pt
      ? { name: pt.name, kind: pt.kind, unit: pt.unit || "", min: pt.min != null ? E.formatNumber(pt.min) : "", max: pt.max != null ? E.formatNumber(pt.max) : "", hint: pt.hint || "" }
      : { name: "", kind: "reading", unit: "", min: "", max: "", hint: "" };
    openModal({ type: "pointEdit", pointId: pt ? pt.id : null, draft: draft, error: "" });
    var name = layer.querySelector("#pt-name");
    if (name) name.focus();
  }

  function savePointEdit() {
    var m = ui.modal;
    if (!m || m.type !== "pointEdit") return;
    syncPointDraft();
    var d = m.draft;
    var input = { name: d.name, kind: d.kind, unit: d.unit, min: d.min, max: d.max, hint: d.hint };
    var res = m.pointId ? E.updatePoint(state, m.pointId, input, nowIso()) : E.addPoint(state, input, nowIso());
    if (!res.ok) { m.error = res.error; showDialogError(res.error); return; }
    ui.modal = null;
    ui.modalOpener = null;
    if (m.pointId) ui.focus = { action: "selector", selector: '[data-action="edit-point"][data-id="' + m.pointId + '"]' };
    commit(res.state);
    toast(m.pointId ? "Point saved." : "Point added.");
  }

  function openResolveDialog(issueId) {
    var iss = state.issues.find(function (i) { return i.id === issueId; });
    if (!iss) return;
    var latest = E.latestFinishedRound(state);
    openModal({ type: "resolve", issueId: issueId, roundId: latest ? latest.id : null, note: "", error: "" });
    var ta = layer.querySelector("#rs-note");
    if (ta) ta.focus();
  }

  function saveResolve() {
    var m = ui.modal;
    if (!m || m.type !== "resolve") return;
    var ta = layer.querySelector("#rs-note");
    var res = E.resolveIssue(state, m.issueId, nowIso(), ta ? ta.value : "", m.roundId || null);
    if (!res.ok) { showDialogError(res.error); return; }
    ui.modal = null;
    ui.modalOpener = null;
    ui.focus = { action: "view-title" };
    commit(res.state);
    toast("Resolved. Taken off the handover.");
  }

  /* ---------------------------------------------------------- glance & share */

  function glanceHtml(roundId) {
    var card = buildCard(roundId);
    if (!card) return "";
    var rest = card.counts.ok;
    var more = card.counts.skipped ? ", " + card.counts.skipped + " skipped" : "";
    var changes = card.changes.slice(0, 4).map(function (ch) { return "<li>" + esc(ch.text) + "</li>"; }).join("");
    var inner;
    if (card.status === "attention") {
      inner = '<p class="glance-headline">' + esc(card.headline) + "</p>" +
        '<ul class="glance-list">' + card.open.map(function (it) {
          return "<li><p class=\"glance-name\">" + esc(it.name) + '</p><p class="glance-detail">' + esc(it.detail) + "</p>" + (it.note ? '<p class="glance-note">\u201c' + esc(it.note) + "\u201d</p>" : "") + "</li>";
        }).join("") + "</ul>" +
        (changes ? '<ul class="glance-changes">' + changes + "</ul>" : "") +
        '<p class="glance-rest">All other ' + rest + (rest === 1 ? " point" : " points") + " checked and fine" + esc(more) + ".</p>";
    } else {
      inner = '<p class="glance-headline">' + esc(card.headline) + "</p>" +
        '<p class="glance-clear">' + card.counts.checked + " of " + card.counts.total + " points checked" + (card.counts.skipped ? " · " + card.counts.skipped + " skipped" : "") + ". Nothing open for the next shift.</p>";
    }
    return '<div class="glance ' + card.status + '" role="dialog" aria-modal="true" aria-label="Handover for the next shift. Tap anywhere or press Escape to close." tabindex="-1" data-action="close-glance">' +
      '<div class="glance-inner">' +
        '<p class="glance-sheet">' + esc(card.sheetName) + "</p>" +
        '<p class="glance-time">' + esc(E.formatDayLong(card.finishedAt)) + " · " + E.formatClock(card.finishedAt) + (card.by ? " · " + esc(card.by) : "") + "</p>" +
        inner +
      "</div>" +
      '<p class="glance-hint">Tap anywhere to close</p>' +
      "</div>";
  }

  function openGlance(roundId) {
    ui.modal = null;
    ui.glance = roundId;
    renderLayer();
    var g = layer.querySelector(".glance");
    if (g) g.focus();
  }

  function closeGlance() {
    ui.glance = null;
    renderLayer();
    var btn = view.querySelector('[data-action="show-glance"]');
    if (btn) btn.focus();
  }

  function copyHandoverText(text) {
    function fallback() {
      try {
        var ta = doc.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.top = "0";
        ta.style.opacity = "0";
        doc.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, text.length);
        var ok = doc.execCommand("copy");
        doc.body.removeChild(ta);
        toast(ok ? "Handover copied as text — paste it into your team chat." : "Copy is blocked in this browser. Use Share instead.");
      } catch (e) {
        toast("Copy is blocked in this browser.");
      }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        toast("Handover copied as text — paste it into your team chat.");
      }).catch(fallback);
    } else {
      fallback();
    }
  }

  function shareCard(roundId, mode) {
    var card = buildCard(roundId);
    if (!card) return;
    var text = E.handoverText(card);
    if (mode === "share" && typeof navigator.share === "function") {
      navigator.share({ title: "Baton handover", text: text }).then(function () {
        toast("Shared.");
      }).catch(function (err) {
        if (err && err.name === "AbortError") return;
        copyHandoverText(text);
      });
      return;
    }
    copyHandoverText(text);
  }

  /* ---------------------------------------------------------- round actions */

  function doFinishRound() {
    var round = E.activeRound(state);
    if (!round) return;
    var res = E.finishRound(state, round.id, nowIso());
    if (!res.ok) { toast(res.error); return; }
    ui.tab = "handover";
    ui.historyOpen = false;
    ui.viewRoundId = null;
    ui.flashRoundId = round.id;
    ui.focus = { action: "view-title" };
    commit(res.state);
    view.scrollTop = 0;
    toast("Round finished. Handover ready.");
  }

  function onFinishRound() {
    var round = E.activeRound(state);
    if (!round) return;
    var p = E.progress(state, round);
    if (p.left > 0) return;
    if (p.skipped > 0) {
      openConfirm(
        "Finish this round?",
        p.skipped + (p.skipped === 1 ? " point was" : " points were") + " skipped. The handover will show " + (p.skipped === 1 ? "it" : "them") + " as skipped.",
        "Finish round", "Keep going", doFinishRound
      );
    } else {
      doFinishRound();
    }
  }

  function doLoadSample() {
    state = E.loadSample(nowIso());
    writeRaw(E.serialize(state));
    ui.tab = "handover";
    ui.historyOpen = false;
    ui.viewRoundId = null;
    ui.flashRoundId = null;
    ui.focus = { action: "view-title" };
    render();
    view.scrollTop = 0;
    toast("Sample shift loaded — three rounds are in Past handovers.");
  }

  function askLoadSample() {
    openConfirm(
      "Load a sample shift?",
      "This adds three realistic shifts, replacing the round sheet, rounds and open items on this device.",
      "Load sample", "Cancel", doLoadSample
    );
  }

  function exportData() {
    try {
      var blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
      var url = URL.createObjectURL(blob);
      var a = doc.createElement("a");
      a.href = url;
      a.download = "baton-backup-" + nowIso().slice(0, 10) + ".json";
      doc.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
      toast("Backup downloaded.");
    } catch (e) {
      toast("This browser blocked the download.");
    }
  }

  function handleImportFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var loaded = E.loadState(String(reader.result), nowIso());
      if (!loaded) { toast("That file is not a Baton backup."); return; }
      state = loaded;
      writeRaw(E.serialize(state));
      ui.tab = "round";
      ui.viewRoundId = null;
      ui.historyOpen = false;
      ui.focus = { action: "view-title" };
      render();
      view.scrollTop = 0;
      toast("Backup restored.");
    };
    reader.onerror = function () { toast("Could not read that file."); };
    reader.readAsText(file);
  }

  function resetAll() {
    state = E.defaultState(nowIso());
    writeRaw(E.serialize(state));
    ui.tab = "round";
    ui.viewRoundId = null;
    ui.historyOpen = false;
    ui.focus = { action: "view-title" };
    render();
    view.scrollTop = 0;
    toast("Everything reset to the starter sheet.");
  }

  function goTab(tab) {
    ui.tab = tab;
    ui.historyOpen = false;
    if (tab === "handover") ui.viewRoundId = null;
    ui.focus = { action: "view-title" };
    render();
    view.scrollTop = 0;
  }

  /* ---------------------------------------------------------- actions */

  function handleAction(action, el) {
    var id = el.getAttribute("data-id");
    var roundId = el.getAttribute("data-round");
    var res;
    switch (action) {
      case "start-round":
        res = E.startRound(state, nowIso());
        if (!res.ok) { toast(res.error); return; }
        ui.tab = "round";
        ui.focus = { action: "view-title" };
        commit(res.state);
        view.scrollTop = 0;
        toast("Round started. Tap a point to record it.");
        break;
      case "open-point":
        openPointDialog(id);
        break;
      case "finish-round":
        onFinishRound();
        break;
      case "cancel-round":
        openConfirm("Cancel this round?", "The points you have checked so far will be discarded. Nothing goes on the handover.", "Cancel round", "Keep going", function () {
          var round = E.activeRound(state);
          if (!round) return;
          commit(E.cancelRound(state, round.id));
          toast("Round cancelled.");
        }, true);
        break;
      case "go-handover":
        goTab("handover");
        break;
      case "go-round":
        goTab("round");
        break;
      case "go-sheet":
        goTab("sheet");
        break;
      case "load-sample":
        askLoadSample();
        break;
      case "share-handover":
        shareCard(roundId, "share");
        break;
      case "copy-handover":
        shareCard(roundId, "copy");
        break;
      case "show-glance":
        openGlance(roundId);
        break;
      case "close-glance":
        closeGlance();
        break;
      case "resolve-issue":
        openResolveDialog(id);
        break;
      case "open-history":
        ui.historyOpen = true;
        ui.focus = { action: "view-title" };
        renderView();
        view.scrollTop = 0;
        break;
      case "close-history":
        ui.historyOpen = false;
        ui.focus = { action: "view-title" };
        renderView();
        view.scrollTop = 0;
        break;
      case "open-past":
        ui.viewRoundId = roundId;
        ui.historyOpen = false;
        ui.focus = { action: "view-title" };
        renderView();
        view.scrollTop = 0;
        break;
      case "back-latest":
        ui.viewRoundId = null;
        ui.focus = { action: "view-title" };
        renderView();
        view.scrollTop = 0;
        break;
      case "add-point":
        openPointEditDialog(null);
        break;
      case "edit-point":
        openPointEditDialog(id);
        break;
      case "move-up":
      case "move-down":
        ui.focus = { action: "selector", selector: '[data-action="' + action + '"][data-id="' + id + '"]' };
        commit(E.movePoint(state, id, action === "move-up" ? "up" : "down"));
        break;
      case "rename-sheet":
        openModal({ type: "rename", value: state.sheet.name, error: "" });
        var rn = layer.querySelector("#sheet-name-input");
        if (rn) { rn.focus(); rn.select(); }
        break;
      case "set-textsize":
        ui.focus = { action: "selector", selector: '[data-action="set-textsize"][data-v="' + el.getAttribute("data-v") + '"]' };
        commit(E.updateSettings(state, { textSize: el.getAttribute("data-v") }));
        break;
      case "export-data":
        exportData();
        break;
      case "import-data":
        var file = $("#import-file");
        if (file) file.click();
        break;
      case "reset-all":
        openConfirm("Reset everything?", "This clears the round sheet, all rounds, past handovers and open items on this device. It cannot be undone.", "Reset everything", "Cancel", resetAll, true);
        break;
      case "install-app":
        if (ui.install) {
          ui.install.prompt();
          ui.install.userChoice.then(function () { ui.install = null; if (ui.tab === "sheet") renderView(); });
        }
        break;

      /* dialogs */
      case "dlg-close":
        closeModal();
        break;
      case "dlg-save":
        savePointEntry();
        break;
      case "dlg-skip":
        skipPointEntry();
        break;
      case "dlg-choice":
        if (ui.modal && ui.modal.type === "point") {
          var noteEl = layer.querySelector("#note-input");
          if (noteEl) ui.modal.note = noteEl.value;
          ui.modal.choice = el.getAttribute("data-choice");
          ui.modal.error = "";
          ui.modal.focusSel = ui.modal.choice === "issue" ? "#note-input" : '[data-action="dlg-choice"][data-choice="ok"]';
          renderLayer();
        }
        break;
      case "pt-kind":
        syncPointDraft();
        if (ui.modal && ui.modal.type === "pointEdit") {
          ui.modal.draft.kind = el.getAttribute("data-kind");
          ui.modal.error = "";
          ui.modal.focusSel = '[data-action="pt-kind"][data-kind="' + ui.modal.draft.kind + '"]';
          renderLayer();
        }
        break;
      case "pt-save":
        savePointEdit();
        break;
      case "pt-delete":
        if (ui.modal && ui.modal.type === "pointEdit" && ui.modal.pointId) {
          var pid = ui.modal.pointId;
          var pname = ui.modal.draft.name || "this point";
          openConfirm("Delete " + pname + "?", "Past handovers keep what was already recorded. An open issue for this point stays on the handover until you resolve it.", "Delete point", "Keep it", function () {
            var del = E.deletePoint(state, pid);
            if (!del.ok) { toast(del.error); return; }
            ui.focus = { action: "view-title" };
            commit(del.state);
            toast("Point deleted.");
          }, true);
        }
        break;
      case "rs-save":
        saveResolve();
        break;
      case "rn-save":
        if (ui.modal && ui.modal.type === "rename") {
          var input = layer.querySelector("#sheet-name-input");
          var value = input ? input.value : (ui.modal.value || "");
          var ren = E.renameSheet(state, value, nowIso());
          if (!ren.ok) { ui.modal.error = ren.error; showDialogError(ren.error); return; }
          ui.modal = null;
          ui.modalOpener = null;
          ui.focus = { action: "view-title" };
          commit(ren.state);
          toast("Sheet renamed.");
        }
        break;
      case "cf-yes":
        if (ui.modal && ui.modal.type === "confirm") {
          var fn = ui.modal.onConfirm;
          ui.modal = null;
          ui.modalOpener = null;
          renderLayer();
          if (typeof fn === "function") fn();
        }
        break;
      case "cf-no":
        closeModal();
        break;
      default:
        break;
    }
  }

  /* ---------------------------------------------------------- events */

  var tabButtons = doc.querySelectorAll(".tab");
  for (var t = 0; t < tabButtons.length; t++) {
    (function (btn) {
      btn.addEventListener("click", function () { goTab(btn.dataset.tab); });
    })(tabButtons[t]);
  }

  doc.addEventListener("click", function (e) {
    var target = e.target;
    if (!target) return;
    if (target.matches && target.matches("[data-scrim]")) {
      if (ui.modal && ui.modal.type === "confirm") { /* a scrim tap cancels too */ }
      closeModal();
      return;
    }
    var el = target.closest ? target.closest("[data-action]") : null;
    if (!el || el.disabled) return;
    handleAction(el.getAttribute("data-action"), el);
  });

  layer.addEventListener("input", function (e) {
    var m = ui.modal;
    if (!m) return;
    var id = e.target && e.target.id;
    if (m.type === "point") {
      if (id === "reading-input") updateReadingFeedback();
      else if (id === "note-input") {
        m.note = e.target.value;
        var pt = E.pointById(state, m.pointId);
        if (pt && pt.kind === "check" && m.choice === "issue") {
          var save = layer.querySelector("#dlg-save");
          if (save) save.disabled = m.note.trim().length === 0;
          if (m.note.trim().length > 0 && m.error) { m.error = ""; var err = layer.querySelector("#dlg-error"); if (err) err.hidden = true; }
        }
      }
    } else if (m.type === "pointEdit") {
      syncPointDraft();
    } else if (m.type === "resolve") {
      if (id === "rs-note") m.note = e.target.value;
    } else if (m.type === "rename") {
      if (id === "sheet-name-input") m.value = e.target.value;
    }
  });

  layer.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && ui.modal && ui.modal.type === "point" && e.target && e.target.id === "reading-input") {
      e.preventDefault();
      savePointEntry();
    }
  });

  view.addEventListener("change", function (e) {
    var t = e.target;
    if (!t) return;
    if (t.id === "preparer") {
      var next = E.updateSettings(state, { preparer: t.value });
      if (next.settings.preparer !== state.settings.preparer) {
        state = next;
        writeRaw(E.serialize(state));
        toast("Name saved.");
      }
    } else if (t.id === "import-file") {
      handleImportFile(t.files && t.files[0]);
      t.value = "";
    }
  });

  doc.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      if (ui.modal) { closeModal(); e.preventDefault(); return; }
      if (ui.glance) { closeGlance(); e.preventDefault(); return; }
    }
    if (e.key === "Tab" && ui.modal) {
      var focusables = layer.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
      var list = [];
      for (var k = 0; k < focusables.length; k++) {
        if (focusables[k].offsetParent !== null) list.push(focusables[k]);
      }
      if (!list.length) { e.preventDefault(); return; }
      var first = list[0], last = list[list.length - 1];
      if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    ui.install = e;
    if (ui.tab === "sheet") renderView();
  });

  /* ---------------------------------------------------------- boot */

  render();

  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").catch(function () { /* offline support is a bonus, never a blocker */ });
    });
  }
})();
