/* Investor site: tesseract mark (DOM-free core + DOM controller), mobile menu, walkthrough form */
(function () {
  "use strict";

  /* ---- DOM-free core: geometry (Node-testable, see scripts/check_mark_*.js) ---- */
  const VERTICES = [];
  for (let i = 0; i < 16; i++) {
    VERTICES.push([0, 1, 2, 3].map((bit) => ((i >> bit) & 1 ? 1 : -1)));
  }
  const EDGES = [];
  for (let i = 0; i < 16; i++) {
    for (let axis = 0; axis < 4; axis++) {
      const j = i ^ (1 << axis);
      if (j > i) EDGES.push([i, j, axis]);
    }
  }
  const MARK_SCALE = 50;
  const LOGO_SCALE = 6.280743;
  const ISO_X = Math.atan(1 / Math.SQRT2);
  const REST_POSE = Object.freeze({ ay: Math.PI / 4, ax: ISO_X, xw: 0, yw: 0 });


  // Spec 6.2: XW, then YW, then 4D->3D k = 2/(3 - w), then Y by ay, then X by ax;
  // orthographic at u = 0, mild perspective as u -> 1; screen y points down.
  function project(v, pose, u) {
    let x = v[0];
    let y = v[1];
    const z0 = v[2];
    let w = v[3];
    let c = Math.cos(pose.xw);
    let s = Math.sin(pose.xw);
    [x, w] = [x * c - w * s, x * s + w * c];
    c = Math.cos(pose.yw);
    s = Math.sin(pose.yw);
    [y, w] = [y * c - w * s, y * s + w * c];
    const w4 = w;
    const k = 2 / (3 - w);
    x *= k;
    y *= k;
    let z = z0 * k;
    c = Math.cos(pose.ay);
    s = Math.sin(pose.ay);
    [x, z] = [x * c + z * s, -x * s + z * c];
    c = Math.cos(pose.ax);
    s = Math.sin(pose.ax);
    [y, z] = [y * c - z * s, y * s + z * c];
    const persp = 1 + (10 / (10 - z) - 1) * u;
    return { x: x * persp * MARK_SCALE, y: -y * persp * MARK_SCALE, z, w: w4 };
  }

  /* ---- DOM-free core: the fluid mark's drawing rules (spec 2026-12-06, 6.4 and 11a) ---- */
  const Q = Math.PI / 2;
  const CORE_HALF = 11.15;
  const CORE_DARK = [132, 31, 16];
  const CORE_LIT = [235, 98, 70];
  const CORE_LIGHT = (() => {
    const v = [-0.35, 0.85, 0.4];
    const n = Math.hypot(...v);
    return v.map((c) => c / n);
  })();

  // 3D turn used by the core cube and by face normals: own spin about Y, then ay about Y, then ax about X.
  function rot3(v, spin, ay, ax) {
    let [x, y, z] = v;
    let c = Math.cos(spin);
    let s = Math.sin(spin);
    [x, z] = [x * c + z * s, -x * s + z * c];
    c = Math.cos(ay);
    s = Math.sin(ay);
    [x, z] = [x * c + z * s, -x * s + z * c];
    c = Math.cos(ax);
    s = Math.sin(ax);
    [y, z] = [y * c - z * s, y * s + z * c];
    return [x, y, z];
  }

  // A cube's six faces as [axis, sign], with the other two axes in winding order.
  const FACE_CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  function cubeFaces() {
    const out = [];
    for (let a = 0; a < 3; a++) {
      const [p, q] = [0, 1, 2].filter((x) => x !== a);
      for (const sign of [-1, 1]) out.push({ a, sign, p, q });
    }
    return out;
  }

  // What the logo shows when the mark rests at a quarter turn: shaded facets, the paper-filled
  // inner cell, and the edges the logo hides behind it.
  function restLook(xw, ay) {
    const c = Math.cos(xw);
    const s = Math.sin(xw);
    const R = VERTICES.map((v) => [Math.round(v[0] * c - v[3] * s), v[1], v[2], Math.round(v[0] * s + v[3] * c)]);
    const facesOf = (wSign) =>
      cubeFaces().map(({ a, sign, p, q }) => {
        const ids = FACE_CORNERS.map(([m, n]) =>
          R.findIndex((r) => r[3] === wSign && r[a] === sign && r[p] === m && r[q] === n)
        );
        const normal = [0, 0, 0];
        normal[a] = sign;
        return { ids, normal };
      });
    const facets = [];
    for (const f of facesOf(1)) {
      const n = rot3(f.normal, 0, ay, ISO_X);
      if (n[2] <= 1e-6 || n[1] > 0.5) continue;
      facets.push({ ids: f.ids, alpha: n[0] < 0 ? 0.022 : 0.048 });
    }
    const inner = facesOf(-1).map((f) => f.ids);
    const p0 = VERTICES.map((v) => project(v, { xw, yw: 0, ay, ax: ISO_X }, 0));
    const centre = p0.map((p) => Math.hypot(p.x, p.y) < 1e-3);
    const hidden = new Set();
    EDGES.forEach(([i, j], n) => {
      for (const [at, other] of [[i, j], [j, i]]) {
        if (!centre[at]) continue;
        const innerFront = R[at][3] === -1 && p0[at].z > 0;
        if (!(innerFront && R[other][3] === -1 && !centre[other])) hidden.add(n);
      }
    });
    return { facets, inner, hidden };
  }

  // Logo hierarchy carried by 4D position (outer cube crisp, inner finer, struts lightest),
  // times depth while open; d is the edge's depth in [0, 1], 1 nearest.
  function edgeStyle(wi, wj, u, d) {
    const wa = (wi + wj) / 2;
    const wd = Math.abs(wi - wj) / 2;
    const base = (1 - wd) * (1.25 + 0.85 * ((wa + 1) / 2)) + wd * 0.95;
    return {
      width: base * (1 + u * (0.5 * d - 0.25)),
      opacity: (1 - 0.45 * wd) * (1 - u * (1 - (0.22 + 0.78 * d))),
    };
  }

  // The red core: a cube at the origin, visible faces only, shaded by a fixed light.
  function coreFaces(spin, ay, ax, half) {
    const out = [];
    for (const { a, sign, p, q } of cubeFaces()) {
      const normal = [0, 0, 0];
      normal[a] = sign;
      const nr = rot3(normal, spin, ay, ax);
      if (nr[2] <= 1e-6) continue;
      const points = FACE_CORNERS.map(([m, n]) => {
        const v = [0, 0, 0];
        v[a] = sign;
        v[p] = m;
        v[q] = n;
        const r = rot3(v, spin, ay, ax);
        return [r[0] * half, -r[1] * half];
      });
      const lit = Math.max(0, nr[0] * CORE_LIGHT[0] + nr[1] * CORE_LIGHT[1] + nr[2] * CORE_LIGHT[2]);
      const t = 0.15 + 0.85 * lit;
      const rgb = CORE_DARK.map((dk, i) => Math.round(dk + (CORE_LIT[i] - dk) * t));
      out.push({ points, fill: "rgb(" + rgb.join(",") + ")" });
    }
    return out;
  }

  // Occlusion against the core: null when the edge passes farther than coreR from the centre on
  // screen; otherwise whether its depth at the closest point is in front of frontAt.
  function inFront(a, b, coreR, frontAt) {
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const len2 = ex * ex + ey * ey || 1;
    const t = Math.max(0, Math.min(1, -(a.x * ex + a.y * ey) / len2));
    if (Math.hypot(a.x + ex * t, a.y + ey * t) >= coreR) return null;
    return a.z + (b.z - a.z) * t > frontAt;
  }

  /* ---- DOM-free core: spring-driven motion model (spec 2026-12-06, 6.4) ---- */
  const OMEGA_U = 4.2;
  const OMEGA_SNAP = 3.2;
  const SPEED_XW = (2 * Math.PI) / 18;
  const SPEED_AY = 0.07;
  const SPEED_SPIN = 0.45;
  const VEL_EASE = 1.4;
  const PAUSE_EASE = 2.5;
  const TILT_EASE = 5;
  const LEAVE_DELAY = 0.45;
  const SUBSTEP = 0.008;
  const MAX_DT = 0.05;
  const YAW_MAX = 0.25;
  const PITCH_MAX = 0.15;
  const SETTLED = 1e-3; // below this the remaining move is under 0.15 SVG units: the final snap is invisible
  const REST_AY = REST_POSE.ay;
  const TAU = 2 * Math.PI;

  const clampTo = (x, m) => Math.max(-m, Math.min(m, x));
  const wrapTau = (x) => ((x % TAU) + TAU) % TAU;
  // The next quarter turn in the direction of motion: where the tesseract and the cube look as at rest.
  const nextQuarter = (x, v) => {
    const k = x / Q;
    return (v >= 0 ? Math.ceil(k - 1e-6) : Math.floor(k + 1e-6)) * Q;
  };
  // Critically damped spring towards `target`: [position, velocity] after dt.
  const spring = (x, v, target, omega, dt) => {
    const a = omega * omega * (target - x) - 2 * omega * v;
    const nv = v + a * dt;
    return [x + nv * dt, nv];
  };
  const ease = (v, target, rate, dt) => v + (target - v) * (1 - Math.exp(-rate * dt));

  function createMarkModel(options) {
    let reduced = Boolean(options && options.reducedMotion);
    const st = { hover: false, pinned: false, dismissed: false, paused: false, leaveAt: null };
    const S = { t: null, u: 0, uv: 0, xw: 0, xwv: 0, ay: REST_AY, ayv: 0, spin: 0, spinv: 0, yaw: 0, pitch: 0 };
    const aimAt = { yaw: 0, pitch: 0 };
    let closing = null;
    let look = restLook(0, REST_AY);

    const isOpen = () => (st.hover || st.pinned) && !st.dismissed;

    function applyReduced() {
      Object.assign(S, { u: isOpen() ? 1 : 0, uv: 0, xw: 0, xwv: 0, ay: REST_AY, ayv: 0, spin: 0, spinv: 0, yaw: 0, pitch: 0 });
      closing = null;
      look = restLook(0, REST_AY);
    }

    function step(dt) {
      const open = isOpen();
      [S.u, S.uv] = spring(S.u, S.uv, open ? 1 : 0, OMEGA_U, dt);
      if (open) {
        closing = null;
        const run = st.paused ? 0 : 1;
        const rate = st.paused ? PAUSE_EASE : VEL_EASE;
        S.xwv = ease(S.xwv, SPEED_XW * run, rate, dt);
        S.ayv = ease(S.ayv, SPEED_AY * run, rate, dt);
        S.spinv = ease(S.spinv, SPEED_SPIN * run, rate, dt);
        S.xw += S.xwv * dt;
        S.ay += S.ayv * dt;
        S.spin += S.spinv * dt;
      } else if (closing) {
        [S.xw, S.xwv] = spring(S.xw, S.xwv, closing.xw, OMEGA_SNAP, dt);
        [S.ay, S.ayv] = spring(S.ay, S.ayv, closing.ay, OMEGA_SNAP, dt);
        [S.spin, S.spinv] = spring(S.spin, S.spinv, closing.spin, OMEGA_SNAP, dt);
      }
      S.yaw = ease(S.yaw, open ? aimAt.yaw : 0, TILT_EASE, dt);
      S.pitch = ease(S.pitch, open ? aimAt.pitch : 0, TILT_EASE, dt);
    }

    // Closing starts the moment the mark stops being open: aim every angle at its next quarter turn.
    function beginClose() {
      if (closing || isOpen()) return;
      closing = {
        xw: nextQuarter(S.xw, S.xwv),
        ay: REST_AY + nextQuarter(S.ay - REST_AY, S.ayv),
        spin: nextQuarter(S.spin, S.spinv),
      };
      look = restLook(closing.xw, closing.ay);
    }

    function settleIfDone() {
      if (!closing || isOpen()) return;
      const done =
        Math.abs(S.u) < SETTLED && Math.abs(S.uv) < SETTLED &&
        Math.abs(S.xw - closing.xw) < SETTLED && Math.abs(S.xwv) < SETTLED &&
        Math.abs(S.ay - closing.ay) < SETTLED && Math.abs(S.ayv) < SETTLED &&
        Math.abs(S.spin - closing.spin) < SETTLED && Math.abs(S.spinv) < SETTLED;
      if (!done) return;
      Object.assign(S, {
        u: 0, uv: 0,
        xw: wrapTau(closing.xw), xwv: 0,
        ay: REST_AY + wrapTau(closing.ay - REST_AY), ayv: 0,
        spin: wrapTau(closing.spin), spinv: 0,
      });
      closing = null;
    }

    // Bring the model to `now`: resolve a due mouse leave, then integrate at most MAX_DT.
    function advance(now) {
      if (st.leaveAt !== null && now >= st.leaveAt) {
        st.hover = false;
        st.dismissed = false;
        st.leaveAt = null;
      }
      if (S.t === null) S.t = now;
      const dt = Math.min(MAX_DT, Math.max(0, now - S.t));
      S.t = now;
      if (reduced) {
        applyReduced();
        return;
      }
      beginClose();
      const n = Math.ceil(dt / SUBSTEP);
      for (let i = 0; i < n; i++) {
        step(dt / n);
        beginClose();
      }
      settleIfDone();
    }

    function moving() {
      if (reduced) return false;
      if (!isOpen()) return closing !== null || S.u !== 0;
      if (!st.paused) return true;
      return !(
        Math.abs(S.u - 1) < SETTLED && Math.abs(S.uv) < SETTLED &&
        Math.abs(S.xwv) < SETTLED && Math.abs(S.ayv) < SETTLED && Math.abs(S.spinv) < SETTLED &&
        Math.abs(S.yaw - aimAt.yaw) < SETTLED && Math.abs(S.pitch - aimAt.pitch) < SETTLED
      );
    }

    // Every input brings the model to its time first, then changes state; the next sample reacts.
    const input = (fn) => (now, ...args) => {
      advance(now);
      const out = fn(...args);
      if (reduced) applyReduced();
      return out;
    };

    return {
      pointerEnter: input(() => {
        st.leaveAt = null;
        st.hover = true;
      }),
      pointerLeave: input(() => {
        if (st.hover) st.leaveAt = S.t + LEAVE_DELAY;
      }),
      activate: input(() => {
        if (st.pinned) {
          st.pinned = false;
          st.dismissed = st.hover;
        } else {
          st.pinned = true;
          st.dismissed = false;
        }
      }),
      escape: input(() => {
        if (!isOpen()) return false;
        st.pinned = false;
        st.dismissed = st.hover;
        return true;
      }),
      outsideTap: input(() => {
        if (!st.pinned) return;
        st.pinned = false;
        st.dismissed = st.hover;
      }),
      setPaused: input((paused) => {
        st.paused = Boolean(paused);
      }),
      aim: input((yaw, pitch) => {
        aimAt.yaw = clampTo(yaw, YAW_MAX);
        aimAt.pitch = clampTo(pitch, PITCH_MAX);
      }),
      setReduced: input((value) => {
        reduced = Boolean(value);
      }),
      sample(now) {
        advance(now);
        const u = S.u;
        return {
          u,
          pose: { xw: S.xw, yw: 0.3 * u, ay: S.ay + 0.55 * u + S.yaw * u, ax: ISO_X - 0.28 * u + S.pitch * u },
          spin: S.spin,
          open: isOpen(),
          pinned: st.pinned,
          paused: st.paused,
          moving: moving(),
          look,
        };
      },
    };
  }

  /* ---- DOM-free: the old one-page anchors and the pages they moved to (spec 2026-12-06, 6.1) ---- */
  const LEGACY_HASHES = {
    "how-it-works": "how-it-works.html",
    "four-dimensions": "how-it-works.html",
    "plane-x": "how-it-works.html#plane-x",
    "plane-y": "how-it-works.html#plane-y",
    "plane-z": "how-it-works.html#plane-z",
    "plane-w": "how-it-works.html#plane-w",
    "forensics": "evidence.html",
    "status": "status.html",
    "business": "business.html",
    "contact": "contact.html",
  };
  function legacyTarget(hash) {
    const key = String(hash || "").replace(/^#/, "");
    return Object.prototype.hasOwnProperty.call(LEGACY_HASHES, key) ? LEGACY_HASHES[key] : null;
  }

  /* ---- DOM-free: failure fallback back to the static logo (spec 6.3) ---- */
  function downgrade(el) {
    el.state.dead = true;
    if (el.controller) el.controller.abort();
    (el.timers || []).forEach((id) => clearTimeout(id));
    if (el.state.raf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(el.state.raf);
    if (el.observer) el.observer.disconnect();
    el.root.classList.remove("mark--live", "mark--open");
    el.root.style.removeProperty("--u");
    el.root.querySelectorAll(".is-hi, .is-active").forEach((n) => n.classList.remove("is-hi", "is-active"));
    el.root.querySelectorAll(".mark__labels a").forEach((a) => {
      a.removeAttribute("tabindex");
      a.removeAttribute("aria-hidden");
    });
    if (el.pause) el.pause.hidden = true;
    if (el.readout) el.readout.textContent = "";
    el.stage.setAttribute("role", "img");
    el.stage.setAttribute("aria-label", "tesseract logo");
    ["tabindex", "aria-expanded", "aria-describedby"].forEach((k) => el.stage.removeAttribute(k));
  }

  if (typeof document !== "undefined") {
    /* ---- Legacy one-page anchor redirect (spec 2026-12-06, 6.1) ---- */
    try {
      const target = legacyTarget(window.location.hash);
      if (target && /(?:^|\/)(?:index\.html)?$/.test(window.location.pathname)) {
        window.location.replace(target);
      }
    } catch (_err) {
      // Ignore location errors and continue rendering normally.
    }

    let closeMobileMenu = () => {};
    /* ---- Mobile Navigation Drawer (Auto-Closes on Desktop Resize) ---- */
    const masthead = document.querySelector(".masthead");
    const menuBtn = document.getElementById("menuToggle");
    const drawer = document.getElementById("mobileDrawer");
    const desktopQuery = window.matchMedia("(min-width: 56rem)");

    if (menuBtn && drawer) {
      if (masthead) masthead.classList.add("masthead--js");
      menuBtn.hidden = false;
      const closeMenu = () => {
        drawer.hidden = true;
        menuBtn.setAttribute("aria-expanded", "false");
        menuBtn.textContent = "Menu";
      };
      menuBtn.addEventListener("click", () => {
        const opening = drawer.hidden;
        drawer.hidden = !opening;
        menuBtn.setAttribute("aria-expanded", String(opening));
        menuBtn.textContent = opening ? "Close" : "Menu";
      });
      drawer.querySelectorAll("a").forEach((link) => {
        link.addEventListener("click", closeMenu);
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !drawer.hidden) {
          closeMenu();
          menuBtn.focus();
        }
      });
      desktopQuery.addEventListener("change", (e) => {
        if (e.matches && !drawer.hidden) closeMenu();
      });
      closeMobileMenu = closeMenu;
    }

    /* ---- Accessible Static Walkthrough Brief Generator ---- */
    const inquiryCard = document.getElementById("inquiryCard");
    const form = document.getElementById("inquiryForm");
    const statusEl = document.getElementById("inquiryStatus");
    if (form && statusEl) {
      if (inquiryCard) inquiryCard.hidden = false;
      const emailInput = form.elements.partner_email;
      const firmInput = form.elements.investment_firm;

      [emailInput, firmInput].forEach((field) => {
        if (!field) return;
        field.addEventListener("input", () => {
          field.setCustomValidity("");
        });
      });

      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        statusEl.textContent = "";

        const email = emailInput ? emailInput.value.trim() : "";
        const firm = firmInput ? firmInput.value.trim() : "";

        if (firmInput && !firm) {
          firmInput.setCustomValidity("Please enter a firm or organization name.");
        }
        if (!form.reportValidity()) return;

        const briefText =
          "tesseract Walkthrough Request — Organization: " +
          firm +
          " | Contact: " +
          email;

        let copied = false;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          try {
            await navigator.clipboard.writeText(briefText);
            copied = true;
          } catch (_err) {
            copied = false;
          }
        }

        statusEl.textContent = copied
          ? "Walkthrough brief copied to clipboard. Share it with our team to schedule a live negative-test session."
          : "Brief prepared: " + briefText;
        form.reset();
      });
    }

    /* ---- The mark: rests as the logo, opens and keeps turning in 4D (spec 2026-12-06, 6.4–6.5) ---- */
    const initMark = (root) => {
      const stage = root.querySelector(".mark__stage");
      const svg = root.querySelector(".mark__svg");
      const lattice = root.querySelector(".mark__lattice");
      const readout = root.querySelector(".mark__readout");
      const pause = root.querySelector(".mark__pause");
      const lineEls = lattice ? Array.from(lattice.querySelectorAll("line")) : [];
      const dotEls = lattice ? Array.from(lattice.querySelectorAll("circle")) : [];
      const labelLinks = Array.from(root.querySelectorAll(".mark__labels a"));
      if (!stage || !svg || !pause || lineEls.length !== EDGES.length || dotEls.length !== VERTICES.length || labelLinks.length !== 4) {
        throw new Error("mark markup is incomplete");
      }

      const SVG_NS = "http://www.w3.org/2000/svg";
      const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
      const wideQuery = window.matchMedia("(min-width: 40rem)");
      const controller = new AbortController();
      const on = (target, type, fn) => target.addEventListener(type, fn, { signal: controller.signal });
      const state = { dead: false, raf: 0 };
      const el = { stage, root, readout, pause, controller, timers: [], observer: null, state };
      const clock = () => performance.now() / 1000;
      const AXES = "xyzw";

      const model = createMarkModel({ reducedMotion: reducedQuery.matches });
      let live = false;
      let inView = true;
      let wasOpen = false;
      let spaceDown = false;
      let labelsShown = null;

      const fail = (err) => {
        if (state.dead) return;
        downgrade(el);
        if (window.console) window.console.error("tesseract mark disabled:", err);
      };
      const guard = (fn) => (...args) => {
        if (state.dead) return undefined;
        try {
          return fn(...args);
        } catch (err) {
          fail(err);
          return undefined;
        }
      };

      // The script's own layers: logo fills under the lattice, the core cube, and a front group
      // for lines that pass in front of the cube.
      const make = (tag, cls, parent, before) => {
        const node = document.createElementNS(SVG_NS, tag);
        if (cls) node.setAttribute("class", cls);
        parent.insertBefore(node, before || null);
        return node;
      };
      const firstLine = lattice.firstChild;
      const facetEls = [0, 1].map(() => make("polygon", "mf-outer", lattice, firstLine));
      const innerEls = [0, 1, 2, 3, 4, 5].map(() => make("polygon", "mf-inner", lattice, firstLine));
      const coreGroup = make("g", "core3d", svg);
      const coreEls = [0, 1, 2].map(() => make("polygon", "", coreGroup));
      const front = make("g", "mark__lattice mark__lattice--front", svg);

      const clearReadout = () => {
        root.querySelectorAll(".is-hi, .is-active").forEach((n) => n.classList.remove("is-hi", "is-active"));
        if (readout) readout.textContent = "";
      };
      const showAxis = (axis, link) => {
        clearReadout();
        if (link) link.classList.add("is-active");
        root.querySelectorAll(".edge--" + axis).forEach((n) => n.classList.add("is-hi"));
        const desc = document.getElementById("desc-" + axis);
        if (readout && desc) readout.textContent = desc.textContent;
      };
      const labelsFocused = () => labelLinks.some((a) => a === document.activeElement);

      // Wide screens: stationary horizontal strip below the mark, reachable while open.
      // Narrow screens: a plain 2x2 list, always reachable.
      const setLabelsReachable = (reachable) => {
        if (labelsShown === reachable) return;
        labelsShown = reachable;
        labelLinks.forEach((a) => {
          if (reachable) {
            a.removeAttribute("tabindex");
            a.removeAttribute("aria-hidden");
          } else {
            a.setAttribute("tabindex", "-1");
            a.setAttribute("aria-hidden", "true");
          }
        });
      };

      const syncState = (s) => {
        root.classList.toggle("mark--open", s.open);
        if (live) stage.setAttribute("aria-expanded", String(s.open));
        pause.hidden = !live || !s.open || reducedQuery.matches;
        pause.textContent = s.paused ? "Play motion" : "Pause motion";
        pause.setAttribute("aria-pressed", String(s.paused));
        setLabelsReachable(!live || !wideQuery.matches || s.open);
        if (wasOpen && !s.open && !labelsFocused()) clearReadout();
        wasOpen = s.open;
      };

      const pointsOf = (pts, ids) => ids.map((k) => pts[k].x.toFixed(2) + "," + pts[k].y.toFixed(2)).join(" ");

      // Draws one frame; returns true while another frame is needed.
      const draw = (now) => {
        const s = model.sample(now);
        const u = s.u;
        const pts = VERTICES.map((v) => project(v, s.pose, u));
        let zmin = Infinity;
        let zmax = -Infinity;
        pts.forEach((p) => {
          zmin = Math.min(zmin, p.z);
          zmax = Math.max(zmax, p.z);
        });
        const span = zmax - zmin || 1;
        const fade = Math.max(0, 1 - 2.2 * u);
        const coreHalf = CORE_HALF * (1 - 0.4 * u);
        const coreR = 1.9 * coreHalf;
        const frontAt = 2.2 * (1 - u);
        const place = (node, isFront) => {
          if (isFront === null) return;
          const parent = isFront ? front : lattice;
          if (node.parentNode !== parent) parent.appendChild(node);
        };

        EDGES.forEach(([i, j], n) => {
          const line = lineEls[n];
          const a = pts[i];
          const b = pts[j];
          line.setAttribute("x1", a.x.toFixed(2));
          line.setAttribute("y1", a.y.toFixed(2));
          line.setAttribute("x2", b.x.toFixed(2));
          line.setAttribute("y2", b.y.toFixed(2));
          const d = ((a.z + b.z) / 2 - zmin) / span;
          const style = edgeStyle(a.w, b.w, u, d);
          const shown = s.look.hidden.has(n) ? 1 - fade : 1;
          line.style.setProperty("stroke-width", style.width.toFixed(2) + "px");
          line.style.setProperty("stroke-opacity", (shown * style.opacity).toFixed(3));
          place(line, inFront(a, b, coreR, frontAt));
        });
        pts.forEach((p, n) => {
          const d = (p.z - zmin) / span;
          const dot = dotEls[n];
          dot.setAttribute("cx", p.x.toFixed(2));
          dot.setAttribute("cy", p.y.toFixed(2));
          dot.setAttribute("r", (1.2 + 1.3 * d).toFixed(2));
          dot.style.setProperty("opacity", (Math.min(1, 1.5 * u) * (0.25 + 0.75 * d)).toFixed(3));
          place(dot, Math.hypot(p.x, p.y) < coreR ? p.z > frontAt : null);
        });
        facetEls.forEach((node, n) => {
          const f = s.look.facets[n];
          node.setAttribute("visibility", f ? "visible" : "hidden");
          if (!f) return;
          node.setAttribute("points", pointsOf(pts, f.ids));
          node.style.setProperty("fill-opacity", (f.alpha * fade).toFixed(4));
        });
        innerEls.forEach((node, n) => {
          node.setAttribute("points", pointsOf(pts, s.look.inner[n]));
          node.style.setProperty("fill-opacity", fade.toFixed(3));
        });
        const faces = coreFaces(s.spin, s.pose.ay, s.pose.ax, coreHalf);
        coreEls.forEach((node, n) => {
          const f = faces[n];
          node.setAttribute("visibility", f ? "visible" : "hidden");
          if (!f) return;
          node.setAttribute("points", f.points.map(([x, y]) => x.toFixed(2) + "," + y.toFixed(2)).join(" "));
          node.setAttribute("fill", f.fill);
        });

        root.style.setProperty("--u", u.toFixed(4));
        syncState(s);
        return s.moving;
      };

      const frame = guard(() => {
        state.raf = 0;
        if (draw(clock()) && inView && !document.hidden) {
          state.raf = window.requestAnimationFrame(frame);
        }
      });
      const kick = () => {
        if (!state.dead && !state.raf && inView && !document.hidden) {
          state.raf = window.requestAnimationFrame(frame);
        }
      };
      const act = (fn) => guard((e) => {
        const now = clock();
        fn(e, now);
        syncState(model.sample(now));
        kick();
      });

      // Any failure from here on (a half-finished setup) aborts every listener already added.
      try {
        // Pointer: only a mouse hovers and tilts; touch and pen act through activation alone.
        on(stage, "pointerenter", act((e, now) => {
          if (e.pointerType === "mouse") model.pointerEnter(now);
        }));
        on(root, "pointerleave", act((e, now) => {
          if (e.pointerType === "mouse") {
            model.pointerLeave(now);
            model.aim(now, 0, 0);
          }
        }));
        on(stage, "pointermove", act((e, now) => {
          if (e.pointerType !== "mouse" || !model.sample(now).open) return;
          const r = stage.getBoundingClientRect();
          const nx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
          const ny = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
          model.aim(now, nx * 0.25, ny * 0.15);
        }));
        on(stage, "click", act((e, now) => model.activate(now)));
        on(document, "pointerdown", act((e, now) => {
          if (!root.contains(e.target)) model.outsideTap(now);
        }));
        on(pause, "click", act((e, now) => model.setPaused(now, !model.sample(now).paused)));

        // Keyboard: a disclosure button (Enter on keydown, Space on keyup), Escape folds.
        on(stage, "keydown", act((e, now) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (!e.repeat) model.activate(now);
          } else if (e.key === " ") {
            e.preventDefault();
            spaceDown = true;
          }
        }));
        on(stage, "keyup", act((e, now) => {
          if (e.key === " " && spaceDown) {
            spaceDown = false;
            model.activate(now);
          }
        }));
        on(stage, "blur", () => {
          spaceDown = false;
        });
        on(root, "keydown", act((e, now) => {
          if (e.key === "Escape" && model.escape(now)) e.stopPropagation();
        }));

        // Labels: highlight the wall and keep its description until the mark closes.
        labelLinks.forEach((a) => {
          const axis = a.getAttribute("data-axis");
          if (AXES.indexOf(axis) < 0) return;
          on(a, "mouseenter", guard(() => showAxis(axis, a)));
          on(a, "focus", guard(() => showAxis(axis, a)));
          on(a, "click", guard(() => closeMobileMenu()));
        });
        on(root, "focusout", act((e, now) => {
          if (!root.contains(e.relatedTarget) && !model.sample(now).open) clearReadout();
        }));

        on(reducedQuery, "change", act((e, now) => model.setReduced(now, reducedQuery.matches)));
        on(wideQuery, "change", act(() => {
          labelsShown = null;
        }));
        on(document, "visibilitychange", guard(kick));
        if ("IntersectionObserver" in window) {
          el.observer = new IntersectionObserver(guard((entries) => {
            inView = entries.some((entry) => entry.isIntersecting);
            kick();
          }));
          el.observer.observe(root);
        }

        // First frame, then upgrade the static image to a button in one step.
        draw(clock());
        stage.setAttribute("role", "button");
        stage.setAttribute("tabindex", "0");
        stage.setAttribute("aria-label", "tesseract mark");
        stage.setAttribute("aria-expanded", "false");
        stage.setAttribute("aria-describedby", "markHelp");
        root.classList.add("mark--live");
        live = true;
        syncState(model.sample(clock()));
      } catch (err) {
        fail(err);
      }
      return el;
    };

    const markRoot = document.getElementById("mark");
    if (markRoot) {
      try {
        initMark(markRoot);
      } catch (err) {
        if (window.console) window.console.error("tesseract mark disabled:", err);
      }
    }

    /* ---- Cryptographic Hex-to-Serif Headline Decode (index.html hero, WCAG-safe <= 1.1s) ---- */
    try {
      const heroTitle = document.querySelector(".hero-title");
      const prefersReduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (heroTitle && !prefersReduced && typeof window.requestAnimationFrame === "function") {
        const finalText = heroTitle.textContent || "";
        const HEX = "0123456789abcdef";
        const chars = Array.from(finalText);
        const letterIndices = [];
        chars.forEach((ch, idx) => {
          if (/[A-Za-z0-9]/.test(ch)) letterIndices.push(idx);
        });
        if (letterIndices.length > 0) {
          const lockedH = heroTitle.getBoundingClientRect().height;
          if (lockedH > 0) heroTitle.style.setProperty("min-block-size", lockedH.toFixed(1) + "px");
          heroTitle.setAttribute("aria-label", finalText);

          // Pre-build stable nodes: static text for spaces/punctuation, spans for letters.
          const nodes = chars.map((ch) => {
            if (!/[A-Za-z0-9]/.test(ch)) return document.createTextNode(ch);
            const span = document.createElement("span");
            span.setAttribute("aria-hidden", "true");
            span.className = "cipher-hex";
            span.textContent = HEX[Math.floor(Math.random() * 16)];
            return span;
          });
          heroTitle.textContent = "";
          nodes.forEach((n) => heroTitle.appendChild(n));

          const HOLD_MS = 260;   // brief poise as a calm hex digest so the eye registers it
          const SWEEP_MS = 1750; // unhurried left-to-right cryptographic decode (~2.0s total)
          const CYCLE_MS = 115;  // calm, legible hex cadence (~8–9 steps/sec)
          const start = performance.now();
          let lastCycle = 0;

          const tick = (now) => {
            const elapsed = now - start;
            const sweepElapsed = Math.max(0, elapsed - HOLD_MS);
            const raw = Math.min(1, sweepElapsed / SWEEP_MS);
            // Smooth S-curve sweep: purposeful start, calm glide, soft landing.
            const eased = raw * raw * (3 - 2 * raw);
            const resolvedCount = Math.floor(eased * letterIndices.length);
            const sweeping = elapsed >= HOLD_MS;
            const shouldShuffle = now - lastCycle >= CYCLE_MS;
            if (shouldShuffle) lastCycle = now;

            for (let k = 0; k < letterIndices.length; k++) {
              const idx = letterIndices[k];
              const span = nodes[idx];
              if (sweeping && k < resolvedCount) {
                if (span.className !== "") {
                  span.className = "";
                  span.textContent = chars[idx];
                }
              } else if (sweeping && k < resolvedCount + 2) {
                span.className = "cipher-edge";
                if (shouldShuffle) span.textContent = HEX[Math.floor(Math.random() * 16)];
              } else {
                span.className = "cipher-hex";
                if (shouldShuffle) span.textContent = HEX[Math.floor(Math.random() * 16)];
              }
            }

            if (raw < 1 && !document.hidden) {
              window.requestAnimationFrame(tick);
            } else {
              heroTitle.textContent = finalText;
              heroTitle.removeAttribute("aria-label");
              heroTitle.style.removeProperty("min-block-size");
            }
          };
          window.requestAnimationFrame(tick);
        }
      }
    } catch (_err) {
      // Leave original headline untouched on any error.
    }

    /* ---- Progressive Scroll Reveals (skipped under reduced motion or no-JS) ---- */
    try {
      const revealEls = Array.from(document.querySelectorAll(".reveal"));
      const prefersReduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (revealEls.length && "IntersectionObserver" in window && !prefersReduced) {
        document.documentElement.classList.add("reveal-ready");
        const revealObserver = new IntersectionObserver(
          (entries) => {
            entries.forEach((entry) => {
              if (entry.isIntersecting) {
                entry.target.classList.add("is-visible");
                revealObserver.unobserve(entry.target);
              }
            });
          },
          { threshold: 0.08, rootMargin: "0px 0px -24px 0px" }
        );
        revealEls.forEach((node) => revealObserver.observe(node));
      }
    } catch (_err) {
      document.documentElement.classList.remove("reveal-ready");
    }
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      VERTICES, EDGES, MARK_SCALE, LOGO_SCALE, REST_POSE, project,
      ISO_X, Q, CORE_HALF, restLook, edgeStyle, coreFaces, inFront,
      createMarkModel, downgrade, LEGACY_HASHES, legacyTarget,
    };
  }
})();
