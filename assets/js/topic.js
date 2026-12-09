// Topic page engine (topic.html?id=<topic-id>). Renders any topic from its JSON file.
//
// Views, kept in the URL hash so Back works and a stage can be linked to:
//   (no hash)               topic overview
//   #lesson/<stage>         a Lesson-mode stage
//   #lesson/learn/<chunk>   one Learn chunk (v2: its Questions step)
//   #lesson/learn/<chunk>/apply   v2 only: the chunk's Apply step
//   #revise/<stage>         a Revise-mode stage
//   #print, #print/filled   topic overview, Before the lesson card in view, that sheet ready to
//                           print (Ctrl+P prints it): the question sheet on v2 pages, else the
//                           Lesson notes sheet
// Open / lock (v2 decision, courses.json years.*.locked): a page Locked for the pupil's year
// shows only the breadcrumb, tags, title, the Before the lesson card as three steps and a
// padlock notice; stage addresses fall back to it and the filled-in sheet is not offered. With
// no year known and the page locked for some year of its level, the pupil picks a year first.
// Edit mode always sees the full page. A soft lock: the content files are not hidden.
//   #listen                 topic overview with the Listen tab open
//   #print/teacher          v2 pages in edit mode: the printable teacher notes ready to print
// Present mode (v2 pages, teaching mode with edit mode on): the Present button turns this window
// into the presenter view and opens the lesson on the projector (present.js). ?present=pupil
// (the projector) and ?present=mirror (the presenter's live copy) show the Lesson stage view only,
// drawn from what the presenter window sends; they work only in a browser that is in edit mode
// or holds the edit token, so pupils never get them.
// ?y=y11 is the year group the pupil came from (breadcrumb); default is the remembered year.
// Which stages have been visited lives in memory only and clears when the page is left.

import { h, icon, hint, shuffle, seedRandom } from "./dom.js";
import * as store from "./store.js";
import { findTopic, forYear, isPageNumbers, isV2, pageRef, loadBooklets, loadCourses, loadTopic, loadTopics, lockFor, setCourses, topicHref, YEAR_IDS, yearShort } from "./data.js";
import { doNowTopUp } from "./questions.js";
import { timer, timerState } from "./components/timer.js";
import { revealGroup } from "./components/reveal.js";
import { whatAmI } from "./components/whatami.js";
import { mindMap } from "./components/mindmap.js";
import { learnChunk, learnStep, quickCheck } from "./components/learn.js";
import { questionCards, questionsStep, questionStates, setQuestionStates } from "./components/sheetq.js";
import { useItStep } from "./components/useit.js";
import { examStage } from "./components/examcard.js";
import { whichTool, oddOneOut } from "./components/apply.js";
import { matchPairs, putInOrder } from "./components/recall.js";
import { quiz, fixList, fixRows } from "./components/quiz.js";
import { lessonPair, revisePair } from "./components/written.js";
import { audioPlayer } from "./components/audio.js";
import { organiser } from "./components/organiser.js";
import { printSheet, fitSheet, fitFilled, SHEETS } from "./components/printsheet.js";
import { questionSheet, fitQuestionSheet, fitQuestionFilled, QSHEETS } from "./components/qsheet.js";
import { teacherNotes, fitTeacherNotes } from "./components/tnotes.js";
import { editState } from "./editslot.js";
import { editEntry } from "./editentry.js";

const MATERIAL = { timber: "Timber", polymer: "Polymer" };

const RECALL = {
  id: "recall", label: "Recall", title: "From memory",
  hints: [["brain", "Books closed"]], tip: "Books closed. Pairs fill the map from memory, then check."
};
const TEST = {
  id: "test", label: "Test", sub: "Quiz and exam questions", title: "Prove it",
  tip: "Sure, Unsure or Guess shows who is guessing."
};

const MODES = {
  lesson: {
    label: "Lesson",
    stages: [
      { id: "do-now", label: "Do now", sub: "Starter", title: "Do now",
        hints: [["tap", "Tap a card to reveal"]], tip: "Answers on whiteboards first. Reveal one card at a time." },
      { id: "big-picture", label: "Big picture", sub: "Topic map",
        title: "The whole topic",
        tip: "Read the big question. Ask what pupils already know about each lens." },
      { id: "learn", label: "Learn", sub: (t) => `${t.chunks.length} short chunks`,
        tip: "Ask the question, take ideas, then reveal. Next reveals the next item." },
      { id: "apply", label: "Apply", sub: "Which tool, and why?", title: "Which tool, and why?",
        tip: "Pupils say the reason aloud before you show the answer." },
      { ...RECALL, sub: "From memory" },
      TEST
    ]
  },
  revise: {
    label: "Revise",
    stages: [
      { ...RECALL, sub: "Map and key words" },
      TEST,
      { id: "fix", label: "Fix", sub: "Re-read only what you missed", title: "Fix these first",
        hints: [["book", "Re-read, then retest"]], tip: "Re-teach the chunk most pupils missed." },
      { id: "whole", label: "Whole topic", sub: "Cover and test", title: "Everything on one page",
        hints: [["eye", "Cover, then check"]], tip: "Cover the answers and cold-call." }
    ]
  }
};

// Lesson format v2 (docs: lesson format v2): three Lesson stages. Learn has two steps per chunk,
// Questions then Apply (Apply only when the chunk has useIt). Revise mode is the same for both.
const LESSON_V2 = [
  { id: "do-now", label: "Do now", sub: "Earlier topics", title: "Do now",
    hints: [["tap", "Tap a card to reveal"]], tip: "Answers on whiteboards. Walk the room and scan the question sheets meanwhile." },
  { id: "learn", label: "Learn", sub: (t) => `${t.chunks.length} chunks`,
    tip: "Reveal the answer, ask the follow-up, then show the detail. Pupils correct their sheets as you go." },
  { id: "exam", label: "Exam question", sub: "From the booklet", title: "Exam question",
    tip: "Cover, answer, slide, improve, compare." }
];
const hasApply = (c) => !!(c && c.useIt && c.useIt.type);

// Results from this visit only (quiz progress and answers). Never saved.
const session = { quiz: null, written: null, organiser: null, doNow: null };

const S = {
  topic: null, level: null, course: null, entry: null, section: null, year: null,
  courses: null, // courses.json (the year groups' locked lists)
  lock: "open", // "open", "locked" or "ask" (no year known): see lockState()
  booklets: null, // content/booklets.json (v2 exam card titles and links)
  v2: false, // lesson format v2 (every chunk has sheet questions); see data.js isV2
  view: "overview",
  mode: store.get("mode", "revise") === "lesson" ? "lesson" : "revise",
  stage: 0,
  chunk: 0,
  part: "q", // v2 Learn step: "q" (Questions) or "apply"
  visited: { lesson: new Set(), revise: new Set() }
};

const topbarEl = document.getElementById("topbar");
const app = document.getElementById("app");
const val = (v) => (typeof v === "function" ? v(S.topic) : v);
const isLearn = (mode, stage) => MODES[mode].stages[stage].id === "learn";

/* ---------- Present mode role ---------- */

// "pupil" (the projector window) or "mirror" (the presenter's live copy), else null. Only in a
// browser that is in edit mode in this tab or holds the edit token.
const FOLLOW = (() => {
  const r = new URLSearchParams(location.search).get("present");
  if (r !== "pupil" && r !== "mirror") return null;
  let on = false;
  try { on = sessionStorage.getItem("dtr.editOn") === "1"; } catch { /* not available */ }
  return on || store.get("editToken", "") ? r : null;
})();
const presenting = () => document.documentElement.classList.contains("presenting");

/* ---------- Teaching mode ---------- */

// The projector and its live copy are always in teaching mode (not remembered).
let teach = FOLLOW ? true : !!store.get("teach", false);
function applyTeach() {
  document.documentElement.classList.toggle("teach", teach);
}
function toggleTeach() {
  teach = !teach;
  store.set("teach", teach);
  applyTeach();
  topbar();
}
applyTeach();

/* ---------- Routing ---------- */

function hashFor(mode, stage, chunk = 0, part = "q") {
  const st = MODES[mode].stages[stage];
  if (st.id !== "learn") return `#${mode}/${st.id}`;
  const apply = S.v2 && mode === "lesson" && part === "apply" && hasApply(S.topic.chunks[chunk]);
  return `#${mode}/learn/${S.topic.chunks[chunk].id}` + (apply ? "/apply" : "");
}

function parseHash() {
  const [mode, stageId, chunkId, partId] = decodeURIComponent(location.hash.slice(1)).split("/");
  if (!MODES[mode]) return { view: "overview" };
  const stages = MODES[mode].stages;
  const stage = Math.max(0, stages.findIndex((s) => s.id === stageId));
  const chunk = stages[stage].id === "learn" ? Math.max(0, S.topic.chunks.findIndex((c) => c.id === chunkId)) : 0;
  const part = S.v2 && mode === "lesson" && stages[stage].id === "learn" && partId === "apply" && hasApply(S.topic.chunks[chunk]) ? "apply" : "q";
  return { view: "stage", mode, stage, chunk, part };
}

// Every place Back/Next can land in a mode, in order. Learn is one place per chunk; in v2 Lesson
// mode, two per chunk (Questions, then Apply when the chunk has one).
function sequence(mode) {
  const v2 = S.v2 && mode === "lesson";
  return MODES[mode].stages.flatMap((st, stage) =>
    st.id !== "learn" ? [{ stage, chunk: 0, part: "q" }]
      : S.topic.chunks.flatMap((c, chunk) => v2 && hasApply(c)
        ? [{ stage, chunk, part: "q" }, { stage, chunk, part: "apply" }]
        : [{ stage, chunk, part: "q" }]));
}
function neighbours() {
  const seq = sequence(S.mode);
  const i = seq.findIndex((p) => p.stage === S.stage && p.chunk === S.chunk && p.part === S.part);
  return { prev: seq[i - 1] || null, next: seq[i + 1] || null };
}
const placeLabel = (p) => !isLearn(S.mode, p.stage) ? MODES[S.mode].stages[p.stage].label
  : p.part === "apply" ? "Apply" : S.topic.chunks[p.chunk].label;
const placeHash = (p) => hashFor(S.mode, p.stage, p.chunk, p.part);
const go = (p) => { location.hash = p ? placeHash(p) : ""; };

function switchMode(mode) {
  if (S.view === "stage" && mode === S.mode) return;
  // Keep the same stage when the other mode has it (Recall, Test).
  const same = S.view === "stage" ? MODES[mode].stages.findIndex((s) => s.id === MODES[S.mode].stages[S.stage].id) : -1;
  location.hash = hashFor(mode, Math.max(0, same));
}

/* ---------- Visited (memory only) ---------- */

const visitKey = (mode, stage, chunk, part) => !isLearn(mode, stage) ? MODES[mode].stages[stage].id
  : `learn:${S.topic.chunks[chunk].id}` + (part === "apply" ? "/apply" : "");
function isDone(stage) {
  const v = S.visited[S.mode];
  if (isLearn(S.mode, stage)) return S.topic.chunks.every((c) => v.has(`learn:${c.id}`));
  return v.has(MODES[S.mode].stages[stage].id);
}

/* ---------- Top bar ---------- */

function topbar() {
  const kids = [h("a", { class: "brand", href: "index.html" }, "D&T Revision")];
  if (S.topic) {
    const current = S.view === "stage"
      ? h("a", { href: "#", title: "Topic overview" }, S.topic.title)
      : h("span", { "aria-current": "page" }, S.topic.title);
    kids.push(
      h("nav", { class: "crumbs", "aria-label": "Breadcrumb" },
        h("ol", {},
          h("li", {}, h("a", { href: "index.html" }, "Home")),
          h("li", {}, S.year ? h("a", { href: `year.html?y=${S.year}` }, yearShort(S.year)) : S.course.short),
          S.section && h("li", { class: "crumb-section" }, S.section.name),
          h("li", { class: "crumb-topic" }, current))),
      S.lock === "open" && [
        h("div", { class: "modes", role: "group", "aria-label": "Mode" },
          Object.entries(MODES).map(([m, def]) =>
            h("button", { type: "button", "aria-pressed": String(S.mode === m), onclick: () => switchMode(m) }, def.label))),
        h("button", { type: "button", class: "teach-btn", "aria-pressed": String(teach), onclick: toggleTeach },
          icon("board"), h("span", { class: "teach-label" }, teach ? "Teaching mode on" : "Teaching mode")),
        // Present: teaching mode, edit mode on, a v2 topic. Pupils never see it.
        teach && editState.on && S.v2 && !FOLLOW && h("button", { type: "button", class: "teach-btn present-btn", onclick: startPresent },
          icon("play"), h("span", { class: "teach-label" }, "Present"))],
      edit.button());
  }
  topbarEl.replaceChildren(h("div", { class: "topbar-in" }, kids));
}

/* ---------- Overview ---------- */

const tags = (T) => h("div", { class: "tags" },
  h("span", { class: `tag ${S.level}` }, S.course.short),
  h("span", { class: "tag" }, `${S.course.board} ${S.course.spec}`),
  h("span", { class: "tag" }, T.spec.join(" · ")),
  T.materials.map((m) => h("span", { class: `tag ${m}` }, MATERIAL[m])));

function overview() {
  const T = S.topic;
  return h("main", { id: "main", class: "overview" },
    h("section", { class: "ov-main" },
      tags(T),
      h("h1", { id: "page-title", tabindex: "-1" }, T.title),
      h("div", { class: "card needs" },
        h("h2", { class: "label" }, "What you need to know"),
        h("ul", {}, T.needs.map((n) => h("li", {}, n)))),
      h("div", { class: "starts" },
        h("a", { class: "start lesson", href: hashFor("lesson", 0) },
          h("span", { class: "start-title" }, "Start the lesson →"),
          h("span", { class: "start-sub" }, S.v2 ? "Do now, learn, exam question" : "Do now, big picture, learn, apply, recall, test")),
        h("a", { class: "start revise", href: hashFor("revise", 0) },
          h("span", { class: "start-title" }, "Revise →"),
          h("span", { class: "start-sub" }, "Recall, test, fix, whole topic")))),
    preRead());
}

// Locked for this year group: title, the Before the lesson card as three steps, and the notice.
function lockedView() {
  const T = S.topic;
  return h("main", { id: "main", class: "overview locked" },
    h("section", { class: "ov-main" },
      tags(T),
      h("h1", { id: "page-title", tabindex: "-1" }, T.title),
      h("section", { class: "card lock-card", role: "note" },
        h("span", { class: "lock-icon", "aria-hidden": "true" }, icon("lock")),
        h("p", {}, "The lesson opens after it has been taught"))),
    preRead(true));
}

// No year known, and the page is locked for some year group of its level: pick a year first.
function chooserView() {
  const years = YEAR_IDS.filter((y) => S.courses.years[y].level === S.level);
  return h("main", { id: "main", class: "message" },
    h("h1", { id: "page-title", tabindex: "-1" }, "Pick your year"),
    h("p", {}, S.topic.title),
    h("div", { class: "btn-row" }, years.map((y) =>
      h("a", { class: "btn-line", href: topicHref(S.entry.id, y, location.hash) }, S.courses.years[y].name))));
}

const questionCount = (T) => T.chunks.reduce((n, c) => n + (c.questions?.length || 0), 0);

// locked: the card as three steps (1 Read or Listen, 2 Answer the questions + Print, 3 Bring your
// sheet) and no filled-in sheet. Otherwise as before: Read / Listen, and the Print row.
function preRead(locked = false) {
  const T = S.topic;
  // A page that isn't one set of book pages (a whole-course revision page) lists each chunk's
  // course topics instead.
  const numbered = isPageNumbers(T.book.pages);
  const read = () => numbered
    ? h("div", { class: "book" }, icon("book"),
      h("span", {}, h("b", {}, `Book ${pageRef(T.book.pages)}`), h("span", {}, T.book.title)))
    : h("div", { class: "book book-topics" }, icon("book"),
      h("span", {}, h("b", {}, T.book.pages), h("span", {}, "Revise these course topics first:"),
        h("ul", { class: "book-topic-list" }, T.chunks.map((c) =>
          h("li", {}, h("b", {}, c.label), ` · ${c.pages}`)))));
  const wrap = (...kids) => h("section", { class: "preread" + (locked ? " preread-steps" : ""), id: "preread", "aria-labelledby": "preread-title" }, ...kids);
  const steps = (choice) => h("ol", { class: "pr-steps" },
    h("li", {}, h("span", { class: "pr-n", "aria-hidden": "true" }, "1"),
      h("div", { class: "pr-step" }, h("h3", {}, !numbered ? (T.audio ? "Revise the course topics or listen" : "Revise the course topics")
        : T.audio ? "Read the book pages or listen" : "Read the book pages"), choice)),
    h("li", {}, h("span", { class: "pr-n", "aria-hidden": "true" }, "2"),
      h("div", { class: "pr-step" },
        h("h3", {}, S.v2 ? "Answer the questions" : "Print the lesson notes sheet"),
        h("p", { class: "pr-meta" }, S.v2 && `${questionCount(T)} questions · `, h("span", { class: "pr-sides", "aria-live": "polite" }, "A4")),
        h("button", { type: "button", class: "btn-dark pr-printq", onclick: () => printNow(false) }, icon("print"),
          S.v2 ? "Print question sheet" : "Print lesson notes sheet"))),
    h("li", {}, h("span", { class: "pr-n", "aria-hidden": "true" }, "3"),
      h("div", { class: "pr-step" }, h("h3", {}, "Bring your sheet to the lesson"))));

  // No audio: just the book, no tabs.
  if (!T.audio) {
    return wrap(
      h("div", { class: "preread-head" }, h("h2", { id: "preread-title" }, "Before the lesson")),
      locked ? steps(read()) : [read(), printRow()]);
  }

  // The player is made once, so switching tabs doesn't stop the audio.
  const listen = audioPlayer(T.audio, T.title);
  const tabs = [
    { id: "read", label: "Read", panel: read },
    { id: "listen", label: "Listen", panel: () => listen }
  ];
  let current = location.hash === "#listen" ? "listen" : "read";
  const panel = h("div", { class: "tabpanel", role: "tabpanel", id: "pre-panel", tabindex: "0" });
  const tablist = h("div", { class: "tabs", role: "tablist", "aria-label": "Before the lesson" });
  function show(id, focus) {
    current = id;
    tablist.querySelectorAll("[role=tab]").forEach((b) => {
      const on = b.dataset.tab === id;
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on ? 0 : -1;
      if (on && focus) b.focus();
    });
    panel.setAttribute("aria-labelledby", `tab-${id}`);
    panel.replaceChildren(tabs.find((t) => t.id === id).panel());
  }
  tabs.forEach((t) => tablist.append(h("button", {
    type: "button", role: "tab", id: `tab-${t.id}`, "data-tab": t.id, "aria-controls": "pre-panel",
    onclick: () => show(t.id),
    onkeydown: (e) => {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      e.preventDefault();
      show(current === "read" ? "listen" : "read", true);
    }
  }, t.label)));
  show(current);

  if (locked) {
    return wrap(h("div", { class: "preread-head" }, h("h2", { id: "preread-title" }, "Before the lesson")),
      steps(h("div", { class: "pr-choice" }, h("span", { class: "pick" }, "Pick one"), tablist, panel)));
  }
  return wrap(
    h("div", { class: "preread-head" },
      h("h2", { id: "preread-title" }, "Before the lesson"),
      h("span", { class: "pick" }, "Pick one")),
    tablist, panel, printRow());
}

/* ---------- Stage view ---------- */

function stageView() {
  const st = MODES[S.mode].stages[S.stage];
  return h("div", { class: "path-layout" },
    rail(),
    h("main", { id: "main", class: "stage" },
      st.id === "learn" && chunkList("chunk-strip"),
      st.id === "learn" && S.v2 && S.mode === "lesson" && partStrip(),
      stageHead(st),
      stageBody(st),
      stageFoot()));
}

const learnIndex = () => MODES.lesson.stages.findIndex((s) => s.id === "learn");

/* ---------- Lesson notes sheet (topic overview) ---------- */

// #print (or #print/filled) is the overview with the sheet ready: the Before the lesson card in
// view, and Ctrl+P prints the sheet. The year and home Print links come here. On the plain
// overview the sheet is still laid out (off-screen) so the card can show its real side count.
const printArmed = () => /^#print(\/|$)/.test(decodeURIComponent(location.hash));
// The filled-in sheet only when the page is open for this year group (or in edit mode).
const printFilled = () => decodeURIComponent(location.hash) === "#print/filled" && S.lock === "open";
// The teacher notes: v2 pages, edit mode only.
const teacherOK = () => S.v2 && editState.on;
const printTeacher = () => decodeURIComponent(location.hash) === "#print/teacher" && teacherOK();

// The blank sheet sets the layout (notes lines, columns, sides); the filled sheet copies it.
// Only the latest call finishes, so quick re-renders never leave two sheets behind.
let sheetJob = 0;
async function mountSheet(filled) {
  const job = ++sheetJob;
  await document.fonts?.ready;
  if (job !== sheetJob) return null;
  document.querySelectorAll(".print-sheet").forEach((s) => s.remove());
  if (filled === "teacher") return mountTeacherNotes(job);
  // v2 pages: the question sheet; others: the Lesson notes sheet. Same steps for both.
  const [make, fit1, fitF] = S.v2 ? [questionSheet, fitQuestionSheet, fitQuestionFilled] : [printSheet, fitSheet, fitFilled];
  const opts = { doNow: session.doNow || S.topic.doNow, booklets: S.booklets };
  let sheet = make(S.topic, S.course, opts);
  document.body.append(sheet);
  // Laying the sheet out starts its fonts loading; measure only once they are in.
  sheet.classList.add("measure");
  void sheet.offsetHeight;
  await document.fonts?.ready;
  if (job !== sheetJob) { sheet.remove(); return null; }
  const fit = fit1(sheet);
  if (filled) {
    sheet.remove();
    sheet = make(S.topic, S.course, { ...opts, filled: true, plan: fit.plan });
    document.body.append(sheet);
    fitF(sheet);
  }
  sheet.dataset.lines = (fit.lines || []).join(",");
  sheet.dataset.sides = fit.sides;
  document.querySelectorAll(".pr-sides").forEach((el) => { el.textContent = `A4 · ${fit.sides} sides`; });
  return sheet;
}
// The teacher notes, laid out in A4 pages (a question never splits across two).
async function mountTeacherNotes(job) {
  const sheet = teacherNotes(S.topic, S.course, { entry: S.entry, doNow: session.doNow || S.topic.doNow, booklets: S.booklets });
  document.body.append(sheet);
  sheet.classList.add("measure");
  void sheet.offsetHeight;
  await document.fonts?.ready;
  if (job !== sheetJob) { sheet.remove(); return null; }
  const fit = fitTeacherNotes(sheet);
  sheet.dataset.sides = fit.sides;
  document.querySelectorAll(".pr-tsides").forEach((el) => { el.textContent = `A4 · ${fit.sides} sides`; });
  return sheet;
}

function unmountSheet() {
  sheetJob++;
  document.querySelectorAll(".print-sheet").forEach((s) => s.remove());
  document.documentElement.classList.remove("has-sheet");
}
async function printNow(filled) {
  filled = filled === "teacher" ? (teacherOK() && "teacher") : filled && S.lock === "open";
  history.replaceState(null, "", filled === "teacher" ? "#print/teacher" : filled ? "#print/filled" : "#print");
  if (!(await mountSheet(filled))) return;
  document.documentElement.classList.add("has-sheet");
  window.print();
}

// The Print row at the foot of the Before the lesson card.
const printRow = () => h("div", { class: "pr-print", role: "group", "aria-labelledby": "pr-print-label" },
  h("span", { class: "pr-label" }, icon("print"),
    h("span", {}, h("b", { id: "pr-print-label" }, "Print"), h("span", { class: "pr-sides", "aria-live": "polite" }, "A4"))),
  h("span", { class: "pr-btns" },
    h("button", { type: "button", class: "btn-line", onclick: () => printNow(false) }, S.v2 ? QSHEETS.blank : SHEETS.blank),
    h("button", { type: "button", class: "btn-line", onclick: () => printNow(true) }, "Filled in"),
    // Edit mode, v2 pages: the teacher notes (the bullets the presenter view shows, on A4).
    teacherOK() && h("button", { type: "button", class: "btn-line pr-teacher", onclick: () => printNow("teacher") },
      icon("print"), "Print teacher notes", h("span", { class: "pr-tsides" }))));

// Where a quiz question's chunk is taught, for "Fix these first".
function chunkLink(chunkId) {
  const T = S.topic;
  const i = T.chunks.findIndex((c) => c.id === chunkId);
  if (i < 0) return { href: "#", label: `Book ${pageRef(T.book.pages)}` };
  return { href: hashFor("lesson", learnIndex(), i), label: `${T.chunks[i].label} ${pageRef(T.chunks[i].pages)}` };
}

function stageBody(st) {
  const T = S.topic;
  switch (st.id) {
    case "apply":
      // The last chunk's quick check opens Apply (each chunk's check opens the chunk after it).
      return [quickCheck(T.chunks[T.chunks.length - 1]),
        T.apply?.length > 0 && whichTool(T.apply), T.oddOne && oddOneOut(T.oddOne)];
    case "recall":
      return [mindMap(T, { recall: true, chunkHref: (c) => hashFor("lesson", learnIndex(), T.chunks.indexOf(c)) }),
        h("div", { class: "recall-pair" }, T.keywords?.length > 1 && matchPairs(T.keywords), T.order && putInOrder(T.order))];
    case "test":
      return [quiz(T, session, { chunkLink }),
        S.mode === "lesson" ? lessonPair(T.written || []) : revisePair(T.written || [], session)];
    case "fix":
      return fixStage();
    case "whole":
      return organiser(T, session);
    case "do-now":
      // v2: earlier-topic questions only (the question sheet is the pre-read check), no starter.
      return [revealGroup(session.doNow || T.doNow), !S.v2 && T.starter && whatAmI(T.starter)];
    case "big-picture":
      return mindMap(T, { overview: true, side: framePanel(T) });
    case "learn":
      if (S.v2 && S.mode === "lesson") return S.part === "apply" ? v2ApplyStep(T.chunks[S.chunk]) : v2QuestionsStep(T, S.chunk);
      return learnChunk(T.chunks[S.chunk], T.chunks[S.chunk - 1]);
    case "exam":
      return v2ExamStage(T);
    default:
      return h("div", { class: "card placeholder" }, "Coming soon");
  }
}

/* ---------- v2 Lesson stages ---------- */

// Sheet questions are numbered across the page: chunk 1 is Q1–Q3, chunk 2 Q4–Q6 …
const firstQ = (T, chunk) => T.chunks.slice(0, chunk).reduce((n, c) => n + (c.questions?.length || 0), 0) + 1;

function v2QuestionsStep(T, chunk) {
  return questionCards(T.chunks[chunk], firstQ(T, chunk));
}
function v2ApplyStep(c) {
  return useItStep(c);
}
function v2ExamStage(T) {
  return examStage(T, S.booklets);
}

// Big picture: "What we'll look at" beside the static map. It frames the lesson (the big question
// and the lenses the Learn items cover) and holds no answers.
function framePanel(T) {
  const bp = T.bigPicture;
  return h("section", { class: "mm-detail mm-frame card", "aria-labelledby": "frame-title" },
    h("h2", { class: "label", id: "frame-title" }, "What we'll look at"),
    bp?.question && h("p", { class: "frame-q" }, bp.question),
    bp?.lenses?.length > 0 && h("ul", { class: "frame-lenses" }, bp.lenses.map((l) =>
      h("li", {}, icon(l.icon || "search"), h("span", {}, l.text)))));
}

function fixStage() {
  const test = hashFor(S.mode, MODES[S.mode].stages.findIndex((s) => s.id === "test"));
  if (!session.quiz?.done) {
    return h("section", { class: "card fix-empty" },
      h("h2", {}, "Do the test first"),
      h("a", { class: "btn-dark", href: test }, "Go to the test →"));
  }
  const fixes = fixList(session.quiz);
  return h("section", { class: "card results" },
    fixes.length
      ? [h("h2", {}, "From your last test"), fixRows(session.quiz, chunkLink)]
      : h("p", { class: "feedback good" }, icon("check"), "Nothing to fix: all right, and no guesses."),
    h("div", { class: "btn-row" }, h("a", { class: "btn-line", href: test }, "Retest →")));
}

function rail() {
  const stages = MODES[S.mode].stages;
  return h("nav", { class: "rail", "aria-label": "Path through this topic" },
    h("span", { class: "rail-label" }, "Your path through this topic"),
    h("ol", { class: "steps" }, stages.map((st, i) => {
      const state = i === S.stage ? "now" : isDone(i) ? "done" : "next";
      return h("li", { class: `step ${state}` },
        h("a", { class: "step-link", href: hashFor(S.mode, i), "aria-current": state === "now" ? "step" : null },
          h("span", { class: "dot", "aria-hidden": "true" }, state === "done" ? icon("check") : String(i + 1)),
          h("span", { class: "step-text" },
            h("span", { class: "step-label" }, st.label, state === "done" && h("span", { class: "sr-only" }, " (done)")),
            h("span", { class: "step-sub" }, val(st.sub)))),
        st.id === "learn" && state === "now" && chunkList("chunks"));
    })),
    S.mode === "lesson" && h("div", { class: "readbox" },
      h("span", { class: "label" }, isPageNumbers(S.topic.book.pages) ? "Read before the lesson" : "Revise before the lesson"),
      h("b", { class: isPageNumbers(S.topic.book.pages) ? null : "words" }, pageRef(S.topic.book.pages)),
      isPageNumbers(S.topic.book.pages) ? h("span", {}, S.topic.book.title) : h("span", {}, "Course topics: see the overview")));
}

function chunkList(cls) {
  const learn = MODES[S.mode].stages.findIndex((s) => s.id === "learn");
  const v2 = S.v2 && S.mode === "lesson";
  return h("ol", { class: cls, "aria-label": "Learn chunks" }, S.topic.chunks.map((c, i) => {
    const now = learn === S.stage && i === S.chunk;
    const done = S.visited[S.mode].has(`learn:${c.id}`);
    return h("li", {}, h("a", { href: hashFor(S.mode, learn, i), class: done && !now ? "done" : null, "aria-current": now && !v2 ? "step" : now ? "true" : null },
      h("span", { class: "cdot", "aria-hidden": "true" }), c.label),
      // v2: the current chunk shows its two steps, Questions · Apply.
      v2 && now && cls === "chunks" && h("p", { class: "chunk-parts" },
        partLink("Questions", hashFor(S.mode, learn, i, "q"), S.part === "q"),
        hasApply(c) && [h("span", { class: "chunk-parts-sep", "aria-hidden": "true" }, " · "),
          partLink("Apply", hashFor(S.mode, learn, i, "apply"), S.part === "apply")]));
  }));
}
// Phones: the rail's chunk list is hidden, so the current chunk's two steps sit under the strip.
function partStrip() {
  const learn = MODES.lesson.stages.findIndex((s) => s.id === "learn");
  const c = S.topic.chunks[S.chunk];
  return h("p", { class: "chunk-parts part-strip" },
    partLink("Questions", hashFor("lesson", learn, S.chunk, "q"), S.part === "q"),
    hasApply(c) && [h("span", { class: "chunk-parts-sep", "aria-hidden": "true" }, " · "),
      partLink("Apply", hashFor("lesson", learn, S.chunk, "apply"), S.part === "apply")]);
}
const partLink = (label, href, now) => h("a", { href, class: now ? "now" : null, "aria-current": now ? "step" : null }, label);

function stageHead(st) {
  const T = S.topic;
  const n = MODES[S.mode].stages.length;
  let kicker = `Stage ${S.stage + 1} of ${n}`, title = st.title, lead = null;
  if (st.id === "learn") {
    const c = T.chunks[S.chunk];
    kicker += ` · Chunk ${S.chunk + 1} of ${T.chunks.length} · ${isPageNumbers(c.pages) ? "Book " : ""}${pageRef(c.pages)}`;
    title = c.label;
    lead = c.summary;
    if (S.v2 && S.mode === "lesson" && S.part === "apply") { title = "Apply"; lead = c.label; }
  }
  return h("header", { class: "stage-head" },
    h("div", { class: "stage-titles" },
      h("span", { class: "eyebrow" }, kicker),
      h("h1", { id: "page-title", tabindex: "-1" }, title),
      lead && h("p", { class: "lead" }, lead)),
    h("div", { class: "stage-aside" },
      st.hints && h("div", { class: "hints" }, st.hints.map(([i, t]) => hint(i, t))),
      st.id === "do-now" && h("div", { class: "teach-only" }, timer())),
    h("p", { class: "teach-tip" }, h("b", {}, "Teaching tip"), st.tip));
}

function stageFoot() {
  const { prev, next } = neighbours();
  return h("nav", { class: "stage-foot", "aria-label": "Back and next" },
    h("a", { class: "back", href: prev ? placeHash(prev) : "#" }, "← ", prev ? placeLabel(prev) : "Topic overview"),
    next
      ? h("a", { class: "next", href: placeHash(next) }, `Next: ${placeLabel(next)} →`)
      : h("a", { class: "next", href: "#" }, "Back to the topic →"));
}

/* ---------- Presenter controls (teaching mode) ---------- */

// In a Learn chunk, Next first reveals the chunk's next hidden item and Back hides the last one
// shown; only then do they move between chunks and stages.
// v2 Lesson mode: in a chunk's Questions step, Next / Back step each card's beats, card by card.
const inLearn = () => S.view === "stage" && isLearn(S.mode, S.stage);
const v2Learn = () => S.v2 && S.mode === "lesson";
const stepIn = (dir, dry) => inLearn() && (v2Learn() ? S.part === "q" && questionsStep(dir, dry) : learnStep(dir, dry));
const presentNext = () => { if (!stepIn(1)) go(neighbours().next); refreshPresent(); };
const presentBack = () => { if (!stepIn(-1)) go(neighbours().prev); refreshPresent(); };
const present = h("div", { class: "present", role: "group", "aria-label": "Presenter controls" },
  h("button", { type: "button", onclick: presentBack }, "‹ Back"),
  h("button", { type: "button", onclick: presentNext }, "Next ›"));

function refreshPresent() {
  const { prev, next } = S.view === "stage" ? neighbours() : {};
  present.children[0].disabled = !prev && !stepIn(-1, true);
  present.children[1].disabled = !next && !stepIn(1, true);
}

// Presentation clickers send Page Up / Page Down.
document.addEventListener("keydown", (e) => {
  if (!teach || FOLLOW || presenting() || S.view !== "stage" || e.altKey || e.ctrlKey || e.metaKey) return;
  const t = e.target;
  if (t.closest && t.closest("input, textarea, select, [contenteditable], [role=tablist]")) return;
  if (e.key === "PageDown") { e.preventDefault(); presentNext(); }
  if (e.key === "PageUp") { e.preventDefault(); presentBack(); }
});

/* ---------- Render ---------- */

// The page's lock for this visit: edit mode always sees the full page.
function lockState() {
  return editState.on || FOLLOW ? "open" : lockFor(S.courses, S.level, S.entry.id, S.year);
}

function render(moved) {
  S.lock = lockState();
  let r = parseHash();
  // Locked (or no year yet): no stage by address, and no filled-in sheet.
  if (S.lock !== "open" && (r.view === "stage" || location.hash === "#print/filled")) {
    history.replaceState(null, "", location.hash === "#print/filled" ? "#print" : location.pathname + location.search);
    r = { view: "overview" };
  }
  S.view = r.view;
  if (r.view === "stage") {
    Object.assign(S, { mode: r.mode, stage: r.stage, chunk: r.chunk, part: r.part });
    store.set("mode", S.mode);
    S.visited[S.mode].add(visitKey(S.mode, S.stage, S.chunk, S.part));
  }
  document.documentElement.classList.toggle("in-stage", S.view === "stage");
  topbar();
  app.replaceChildren(S.lock === "ask" ? chooserView() : S.lock === "locked" ? lockedView()
    : S.view === "overview" ? overview() : stageView());
  if (S.lock === "ask") unmountSheet();
  else if (S.view === "overview") {
    const armed = printArmed();
    document.documentElement.classList.toggle("has-sheet", false);
    mountSheet(armed && (printTeacher() ? "teacher" : printFilled())).then((sheet) => {
      if (sheet && armed && printArmed()) document.documentElement.classList.add("has-sheet");
    });
  } else unmountSheet();

  refreshPresent();

  const st = S.view === "stage" ? MODES[S.mode].stages[S.stage] : null;
  const where = st ? (st.id === "learn" ? S.topic.chunks[S.chunk].label + (S.part === "apply" ? " · Apply" : "") : st.label) + " · " : "";
  document.title = `${where}${S.topic.title} · D&T Revision`;

  // Keep the current step visible in the phone strip.
  app.querySelectorAll(".steps [aria-current=step], .chunk-strip [aria-current]").forEach((el) => {
    const strip = el.closest("ol");
    if (strip.scrollWidth > strip.clientWidth) strip.scrollLeft = el.offsetLeft - (strip.clientWidth - el.offsetWidth) / 2;
  });

  if (S.view === "overview" && (location.hash === "#listen" || printArmed())) {
    app.querySelector(".preread")?.scrollIntoView({ block: "start" });
  } else if (moved) {
    window.scrollTo(0, 0);
    if (!FOLLOW) document.getElementById("page-title")?.focus({ preventScroll: true });
  }
}

function message(title, text, extra) {
  topbar();
  app.replaceChildren(h("main", { id: "main", class: "message" },
    h("h1", { id: "page-title", tabindex: "-1" }, title),
    h("p", {}, text), extra,
    h("p", {}, h("a", { href: "index.html" }, "Go to the home page"))));
  document.title = `${title} · D&T Revision`;
}

// The year from the link if it is for this level, else the remembered year if it is.
// A page for some year groups only (`years`) is always seen as one of them, so its lock holds.
async function yearFor(level, entry) {
  const { years } = await loadCourses();
  const asked = new URLSearchParams(location.search).get("y");
  const ok = (y) => YEAR_IDS.includes(y) && years[y].level === level && forYear(entry, y);
  return [asked, store.get("year")].find(ok) || (Array.isArray(entry?.years) ? entry.years.find(ok) : null) || null;
}

// Do now needs 2 questions from earlier topics. If the topic lists fewer, the rest are drawn
// from the quiz banks of earlier built topics in this level (up to 5 of them are loaded).
// v2 pages show only earlier-topic questions (2–4, any pre-read ones are dropped), and top up from
// the topics that year group has been taught, when the year is known.
async function topUpDoNow() {
  const T = S.topic;
  const earlier = (d) => !/^pre-read/i.test(d.from || "");
  const base = S.v2 ? (T.doNow || []).filter(earlier).slice(0, 4) : (T.doNow || []);
  if (S.v2) session.doNow = base;
  if (base.filter(earlier).length >= 2) return;
  const list = S.course.topics, at = list.indexOf(S.entry);
  let before = list.slice(0, Math.max(0, at)).filter((t) => t.built);
  if (S.v2 && S.year) {
    const taught = (await loadCourses()).years[S.year]?.taught || [];
    const live = before.filter((t) => taught.includes(t.id));
    if (live.length) before = live;
  }
  if (!before.length) return;
  const picked = shuffle(before).slice(0, 5);
  const loaded = await loadTopics(S.level, picked.map((t) => t.id));
  session.doNow = doNowTopUp(base, picked.filter((t) => loaded.has(t.id)).map((entry) => ({ entry, topic: loaded.get(entry.id) })));
}

async function init() {
  topbar();
  const id = new URLSearchParams(location.search).get("id");
  let found;
  try {
    found = await findTopic(id);
    if (!found) return message("Topic not found", "Check the link, or pick a topic from the home page.");
    if (!found.entry.built) {
      return message(found.entry.title, "This page is coming soon.",
        h("p", { class: "book" }, icon("book"), h("span", {}, h("b", {}, `Book ${pageRef(found.entry.pages)}`), h("span", {}, found.course.book))));
    }
    S.topic = await loadTopic(found.level, found.entry.id);
    S.v2 = isV2(S.topic);
    if (S.v2) {
      MODES.lesson.stages = LESSON_V2;
      S.booklets = await loadBooklets();
    }
  } catch {
    return message("This page didn't load", "Check your connection and try again.");
  }
  S.courses = await loadCourses();
  const asked = new URLSearchParams(location.search).get("y");
  if (YEAR_IDS.includes(asked) && !YEAR_IDS.includes(store.get("year"))) store.set("year", asked);
  Object.assign(S, {
    level: found.level, course: found.course, entry: found.entry, year: await yearFor(found.level, found.entry),
    section: found.course.sections.find((s) => s.ref === found.entry.section) || null
  });
  if (FOLLOW) return follow();
  await topUpDoNow();
  document.body.append(present);
  window.addEventListener("hashchange", () => render(true));
  render(false);
  edit.auto();
}

/* ---------- Present mode ---------- */

const v2Place = () => S.view === "stage" && S.mode === "lesson" ? { stage: S.stage, chunk: S.chunk, part: S.part } : { stage: 0, chunk: 0, part: "q" };

// The Present button: this window becomes the presenter view.
async function startPresent() {
  if (!S.v2 || presenting()) return;
  const mod = await import("./present.js");
  mod.startPresenter({
    topic: S.topic, entry: S.entry, level: S.level, year: S.year, booklets: S.booklets,
    stages: LESSON_V2, hasApply, firstQ, place: v2Place(),
    sequence: () => sequence("lesson"),
    questions: questionStates(), doNow: session.doNow || S.topic.doNow, timer: timerState(),
    // End: back to normal teaching mode, at the place the lesson reached, cards as they were.
    end: (st) => {
      setQuestionStates(st.q);
      const hash = hashFor("lesson", st.place.stage, st.place.chunk, st.place.part);
      if (location.hash === hash) render(false); else location.hash = hash;
    }
  });
}

// The projector window and the presenter's live copy: the Lesson stage view only, drawn from what
// the presenter window sends. Activities shuffle the same way in both (a shared seed).
async function follow() {
  if (!S.v2) return message("Present mode", "Present mode is for pages in the new lesson format.");
  Object.assign(S, { mode: "lesson", lock: "open" });
  applyTeach();
  const mod = await import("./present.js");
  mod.startFollower(FOLLOW, {
    topic: S.topic, stages: LESSON_V2,
    waiting: (text) => {
      topbarEl.replaceChildren();
      app.replaceChildren(h("main", { id: "main", class: "message pp-wait" }, text && h("p", {}, text)));
    },
    show: (p, st) => {
      session.doNow = st.doNowList;
      seedRandom(`${st.seed}|${p.stage}/${p.chunk}/${p.part}`);
      history.replaceState(null, "", hashFor("lesson", p.stage, p.chunk, p.part));
      try { render(true); } finally { seedRandom(null); }
    }
  });
}

/* ---------- Teacher edit mode (loaded only when asked for) ---------- */

const edit = editEntry(() => ({
  topic: () => S.topic, level: S.level, rerender: () => render(false),
  savedCourses: (fresh) => { setCourses(fresh); S.courses = fresh; render(false); }
}), () => !!S.topic);

init();
