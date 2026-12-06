// Investor hero mark: spring-driven motion model checks with a fake clock (Node, no DOM).
// Spec: docs/superpowers/specs/2026-12-06-yatirimci-sitesi-sadelestirme-design.md, section 6.4.
// Run: node scripts/check_mark_motion.js
"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const M = require(path.join(__dirname, "..", "site", "tesseract-plate.js"));

const FRAME = 1 / 60;
const STEP_LIMIT = 6; // SVG units a vertex may move between two 60 fps frames
const SETTLE_LIMIT = 3.5; // s from closing to rest: up to a quarter 4D turn on the approved spring
const REST_AY = Math.PI / 4;
const Q = M.Q;

// Deterministic random numbers.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Sample the model every frame up to `until`, applying [time, method, ...args] events on time.
function frames(model, events, until, from = 0) {
  const list = events.slice().sort((a, b) => a[0] - b[0]);
  const out = [];
  let next = 0;
  for (let i = 0; from + i * FRAME <= until + 1e-9; i++) {
    const t = from + i * FRAME;
    while (next < list.length && list[next][0] <= t) {
      const [at, method, ...args] = list[next];
      model[method](at, ...args);
      next++;
    }
    out.push({ t, s: model.sample(t) });
  }
  return out;
}

const points = (s) => M.VERTICES.map((v) => M.project(v, s.pose, s.u));
function maxVertexStep(samples) {
  let worst = 0;
  let prev = null;
  for (const { s } of samples) {
    const pts = points(s);
    if (prev) pts.forEach((p, n) => (worst = Math.max(worst, Math.hypot(p.x - prev[n].x, p.y - prev[n].y))));
    prev = pts;
  }
  return worst;
}
const isQuarter = (x) => Math.abs(x / Q - Math.round(x / Q)) < 1e-6;

// The visible rest segments, as in check_mark_geometry.js: what the logo shows.
function restKeys(s) {
  const pts = points(s);
  const keys = [];
  M.EDGES.forEach(([i, j], n) => {
    if (s.look.hidden.has(n) || Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y) < 1e-6) return;
    const fmt = (c) => (Math.abs(c) < 0.05 ? 0 : c).toFixed(1); // no "-0.0"
    keys.push([pts[i], pts[j]].map((p) => `${fmt(p.x)},${fmt(p.y)}`).sort().join(" "));
  });
  return keys.sort();
}
const LOGO_KEYS = restKeys(M.createMarkModel({ reducedMotion: false }).sample(0));

// state: mouse
{
  const m = M.createMarkModel({ reducedMotion: false });
  m.pointerEnter(0);
  assert.equal(m.sample(0.1).open, true, "mouse enter opens");
  m.activate(0.5);
  const s = m.sample(0.5);
  assert.ok(s.open && s.pinned, "first click pins");
  m.activate(1.0);
  assert.equal(m.sample(1.0).open, false, "second click closes while the mouse is still over it");
  m.pointerLeave(1.2);
  assert.equal(m.sample(1.2).open, false, "leave keeps it closed");
  m.pointerEnter(5);
  assert.equal(m.sample(5).open, true, "re-entry opens again");
}

// state: keyboard
{
  const m = M.createMarkModel({ reducedMotion: false });
  m.activate(0);
  assert.equal(m.sample(0).open, true, "Enter opens");
  m.activate(1);
  assert.equal(m.sample(1).open, false, "Enter closes");
  assert.equal(m.escape(1.5), false, "Escape on a closed mark is not consumed");
  m.activate(10);
  assert.equal(m.escape(10.5), true, "Escape on an open mark is consumed");
  assert.equal(m.escape(10.7), false, "Escape while closing is not consumed");
}

// state: touch
{
  const m = M.createMarkModel({ reducedMotion: false });
  m.activate(0);
  assert.equal(m.sample(0).open, true, "tap opens");
  m.activate(1);
  assert.equal(m.sample(1).open, false, "second tap closes");
  m.activate(2);
  m.outsideTap(3);
  assert.equal(m.sample(3).open, false, "outside tap closes");
}

// Mouse leave waits LEAVE_DELAY; re-entering in time cancels the close.
{
  const m = M.createMarkModel({ reducedMotion: false });
  m.pointerEnter(0);
  m.pointerLeave(2);
  assert.equal(m.sample(2.44).open, true, "still open just before the leave delay");
  assert.equal(m.sample(2.46).open, false, "closed just after the leave delay");
  const n = M.createMarkModel({ reducedMotion: false });
  n.pointerEnter(0);
  n.pointerLeave(2);
  n.pointerEnter(2.3);
  assert.equal(n.sample(3).open, true, "re-entering cancels the close");
}

// Random open sessions: rest returns to the logo, no jumps, u stays in range.
{
  const rand = mulberry32(42);
  for (let k = 0; k < 20; k++) {
    const m = M.createMarkModel({ reducedMotion: false });
    const byHover = rand() < 0.5;
    const openFor = rand() * 40;
    const events = [[0.2, byHover ? "pointerEnter" : "activate"]];
    const toggles = Math.floor(rand() * 4);
    for (let i = 0; i < toggles; i++) events.push([0.2 + rand() * openFor, "setPaused", rand() < 0.5]);
    const aims = Math.floor(rand() * 5);
    for (let i = 0; i < aims; i++) events.push([0.2 + rand() * openFor, "aim", (rand() * 2 - 1) * 0.25, (rand() * 2 - 1) * 0.15]);
    const closeAt = 0.2 + openFor;
    events.push([closeAt, byHover ? "pointerLeave" : "activate"]);
    const closedAt = closeAt + (byHover ? 0.45 : 0);
    const run = frames(m, events, closedAt + SETTLE_LIMIT);
    const step = maxVertexStep(run);
    assert.ok(step <= STEP_LIMIT, `scenario ${k}: a vertex jumped ${step.toFixed(2)} units in one frame`);
    for (const { t, s } of run) assert.ok(s.u >= -0.02 && s.u <= 1.02, `scenario ${k}: u = ${s.u} at ${t.toFixed(2)}`);
    const last = run[run.length - 1].s;
    assert.equal(last.moving, false, `scenario ${k}: still moving ${SETTLE_LIMIT} s after closing`);
    assert.equal(last.u, 0, `scenario ${k}: u at rest`);
    assert.ok(isQuarter(last.pose.xw) && isQuarter(last.spin) && isQuarter(last.pose.ay - REST_AY), `scenario ${k}: angles rest on quarter turns`);
    assert.deepEqual(restKeys(last), LOGO_KEYS, `scenario ${k}: the rest image is the logo`);
  }
}

// Rapid random input every frame: never a jump.
{
  const rand = mulberry32(7);
  for (let k = 0; k < 10; k++) {
    const m = M.createMarkModel({ reducedMotion: false });
    const events = [];
    const actions = ["pointerEnter", "pointerLeave", "activate", "escape", "outsideTap"];
    for (let i = 0; i < 60; i++) events.push([1 + i * FRAME, actions[Math.floor(rand() * actions.length)]]);
    events.push([3, "pointerEnter"], [8, "activate"], [8.1, "activate"], [8.2, "pointerLeave"]);
    const step = maxVertexStep(frames(m, events, 14));
    assert.ok(step <= STEP_LIMIT, `rapid input ${k}: a vertex jumped ${step.toFixed(2)} units`);
  }
}

// A long gap between samples (hidden tab) does not jump.
{
  const m = M.createMarkModel({ reducedMotion: false });
  const run = frames(m, [[0, "activate"]], 6);
  const before = run[run.length - 1].s;
  const after = m.sample(16);
  const step = maxVertexStep([{ s: before }, { s: after }]);
  assert.ok(step <= STEP_LIMIT, `a 10 s gap moved a vertex ${step.toFixed(2)} units`);
}

// Pause: the turn slows to a stop within 3 s, then needs no frames; play resumes it.
{
  const m = M.createMarkModel({ reducedMotion: false });
  const run = frames(m, [[0, "activate"], [10, "setPaused", true]], 13);
  const [a, b] = run.slice(-2).map((f) => f.s);
  for (const [name, va, vb] of [["xw", a.pose.xw, b.pose.xw], ["ay", a.pose.ay, b.pose.ay], ["spin", a.spin, b.spin]]) {
    const speed = Math.abs(vb - va) / FRAME;
    assert.ok(speed < 1e-3, `${name} still turns at ${speed} rad/s 3 s after pausing`);
  }
  assert.equal(a.paused, true);
  const later = frames(m, [], 16, 13 + FRAME);
  assert.equal(later[later.length - 1].s.moving, false, "a paused, settled mark needs no frames");
  const resumed = frames(m, [[16.1, "setPaused", false]], 20, 16 + FRAME);
  const [c, d] = resumed.slice(-2).map((f) => f.s);
  assert.ok(Math.abs(d.pose.xw - c.pose.xw) / FRAME > 0.1, "play turns it again");
}

// The open mark keeps turning while it is open and not paused.
{
  const m = M.createMarkModel({ reducedMotion: false });
  const run = frames(m, [[0, "activate"]], 10);
  const s = run[run.length - 1].s;
  assert.equal(s.moving, true, "an open mark keeps turning");
  assert.ok(s.pose.xw > 1, `the 4D turn advanced (${s.pose.xw.toFixed(2)} rad in 10 s)`);
}

// Reduced motion: no animation, the static open pose, and back.
{
  const m = M.createMarkModel({ reducedMotion: true });
  m.activate(0);
  let s = m.sample(0);
  assert.equal(s.u, 1);
  assert.equal(s.pose.xw, 0);
  assert.equal(s.moving, false);
  m.activate(1);
  s = m.sample(1);
  assert.equal(s.u, 0);
  assert.equal(s.moving, false);

  const n = M.createMarkModel({ reducedMotion: false });
  frames(n, [[0, "activate"]], 5);
  n.setReduced(5.01, true);
  s = n.sample(5.02);
  assert.equal(s.u, 1, "switching to reduced motion while open shows the static open pose");
  assert.equal(s.pose.xw, 0);
  assert.equal(s.moving, false);
}

console.log("mark motion: ok");
