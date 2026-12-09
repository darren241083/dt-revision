// Present mode (teacher only): in the projector window and the presenter's live copy of it, the
// lesson parts don't change themselves when pressed. They pass what was pressed to the presenter
// window (remote.send), which is in charge, and draw what it sends back. Elsewhere remote.send is
// null and every part works on its own as usual.
//   { a: "beat", chunk, i, beat }      a question card's button
//   { a: "donow", i, open } / { a: "donowAll", open }
//   { a: "row", chunk, i, open } / { a: "rowsAll", chunk, open }    an Apply row / Reveal all
//   { a: "timer", op, v }               a timer button (preset, step, go, reset, xon, xpct)

export const remote = { send: null };
