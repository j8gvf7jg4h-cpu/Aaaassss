// Static audit of the shipped app: English only, no external requests, zoom allowed,
// accessible markup and contrast, a pure engine, local assets that exist.
// Run with:  TZ=UTC node --test tests/engine.test.mjs tests/static_audit.mjs  (or ./tests/run.sh)
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

const html = read("index.html");
const css = read("styles.css");
const engine = read("engine.js");
const app = read("app.js");
const sw = read("sw.js");
const manifest = JSON.parse(read("manifest.webmanifest"));

const APP_FILES = ["index.html", "styles.css", "engine.js", "app.js", "sw.js", "manifest.webmanifest"];

/* ------------------------------------------------------------ language */

test("every shipped text file is English (no Hangul anywhere in the app)", () => {
  const hangul = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/;
  for (const f of [...APP_FILES, "icons/icon.svg"]) {
    assert.equal(hangul.test(read(f)), false, f + " contains Hangul");
  }
});

test("the page declares English and a proper title and description", () => {
  assert.match(html, /<html lang="en"/);
  assert.match(html, /<title>Baton — Shift Handover<\/title>/);
  assert.match(html, /<meta name="description" content="[^"]{40,}"/);
});

/* ------------------------------------------------------------ network */

test("the app itself makes no external requests", () => {
  const allowed = /^http:\/\/www\.w3\.org\//;
  for (const f of ["index.html", "styles.css", "engine.js", "app.js"]) {
    const text = read(f);
    const urls = text.match(/https?:\/\/[^\s"'<>)]+/g) || [];
    const bad = urls.filter((u) => !allowed.test(u));
    assert.deepEqual(bad, [], f + " references remote URLs");
    assert.equal(/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\s*\(/.test(text), false, f + " uses a network API");
  }
  // links and scripts in the page are all local
  const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length >= 4);
  for (const r of refs) {
    assert.equal(/^(https?:)?\/\//.test(r), false, "external reference in index.html: " + r);
    if (r.startsWith("#")) continue;
    assert.equal(exists(r), true, "missing local file referenced by index.html: " + r);
  }
});

test("the service worker only caches same-origin files and they all exist", () => {
  assert.match(sw, /url\.origin !== self\.location\.origin/);
  const block = sw.slice(sw.indexOf("var ASSETS"), sw.indexOf("];", sw.indexOf("var ASSETS")));
  const assets = [...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]).filter((a) => a !== "./");
  assert.ok(assets.length >= 8, "asset list looks empty");
  for (const a of assets) assert.equal(exists(a), true, "sw asset missing: " + a);
});

test("the manifest is a complete installable PWA manifest and its icons exist", () => {
  assert.equal(manifest.name, "Baton — Shift Handover");
  assert.equal(manifest.short_name, "Baton");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, "./");
  assert.equal(manifest.lang, "en");
  const sizes = manifest.icons.map((i) => i.sizes);
  assert.ok(sizes.includes("192x192") && sizes.includes("512x512"));
  assert.ok(manifest.icons.some((i) => i.purpose === "maskable"));
  for (const i of manifest.icons) assert.equal(exists(i.src), true, "manifest icon missing: " + i.src);
});

test("the engine is pure: no DOM, storage, network or timers", () => {
  const code = engine.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  assert.equal(/\b(document|window|localStorage|sessionStorage|navigator)\b/.test(code), false, "engine touches the browser");
  assert.equal(/\b(setTimeout|setInterval|fetch|XMLHttpRequest)\b/.test(code), false, "engine has side effects");
  assert.equal(/require\(|import /.test(code), false, "engine loads dependencies");
});

/* ------------------------------------------------------------ zoom & viewport */

test("pinch zoom is never disabled", () => {
  const vp = html.match(/<meta name="viewport" content="([^"]+)"/)[1];
  assert.ok(!/user-scalable\s*=\s*no/.test(vp), "user-scalable=no blocks zoom");
  assert.ok(!/maximum-scale/.test(vp), "maximum-scale blocks zoom");
  assert.match(vp, /width=device-width/);
  assert.match(vp, /viewport-fit=cover/);
});

test("there is a large-text mode in rem units", () => {
  assert.match(css, /html\[data-textsize="large"\]\s*\{\s*font-size:/);
  assert.match(app, /documentElement\.dataset\.textsize/);
});

/* ------------------------------------------------------------ accessibility */

test("accessible markup: landmarks, labels, live regions and focus styles", () => {
  assert.match(html, /<main[^>]*id="view"/);
  assert.match(html, /<nav class="tabs" aria-label="Main">/);
  assert.equal((html + app).split("aria-").length - 1 >= 25, true, "too few aria attributes");
  assert.match(app, /aria-modal="true"/);
  assert.match(app, /role="alertdialog"/);
  assert.match(app, /role="alert"/);
  assert.match(app, /aria-live="polite"/);
  assert.match(app, /aria-pressed/);
  assert.match(css, /:focus-visible\s*\{[^}]*outline:/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /\.sr-only\s*\{/);
  // Escape closes dialogs, Tab is trapped
  assert.match(app, /e\.key === "Escape"/);
  assert.match(app, /e\.key === "Tab"/);
});

test("every control keeps a finger-sized target", () => {
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, "").split("}").map((chunk) => {
    const i = chunk.lastIndexOf("{");
    return i < 0 ? null : { selector: chunk.slice(0, i), body: chunk.slice(i + 1) };
  }).filter(Boolean);
  const sizeOf = (selectorPattern, label) => {
    const rule = rules.find((r) => selectorPattern.test(r.selector));
    assert.ok(rule, "missing rule for " + label);
    const mh = rule.body.match(/min-height:\s*([\d.]+)(px|rem)/);
    const h = rule.body.match(/(?:^|[;\s])height:\s*([\d.]+)(px|rem)/);
    const px = (m) => (m ? parseFloat(m[1]) * (m[2] === "rem" ? 16 : 1) : 0);
    return Math.max(px(mh), px(h));
  };
  const controls = [
    [/\.btn(?![\w-])/, ".btn"], [/\.link-btn(?![\w-])/, ".link-btn"], [/\.icon-btn(?![\w-])/, ".icon-btn"],
    [/\.tab(?![\w-])/, ".tab"], [/\.point-row(?![\w-])/, ".point-row"], [/\.history-row(?![\w-])/, ".history-row"],
    [/\.choice(?![\w-])/, ".choice"], [/\.seg(?![\w-])/, ".seg"], [/\.btn-small(?![\w-])/, ".btn-small"],
    [/\.icon-btn\.sm/, ".icon-btn.sm"], [/\.btn-xl(?![\w-])/, ".btn-xl"],
  ];
  for (const [pattern, label] of controls) {
    const px = sizeOf(pattern, label);
    assert.ok(px >= 44, `${label} target is ${px}px`);
  }
});

test("every data-action the markup emits has a handler in app.js", () => {
  const emitted = new Set();
  for (const src of [html, app]) {
    for (const m of src.matchAll(/data-action="([a-z-]+)"/g)) emitted.add(m[1]);
  }
  const handled = new Set([...app.matchAll(/case "([a-z-]+)":/g)].map((m) => m[1]));
  const missing = [...emitted].filter((a) => !handled.has(a) && a !== "view-title" && a !== "row" && a !== "selector");
  assert.deepEqual(missing, []);
  assert.ok(emitted.size >= 25, "expected the full action surface, got " + emitted.size);
});

test("user text is escaped wherever it is rendered into HTML", () => {
  const dangerous = [/pt\.name/, /iss\.note/, /it\.note/, /card\.sheetName/, /card\.by/, /\.issue\.name|it\.name/, /ch\.name/, /cl\.text/, /is\.name/];
  let checked = 0;
  for (const line of app.split("\n")) {
    const buildsHtml = /'<|"<|<\/span>|<\/p>|<\/strong>/.test(line);
    if (!buildsHtml) continue;
    for (const re of dangerous) {
      if (!re.test(line)) continue;
      checked++;
      assert.ok(line.includes("esc("), "unescaped interpolation: " + line.trim().slice(0, 140));
    }
  }
  assert.ok(checked >= 15, "expected to check many render lines, checked " + checked);
  assert.ok((app.match(/esc\(/g) || []).length > 40);
});

/* ------------------------------------------------------------ contrast */

function luminance(hex) {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const v = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}
function contrast(a, b) {
  const l1 = luminance(a);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
const tokens = {};
for (const m of css.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{3,6});/g)) tokens[m[1]] = m[2];

test("every text pair in the palette meets WCAG AA (4.5:1)", () => {
  const pairs = [
    ["ink", "paper"], ["ink-2", "paper"], ["muted", "paper"], ["muted", "surface"], ["ink", "surface"], ["ink-2", "surface"],
    ["muted", "paper-2"], ["ink", "paper-2"], ["ink-2", "paper-2"], ["ok", "ok-tint"], ["warn", "warn-tint"], ["warn", "warn-soft"],
    ["ink", "warn-soft"], ["ink-2", "warn-soft"], ["muted", "warn-soft"], ["ok", "ok-soft"], ["warn", "surface"], ["ok", "surface"], ["ink", "ok-tint"],
  ];
  for (const [fg, bg] of pairs) {
    const ratio = contrast(tokens[fg], tokens[bg]);
    assert.ok(ratio >= 4.5, `${fg} on ${bg} is only ${ratio.toFixed(2)}:1`);
  }
  // literal pairs used in components
  const literals = [
    ["#fffcf5", tokens.ink, "primary button text"], ["#ffffff", tokens.warn, "warning badge"], ["#ffffff", tokens.ok, "ok glyph"],
    ["#fffcf5", "#766e60", "disabled button (still 4.9:1)"], ["#5f6979", tokens.surface, "placeholder"],
    [tokens["desk-ink"], tokens["desk-bg"], "side panel text"], [tokens["desk-muted"], tokens["desk-bg"], "side panel facts"],
    ["#d8dedb", tokens["desk-bg"], "side panel lede"], ["#e8ebe6", tokens["desk-bg"], "side panel steps"], ["#cfe0d6", tokens["desk-bg"], "side panel quiet button"],
    ["#ffb27a", "#141c27", "glance attention headline"], ["#8ee0b0", "#141c27", "glance clear headline"], ["#b3bec6", "#141c27", "glance meta"],
    ["#93a0aa", "#141c27", "glance hint"], ["#c7d0d8", "#141c27", "glance changes"], ["#dfe5e9", "#141c27", "glance notes"],
  ];
  for (const [fg, bg, label] of literals) {
    const ratio = contrast(fg, bg);
    assert.ok(ratio >= 4.5, `${label} is only ${ratio.toFixed(2)}:1`);
  }
});

test("borders and focus rings reach the 3:1 non-text contrast", () => {
  const pairs = [
    [tokens["line-2"], tokens.surface, "control border on card"], [tokens["line-2"], tokens.paper, "control border on paper"],
    [tokens.focus, tokens.paper, "focus ring"], ["#5d6e7c", tokens["desk-bg"], "side panel button border"],
  ];
  for (const [fg, bg, label] of pairs) {
    const ratio = contrast(fg, bg);
    assert.ok(ratio >= 3, `${label} is only ${ratio.toFixed(2)}:1`);
  }
});

/* ------------------------------------------------------------ size & cleanliness */

test("the app is tiny and has no placeholders left in it", () => {
  let text = 0;
  for (const f of APP_FILES) text += fs.statSync(path.join(ROOT, f)).size;
  let all = text;
  for (const f of ["icons/icon.svg", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png"]) all += fs.statSync(path.join(ROOT, f)).size;
  assert.ok(text < 150 * 1024, "the app code is " + text + " bytes");
  assert.ok(all < 240 * 1024, "the whole app with icons is " + all + " bytes");
  for (const f of ["index.html", "styles.css", "engine.js", "app.js", "sw.js"]) {
    assert.equal(/\bTODO\b|\bFIXME\b|\bXXX\b/.test(read(f)) || /lorem ipsum/i.test(read(f)), false, f + " has a placeholder");
  }
});

test("the page carries the ids the app script looks for", () => {
  for (const id of ["view", "layer", "toast", "tab-badge", "top-date", "frame"]) {
    assert.ok(html.includes(`id="${id}"`), "index.html is missing #" + id);
  }
});
