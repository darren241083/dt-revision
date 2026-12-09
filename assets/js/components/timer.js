// Countdown timer: ring, 1 / 3 / 5 min presets, minus / plus one minute (from 1 minute up),
// start/pause, reset. Teaching mode shows it on Do now; the v2 Exam question stage always shows it.
// One timer per page visit, so it keeps running when you move between stages.
// timer({ minutes }) starts on that length (rounded up), unless the timer is running or paused
// part-way. timer({ extra: true }) (the exam question) adds the extra-time clock: an on/off switch
// and a percentage (default 25%, steps of 5). Its time is always the standard time plus that
// percentage; one Start runs both, and when the standard clock reaches zero it shows time is up
// while the extra-time clock carries on. The switch and percentage are remembered on this device.
// Present mode: in the projector window every button goes to the presenter (remote.send), and the
// clocks show the presenter's timer (setTimerState), so the projector and its live copy agree.

import { h } from "../dom.js";
import * as store from "../store.js";
import { remote } from "../remote.js";

const PRESETS = [1, 3, 5];
const T = { total: 180, elapsed: 0, running: false, tick: null, views: new Set() };
const saved = store.get("extraTime", {}) || {};
const X = {
  on: saved.on === true,
  pct: Number.isInteger(saved.pct) && saved.pct >= 5 && saved.pct <= 100 && saved.pct % 5 === 0 ? saved.pct : 25
};

const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const extraTotal = () => Math.round(T.total * (100 + X.pct) / 100);
// The extra-time clock only counts while a timer that shows it is on the page.
const extraLive = () => X.on && [...T.views].some((v) => v.extra && v.root.isConnected);
const end = () => (extraLive() ? extraTotal() : T.total);
const finished = () => T.elapsed >= end();

function drawClock(c, total) {
  const left = Math.max(0, total - T.elapsed);
  const used = total ? Math.min(1, T.elapsed / total) : 0;
  c.ring.style.setProperty("--used", `${Math.round(used * 1000) / 10}%`);
  c.time.textContent = left ? fmt(left) : "Time!";
  c.root.classList.toggle("done", left === 0);
}

function update() {
  for (const v of T.views) {
    // Drop views that were on the page and have since been removed (stage changed).
    if (v.root.isConnected) v.mounted = true;
    else if (v.mounted) { T.views.delete(v); continue; }
    drawClock(v.std, T.total);
    v.root.classList.toggle("with-extra", !!v.extra && X.on);
    v.go.textContent = T.running ? "Pause" : T.elapsed === 0 || finished() ? "Start" : "Resume";
    v.presets.forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.min * 60 === T.total)));
    v.less.disabled = T.total <= 60;
    if (!v.extra) continue;
    v.xclock.root.hidden = !X.on;
    v.xclock.label.textContent = `Extra time +${X.pct}%`;
    if (X.on) drawClock(v.xclock, extraTotal());
    v.xswitch.setAttribute("aria-checked", String(X.on));
    v.xstate.textContent = X.on ? "On" : "Off";
    v.xpct.textContent = `${X.pct}%`;
    v.xless.disabled = X.pct <= 5;
    v.xmore.disabled = X.pct >= 100;
  }
}

const say = (text) => { for (const v of T.views) v.live.textContent = text; };

function stop() {
  clearInterval(T.tick);
  T.tick = null;
  T.running = false;
}

function start() {
  if (finished()) T.elapsed = 0;
  T.running = true;
  T.tick = setInterval(() => {
    T.elapsed += 1;
    const extra = extraLive();
    if (T.elapsed === T.total && extra && T.elapsed < end()) say("Standard time is up. Extra time carries on.");
    if (finished()) {
      stop();
      say(extra ? "Extra time is up." : "Time is up.");
    }
    update();
  }, 1000);
  update();
}

function setLength(seconds) {
  stop();
  T.total = seconds;
  T.elapsed = 0;
  update();
}

// One minute less or more. A fresh or finished timer starts again on the new time; a running or
// paused one keeps the time it has used, so what is left changes by a minute.
function stepMinute(d) {
  const total = Math.max(60, T.total + d * 60);
  if (total === T.total) return;
  if (!T.running && (T.elapsed === 0 || finished())) T.elapsed = 0;
  T.total = total;
  update();
}

function setExtra(change) {
  Object.assign(X, change);
  X.pct = Math.min(100, Math.max(5, X.pct));
  store.set("extraTime", { on: X.on, pct: X.pct });
  update();
}

// A button press: in present mode it goes to the presenter; otherwise it acts here.
const act = (op, v, here) => (remote.send ? remote.send({ a: "timer", op, v }) : here());

// Present mode: the timer as it is now, for the presenter to start from.
export function timerState() {
  return { total: T.total, elapsedMs: T.elapsed * 1000, running: false, since: 0, xon: X.on, xpct: X.pct };
}
// Present mode: show the presenter's timer ({ total, elapsedMs, running, since, xon, xpct };
// while running, the time used is elapsedMs plus the time since `since`).
let follow = null;
export function setTimerState(s) {
  clearInterval(T.tick);
  T.tick = null;
  clearInterval(follow);
  T.total = s.total;
  X.on = !!s.xon;
  X.pct = s.xpct || 25;
  const used = () => Math.floor((s.elapsedMs + (s.running ? Date.now() - s.since : 0)) / 1000);
  const draw = () => {
    T.elapsed = Math.min(used(), end());
    T.running = s.running && !finished();
    update();
  };
  draw();
  if (s.running) follow = setInterval(draw, 250);
}

function clock(label) {
  const c = {};
  c.time = h("span", { class: "timer-time" });
  c.ring = h("span", { class: "timer-ring", "aria-hidden": "true" }, c.time);
  c.label = h("span", { class: "timer-label" }, label);
  c.root = h("div", { class: "timer-clock" }, c.label, c.ring);
  return c;
}

export function timer({ minutes, extra = false } = {}) {
  const v = { extra };
  const mins = minutes > 0 ? Math.ceil(minutes) : null;
  if (mins && !remote.send && !T.running && (T.elapsed === 0 || finished())) { T.total = mins * 60; T.elapsed = 0; }
  v.std = clock("Standard");
  v.presets = PRESETS.map((m) => h("button", { type: "button", "data-min": m, onclick: () => act("preset", m, () => setLength(m * 60)) }, `${m} min`));
  v.less = h("button", { type: "button", class: "timer-step", "aria-label": "One minute less", onclick: () => act("step", -1, () => stepMinute(-1)) }, "−");
  v.more = h("button", { type: "button", class: "timer-step", "aria-label": "One minute more", onclick: () => act("step", 1, () => stepMinute(1)) }, "+");
  v.go = h("button", { type: "button", class: "timer-go", onclick: () => act("go", null, () => { T.running ? stop() : start(); update(); }) });
  v.live = h("span", { class: "sr-only", "aria-live": "assertive" });
  let extraRow = null;
  if (extra) {
    v.xclock = clock("");
    v.xclock.root.classList.add("timer-clock-extra");
    v.xswitch = h("button", { type: "button", role: "switch", class: "timer-switch", onclick: () => act("xon", !X.on, () => setExtra({ on: !X.on })) },
      h("span", { class: "timer-switch-track", "aria-hidden": "true" }), "Extra time",
      v.xstate = h("span", { class: "timer-switch-state", "aria-hidden": "true" }));
    v.xless = h("button", { type: "button", class: "timer-step", "aria-label": "5% less extra time", onclick: () => act("xpct", -5, () => setExtra({ pct: X.pct - 5 })) }, "−");
    v.xpct = h("span", { class: "timer-pct" });
    v.xmore = h("button", { type: "button", class: "timer-step", "aria-label": "5% more extra time", onclick: () => act("xpct", 5, () => setExtra({ pct: X.pct + 5 })) }, "+");
    extraRow = h("div", { class: "timer-extra" }, v.xswitch,
      h("div", { class: "timer-steps", role: "group", "aria-label": "Extra time percentage" }, v.xless, v.xpct, v.xmore));
  }
  v.root = h("div", { class: "timer card" + (extra ? " has-extra" : ""), role: "group", "aria-label": "Countdown timer" },
    h("div", { class: "timer-clocks" }, v.std.root, v.xclock?.root),
    h("div", { class: "timer-controls" },
      h("div", { class: "timer-length" },
        h("div", { class: "seg", role: "group", "aria-label": "Length" }, v.presets),
        h("div", { class: "timer-steps", role: "group", "aria-label": "Change by a minute" }, v.less, v.more)),
      h("div", { class: "timer-btns" },
        v.go,
        h("button", { type: "button", class: "btn-line", onclick: () => act("reset", null, () => setLength(T.total)) }, "Reset")),
      extraRow),
    v.live);
  T.views.add(v);
  update();
  return v.root;
}
