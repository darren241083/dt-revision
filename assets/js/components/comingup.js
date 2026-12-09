// "This lesson" card for one year group (year page): topic, and Read (book pages) /
// Listen (audio) for before the lesson.

import { h, icon } from "../dom.js";
import { isV2, pageRef, topicHref, mmss, yearShort } from "../data.js";

// y: year id. year: courses.years[y]. course: courses.levels[year.level].
// topic: the loaded topic JSON when the page is built, else null. locked: the page is Locked for
// this year (then a Print link joins Read and Listen).
export function comingUpCard({ y, year, course, topic, locked = false, headingLevel = "h2" }) {
  const entry = year.comingUp && course.topics.find((t) => t.id === year.comingUp.topic);
  const head = h("div", { class: "coming-head" },
    h("span", { class: "label coming-kicker" }, `This lesson · ${yearShort(y)}`));

  if (!entry) {
    return h("section", { class: `card coming-card ${year.level}` }, head,
      h(headingLevel, { class: "coming-title none" }, "Not set yet"));
  }

  const href = entry.built ? topicHref(entry.id, y) : null;
  const readInner = [icon("book"), h("span", { class: "tile-text" },
    h("b", {}, "Read ", h("span", { class: "nowrap" }, pageRef(entry.pages))), h("span", {}, course.book))];
  const read = href ? h("a", { class: "tile read", href }, readInner) : h("div", { class: "tile read" }, readInner);
  const audio = topic?.audio;
  const listen = audio && h("a", { class: "tile listen", href: topicHref(entry.id, y, "#listen") },
    h("span", { class: "tile-play", "aria-hidden": "true" }, icon("play")),
    h("span", { class: "tile-text" }, h("b", {}, "Listen"), audio.length ? h("span", {}, mmss(audio.length)) : null));

  return h("section", { class: `card coming-card ${year.level}` },
    head,
    h(headingLevel, { class: "coming-title" }, href ? h("a", { href }, entry.title) : entry.title),
    h("span", { class: "coming-spec" }, `${entry.code} · ${entry.spec.join(" · ")}`),
    h("div", { class: "coming-pre" },
      h("span", { class: "label" }, listen ? "Before the lesson · pick one" : "Before the lesson"),
      h("div", { class: "tiles" + (listen ? " two" : "") }, read, listen),
      locked && href && h("a", { class: "coming-print", href: topicHref(entry.id, y, "#print") }, icon("print"),
        topic && isV2(topic) ? "Print question sheet" : "Print lesson notes sheet")));
}
