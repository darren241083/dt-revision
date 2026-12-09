// Printable teacher notes (lesson format v2, 9 Dec 2026): the bullets Present mode's notes show,
// on A4, for the teacher. Edit mode only, v2 topics only; printed from the Before the lesson card.
// In order: header (code, title, spec, book pages, "lesson x of y", "Teacher copy · not for
// pupils"); the hour (Do now 5, Learn about 40 and the minutes a chunk, Exam question 12–15, and
// what to drop when running over); Do now with answers; each chunk (heading with its pages and
// minutes; each question with Find it / Think, "They should say", "Watch for", the follow-up and
// its "They should say"; then Apply with its answers); the exam reference with the timer minutes,
// then the site's fallback question with its mark points; key words.
// Layout: A4, 12mm margins, black and white, at least 11pt. fitTeacherNotes() measures every
// block at A4 width and fills the pages in order: a question never splits across two pages, and a
// chunk heading always goes with its first question, so a chunk starts on a new page only when it
// wouldn't otherwise fit.

import { h, marked } from "../dom.js";
import { examKind, isPageNumbers, pageRef } from "../data.js";
import * as store from "../store.js";
import { examRefLines } from "./examcard.js";

const MM = 96 / 25.4;
const PAGE = 268;   // mm of a side used: A4 297 less 12mm margins, 5mm spare for rounding
const LEARN = 40;
const TITLES = {
  which: "Which one, and why?", order: "Put in order", match: "Match pairs",
  whatAmI: "What am I?", oddOne: "Odd one out", hotspot: "Label the diagram"
};
const ordinal = (n) => n + (n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th");
const lcFirst = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

// A chunk's Apply answers as bullets (key words marked **…**). Present mode's notes use it too.
export function applyAnswers(c) {
  const u = c.useIt || {};
  if (u.type === "which") return (u.scenarios || []).map((s, i) => `${i + 1} → **${s.tools[s.tool]}**: ${lcFirst(s.reasons[s.reason])}`);
  if (u.type === "order") return (u.steps || []).map((s, i) => `${ordinal(i + 1)} · ${s}`);
  if (u.type === "match") return (u.pairs || []).map((p) => `**${p.term}** → ${p.def}`);
  if (u.type === "whatAmI") return (u.rounds || []).map((r, i) => `${i + 1} → **${r.answer}**`);
  if (u.type === "oddOne") return (u.items || []).map((it) => `**${it.n}**: ${it.why}`);
  if (u.type === "hotspot") return ((u.diagram || c.diagram)?.parts || []).map((p, i) => `${i + 1} → **${p.name}**`);
  return [];
}
export const applyTitle = (c) => c.useIt?.title || TITLES[c.useIt?.type] || "Apply";

// Marks for the timer's starting time (a list adds them together); 0 when none are given.
export function examMarks(T) {
  const kind = examKind(T.exam);
  if (kind === "question") return T.exam.marks || 0;
  if (kind === "list") return T.exam.slice(0, 4).reduce((n, q) => n + (q.marks || 0), 0);
  return 0;
}

const bullets = (list) => h("ul", { class: "tn-bul" }, list.map((b) => h("li", {}, marked(b))));
// A block that must stay on the same page as the one after it.
const glued = (el) => { el.dataset.glue = "1"; return el; };

export function teacherNotes(T, course, { entry, doNow, booklets } = {}) {
  const sheet = h("div", { class: "print-sheet tn-sheet", "aria-hidden": "true" });
  const n = T.chunks.length;
  const perChunk = Math.round(LEARN / n);
  const blocks = [];

  // Header
  const book = isPageNumbers(T.book.pages) ? `${T.book.title} · ${pageRef(T.book.pages)}` : T.book.pages;
  blocks.push(h("header", { class: "tn-head" },
    h("div", { class: "tn-titlerow" },
      h("h1", {}, entry?.code ? `${entry.code} · ${T.title}` : T.title),
      h("span", { class: "tn-copy" }, "Teacher copy · not for pupils")),
    h("p", { class: "tn-meta" }, [course.short, `${course.board} ${course.spec}`, `Spec ${T.spec.join(", ")}`, book,
      T.lesson && `Lesson ${T.lesson.part} of ${T.lesson.of}`].filter(Boolean).join(" · "))));

  // The hour
  blocks.push(h("section", { class: "tn-sec tn-hour" },
    h("h2", {}, "The hour"),
    bullets([
      "**Do now** · 5 min",
      `**Learn** · about ${LEARN} min · ${n} chunks, about ${perChunk} min each`,
      "**Exam question** · 12–15 min",
      "**Running over?** Drop Apply first, then set the exam question for homework. Never drop a follow-up."
    ])));

  // Do now
  const dn = doNow || T.doNow || [];
  if (dn.length) {
    blocks.push(glued(h("h2", { class: "tn-h2 tn-sec" }, "Do now · 5 min")));
    dn.forEach((d, i) => blocks.push(h("div", { class: "tn-donow" },
      h("p", { class: "tn-dq" }, h("span", { class: "tn-qnum" }, `${i + 1}`), d.q),
      bullets([d.a]))));
  }

  // Chunks
  let qn = 0;
  T.chunks.forEach((c, ci) => {
    blocks.push(glued(h("h2", { class: "tn-chunk tn-sec" },
      h("span", {}, `Chunk ${ci + 1} · ${c.label}`),
      h("span", { class: "tn-chunk-meta" }, `${isPageNumbers(c.pages) ? pageRef(c.pages) : c.pages} · about ${perChunk} min`))));
    c.questions.forEach((q) => {
      qn++;
      const fu = q.followUp || {};
      blocks.push(h("article", { class: "tn-q" },
        h("p", { class: "tn-qhead" },
          h("span", { class: "tn-qnum" }, `Q${qn}`),
          h("span", { class: "tn-tag" }, q.think ? "Think" : "Find it"),
          h("span", { class: "tn-qtext" }, q.q)),
        h("div", { class: "tn-cols" },
          h("div", {},
            h("h3", {}, "They should say"),
            bullets(q.say?.length ? q.say : [q.a]),
            q.watch && h("p", { class: "tn-watch" }, h("b", {}, "Watch for: "), q.watch)),
          fu.q && h("div", { class: "tn-fu" },
            h("h3", {}, "Follow-up"),
            h("p", { class: "tn-fq" }, fu.q),
            h("h3", {}, "They should say"),
            bullets(fu.say?.length ? fu.say : [fu.text])))));
    });
    if (c.useIt?.type) {
      blocks.push(h("section", { class: "tn-apply" },
        h("h3", {}, `Apply · ${applyTitle(c)} · if time`),
        bullets(applyAnswers(c))));
    }
  });

  // Exam question
  const pct = store.get("extraTime", {})?.pct || 25;
  const marks = examMarks(T);
  const exam = [];
  const refs = examRefLines(T, booklets);
  if (refs.length) {
    exam.push(...refs);
    if (marks) {
      const std = Math.ceil(marks * 1.25) * 60;
      exam.push(`Timer: **${mmss(std)}** (about 1.25 minutes a mark)`, `Extra time +${pct}%: **${mmss(Math.round(std * (100 + pct) / 100))}**`);
    } else exam.push("Timer: set it in the lesson (1, 3 or 5 minutes, then minus / plus)", `Extra time: +${pct}% on top of the standard time`);
  } else exam.push("No booklet question for this lesson: use the site's question below");
  blocks.push(glued(h("h2", { class: "tn-h2 tn-sec" }, "Exam question · 12–15 min")));
  blocks.push(h("section", { class: "tn-exam" }, bullets(exam)));
  const w = (T.written || [])[0];
  if (w) {
    blocks.push(h("section", { class: "tn-fallback" },
      h("h3", {}, `${refs.length ? "Fallback: the site's question" : "The site's question"} · ${w.marks} marks`),
      h("p", { class: "tn-fq" }, w.q),
      h("h3", {}, "Mark points"),
      bullets(w.points)));
  }

  // Key words, two to a row
  const kw = T.keywords || [];
  if (kw.length) {
    blocks.push(glued(h("h2", { class: "tn-h2 tn-sec" }, "Key words")));
    for (let i = 0; i < kw.length; i += 2) {
      blocks.push(h("div", { class: "tn-kwrow" }, kw.slice(i, i + 2).map((k) =>
        h("p", { class: "tn-kw" }, h("b", {}, k.term), ` – ${k.def}`))));
    }
  }

  sheet._ctx = { T };
  sheet.append(h("div", { class: "tn-flow" }, blocks));
  return sheet;
}

const contHead = (T, side) => h("p", { class: "tn-cont" }, h("b", {}, T.title), ` · teacher notes · side ${side}`);

// Fill the A4 pages in order. Blocks glued to the next one move with it. Returns { sides }.
export function fitTeacherNotes(sheet) {
  const { T } = sheet._ctx;
  sheet.classList.add("measure");
  const flow = sheet.querySelector(".tn-flow");
  const blocks = [...flow.children];
  const heights = blocks.map((b) => b.getBoundingClientRect().height);
  const probe = contHead(T, 2);
  flow.append(probe);
  const contH = probe.getBoundingClientRect().height;
  probe.remove();

  const units = [];
  let cur = [];
  blocks.forEach((b, i) => {
    cur.push(i);
    if (!b.dataset.glue) { units.push(cur); cur = []; }
  });
  if (cur.length) units.push(cur);

  const room = PAGE * MM;
  const pages = [[]];
  let used = 0;
  for (const u of units) {
    const uh = u.reduce((s, i) => s + heights[i], 0);
    if (pages.at(-1).length && used + uh > room) { pages.push([]); used = contH; }
    pages.at(-1).push(...u);
    used += uh;
  }
  sheet.replaceChildren(...pages.map((ids, p) => h("div", { class: "tn-page" },
    p > 0 && contHead(T, p + 1), ids.map((i) => blocks[i]))));
  sheet.classList.remove("measure");
  return { sides: pages.length };
}
