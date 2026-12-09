// Present mode (lesson format v2, teacher only; like PowerPoint's Presenter View). Loaded only
// when the teacher presses Present (teaching mode, edit mode on, a v2 topic), or in the windows
// that present mode opens itself.
//
// Three windows, one BroadcastChannel keyed by topic id ("dtr-present-<id>"):
//   presenter  the window Present was pressed in: the presenter view (this file, startPresenter).
//              It is in charge: it holds the lesson's state and sends all of it each time
//              anything changes.
//   pupil      topic.html?…&present=pupil, on the projector: the Lesson stage view only
//              (startFollower). Its Next / Back and button presses go to the presenter.
//   mirror     the same page in an iframe inside the presenter view, scaled down: the half-size
//              live copy of the projector. It draws the same state and follows the projector's
//              scroll, so the presenter can measure where each part is and point arrows at it.
// Messages: presenter → { t: "state", s } | { t: "end" } | { t: "probe" };
//           pupil/mirror → { t: "hello" } | { t: "act", a } (see remote.js);
//           pupil → { t: "alive", w, h, s? } (every second, and in answer to a probe, with its
//           last state so a reloaded presenter can pick up) | { t: "scroll", y } | { t: "bye" }.
// Nothing is saved or sent anywhere else; the state lives in the presenter window's memory.

import { h, icon, marked, unmarked } from "./dom.js";
import { examKind } from "./data.js";
import { remote } from "./remote.js";
import * as store from "./store.js";
import { setQuestionStates } from "./components/sheetq.js";
import { setReveals } from "./components/reveal.js";
import { setApplyRows } from "./components/useit.js";
import { setTimerState } from "./components/timer.js";
import { applyAnswers, applyTitle, examMarks } from "./components/tnotes.js";

const channelName = (id) => `dtr-present-${id}`;
const LESSON_MIN = 60, DONOW_MIN = 5, LEARN_MIN = 40, EXAM_MIN = 15;
const BEAT_NEXT = ["Reveal answer ›", "Ask the follow-up ›", "Show the detail ›"];
const NEXT_KEYS = ["ArrowRight", "ArrowDown", "PageDown"];
const BACK_KEYS = ["ArrowLeft", "ArrowUp", "PageUp"];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const mmss = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const placeKey = (p) => `${p.stage}/${p.chunk}/${p.part}`;
const samePlace = (a, b) => a && b && placeKey(a) === placeKey(b);
const keyTarget = (e) => e.target.closest?.("input, textarea, select, [contenteditable]");

// How many Reveal rows a chunk's Apply activity has (0 for a diagram).
export function rowCount(c) {
  const u = c.useIt;
  if (!u || !u.type) return 0;
  return ({ which: u.scenarios, order: u.steps, match: u.pairs, whatAmI: u.rounds, oddOne: u.items }[u.type] || []).length;
}

/* =====================================================================
   Projector window and live copy
   ===================================================================== */

// api (from topic.js): { topic, stages, show(place, state), waiting(text) }
export function startFollower(role, api) {
  const T = api.topic;
  const root = document.documentElement;
  root.classList.add("present-follow", `present-${role}`);
  const ch = new BroadcastChannel(channelName(T.id));
  let last = null, shownKey = null;
  remote.send = (a) => ch.postMessage({ t: "act", a });

  const black = h("div", { class: "pp-black", hidden: true, "aria-hidden": "true" });
  const dots = h("ol", { class: "pp-dots", "aria-hidden": "true" });
  document.body.append(black, dots);

  api.waiting(role === "pupil" ? "Waiting for the presenter window…" : "");
  ch.onmessage = (e) => {
    const m = e.data || {};
    if (m.t === "state") apply(m.s);
    else if (m.t === "end" && role === "pupil") end();
    else if (m.t === "probe" && role === "pupil") alive(true);
    else if (m.t === "scroll" && role === "mirror") scrollTo({ top: m.y, behavior: "auto" });
  };
  ch.postMessage({ t: "hello", role });

  function apply(s) {
    last = s;
    const p = s.place, stage = api.stages[p.stage]?.id, c = T.chunks[p.chunk];
    setQuestionStates(s.q);
    if (placeKey(p) !== shownKey) {
      shownKey = placeKey(p);
      api.show(p, s);
      if (stage === "learn" && p.part === "q") setQuestionStates(s.q, true);
    }
    if (stage === "do-now") setReveals(s.doNow);
    if (stage === "learn" && p.part === "apply") setApplyRows(c.id, s.rows[c.id]);
    setTimerState(s.timer);
    black.hidden = !s.black;
    drawDots(s, stage, c);
    if (role === "pupil") sendScroll();
    dispatchEvent(new Event("dtr-applied"));
  }

  // The current chunk: a dot per question (filled once its detail is shown; the presenter's card
  // larger and outlined), then a square for Apply.
  function drawDots(s, stage, c) {
    if (stage !== "learn") { dots.replaceChildren(); return; }
    const q = s.q[c.id];
    dots.replaceChildren(...c.questions.map((_, i) => h("li", {
      class: "pp-dot" + (q.beats[i] >= 3 ? " done" : "") + (s.place.part === "q" && q.cur === i ? " now" : "")
    })), rowCount(c) || c.useIt?.type ? h("li", { class: "pp-dot pp-sq" + (s.place.part === "apply" ? " now" : "") }) : null);
  }

  if (role !== "pupil") return;

  /* ----- projector only ----- */
  const alive = (withState) => ch.postMessage({ t: "alive", w: innerWidth, h: innerHeight, s: withState ? last : undefined });
  alive(true);
  setInterval(() => alive(false), 1000);
  addEventListener("resize", () => alive(false));
  addEventListener("pagehide", () => ch.postMessage({ t: "bye" }));
  let scrollQueued = false;
  const sendScroll = () => {
    if (scrollQueued) return;
    scrollQueued = true;
    requestAnimationFrame(() => { scrollQueued = false; ch.postMessage({ t: "scroll", y: scrollY }); });
  };
  addEventListener("scroll", sendScroll, { passive: true });

  // Next / Back from the keyboard or a clicker go to the presenter.
  document.addEventListener("keydown", (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || keyTarget(e)) return;
    const a = NEXT_KEYS.includes(e.key) ? "next" : BACK_KEYS.includes(e.key) ? "back" : null;
    if (!a) return;
    e.preventDefault();
    ch.postMessage({ t: "act", a: { a } });
  }, true);

  // The pointer hides after 2 seconds without moving.
  let idle = null;
  const wake = () => {
    root.classList.remove("pp-idle");
    clearTimeout(idle);
    idle = setTimeout(() => root.classList.add("pp-idle"), 2000);
  };
  addEventListener("mousemove", wake);
  wake();

  // A large "Click to go full screen" button until the window is full screen.
  const full = h("button", { type: "button", class: "pp-full", onclick: () => root.requestFullscreen?.().catch(() => {}) },
    icon("board"), "Click to go full screen");
  document.body.append(full);
  const isFull = () => !!document.fullscreenElement ||
    (innerWidth >= screen.width - 2 && innerHeight >= screen.height - 2);
  const checkFull = () => { full.hidden = isFull(); };
  addEventListener("resize", checkFull);
  document.addEventListener("fullscreenchange", checkFull);
  checkFull();

  function end() {
    remote.send = null;
    window.close();
    // A window the browser won't let a page close (one opened by hand) says so instead.
    setTimeout(() => api.waiting("Present mode has ended. You can close this window."), 300);
  }
}

/* =====================================================================
   Presenter view
   ===================================================================== */

let running = null;

// api (from topic.js): { topic, entry, level, year, booklets, stages, hasApply, firstQ, place,
// sequence(), questions, doNow, timer, end(state) }
export function startPresenter(api) {
  if (running) return running;
  const T = api.topic;
  const seq = api.sequence();
  const stageId = (p) => api.stages[p.stage].id;
  const examStage = api.stages.findIndex((s) => s.id === "exam");

  const st = {
    seed: Math.random().toString(36).slice(2),
    place: api.place,
    q: Object.fromEntries(T.chunks.map((c) => {
      const s = api.questions[c.id];
      return [c.id, s && s.beats.length === c.questions.length ? { beats: s.beats.slice(), cur: s.cur } : { beats: c.questions.map(() => 0), cur: 0 }];
    })),
    rows: Object.fromEntries(T.chunks.map((c) => [c.id, Array(rowCount(c)).fill(false)])),
    doNow: api.doNow.map(() => false),
    doNowList: api.doNow,
    timer: { ...api.timer },
    black: false
  };
  // Kept here only (not sent): the lesson clock, time spent per chunk, the projector window.
  const local = { started: Date.now(), tick: Date.now(), times: {}, seen: 0, size: null, win: null, target: null };
  // True for a moment after starting: a projector window still open from before may hand back
  // its last state (see the end of this function).
  let adopting = true;

  const ch = new BroadcastChannel(channelName(T.id));
  const send = () => ch.postMessage({ t: "state", s: st });
  ch.onmessage = (e) => {
    const m = e.data || {};
    if (m.t === "hello") send();
    else if (m.t === "act") act(m.a);
    else if (m.t === "alive") {
      local.seen = Date.now();
      if (m.w && m.h && (!local.size || local.size.w !== m.w || local.size.h !== m.h)) { local.size = { w: m.w, h: m.h }; layout(); }
      if (m.s && adopting) { Object.assign(st, m.s); adopting = false; changed(); }
      status();
    } else if (m.t === "bye") { local.seen = 0; status(); }
  };

  /* ----- moving through the lesson ----- */

  const chunkOf = (p) => T.chunks[p.chunk];
  const neighbour = (dir) => {
    const i = seq.findIndex((p) => samePlace(p, st.place));
    return seq[i + dir] || null;
  };
  // A question card step, the same rule as teaching mode's presenter Next / Back: Next shows the
  // next beat of the card the presenter is on, then moves to the next card not yet fully open;
  // Back takes the last beat back, card by card.
  function qStep(dir, dry) {
    const s = st.q[chunkOf(st.place).id];
    const n = s.beats.length;
    let i = clamp(s.cur, 0, n - 1);
    if (dir > 0) { while (i < n && s.beats[i] >= 3) i++; } else { while (i >= 0 && s.beats[i] <= 0) i--; }
    if (i < 0 || i >= n) return null;
    if (!dry) { s.cur = i; s.beats[i] += dir; }
    return i;
  }
  function step(dir) {
    const p = st.place, id = stageId(p);
    if (id === "do-now") {
      const i = dir > 0 ? st.doNow.indexOf(false) : st.doNow.lastIndexOf(true);
      if (i >= 0) { st.doNow[i] = dir > 0; return; }
    } else if (id === "learn" && p.part === "q") {
      if (qStep(dir) != null) return;
    } else if (id === "learn" && p.part === "apply") {
      const r = st.rows[chunkOf(p).id];
      const i = dir > 0 ? r.indexOf(false) : r.lastIndexOf(true);
      if (i >= 0) { r[i] = dir > 0; return; }
    }
    const to = neighbour(dir);
    if (to) moveTo(to);
  }
  function moveTo(p, cur) {
    st.place = { ...p };
    if (cur != null && stageId(p) === "learn") st.q[chunkOf(p).id].cur = cur;
    // The exam question's timer starts on about 1.25 minutes a mark, as on the page, unless the
    // timer is running or part-way through.
    if (p.stage === examStage) {
      const marks = examMarks(T);
      const t = st.timer;
      if (marks && !t.running && (t.elapsedMs === 0 || timerFinished())) Object.assign(t, { total: Math.ceil(marks * 1.25) * 60, elapsedMs: 0 });
    }
  }
  function nextLabel() {
    const p = st.place, id = stageId(p);
    if (id === "do-now" && st.doNow.includes(false)) return "Reveal answer ›";
    if (id === "learn" && p.part === "q") {
      const s = st.q[chunkOf(p).id];
      const i = qStep(1, true);
      if (i != null) return i !== s.cur && s.beats[i] === 0 ? "Next question ›" : BEAT_NEXT[s.beats[i]];
    }
    if (id === "learn" && p.part === "apply" && st.rows[chunkOf(p).id].includes(false)) return "Reveal answer ›";
    const to = neighbour(1);
    if (!to) return null;
    const toId = stageId(to);
    if (toId === "exam") return "Exam question ›";
    if (toId === "learn" && to.part === "apply") return "Apply ›";
    if (toId === "learn") return id === "learn" ? "Next chunk ›" : "Learn ›";
    return `${api.stages[to.stage].label} ›`;
  }

  /* ----- timer ----- */

  const usedMs = () => st.timer.elapsedMs + (st.timer.running ? Date.now() - st.timer.since : 0);
  const extraOn = () => st.timer.xon && stageId(st.place) === "exam";
  const extraTotal = () => Math.round(st.timer.total * (100 + st.timer.xpct) / 100);
  const timerFinished = () => usedMs() / 1000 >= (extraOn() ? extraTotal() : st.timer.total);
  function timerAct(op, v) {
    const t = st.timer;
    if (op === "preset") Object.assign(t, { total: v * 60, elapsedMs: 0, running: false });
    else if (op === "step") {
      const total = Math.max(60, t.total + v * 60);
      if (total === t.total) return;
      if (!t.running && (t.elapsedMs === 0 || timerFinished())) t.elapsedMs = 0;
      t.total = total;
    } else if (op === "go") {
      if (t.running && !timerFinished()) Object.assign(t, { elapsedMs: usedMs(), running: false });
      else Object.assign(t, { elapsedMs: timerFinished() ? 0 : t.elapsedMs, running: true, since: Date.now() });
    } else if (op === "reset") Object.assign(t, { elapsedMs: 0, running: false });
    else if (op === "xon" || op === "xpct") {
      if (op === "xon") t.xon = !!v; else t.xpct = clamp(t.xpct + v, 5, 100);
      store.set("extraTime", { on: t.xon, pct: t.xpct });
    }
  }

  /* ----- actions from either window ----- */

  function act(a) {
    if (!a) return;
    const rowsOf = (id) => st.rows[id] || [];
    switch (a.a) {
      case "next": step(1); break;
      case "back": step(-1); break;
      case "beat": {
        const s = st.q[a.chunk];
        if (!s || a.i < 0 || a.i >= s.beats.length) return;
        s.beats[a.i] = clamp(a.beat | 0, 0, 3);
        s.cur = a.i;
        break;
      }
      case "donow": if (a.i >= 0 && a.i < st.doNow.length) st.doNow[a.i] = !!a.open; break;
      case "donowAll": st.doNow = st.doNow.map(() => !!a.open); break;
      case "row": if (a.i >= 0 && a.i < rowsOf(a.chunk).length) st.rows[a.chunk][a.i] = !!a.open; break;
      case "rowsAll": if (st.rows[a.chunk]) st.rows[a.chunk] = st.rows[a.chunk].map(() => !!a.open); break;
      case "timer": timerAct(a.op, a.v); break;
      case "goto": moveTo(a.place, a.cur); break;
      case "black": st.black = !st.black; break;
      default: return;
    }
    changed();
  }

  /* ----- the view ----- */

  const el = {};
  el.status = h("span", { class: "pv-status", "aria-live": "polite" });
  el.again = h("button", { type: "button", class: "pv-btn", hidden: true, onclick: () => openProjector() }, "Present again");
  el.clock = h("span", { class: "pv-clock", "aria-label": "Lesson time" });
  el.black = h("button", { type: "button", class: "pv-btn", "aria-pressed": "false", onclick: () => act({ a: "black" }) }, "Black screen");
  el.end = h("button", { type: "button", class: "pv-btn pv-end", onclick: () => end() }, "End");
  el.frame = h("iframe", { class: "pv-frame", title: "On the projector now", tabindex: "-1",
    src: `topic.html?id=${encodeURIComponent(T.id)}${api.year ? `&y=${api.year}` : ""}&present=mirror` });
  el.screen = h("div", { class: "pv-screen" }, el.frame);
  el.screenLabel = h("span", { class: "pv-label" }, "On the projector now");
  el.chunkName = h("span", { class: "pv-chunk-name" });
  el.chunkTime = h("span", { class: "pv-chunk-time" });
  el.bar = h("span", { class: "pv-bar-fill" });
  el.left = h("section", { class: "pv-left", "aria-label": "On the projector now" },
    el.screenLabel, el.screen,
    h("div", { class: "pv-chunk" }, h("div", { class: "pv-chunk-row" }, el.chunkName, el.chunkTime),
      h("span", { class: "pv-bar", "aria-hidden": "true" }, el.bar)));
  el.context = h("p", { class: "pv-context" });
  el.notes = h("div", { class: "pv-notes-list" });
  el.notesCol = h("section", { class: "pv-notes", "aria-label": "Notes" }, el.context, el.notes);
  el.arrows = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  el.arrows.setAttribute("class", "pv-arrows");
  el.arrows.setAttribute("aria-hidden", "true");
  el.main = h("div", { class: "pv-main" }, el.left, el.notesCol, el.arrows);
  el.back = h("button", { type: "button", class: "pv-nav pv-back", onclick: () => act({ a: "back" }) }, "‹ Back");
  el.next = h("button", { type: "button", class: "pv-nav pv-next", onclick: () => act({ a: "next" }) }, "Next ›");
  el.path = h("ol", { class: "pv-path", "aria-label": "Lesson path" });
  el.dialog = h("div", { class: "pv-dialog-wrap", hidden: true });
  el.root = h("div", { class: "pv", id: "presenter", role: "region", "aria-label": "Presenter view" },
    h("header", { class: "pv-top" },
      h("b", { class: "pv-title" }, "Presenter view"),
      h("span", { class: "pv-topic" }, h("span", { class: "pv-code" }, api.entry.code || ""), T.title),
      h("span", { class: "pv-top-right" }, el.status, el.again, el.clock, el.black, el.end)),
    el.main,
    h("footer", { class: "pv-foot" }, el.back, h("nav", { class: "pv-path-wrap", "aria-label": "Lesson path" }, el.path), el.next),
    el.dialog);

  document.documentElement.classList.add("presenting");
  document.body.append(el.root);

  const onKey = (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || keyTarget(e) || !el.dialog.hidden) return;
    const a = NEXT_KEYS.includes(e.key) ? "next" : BACK_KEYS.includes(e.key) ? "back" : null;
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    act({ a });
  };
  document.addEventListener("keydown", onKey, true);

  // Size the live copy: the projector's own window size (as it reports it), scaled to fit.
  function layout() {
    const size = local.size || local.target || { w: 1920, h: 1080 };
    const box = el.left.getBoundingClientRect();
    const other = el.screenLabel.offsetHeight + el.left.querySelector(".pv-chunk").offsetHeight + 24;
    const k = Math.min(box.width / size.w, Math.max(80, box.height - other) / size.h);
    el.frame.style.width = `${size.w}px`;
    el.frame.style.height = `${size.h}px`;
    el.frame.style.transform = `scale(${k})`;
    el.screen.style.width = `${Math.floor(size.w * k)}px`;
    el.screen.style.height = `${Math.floor(size.h * k)}px`;
    local.k = k;
    drawArrows();
  }
  const ro = new ResizeObserver(layout);
  ro.observe(el.main);

  function status() {
    const on = Date.now() - local.seen < 3000;
    el.status.replaceChildren(h("span", { class: "pv-dot" + (on ? " on" : ""), "aria-hidden": "true" }), on ? "Projector showing" : "No projector window");
    el.again.hidden = on;
    el.screenLabel.textContent = on ? "On the projector now" : "No projector: what it will show";
  }

  function tick() {
    const now = Date.now();
    const p = st.place, id = stageId(p);
    const key = id === "learn" ? chunkOf(p).id : id;
    local.times[key] = (local.times[key] || 0) + (now - local.tick);
    local.tick = now;
    el.clock.textContent = `${mmss(now - local.started)} of ${LESSON_MIN}`;
    // This chunk's (or stage's) time against its share of the hour.
    const share = id === "learn" ? LEARN_MIN / T.chunks.length : id === "do-now" ? DONOW_MIN : EXAM_MIN;
    const spent = local.times[key];
    el.chunkName.textContent = id === "learn" ? `Chunk ${p.chunk + 1} · ${chunkOf(p).label}` : api.stages[p.stage].label;
    const over = spent > share * 60000;
    el.chunkTime.textContent = `${mmss(spent)} of ${Math.round(share)} min` + (over ? " · over" : "");
    el.bar.style.width = `${Math.min(100, (spent / (share * 60000)) * 100)}%`;
    el.left.classList.toggle("is-over", over);
    status();
  }

  function changed() {
    send();
    draw();
  }

  function draw() {
    el.black.setAttribute("aria-pressed", String(st.black));
    el.black.textContent = st.black ? "Black screen: on" : "Black screen";
    const label = nextLabel();
    el.next.textContent = label || "End of lesson";
    el.next.disabled = !label;
    el.back.disabled = !neighbour(-1) && !(() => {
      const p = st.place, id = stageId(p);
      if (id === "do-now") return st.doNow.includes(true);
      if (id === "learn" && p.part === "q") return qStep(-1, true) != null;
      if (id === "learn" && p.part === "apply") return st.rows[chunkOf(p).id].includes(true);
      return false;
    })();
    drawPath();
    drawNotes();
    tick();
    requestAnimationFrame(drawArrows);
  }

  // The lesson path: Do now · each chunk's questions and Apply · Exam question. Each item jumps there.
  function drawPath(fold = false) {
    const learn = api.stages.findIndex((s) => s.id === "learn");
    const p = st.place;
    const item = (text, place, cur, now, done, label) => h("li", {},
      h("button", { type: "button", class: "pv-pi" + (now ? " now" : "") + (done ? " done" : ""), "aria-current": now ? "step" : null,
        "aria-label": label || null, onclick: () => act({ a: "goto", place, cur }) }, text, done && h("span", { class: "pv-tick", "aria-hidden": "true" }, "✓")));
    const groups = [];
    api.stages.forEach((s, si) => {
      if (s.id !== "learn") {
        groups.push(h("li", { class: "pv-group" }, h("ol", {}, item(s.id === "exam" ? "Exam question" : s.label, { stage: si, chunk: 0, part: "q" }, null, p.stage === si))));
        return;
      }
      T.chunks.forEach((c, ci) => {
        const qs = st.q[c.id];
        const first = api.firstQ(T, ci);
        // Too many to fit: chunks other than the current one fold into one button.
        if (fold && !(p.stage === learn && p.chunk === ci)) {
          const all = qs.beats.every((b) => b >= 3);
          groups.push(h("li", { class: "pv-group" }, h("span", { class: "pv-group-label" }, `Chunk ${ci + 1}`),
            h("ol", {}, item(`Q${first}–${first + c.questions.length - 1}`, { stage: learn, chunk: ci, part: "q" }, null, false, all,
              `Chunk ${ci + 1}, questions ${first} to ${first + c.questions.length - 1}` + (all ? ", done" : "")))));
          return;
        }
        groups.push(h("li", { class: "pv-group" },
          h("span", { class: "pv-group-label" }, `Chunk ${ci + 1}`),
          h("ol", {},
            c.questions.map((_, qi) => item(`Q${first + qi}`, { stage: learn, chunk: ci, part: "q" }, qi,
              p.stage === learn && p.chunk === ci && p.part === "q" && qs.cur === qi, qs.beats[qi] >= 3,
              `Q${first + qi}` + (qs.beats[qi] >= 3 ? ", done" : ""))),
            api.hasApply(c) && item("Apply", { stage: learn, chunk: ci, part: "apply" }, null,
              p.stage === learn && p.chunk === ci && p.part === "apply"))));
      });
    });
    el.path.replaceChildren(...groups);
    const now = el.path.querySelector(".now");
    const wrap = el.path.parentElement;
    if (!fold && wrap.scrollWidth > wrap.clientWidth + 1) return drawPath(true);
    if (now && wrap.scrollWidth > wrap.clientWidth) wrap.scrollLeft = now.offsetLeft - (wrap.clientWidth - now.offsetWidth) / 2;
  }

  /* ----- notes ----- */

  let notes = [];
  function notesNow() {
    const p = st.place, id = stageId(p);
    const card = (doc, i) => doc.querySelectorAll(".sqs > .sq")[i];
    if (id === "do-now") {
      return { context: "Do now · answers", list: st.doNowList.map((d, i) => ({
        title: `Do now ${i + 1}`, bullets: [d.a], target: (doc) => doc.querySelectorAll(".reveal-group .reveal")[i] })) };
    }
    if (id === "learn" && p.part === "q") {
      const c = chunkOf(p), s = st.q[c.id];
      const i = clamp(s.cur, 0, c.questions.length - 1), q = c.questions[i], beat = s.beats[i];
      const list = [{ title: "Answer · they should say", bullets: q.say?.length ? q.say : [q.a], watch: q.watch,
        target: (doc) => card(doc, i)?.querySelector(beat >= 1 ? ".sq-answer" : ".sq-q") }];
      if (beat >= 1 && q.followUp) {
        list.push({ title: "Follow-up · they should say", sub: q.followUp.q,
          bullets: q.followUp.say?.length ? q.followUp.say : [q.followUp.text], dashed: beat < 3,
          target: (doc) => card(doc, i)?.querySelector(beat >= 2 ? ".sq-follow" : ".sq-btn") });
      }
      return { context: `Q${api.firstQ(T, p.chunk) + i} · ${q.think ? "Think" : "Find it"}`, list };
    }
    if (id === "learn") {
      const c = chunkOf(p), u = c.useIt;
      return { context: `Apply · ${applyTitle(c)} · if time`, list: [{
        title: "Apply · answers", bullets: applyAnswers(c),
        target: (doc) => (u.type === "hotspot" && doc.querySelector(".hotspot")) || doc.querySelector(".useit") }] };
    }
    return { context: "Exam question", list: [examNote()] };
  }

  function examNote() {
    const kind = examKind(T.exam);
    const books = api.booklets?.[api.level] || {};
    const title = (id) => books[id]?.title || `Booklet ${id}`;
    const meta = (q) => [q.series, q.paper && `Paper ${q.paper}`, q.question && `Question ${q.question}`, q.marks && `${q.marks} mark${q.marks === 1 ? "" : "s"}`].filter(Boolean);
    const t = st.timer;
    const timerLines = [`Timer: **${mmss(t.total * 1000)}**`, `Extra time +${t.xpct}%: **${mmss(extraTotal() * 1000)}**` + (t.xon ? "" : " (switched off)")];
    const target = (doc) => doc.querySelector(".ex-ref") || doc.querySelector(".written");
    if (kind === "question") {
      const q = T.exam;
      return { title: "In the booklet", bullets: [`**${title(q.booklet)}** · page **${q.page}**`, ...meta(q), ...timerLines], target };
    }
    if (kind === "list") {
      return { title: "In the booklet", bullets: [...T.exam.slice(0, 4).map((q) => `**${title(q.booklet)}** · page ${q.page} · ${meta(q).join(" · ")}`),
        `${examMarks(T)} marks in all`, ...timerLines], target };
    }
    if (kind === "section") {
      const s = T.exam;
      return { title: "In the booklet", bullets: [`**${title(s.booklet)}**`, s.topic, `Pages **${s.pageFrom}${s.pageTo && s.pageTo !== s.pageFrom ? `–${s.pageTo}` : ""}**`,
        s.questions && `${s.questions} questions: choose one`, ...timerLines].filter(Boolean), target };
    }
    const w = (T.written || [])[0];
    return { title: "Site question · mark points", sub: w ? `${w.q} (${w.marks} marks)` : null, bullets: w ? w.points : ["No exam question yet"], target };
  }

  function drawNotes() {
    const { context, list } = notesNow();
    el.context.textContent = context;
    notes = list.map((n, i) => ({ ...n, num: i + 1 }));
    el.notes.replaceChildren(...notes.map((n) => {
      n.el = h("article", { class: "pv-note" + (n.dashed ? " dashed" : "") },
        n.badge = h("span", { class: "pv-num", "aria-hidden": "true" }, String(n.num)),
        h("h2", { class: "pv-note-title" }, h("span", { class: "sr-only" }, `${n.num}. `), n.title),
        n.sub && h("div", { class: "pv-note-sub" }, n.sub),
        h("ul", { class: "pv-bullets" }, n.bullets.map((b) => h("li", {}, marked(b)))),
        n.watch && h("div", { class: "pv-watch" }, h("b", {}, "Watch for"), h("span", {}, unmarked(n.watch))));
      return n.el;
    }));
  }

  // Numbered badges on the live copy, each on the right edge of the part its note is about, with
  // an arrow to the note's own numbered badge. Measured from the live copy every time anything
  // changes, and a few times a second while cards open, pictures load or the projector scrolls.
  const SVG = "http://www.w3.org/2000/svg";
  const svg = (tag, attrs) => {
    const e = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  };
  function drawArrows() {
    const box = el.main.getBoundingClientRect();
    el.arrows.setAttribute("viewBox", `0 0 ${box.width} ${box.height}`);
    el.arrows.setAttribute("width", box.width);
    el.arrows.setAttribute("height", box.height);
    const head = svg("marker", { id: "pv-head", viewBox: "0 0 10 10", refX: "9", refY: "5", markerWidth: "7", markerHeight: "7", orient: "auto-start-reverse" });
    head.append(svg("path", { d: "M0 0L10 5L0 10z", fill: "#10212B" }));
    const defs = svg("defs", {});
    defs.append(head);
    const kids = [defs];
    let doc = null;
    try { doc = el.frame.contentDocument; } catch { doc = null; }
    const fr = el.screen.getBoundingClientRect();
    const k = local.k || 1;
    const placed = [];
    for (const n of notes) {
      const target = doc && n.target(doc);
      if (!target || !target.getClientRects().length || !doc.querySelector(".stage")) continue;
      const r = target.getBoundingClientRect();
      // The part in presenter coordinates, cut to what shows in the live copy.
      const x1 = fr.left + r.left * k - box.left, x2 = fr.left + r.right * k - box.left;
      const top = fr.top - box.top, bottom = fr.bottom - box.top;
      const y1 = clamp(fr.top + r.top * k - box.top, top, bottom), y2 = clamp(fr.top + r.bottom * k - box.top, top, bottom);
      const right = fr.right - box.left;
      // A part scrolled out of the live copy gets its badge on that edge (outlined, not filled).
      const rawTop = fr.top + r.top * k - box.top, rawBottom = fr.top + r.bottom * k - box.top;
      const off = rawTop >= bottom - 4 ? "below" : rawBottom <= top + 4 ? "above" : "";
      const clash = (x, y) => placed.some((p) => Math.abs(p.y - y) < 30 && Math.abs(p.x - x) < 30);
      let bx = clamp(x2, fr.left - box.left + 14, right - 14);
      let by = clamp((y1 + y2) / 2, top + 14, bottom - 14);
      if (off) {
        bx = right - 14;
        by = off === "below" ? bottom - 14 : top + 14;
        for (let g = 0; g < 20 && clash(bx, by); g++) bx -= 32;
      } else if (clash(bx, by)) {
        // Keep badges 30px apart: move down, and when the bottom edge is reached, up instead.
        let down = by, up = by;
        for (let g = 0; g < 40; g++) {
          down = Math.min(bottom - 14, down + 6);
          if (!clash(bx, down)) { by = down; break; }
          up = Math.max(top + 14, up - 6);
          if (!clash(bx, up)) { by = up; break; }
        }
      }
      placed.push({ x: bx, y: by });
      if (y2 - y1 > 2) {
        kids.push(svg("rect", { x: Math.max(fr.left - box.left, x1) + 1, y: y1 + 1, width: Math.max(4, Math.min(right, x2) - Math.max(fr.left - box.left, x1) - 2),
          height: Math.max(4, y2 - y1 - 2), rx: 6, class: "pv-part" }));
      }
      const nb = n.badge.getBoundingClientRect();
      const nx = nb.left - box.left, ny = nb.top + nb.height / 2 - box.top;
      const mid = (bx + nx) / 2;
      kids.push(svg("path", { d: `M${bx + 13} ${by} C${mid} ${by} ${mid} ${ny} ${nx - 2} ${ny}`, class: "pv-arrow", "marker-end": "url(#pv-head)" }));
      const g = svg("g", { class: "pv-badge" + (off ? " pv-off" : "") });
      g.append(svg("circle", { cx: bx, cy: by, r: 13 }));
      const t = svg("text", { x: bx, y: by + 5, "text-anchor": "middle" });
      t.textContent = String(n.num);
      g.append(t);
      kids.push(g);
    }
    el.arrows.replaceChildren(...kids);
  }
  el.frame.addEventListener("load", () => {
    try { el.frame.contentWindow.addEventListener("dtr-applied", () => requestAnimationFrame(drawArrows)); } catch { /* not reachable */ }
  });
  el.notes.addEventListener("scroll", () => requestAnimationFrame(drawArrows), { passive: true });
  const timers = [setInterval(tick, 1000), setInterval(drawArrows, 250)];

  /* ----- the projector window ----- */

  const pupilUrl = () => `topic.html?id=${encodeURIComponent(T.id)}${api.year ? `&y=${api.year}` : ""}&present=pupil`;
  const winName = `dtr-projector-${T.id}`;

  function dialog(title, lines, buttons) {
    el.dialog.replaceChildren(h("div", { class: "pv-dialog", role: "dialog", "aria-modal": "true", "aria-labelledby": "pv-dialog-title" },
      h("h2", { id: "pv-dialog-title" }, title),
      lines.length > 0 && h("ul", {}, lines.map((l) => h("li", {}, l))),
      h("div", { class: "pv-dialog-btns" }, buttons.map(([label, fn, main]) =>
        h("button", { type: "button", class: main ? "pv-btn pv-main-btn" : "pv-btn", onclick: () => { closeDialog(); fn(); } }, label)))));
    el.dialog.hidden = false;
    el.dialog.querySelector("button")?.focus();
  }
  const closeDialog = () => { el.dialog.hidden = true; el.dialog.replaceChildren(); };

  function openWindow(features) {
    const w = window.open(pupilUrl(), winName, features);
    if (!w) {
      dialog("The browser stopped the projector window", ["Allow pop-ups for this site, or press Open projector window."],
        [["Open projector window", () => openWindow(features), true], ["Cancel", () => {}]]);
      return;
    }
    local.win = w;
  }

  // Two or more screens: on the one that isn't the laptop's, full screen. One screen: a warning.
  async function openProjector() {
    if (window.screen.isExtended === false) return oneScreen();
    if ("getScreenDetails" in window) {
      try {
        const details = await window.getScreenDetails();
        if (details.screens.length < 2) return oneScreen();
        const here = details.currentScreen;
        const s = details.screens.find((x) => x !== here && x.isPrimary === false && here.isPrimary)
          || details.screens.find((x) => x !== here) || details.screens[1];
        local.target = { w: s.width, h: s.height };
        layout();
        return openWindow(`popup,fullscreen,left=${s.availLeft},top=${s.availTop},width=${s.availWidth},height=${s.availHeight}`);
      } catch { /* permission refused: open it anyway, below */ }
    }
    openWindow("popup,width=1280,height=720");
  }
  function oneScreen() {
    dialog("Only one screen found – switch to Extend (Windows + P)",
      ["Press Windows + P on the laptop and choose Extend.", "Then press Try again."],
      [["Try again", () => openProjector(), true], ["Present anyway", () => { local.target = { w: 1280, h: 720 }; layout(); openWindow("popup,width=1280,height=720"); }]]);
  }

  function end() {
    ch.postMessage({ t: "end" });
    try { local.win?.close(); } catch { /* already closed */ }
    timers.forEach(clearInterval);
    ro.disconnect();
    document.removeEventListener("keydown", onKey, true);
    ch.close();
    el.root.remove();
    document.documentElement.classList.remove("presenting");
    running = null;
    api.end(st);
  }

  // A projector window may still be open from before (this window was reloaded): it answers the
  // probe with its last state, and this view picks up from there. Otherwise open one.
  status();
  draw();
  layout();
  ch.postMessage({ t: "probe" });
  setTimeout(() => {
    const found = Date.now() - local.seen < 1500;
    adopting = false;
    if (!found) openProjector();
    else changed();
  }, 400);

  running = { end };
  return running;
}
