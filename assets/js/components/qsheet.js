// Question sheet (lesson format v2; replaces the Lesson notes sheet on v2 pages), two versions
// with the same layout:
//   blank   pupils answer the questions at home after reading, and correct them in the lesson
//   filled  answers on the lines, follow-up detail in the boxes, key words in bold (absent
//           pupils, the teacher copy); offered only when the page is open
// Header: title, "Lesson x of y", Name, the book pages to read first, and a one-line key.
// Each chunk: a heading with its book pages, then its questions. Each question runs the full
// width, with a row under it: "My answer" lines on the left (8mm apart; 5 for a find-it question,
// 6 for a think question, the same on every sheet; more only for an unusually long model answer,
// one line per 8 words), and on the right a dashed "Corrections and follow-up" box of the same
// height, about 270px (71mm) wide.
// Then the in-lesson block: Do now (a line each), Apply (2 lines a chunk), and the exam question
// reference (or the site-written question when there is none). No mark box.
// Flow: chunks go onto the sides in order, and a chunk that doesn't fit starts the next side
// whole, unless that would leave the side more than half empty: then it is split between
// questions (never inside one), and goes on under "(continued)". Lines are never cut or stretched
// to fit: a third side is used when needed. Room left on the last side becomes one Notes box. fitQuestionSheet() makes the plan on the blank sheet
// and the filled sheet copies it, so the two match line for line.

import { h, marked, unmarked } from "../dom.js";
import { examRefLines } from "./examcard.js";
import { pageRef } from "../data.js";

const PAGE = 272;  // mm of writing height a side: A4 297 less 12mm margins, 1mm spare
export const QSHEETS = { blank: "Question sheet", filled: "Question sheet · filled in" };

const words = (s) => unmarked(s).split(/\s+/).filter(Boolean).length;
export const minLines = (q) => Math.max(q.think ? 6 : 5, Math.ceil(words(q.a) / 8));
const NOTES_MIN = 24; // mm: the smallest Notes box worth printing (3 lines' worth)
const line = () => h("span", { class: "qs-line" });
const lines = (n) => Array.from({ length: n }, line);
const sentence = (s) => String(s || "").replace(/\.$/, "");

// Questions numbered across the page: chunk 1 is Q1–Q3, chunk 2 Q4–Q6 …
function numbered(T) {
  let n = 0;
  return T.chunks.map((c) => c.questions.map((q) => ({ q, n: ++n })));
}

// opts: { filled, plan, doNow, booklets }. plan: { lines: [per question], sides: [[unit …] …],
// tight }. A unit is { t: "chunk", c, from, to } or { t: "donow" | "apply" | "exam" | "notes" }.
export function questionSheet(T, course, opts = {}) {
  const sheet = h("div", { class: `print-sheet qs-sheet ${opts.filled ? "filled" : "blank"}`, "aria-hidden": "true" });
  sheet._ctx = { T, course, opts, qs: numbered(T) };
  const plan = opts.plan || defaultPlan(T, sheet._ctx.qs);
  build(sheet, plan);
  return sheet;
}

function defaultPlan(T, qs) {
  return {
    lines: qs.flat().map(({ q }) => minLines(q)),
    sides: [[...T.chunks.map((_, c) => ({ t: "chunk", c, from: 0, to: qs[c].length })),
      { t: "donow" }, { t: "apply" }, { t: "exam" }]],
    tight: false
  };
}

function build(sheet, plan) {
  sheet._plan = plan;
  sheet.classList.toggle("tight", !!plan.tight);
  sheet.replaceChildren(...plan.sides.map((units, i) => side(sheet, i, units, plan.lines)));
}

function side(sheet, i, units, counts) {
  const { T } = sheet._ctx;
  const el = h("div", { class: "qs-page" + (i === 0 ? " qs-side1" : "") });
  if (i === 0) el.append(header(sheet));
  else el.append(h("p", { class: "qs-cont" }, h("b", {}, T.title), ` · side ${i + 1}`));
  let inLesson = false;
  for (const u of units) {
    if (u.t === "chunk") el.append(chunk(sheet, u, counts));
    else if (u.t === "notes") el.append(h("section", { class: "qs-notes" }, h("h3", {}, "Notes")));
    else {
      el.append(part(sheet, u.t, !inLesson));
      inLesson = true;
    }
  }
  return el;
}

function header(sheet) {
  const { T, course, opts } = sheet._ctx;
  const lesson = T.lesson?.of > 1 ? `Lesson ${T.lesson.part} of ${T.lesson.of}` : null;
  return h("header", { class: "qs-head" },
    h("div", { class: "qs-titlerow" },
      h("div", { class: "qs-titles" },
        h("h1", {}, T.title),
        h("p", { class: "qs-meta" }, [opts.filled ? QSHEETS.filled : QSHEETS.blank, lesson, course.short,
          `${course.board} ${course.spec}`, ...T.spec].filter(Boolean).join(" · "))),
      h("span", { class: "qs-name" }, h("b", {}, "Name"), h("i"))),
    h("p", { class: "qs-read" }, h("b", {}, "Read first: "), `${T.book.title} · ${pageRef(T.book.pages)}`),
    h("p", { class: "qs-key" },
      h("span", {}, h("i", { class: "qs-key-lines", "aria-hidden": "true" }), h("span", {}, h("b", {}, "My answer"), ", on the lines, at home")),
      h("span", {}, h("i", { class: "qs-key-box", "aria-hidden": "true" }), h("span", {}, h("b", {}, "Corrections and follow-up"), ", in the box, in the lesson"))));
}

function chunk(sheet, u, counts) {
  const { T, opts, qs } = sheet._ctx;
  const c = T.chunks[u.c];
  const before = qs.slice(0, u.c).reduce((n, x) => n + x.length, 0);
  return h("section", { class: "qs-chunk", "data-c": u.c },
    h("h2", {}, h("b", { class: "qs-cnum" }, String(u.c + 1)), c.label,
      u.from > 0 && h("span", { class: "qs-contd" }, " (continued)"),
      h("span", { class: "qs-pages" }, pageRef(c.pages))),
    qs[u.c].slice(u.from, u.to).map(({ q, n }, k) => {
      const at = before + u.from + k;
      const rows = counts[at];
      const fu = q.followUp || {};
      return h("div", { class: "qs-q", "data-q": at },
        h("p", { class: "qs-qtext" }, h("b", { class: "qs-qnum" }, `Q${n}`), h("span", {}, q.q),
          q.think && h("span", { class: "qs-think" }, "Think")),
        h("div", { class: "qs-row", style: `--rows: ${rows}` },
          opts.filled
            ? h("div", { class: "qs-lines qs-written" }, h("p", {}, marked(q.a)))
            : h("div", { class: "qs-lines" }, lines(rows)),
          h("div", { class: "qs-box" }, opts.filled && [
            fu.q && h("p", { class: "qs-fuq" }, fu.q),
            fu.text && h("p", { class: "qs-fut" }, marked(fu.text))])));
    }));
}

function part(sheet, t, first) {
  const { T, opts } = sheet._ctx;
  const booklets = opts.booklets;
  const head = first && h("h2", { class: "qs-inhead" }, "In the lesson");
  if (t === "donow") {
    const list = opts.doNow || T.doNow || [];
    return h("section", { class: "qs-part qs-donow" }, head, h("h3", {}, "Do now"),
      h("ol", {}, list.map((d, i) => h("li", {},
        h("span", { class: "qs-pnum" }, String(i + 1)),
        h("span", { class: "qs-dq" }, d.q),
        h("span", { class: "qs-line" }, opts.filled && h("span", { class: "qs-ink" }, sentence(d.a)))))));
  }
  if (t === "apply") {
    const list = T.chunks.map((c, i) => ({ c, i })).filter(({ c }) => c.useIt?.type);
    return h("section", { class: "qs-part qs-apply" }, head, h("h3", {}, "Apply"),
      h("div", { class: "qs-applygrid" }, list.map(({ c, i }) => h("div", { class: "qs-applyrow" },
        h("span", { class: "qs-alabel" }, h("b", {}, String(i + 1)), c.label),
        h("span", { class: "qs-alines" }, lines(2))))));
  }
  const refs = examRefLines(T, booklets);
  const w = (T.written || [])[0];
  return h("section", { class: "qs-part qs-exam" }, head, h("h3", {}, "Exam question · where to find it"),
    refs.length
      ? h("ul", { class: "qs-refs" }, refs.map((r) => h("li", {}, r)))
      : w && h("p", { class: "qs-written-q" }, w.q, w.marks ? ` (${w.marks} marks)` : ""));
}

/* ---------- Fitting (measured off-screen at A4 width) ---------- */

function mmPx() {
  const probe = h("div", { style: "position:absolute;visibility:hidden;height:100mm" });
  document.body.append(probe);
  const mm = probe.offsetHeight / 100;
  probe.remove();
  return mm;
}

// Lays the blank sheet out (see the top of this file). Returns { plan, sides, fits, lines }.
export function fitQuestionSheet(sheet) {
  sheet.classList.add("measure");
  const mm = mmPx(), cap = PAGE * mm;
  const { T, qs } = sheet._ctx;
  const base = qs.flat().map(({ q }) => minLines(q));
  const height = (i, units, counts, tight) => {
    sheet.classList.toggle("tight", tight);
    const el = side(sheet, i, units, counts);
    el.classList.add("natural");
    sheet.replaceChildren(el);
    return el.getBoundingClientRect().height;
  };

  function flow(tight) {
    const sides = [[]];
    const fits = (units) => height(sides.length - 1, units, base, tight) <= cap;
    const cur = () => sides[sides.length - 1];
    const fresh = () => { sides.push([]); };
    for (let c = 0; c < T.chunks.length; c++) {
      let from = 0;
      const n = qs[c].length;
      while (from < n) {
        const whole = { t: "chunk", c, from, to: n };
        if (fits([...cur(), whole])) { cur().push(whole); break; }
        const free = cap - height(sides.length - 1, cur(), base, tight);
        // Room for at least one question here, and moving the whole chunk would leave this side
        // more than half empty (or the rest is taller than a side): split it between questions.
        let k = from;
        while (k < n && fits([...cur(), { t: "chunk", c, from, to: k + 1 }])) k++;
        const restFitsFresh = height(1, [whole], base, tight) <= cap;
        if (k > from && (free > cap / 2 || !restFitsFresh || !cur().length)) {
          cur().push({ t: "chunk", c, from, to: k });
          from = k;
          fresh();
        } else if (cur().length) fresh();
        else { cur().push({ t: "chunk", c, from, to: from + 1 }); from++; fresh(); } // a question taller than a side
      }
    }
    const parts = [{ t: "donow" }, { t: "apply" }, { t: "exam" }];
    if (fits([...cur(), ...parts])) cur().push(...parts);
    else for (const p of parts) {
      if (!fits([...cur(), p]) && cur().length) fresh();
      cur().push(p);
    }
    while (sides.length > 1 && !sides[sides.length - 1].length) sides.pop();
    return sides;
  }

  let tight = false;
  let sides = flow(false);
  if (sides.length > 2) {
    const t = flow(true);
    if (t.length < sides.length) { sides = t; tight = true; }
  }

  // Room left on the last side: one Notes box (it stretches to the foot of the side in print).
  const counts = base.slice();
  const last = sides.length - 1;
  if (cap - height(last, sides[last], counts, tight) >= NOTES_MIN * mm) sides[last].push({ t: "notes" });

  const plan = { lines: counts, sides, tight };
  const used = sides.map((units, i) => height(i, units, counts, tight) / cap);
  build(sheet, plan);
  sheet.classList.remove("measure");
  return { plan, sides: sides.length, used, fits: used.every((u) => u <= 1.002), lines: counts };
}

// The filled sheet: writing that runs past its lines or box gets a size smaller.
export function fitQuestionFilled(sheet) {
  sheet.classList.add("measure");
  for (const el of sheet.querySelectorAll(".qs-written, .qs-box")) {
    for (const size of ["", "small", "smaller"]) {
      if (size) el.classList.add(size);
      if (el.scrollHeight <= el.clientHeight + 0.5) break;
    }
  }
  for (const el of sheet.querySelectorAll(".qs-donow .qs-line")) {
    if (el.scrollWidth > el.clientWidth + 0.5) el.classList.add("wrap");
  }
  sheet.classList.remove("measure");
}
