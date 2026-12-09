// Reveal cards: the whole card is the button; a dashed "Tap to reveal" area turns into the answer.
// Present mode: in the projector window a press goes to the presenter (remote.send), which sends
// back which cards are open (setReveals). Only the Do now group is used there.

import { h } from "../dom.js";
import { remote } from "../remote.js";

export function setOpen(card, open) {
  card.setAttribute("aria-expanded", String(open));
  card.querySelector(".reveal-ph").hidden = open;
  card.querySelector(".reveal-answer").hidden = !open;
}
const isOpen = (card) => card.getAttribute("aria-expanded") === "true";

export function revealCard({ q, a, from }, { size, onPress } = {}) {
  const card = h("button", { type: "button", class: "reveal" + (size ? ` ${size}` : ""), "aria-expanded": "false" },
    from && h("span", { class: "reveal-from" }, from),
    h("span", { class: "reveal-q" }, q),
    h("span", { class: "reveal-ph" }, "Tap to reveal"),
    h("span", { class: "reveal-answer", hidden: true, "aria-live": "polite" }, a));
  card.addEventListener("click", () => (onPress ? onPress(!isOpen(card)) : setOpen(card, !isOpen(card))));
  return card;
}

// A grid of cards with a "Reveal all" / "Hide all" button.
export function revealGroup(list, opts = {}) {
  const cards = list.map((x, i) => revealCard(x, {
    ...opts, onPress: (open) => (remote.send ? remote.send({ a: "donow", i, open }) : setOpen(cards[i], open))
  }));
  const all = h("button", { type: "button", class: "btn-line reveal-all" }, "Reveal all");
  all.addEventListener("click", () => {
    const open = cards.some((c) => !isOpen(c));
    if (remote.send) return remote.send({ a: "donowAll", open });
    cards.forEach((c) => setOpen(c, open));
    all.textContent = open ? "Hide all" : "Reveal all";
  });
  const group = h("div", { class: "reveal-group" }, h("div", { class: "reveals" + (opts.cols === 1 ? " one" : "") }, cards), all);
  group._set = (opens) => {
    cards.forEach((c, i) => setOpen(c, !!opens[i]));
    all.textContent = cards.length && cards.every(isOpen) ? "Hide all" : "Reveal all";
  };
  return group;
}

// Present mode: open exactly these cards ([true, false, …]) in the group on the page.
export function setReveals(opens) {
  document.querySelectorAll(".reveal-group").forEach((g) => g._set?.(opens || []));
}
