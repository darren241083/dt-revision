// Lesson format v2, Learn · Apply: the chunk's short whole-class activity (chunk.useIt), marked
// "if time". Everyone answers on mini whiteboards, then the teacher reveals one row at a time.
// It uses the existing activity data shapes and the reveal styling, in large text:
//   which    scenarios[] in the "Which tool and why" shape: each row is a scenario with its options
//   order    { q, steps[] }: the steps shuffled and lettered; each row is a place in the order
//   match    pairs[{ term, def }]: the meanings shuffled and lettered; each row is a term
//   whatAmI  rounds[{ clues[], answer, options[] }]: each row is a round
//   oddOne   { q, items[{ n, why }] }: each row is an item and why it could be the odd one out
//   hotspot  the chunk's diagram (or its own), with the existing Explore / Name the parts
// Its heading is the activity's own `title` ("Which model would you make?") or the form's name.
// Present mode: a Reveal pressed in the projector window goes to the presenter (remote.send),
// which sends back which rows are open (setApplyRows).

import { h, fill, hint, shuffle } from "../dom.js";
import { hotspot } from "./learn.js";
import { remote } from "../remote.js";
import { keepInView } from "./sheetq.js";

const TITLES = {
  which: "Which one, and why?", order: "Put in order", match: "Match pairs",
  whatAmI: "What am I?", oddOne: "Odd one out", hotspot: "Label the diagram"
};
const LETTERS = "ABCDEFGHIJ";
const lcFirst = (s) => s.charAt(0).toLowerCase() + s.slice(1);

export function useItStep(chunk) {
  const u = chunk.useIt;
  const head = h("div", { class: "comp-head ui-head" },
    h("h2", { id: `ui-${chunk.id}` }, u.title || TITLES[u.type] || "Apply"),
    h("div", { class: "hints" }, hint("people", "Everyone answers"), hint("clock", "If time")));

  if (u.type === "hotspot") {
    const d = u.diagram || chunk.diagram;
    return [h("section", { class: "card useit", "aria-labelledby": `ui-${chunk.id}` }, head), d && hotspot(d, chunk)];
  }

  const rows = [];
  let intro = null;
  if (u.type === "which") {
    (u.scenarios || []).forEach((s, i) => rows.push(row(
      [h("span", { class: "ui-n" }, String(i + 1)), h("span", { class: "ui-prompt" }, s.q),
        h("span", { class: "ui-chips" }, shuffle(s.tools).map((t) => h("span", { class: "ui-chip" }, t)))],
      [h("b", {}, s.tools[s.tool]), `: ${lcFirst(s.reasons[s.reason])}.`])));
  } else if (u.type === "order") {
    const mixed = shuffle(u.steps.map((s, i) => ({ s, i })));
    const letterOf = (i) => LETTERS[mixed.findIndex((m) => m.i === i)];
    intro = [u.q && h("p", { class: "ui-q" }, u.q), letterList(mixed.map((m) => m.s))];
    u.steps.forEach((s, i) => rows.push(row(
      [h("span", { class: "ui-n" }, ordinal(i + 1))],
      [h("b", {}, letterOf(i)), ` · ${s}`])));
  } else if (u.type === "match") {
    const pairs = u.pairs || [];
    const mixed = shuffle(pairs.map((p, i) => ({ d: p.def, i })));
    intro = letterList(mixed.map((m) => m.d));
    pairs.forEach((p, i) => rows.push(row(
      [h("span", { class: "ui-prompt" }, p.term)],
      [h("b", {}, LETTERS[mixed.findIndex((m) => m.i === i)]), ` · ${p.def}`])));
  } else if (u.type === "whatAmI") {
    (u.rounds || []).forEach((r, i) => rows.push(row(
      [h("span", { class: "ui-n" }, String(i + 1)),
        h("ol", { class: "ui-clues" }, r.clues.map((c) => h("li", {}, c))),
        h("span", { class: "ui-chips" }, shuffle(r.options).map((o) => h("span", { class: "ui-chip" }, o)))],
      [h("b", {}, r.answer)])));
  } else if (u.type === "oddOne") {
    intro = u.q && h("p", { class: "ui-q" }, u.q);
    shuffle(u.items).forEach((it) => rows.push(row([h("span", { class: "ui-prompt" }, it.n)], [it.why])));
  }

  const all = h("button", { type: "button", class: "btn-line" }, "Reveal all");
  all.addEventListener("click", () => {
    const open = rows.some((r) => !r.isOpen());
    if (remote.send) return remote.send({ a: "rowsAll", chunk: chunk.id, open });
    rows.forEach((r) => r.set(open));
    all.textContent = open ? "Hide all" : "Reveal all";
  });
  rows.forEach((r, i) => { r.onPress = () => remote.send({ a: "row", chunk: chunk.id, i, open: true }); });
  mountedRows = { id: chunk.id, rows, all };

  return h("section", { class: "card useit", "aria-labelledby": `ui-${chunk.id}` },
    head, intro,
    h("ol", { class: "ui-rows" }, rows.map((r) => r.el)),
    rows.length > 1 && h("div", { class: "btn-row" }, all));
}

let mountedRows = null;
// Present mode: open exactly these rows ([true, false, …]) of the chunk's activity on the page;
// a row that has just opened is brought into view.
export function setApplyRows(chunkId, opens) {
  const m = mountedRows;
  if (!m || m.id !== chunkId || !m.all.isConnected) return;
  let grew = null;
  m.rows.forEach((r, i) => {
    const v = !!(opens || [])[i];
    if (v && !r.isOpen()) grew = r;
    if (v !== r.isOpen()) r.set(v);
  });
  m.all.textContent = m.rows.length && m.rows.every((r) => r.isOpen()) ? "Hide all" : "Reveal all";
  if (grew) keepInView(grew.el);
}

// One row: the prompt, then a Reveal button that becomes the answer.
function row(prompt, answer) {
  let open = false;
  const ans = h("div", { class: "ui-answer", "aria-live": "polite" });
  const btn = h("button", { type: "button", class: "reveal-ph ui-reveal", "aria-expanded": "false" }, "Reveal");
  const el = h("li", { class: "ui-row" }, h("div", { class: "ui-prompt-wrap" }, prompt), btn, ans);
  function set(v) {
    open = v;
    btn.hidden = open;
    btn.setAttribute("aria-expanded", String(open));
    fill(ans, open && answer);
    el.classList.toggle("is-open", open);
  }
  const r = { el, set, isOpen: () => open, onPress: null };
  btn.addEventListener("click", () => {
    if (remote.send && r.onPress) return r.onPress();
    set(true); ans.setAttribute("tabindex", "-1"); ans.focus({ preventScroll: true });
  });
  return r;
}

const letterList = (items) => h("ul", { class: "ui-letters" },
  items.map((t, i) => h("li", {}, h("b", { class: "ui-letter" }, LETTERS[i]), h("span", {}, t))));

const ordinal = (n) => n + (n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th");
