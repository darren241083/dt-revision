// Loads courses.json and topic JSON files (same site only), and works out where each
// year group is.

let courses;
const topics = new Map();

async function fetchJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json();
}

export function loadCourses() {
  courses ||= fetchJSON("content/courses.json");
  return courses;
}

// Edit mode hands back the courses.json it has just saved, so the page can redraw at once.
export function setCourses(c) {
  courses = Promise.resolve(c);
}

// Finds a topic by id in either level. Returns { level, course, entry } or null.
export async function findTopic(id) {
  if (!/^[a-z0-9-]+$/.test(id || "")) return null;
  const c = await loadCourses();
  for (const [level, course] of Object.entries(c.levels)) {
    const entry = course.topics.find((t) => t.id === id) || (course.reference || []).find((t) => t.id === id);
    if (entry) return { level, course, entry };
  }
  return null;
}

export function loadTopic(level, id) {
  const key = `${level}/${id}`;
  if (!topics.has(key)) topics.set(key, fetchJSON(`content/topics/${key}.json`));
  return topics.get(key);
}

// Lesson format v2 (7 Dec 2026): a topic is v2 when every chunk has sheet questions. Any other
// topic keeps the old Lesson mode and Lesson notes sheet until it is converted.
export function isV2(topic) {
  const chunks = topic?.chunks;
  return Array.isArray(chunks) && chunks.length > 0 &&
    chunks.every((c) => Array.isArray(c.questions) && c.questions.length > 0);
}

// v2 exam reference: a single question ({booklet, page, series, paper?, question, marks}; GCSE
// has no paper), a list of up to four of those (GCSE), a booklet section
// ({booklet, topic, pageFrom, pageTo, questions}), or null.
export function examKind(exam) {
  if (Array.isArray(exam)) return exam.length ? "list" : null;
  if (!exam || typeof exam !== "object") return null;
  if (exam.pageFrom != null) return "section";
  if (exam.page != null) return "question";
  return null;
}

// content/booklets.json: { <level>: { <booklet id>: { title, link } } }. Missing file: no titles.
let booklets;
export function loadBooklets() {
  booklets ||= fetchJSON("content/booklets.json").catch(() => ({}));
  return booklets;
}

// courses.json years.*.locked (v2): built pages Locked for that year. Missing means none.
export const isLocked = (year, id) => Array.isArray(year?.locked) && year.locked.includes(id);

// A page's lock for a pupil: "locked" when their year group has it locked, "open" when not. With
// no year known: "ask" when any year group of that level has it locked (the pupil picks a year),
// else "open". Edit mode always sees the full page (the topic page checks that first).
export function lockFor(courses, level, id, y) {
  if (y && courses.years[y]) return isLocked(courses.years[y], id) ? "locked" : "open";
  return Object.values(courses.years).some((yr) => yr.level === level && isLocked(yr, id)) ? "ask" : "open";
}

// Loads several built topics; one that fails to load is left out. Returns Map id → topic.
export async function loadTopics(level, ids) {
  const out = new Map();
  await Promise.all(ids.map(async (id) => {
    try { out.set(id, await loadTopic(level, id)); } catch { /* left out */ }
  }));
  return out;
}

// Book pages as shown: "p83–86" for page numbers; any other text ("Whole course · mock revision",
// or a chunk's course topic codes such as "G05, G06") is shown as it is.
export const pageRef = (p) => (/^\d/.test(String(p ?? "")) ? `p${p}` : String(p ?? ""));
export const isPageNumbers = (p) => /^\d/.test(String(p ?? ""));

// A topic entry with `years` (e.g. ["y11"]) belongs to those year groups only; others see it nowhere.
export const forYear = (entry, y) => !Array.isArray(entry?.years) || !y || entry.years.includes(y);

// A course as one year group sees it: its own topics only, and only sections that have any.
export function courseFor(course, y) {
  const topics = course.topics.filter((t) => forYear(t, y));
  return { ...course, topics, sections: course.sections.filter((s) => topics.some((t) => t.section === s.ref)) };
}

/* ---------- Year groups ---------- */

export const YEAR_IDS = ["y10", "y11", "y12", "y13"];
export const yearShort = (y) => y.toUpperCase();

// "taught", "taught-soon" (taught, page not built yet), "coming" or "not".
export function statusFor(year, entry) {
  if (year.taught.includes(entry.id)) return entry.built ? "taught" : "taught-soon";
  if (year.comingUp?.topic === entry.id) return "coming";
  return "not";
}

export const STATUS_TEXT = {
  taught: "Taught",
  "taught-soon": "Taught · page coming soon",
  coming: "This lesson",
  not: "Not yet"
};

// Link to a topic page, carrying the year the pupil came from.
export function topicHref(id, y, hash = "") {
  return `topic.html?id=${encodeURIComponent(id)}` + (y ? `&y=${y}` : "") + hash;
}

// "6:12" from whole seconds.
export const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
