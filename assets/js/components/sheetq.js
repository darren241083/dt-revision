// Lesson format v2, Learn · Questions: one card per sheet question, numbered as on the question
// sheet. One button steps each card through its beats, its label changing each time:
//   0 closed       → "Reveal answer"
//   1 answer       → "Ask the follow-up"   (the answer in the soft teal panel)
//   2 follow-up    → "Show the detail"     (pale grey panel: follow-up question, image beside it)
//   3 detail       → "Hide"                (the detail under the follow-up question)
// An image with imageOnReveal waits for the detail beat; in edit mode the follow-up also shows
// its image slot (ref { kind: "followup", chunk, q }), named "Q<n> follow-up". Cards stay open: opening one never
// closes or shrinks another; only a card's own Hide closes it. The page scrolls to bring the card
// being opened into view. Key words marked **like this** in the answer and the detail are
// highlighted. Teaching mode's presenter Next / Back step through the same beats, card by card
// (questionsStep), and never close a card. State is kept per chunk for the visit only (memory).

import { h, fill, hint, marked } from "../dom.js";
import { figure, imageSlot, realText } from "../editslot.js";
import { remote } from "../remote.js";

const LABELS = ["Reveal answer", "Ask the follow-up", "Show the detail", "Hide"];
const state = new Map();   // chunk id → { beats: beat per card, cur: card the presenter is on }
let mounted = null;        // { cards, st } for the chunk on screen

// The presenter's live copy of the projector jumps straight to the place (no smooth scroll).
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches ||
  document.documentElement.classList.contains("present-mirror");

export function questionCards(chunk, firstNumber) {
  const n = chunk.questions.length;
  let st = state.get(chunk.id);
  if (!st || st.beats.length !== n) state.set(chunk.id, st = { beats: Array(n).fill(0), cur: 0 });
  const cards = chunk.questions.map((q, i) => card(q, firstNumber + i, i));
  mounted = { cards, st, id: chunk.id };

  function card(q, num, i) {
    const id = `sq-${chunk.id}-${i}`;
    const fu = q.followUp || {};
    const body = h("div", { class: "sq-body", id: `${id}-body`, "aria-live": "polite" });
    const btn = h("button", { type: "button", class: "btn-dark sq-btn", "aria-controls": `${id}-body`,
      onclick: () => press(i) });
    const el = h("section", { class: "card sq", "aria-labelledby": `${id}-q` },
      h("div", { class: "sq-head" },
        h("span", { class: "sq-num" }, `Q${num}`),
        q.think && h("span", { class: "tag sq-think" }, "Think")),
      h("h2", { class: "sq-q", id: `${id}-q` }, q.q),
      body,
      h("div", { class: "sq-foot" }, btn));

    function draw() {
      const beat = st.beats[i];
      el.classList.toggle("is-open", beat > 0);
      el.dataset.beat = String(beat);
      btn.textContent = LABELS[beat];
      btn.setAttribute("aria-expanded", String(beat > 0));
      const img = fu.image && (!fu.imageOnReveal || beat >= 3) ? figure(fu.image, fu.q) : null;
      // Edit mode only: the follow-up's image slot (Add image / Edit image / Unchecked).
      const slot = beat >= 2 ? imageSlot({ kind: "followup", chunk: chunk.id, q: i }, fu.image) : null;
      fill(body,
        beat >= 1 && h("div", { class: "sq-answer" },
          h("span", { class: "sq-label" }, "Answer"),
          h("p", {}, marked(q.a))),
        beat >= 2 && fu.q && h("div", { class: "sq-follow" + (img || slot ? " has-media" : "") },
          h("div", { class: "sq-follow-text" },
            h("span", { class: "sq-follow-label" }, "Follow-up · not on the sheet"),
            h("p", { class: "sq-follow-q" }, fu.q),
            beat >= 3 && realText(fu.text) && h("p", { class: "sq-detail" }, marked(fu.text))),
          (img || slot) && h("div", { class: "sq-media" }, img, slot)));
    }
    draw();
    return { el, draw };
  }

  // The card's own button: next beat, and Hide (after the detail) closes it.
  function press(i) {
    // Present mode: the presenter window decides, and sends the new state back.
    if (remote.send) return remote.send({ a: "beat", chunk: chunk.id, i, beat: st.beats[i] >= 3 ? 0 : st.beats[i] + 1 });
    st.cur = i;
    setBeat(i, st.beats[i] >= 3 ? 0 : st.beats[i] + 1);
  }

  return [
    h("div", { class: "sqs" }, cards.map((c) => c.el)),
    h("div", { class: "hints sq-hints" }, hint("pen", "Corrections and follow-up go in the box beside each question on the sheet"))
  ];
}

function setBeat(i, beat) {
  const { cards, st } = mounted;
  const grew = beat > st.beats[i];
  st.beats[i] = beat;
  cards[i].draw();
  if (grew) keepInView(cards[i].el);
}

// Present mode: every chunk's beats and the card the presenter is on ({ <chunk id>: { beats, cur } }).
export function questionStates() {
  return Object.fromEntries([...state].map(([id, st]) => [id, { beats: st.beats.slice(), cur: st.cur }]));
}
// Present mode: take the presenter's state. Cards on screen redraw; the card that opened further
// is brought into view (or the presenter's card, when `show` is set, e.g. after moving there).
export function setQuestionStates(map, show = false) {
  for (const [id, s] of Object.entries(map || {})) {
    const st = state.get(id);
    const old = st ? st.beats.slice() : [];
    if (st && st.beats.length === s.beats.length) { st.beats = s.beats.slice(); st.cur = s.cur; }
    else state.set(id, { beats: s.beats.slice(), cur: s.cur });
    if (!mounted || mounted.id !== id || !mounted.cards[0]?.el.isConnected) continue;
    mounted.st = state.get(id);
    let grew = -1;
    mounted.cards.forEach((c, i) => {
      if (old[i] !== s.beats[i]) c.draw();
      if (s.beats[i] > (old[i] || 0)) grew = i;
    });
    const target = grew >= 0 ? grew : show ? s.cur : -1;
    if (target >= 0 && mounted.cards[target]) keepInView(mounted.cards[target].el);
  }
}

// Bring the card being opened into view: its bottom if that has gone below the screen, but never
// its top above the top bar. Checked again when a picture in it loads, as that makes it taller.
export function keepInView(el) {
  const check = () => {
    if (!el.isConnected) return;
    const r = el.getBoundingClientRect();
    const top = (document.getElementById("topbar")?.getBoundingClientRect().bottom || 0) + 12;
    const by = r.top < top ? r.top - top : r.bottom > innerHeight - 12 ? Math.min(r.bottom - innerHeight + 12, r.top - top) : 0;
    if (by) scrollTo({ top: scrollY + by, behavior: reduced() ? "auto" : "smooth" });   // a fixed target, so a new step replaces one still moving
  };
  setTimeout(check, 30);
  el.querySelectorAll("img").forEach((im) => { if (!im.complete) im.addEventListener("load", () => setTimeout(check, 30), { once: true }); });
}

// Presenter step. Next (dir 1) shows the next beat of the card the presenter is on, then moves on
// to the next card not yet fully open. Back (-1) takes the last beat back, card by card. Neither
// touches cards after the presenter's card, and Next never closes a card. Returns false when there
// is nothing left in this direction, so the presenter moves to the next place. `dry` only asks.
export function questionsStep(dir, dry = false) {
  if (!mounted || !mounted.cards[0]?.el.isConnected) return false;
  const { st } = mounted;
  const n = st.beats.length;
  let i = Math.min(Math.max(st.cur, 0), n - 1);
  if (dir > 0) { while (i < n && st.beats[i] >= 3) i++; }
  else { while (i >= 0 && st.beats[i] <= 0) i--; }
  if (i < 0 || i >= n) return false;
  if (!dry) {
    st.cur = i;
    setBeat(i, st.beats[i] + dir);
  }
  return true;
}
