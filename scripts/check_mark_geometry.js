// Investor hero mark: geometry checks for site/tesseract-plate.js (Node, no DOM).
// Run: node scripts/check_mark_geometry.js
"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const M = require(path.join(__dirname, "..", "site", "tesseract-plate.js"));

const TOL = 0.15; // logo grid units (32-unit grid, outer radius 13)
const toLogoGrid = (p) => ({ x: 16 + p.x / M.LOGO_SCALE, y: 16 + p.y / M.LOGO_SCALE });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const indexOf = (v) => v.reduce((acc, c, bit) => acc | ((c > 0 ? 1 : 0) << bit), 0);

// Topology.
assert.equal(M.VERTICES.length, 16);
assert.equal(M.EDGES.length, 32);
for (let axis = 0; axis < 4; axis++) {
  assert.equal(M.EDGES.filter((e) => e[2] === axis).length, 8, `axis ${axis} edge count`);
}

// Rest pose matches the hand-drawn masthead logo, matched by vertex identity.
const LOGO = [
  [[1, 1, -1, 1], [16, 3]],
  [[1, 1, 1, 1], [27.3, 9.5]],
  [[1, -1, 1, 1], [27.3, 22.5]],
  [[-1, -1, 1, 1], [16, 29]],
  [[-1, -1, -1, 1], [4.7, 22.5]],
  [[-1, 1, -1, 1], [4.7, 9.5]],
  [[1, 1, -1, -1], [16, 9.6]],
  [[1, 1, 1, -1], [21.5, 12.8]],
  [[1, -1, 1, -1], [21.5, 19.2]],
  [[-1, -1, 1, -1], [16, 22.4]],
  [[-1, -1, -1, -1], [10.5, 19.2]],
  [[-1, 1, -1, -1], [10.5, 12.8]],
];
for (const [v, [x, y]] of LOGO) {
  const p = toLogoGrid(M.project(M.VERTICES[indexOf(v)], M.REST_POSE, 0));
  const d = dist(p, { x, y });
  assert.ok(d <= TOL, `vertex ${v} at (${p.x.toFixed(3)}, ${p.y.toFixed(3)}) is ${d.toFixed(3)} from logo (${x}, ${y})`);
}

// Front corner sits at the centre and is the nearest vertex (screen-y sign check).
const front = M.project(M.VERTICES[indexOf([-1, 1, 1, 1])], M.REST_POSE, 0);
assert.ok(dist(toLogoGrid(front), { x: 16, y: 16 }) <= 0.01, "front corner at centre");
const maxZ = Math.max(...M.VERTICES.map((v) => M.project(v, M.REST_POSE, 0).z));
assert.equal(front.z, maxZ, "front corner is nearest");

// The open, turning mark stays inside the viewBox (radius 120 SVG units) at any 4D angle and tilt.
for (let xw = 0; xw < 2 * Math.PI; xw += 0.05) {
  for (const [yaw, pitch] of [[0, 0], [0.25, 0.15], [-0.25, -0.15], [0.25, -0.15], [-0.25, 0.15]]) {
    const pose = { xw, yw: 0.3, ay: Math.PI / 4 + 0.55 + yaw, ax: M.ISO_X - 0.28 + pitch };
    for (const v of M.VERTICES) {
      const p = M.project(v, pose, 1);
      assert.ok(Math.hypot(p.x, p.y) <= 120, `vertex ${v} leaves the viewBox at xw=${xw.toFixed(2)}`);
    }
  }
}

// HTML: the static logo layer matches the projection, and the page carries the mark's contract.
const fs = require("node:fs");
const html = fs.readFileSync(path.join(__dirname, "..", "site", "index.html"), "utf8");
const logoMatch = html.match(/<g class="mark__logo" transform="([^"]+)">([\s\S]*?)<\/g>/);
assert.ok(logoMatch, ".mark__logo group not found");
assert.equal(logoMatch[1], "scale(6.280743) translate(-16 -16)");
const targets = LOGO.map(([, [x, y]]) => ({ x, y })).concat([{ x: 16, y: 16 }]);
const coords = [];
const parsePoints = (s) => s.trim().split(/\s+/).map((pair) => {
  const [x, y] = pair.split(",").map(Number);
  return { x, y };
});
for (const m of logoMatch[2].matchAll(/<polygon class="([^"]*)" points="([^"]+)"/g)) {
  if (m[1].includes("mark__cube")) continue;
  coords.push(...parsePoints(m[2]));
}
// The core is a shaded cube: three faces matching coreFaces() at rest, on the logo grid.
{
  const cubes = [...logoMatch[2].matchAll(/<polygon class="mark__cube[^"]*" points="([^"]+)"/g)].map((m) => parsePoints(m[1]));
  assert.equal(cubes.length, 3, "the static logo has three cube faces");
  const want = M.coreFaces(0, Math.PI / 4, M.ISO_X, M.CORE_HALF).map((f) => f.points.map(([x, y]) => toLogoGrid({ x, y })));
  for (const face of want) {
    const match = cubes.some((c) => c.length === 4 && face.every((p) => c.some((q) => dist(p, q) <= TOL)));
    assert.ok(match, "a core cube face is missing from the static logo");
  }
}
for (const m of logoMatch[2].matchAll(/x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="([\d.]+)"/g)) {
  coords.push({ x: +m[1], y: +m[2] }, { x: +m[3], y: +m[4] });
}
assert.ok(coords.length >= 20, `too few logo points (${coords.length})`);
for (const c of coords) {
  const d = Math.min(...targets.map((t) => dist(c, t)));
  assert.ok(d <= TOL, `logo point (${c.x}, ${c.y}) is ${d.toFixed(3)} from any projected vertex`);
}
for (const id of ["markHelp", "desc-x", "desc-y", "desc-z", "desc-w"]) {
  assert.equal(html.split(`id="${id}"`).length - 1, 1, `id ${id} must occur once`);
}
// The four wall links, X, Y, Z, W, to the cards on how-it-works.html.
{
  const list = html.match(/<ul class="mark__labels">([\s\S]*?)<\/ul>/);
  assert.ok(list, "mark labels not found");
  const links = [...list[1].matchAll(/<a href="([^"]+)" data-axis="([a-z])"/g)].map((m) => [m[2], m[1]]);
  assert.deepEqual(links, ["x", "y", "z", "w"].map((a) => [a, `how-it-works.html#plane-${a}`]));
  assert.match(html, /<button class="mark__pause" type="button" aria-pressed="false" hidden>Pause motion<\/button>/);
  assert.match(html, /<p class="mark__hint"[^>]*>Open the cage<\/p>/);
  const edgeAxes = [...html.matchAll(/<line class="edge--([xyzw])"/g)].map((m) => "xyzw".indexOf(m[1]));
  assert.deepEqual(edgeAxes, M.EDGES.map((e) => e[2]), "HTML edge order matches EDGES");
  assert.doesNotMatch(html, /mark__core|phase-n|class="kicker"/);
}
for (const id of ["markHelp", "desc-x", "desc-y", "desc-z", "desc-w"]) {
  assert.match(html, new RegExp(`<[a-z]+ id="${id}" hidden>`), `#${id} must be hidden`);
}
const stageTag = html.match(/<div class="mark__stage"[^>]*>/);
assert.ok(stageTag, "stage not found");
assert.match(stageTag[0], /role="img" aria-label="tesseract logo"/);
assert.doesNotMatch(stageTag[0], /tabindex/);
assert.doesNotMatch(html, /instrument|plane-btn|motion-btn|doc-strip/);

// Forced colours: mark lines are fully opaque CanvasText (spec 6.5), not the faded logo struts.
{
  const css = fs.readFileSync(path.join(__dirname, "..", "site", "styles.css"), "utf8");
  const start = css.indexOf("@media (forced-colors: active)");
  assert.ok(start >= 0, "forced-colors block not found");
  const block = css.slice(start, css.indexOf("@media print", start));
  const rule = block.match(/\.mark__svg line,[^{]*\{([^}]*)\}/);
  assert.ok(rule, "forced-colors rule for mark lines not found");
  assert.match(rule[1], /stroke:\s*CanvasText/);
  assert.match(rule[1], /stroke-opacity:\s*1\b/, "forced-colors mark lines must reset stroke-opacity");
}

// downgrade(): restores the static logo and removes every trace of the live button.
{
  const log = [];
  const fakeEl = (name, children = []) => {
    const classes = new Set();
    const attrs = new Map();
    return {
      classList: {
        add: (...c) => c.forEach((x) => classes.add(x)),
        remove: (...c) => c.forEach((x) => classes.delete(x)),
        has: (c) => classes.has(c),
      },
      setAttribute: (k, v) => attrs.set(k, v),
      removeAttribute: (k) => attrs.delete(k),
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      style: { removeProperty: (k) => log.push(`${name}.removeProperty(${k})`) },
      textContent: "stale",
      querySelectorAll: () => children,
    };
  };
  const hiEdge = fakeEl("edge");
  hiEdge.classList.add("is-hi");
  const root = fakeEl("root", [hiEdge]);
  root.classList.add("mark--live", "mark--open");
  const stage = fakeEl("stage");
  const live = [["role", "button"], ["tabindex", "0"], ["aria-expanded", "true"], ["aria-describedby", "markHelp"], ["aria-label", "tesseract mark"]];
  for (const [k, v] of live) stage.setAttribute(k, v);
  const readout = fakeEl("readout");
  const controller = new AbortController();
  let disconnected = false;
  const state = { dead: false };
  const observer = { disconnect: () => (disconnected = true) };
  M.downgrade({ stage, root, readout, controller, timers: [], observer, state });
  assert.ok(!root.classList.has("mark--live") && !root.classList.has("mark--open"), "live classes removed");
  assert.ok(!hiEdge.classList.has("is-hi"), "highlight removed");
  assert.equal(stage.getAttribute("role"), "img");
  assert.equal(stage.getAttribute("aria-label"), "tesseract logo");
  for (const k of ["tabindex", "aria-expanded", "aria-describedby"]) assert.equal(stage.getAttribute(k), null, k);
  assert.ok(log.includes("root.removeProperty(--u)"), "--u removed");
  assert.equal(readout.textContent, "");
  assert.equal(controller.signal.aborted, true);
  assert.equal(disconnected, true);
  assert.equal(state.dead, true);
}

// ---- Fluid mark geometry (spec 2026-12-06, sections 6.4 and 11a) ----
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} vs ${b}`);
const rot4 = (v, xw) => [
  Math.round(v[0] * Math.cos(xw) - v[3] * Math.sin(xw)), v[1], v[2],
  Math.round(v[0] * Math.sin(xw) + v[3] * Math.cos(xw)),
];
const restPose = (xw, ay) => ({ xw, yw: 0, ay, ax: M.ISO_X });

// The logo as segments on its 32-unit grid: outer hexagon, struts, inner hexagon, three Y lines.
const L = Object.fromEntries(LOGO.map(([v, p]) => [v.join(","), { x: p[0], y: p[1] }]));
const outer = ["1,1,-1,1", "1,1,1,1", "1,-1,1,1", "-1,-1,1,1", "-1,-1,-1,1", "-1,1,-1,1"].map((k) => L[k]);
const innerHex = ["1,1,-1,-1", "1,1,1,-1", "1,-1,1,-1", "-1,-1,1,-1", "-1,-1,-1,-1", "-1,1,-1,-1"].map((k) => L[k]);
const C = { x: 16, y: 16 };
const LOGO_SEGMENTS = [];
for (let i = 0; i < 6; i++) {
  LOGO_SEGMENTS.push([outer[i], outer[(i + 1) % 6]], [innerHex[i], innerHex[(i + 1) % 6]], [outer[i], innerHex[i]]);
}
LOGO_SEGMENTS.push([C, L["1,1,1,-1"]], [C, L["-1,1,-1,-1"]], [C, L["-1,-1,1,-1"]]);
const distToSeg = (p, [a, b]) => {
  const ex = b.x - a.x;
  const ey = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.y - a.y) * ey) / (ex * ex + ey * ey)));
  return Math.hypot(p.x - a.x - ex * t, p.y - a.y - ey * t);
};
const visibleSegments = (xw, ay) => {
  const look = M.restLook(xw, ay);
  const pts = M.VERTICES.map((v) => toLogoGrid(M.project(v, restPose(xw, ay), 0)));
  const segs = [];
  M.EDGES.forEach(([i, j], n) => {
    if (look.hidden.has(n) || dist(pts[i], pts[j]) < 1e-6) return;
    const key = [pts[i], pts[j]].map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).sort().join(" ");
    segs.push({ a: pts[i], b: pts[j], key });
  });
  return segs;
};

// restLook: every quarter turn of XW and of ay rests as the same logo.
{
  const Q = M.Q;
  const base = visibleSegments(0, Math.PI / 4).map((s) => s.key).sort();
  assert.ok(base.length >= 18, `too few visible rest segments (${base.length})`);
  for (let i = 0; i < 4; i++) {
    for (let k = 0; k < 4; k++) {
      const segs = visibleSegments(i * Q, Math.PI / 4 + k * Q);
      for (const s of segs) {
        const onLogo = LOGO_SEGMENTS.some((seg) => distToSeg(s.a, seg) <= TOL && distToSeg(s.b, seg) <= TOL);
        assert.ok(onLogo, `rest segment ${s.key} at xw=${i}Q, ay=+${k}Q is not on the logo`);
      }
      assert.deepEqual(segs.map((s) => s.key).sort(), base, `rest segments differ at xw=${i}Q, ay=+${k}Q`);
      const look = M.restLook(i * Q, Math.PI / 4 + k * Q);
      assert.equal(look.facets.length, 2, "two shaded facets");
      assert.deepEqual(look.facets.map((f) => f.alpha).sort(), [0.022, 0.048]);
      assert.equal(look.inner.length, 6, "six inner faces");
      for (const face of look.inner) {
        for (const id of face) assert.equal(rot4(M.VERTICES[id], i * Q)[3], -1, "inner face vertex has rotated w = -1");
      }
    }
  }
}

// Hidden edges at rest: four centre vertices, eleven hidden edges, the three Y edges kept.
{
  const Q = M.Q;
  for (let i = 0; i < 4; i++) {
    for (let k = 0; k < 2; k++) {
      const xw = i * Q;
      const ay = Math.PI / 4 + k * Q;
      const pts = M.VERTICES.map((v) => M.project(v, restPose(xw, ay), 0));
      const centre = pts.map((p) => Math.hypot(p.x, p.y) < 1e-3);
      assert.equal(centre.filter(Boolean).length, 4, "four vertices rest on the centre");
      const look = M.restLook(xw, ay);
      assert.equal(look.hidden.size, 11, `hidden edges at xw=${i}Q, ay=+${k}Q`);
      for (const n of look.hidden) {
        const [a, b] = M.EDGES[n];
        assert.ok(centre[a] || centre[b], "a hidden edge touches the centre");
      }
      const innerFront = pts.findIndex((p, n) => centre[n] && rot4(M.VERTICES[n], xw)[3] === -1 && p.z > 0);
      const kept = M.EDGES.filter(([a, b], n) => (a === innerFront || b === innerFront) && !look.hidden.has(n));
      assert.equal(kept.length, 3, "the three Y edges from the inner front vertex stay visible");
    }
  }
}

// edgeStyle: logo hierarchy by 4D position, times depth when open.
{
  near(M.edgeStyle(1, 1, 0, 0).width, 2.1, 1e-9, "outer width");
  near(M.edgeStyle(-1, -1, 0, 0).width, 1.25, 1e-9, "inner width");
  near(M.edgeStyle(1, -1, 0, 0).width, 0.95, 1e-9, "strut width");
  near(M.edgeStyle(1, -1, 0, 0).opacity, 0.55, 1e-9, "strut opacity");
  near(M.edgeStyle(1, 1, 1, 1).width, 2.1 * 1.25, 1e-9, "near edge widens");
  near(M.edgeStyle(1, 1, 1, 1).opacity, 1, 1e-9, "near edge opacity");
  near(M.edgeStyle(1, 1, 1, 0).opacity, 0.22, 1e-9, "far edge opacity");
}

// coreFaces: a shaded cube, three faces at rest, same size as the old seal, lit from above.
{
  const faces = M.coreFaces(0, Math.PI / 4, M.ISO_X, M.CORE_HALF);
  assert.equal(faces.length, 3, "three visible faces at rest");
  const rMax = Math.max(...faces.flatMap((f) => f.points.map(([x, y]) => Math.hypot(x, y))));
  near(rMax, 18.2, 0.1, "core silhouette radius");
  const light = (f) => f.fill.match(/\d+/g).map(Number).reduce((a, b) => a + b, 0);
  const meanY = (f) => f.points.reduce((s, p) => s + p[1], 0) / 4;
  const top = faces.reduce((a, b) => (meanY(a) < meanY(b) ? a : b));
  assert.equal(light(top), Math.max(...faces.map(light)), "the top face is the lightest");
}

// inFront: only edges near the core are ordered; depth there decides.
{
  assert.equal(M.inFront({ x: 100, y: -50, z: 1 }, { x: 100, y: 50, z: 1 }, 20, 0.5), null);
  assert.equal(M.inFront({ x: -50, y: 0, z: 1 }, { x: 50, y: 0, z: 1 }, 20, 0.5), true);
  assert.equal(M.inFront({ x: -50, y: 0, z: -1 }, { x: 50, y: 0, z: -1 }, 20, 0.5), false);
}

// Old one-page anchors map to the new pages (spec 6.1).
{
  const cases = [
    ["#status", "status.html"],
    ["#plane-w", "how-it-works.html#plane-w"],
    ["#plane-x", "how-it-works.html#plane-x"],
    ["#four-dimensions", "how-it-works.html"],
    ["#how-it-works", "how-it-works.html"],
    ["#forensics", "evidence.html"],
    ["#contact", "contact.html"],
    ["#business", "business.html"],
    ["", null],
    ["#main-content", null],
    ["#x", null],
  ];
  for (const [hash, want] of cases) assert.equal(M.legacyTarget(hash), want, `legacyTarget(${JSON.stringify(hash)})`);
  assert.equal(typeof M.LEGACY_HASHES, "object");
}

console.log("mark geometry: ok");
