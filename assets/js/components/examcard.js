// Lesson format v2, stage 3 · Exam question: where to find the question in the department's exam
// practice booklets, never the question itself. One of:
//   a single question  booklet title, "Page N" very large, series · paper · question · marks
//   a list (GCSE)      one line per reference; the timer adds the marks together
//   a booklet section  booklet title, topic, "Pages 7–17" very large, number of questions
// Then a countdown timer (marks × 1.25 minutes, rounded up, when marks are given, changed a
// minute at a time with minus / plus) with the optional extra-time clock, and the booklet's five steps. "Open the booklet" shows only when content/booklets.json has a link.
// With no exam reference, the topic's first site-written question with its tick boxes.

import { h, hint } from "../dom.js";
import { examKind } from "../data.js";
import { timer } from "./timer.js";
import { writtenQuestion } from "./written.js";

const STEPS = ["Cover", "Answer", "Slide", "Improve", "Compare"];
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const metaLine = (q) => [q.series, q.paper && `Paper ${q.paper}`, q.question && `Question ${q.question}`,
  q.marks && plural(q.marks, "mark")].filter(Boolean).join(" · ");

// The exam reference as plain lines, for the question sheet: one per reference for a list, and
// nothing when there is no reference (the sheet then prints the site-written question).
export function examRefLines(T, booklets) {
  const kind = examKind(T.exam);
  const books = booklets?.[T.level] || {};
  const title = (id) => books[id]?.title || `Booklet ${id}`;
  if (kind === "question") return [`${title(T.exam.booklet)} · Page ${T.exam.page} · ${metaLine(T.exam)}`];
  if (kind === "section") {
    const s = T.exam;
    const pages = s.pageTo && s.pageTo !== s.pageFrom ? `Pages ${s.pageFrom}–${s.pageTo}` : `Page ${s.pageFrom}`;
    return [[title(s.booklet), s.topic, pages, s.questions && plural(s.questions, "question")].filter(Boolean).join(" · ")];
  }
  if (kind === "list") return T.exam.slice(0, 4).map((q) => `${title(q.booklet)} · Page ${q.page} · ${metaLine(q)}`);
  return [];
}

export function examStage(T, booklets) {
  const kind = examKind(T.exam);
  if (!kind) {
    const w = (T.written || [])[0];
    return w ? writtenQuestion(w, 0) : h("div", { class: "card placeholder" }, "No exam question yet");
  }
  const books = booklets?.[T.level] || {};
  const title = (id) => books[id]?.title || `Booklet ${id}`;
  const link = (id) => books[id]?.link;
  const openLink = (id) => link(id) && h("a", { class: "btn-line ex-open", href: link(id), target: "_blank", rel: "noopener" }, "Open the booklet");

  let ref, marks = null;
  if (kind === "question") {
    const q = T.exam;
    marks = q.marks || null;
    ref = [h("p", { class: "ex-booklet" }, title(q.booklet)),
      h("p", { class: "ex-big" }, `Page ${q.page}`),
      h("p", { class: "ex-meta" }, metaLine(q)),
      openLink(q.booklet)];
  } else if (kind === "section") {
    const s = T.exam;
    ref = [h("p", { class: "ex-booklet" }, title(s.booklet)),
      s.topic && h("p", { class: "ex-topic" }, s.topic),
      h("p", { class: "ex-big" }, s.pageTo && s.pageTo !== s.pageFrom ? `Pages ${s.pageFrom}–${s.pageTo}` : `Page ${s.pageFrom}`),
      s.questions && h("p", { class: "ex-meta" }, plural(s.questions, "question")),
      openLink(s.booklet)];
  } else {
    const list = T.exam.slice(0, 4);
    const one = list.every((q) => q.booklet === list[0].booklet);
    marks = list.reduce((n, q) => n + (q.marks || 0), 0) || null;
    ref = [one && h("p", { class: "ex-booklet" }, title(list[0].booklet)),
      h("ol", { class: "ex-list" }, list.map((q) => h("li", {},
        h("b", {}, (one ? "" : `${title(q.booklet)} · `) + `Page ${q.page}`), ` · ${metaLine(q)}`))),
      marks && h("p", { class: "ex-meta" }, `${plural(marks, "mark")} in all`),
      one && openLink(list[0].booklet),
      !one && [...new Set(list.map((q) => q.booklet))].map(openLink)];
  }

  return [
    h("div", { class: "ex-top" },
      h("section", { class: "card ex-ref", "aria-label": "Where to find the exam question" },
        h("span", { class: "label" }, "In the exam practice booklet"), ref),
      timer({ minutes: marks ? marks * 1.25 : null, extra: true })),
    h("ol", { class: "ex-steps", "aria-label": "Steps" }, STEPS.map((s, i) =>
      h("li", {}, h("span", { class: "ex-step-n", "aria-hidden": "true" }, String(i + 1)), h("span", {}, s)))),
    h("div", { class: "hints" }, hint("book", "Answer in the booklet"))
  ];
}
