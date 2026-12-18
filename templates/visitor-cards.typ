// Visitor cards: a front with what the visitor needs to know and a back to report the visit by hand.
// One card per 4 x 6 page, or four quarter-letter cards per sheet with light cut marks. Pages alternate
// front, back, so duplex printing (flip on the long edge) lines the backs up: on sheets the back page
// swaps left and right columns.
#import "common.typ": *
#let data = json("data.json")
#set text(font: "Libre Caslon Text", size: 8.5pt, fill: slate, lang: "en")
#set par(leading: 0.55em)

#let small(body) = text(size: 7pt, fill: muted, body)
#let label(t) = text(size: 6.5pt, fill: muted, upper(t))

#let front(c) = {
  grid(columns: (auto, 1fr, auto), column-gutter: 5pt, align: horizon,
    mark(size: 16pt, bw: true), text(size: 7.5pt, fill: muted)[#church-short],
    box(stroke: 0.5pt + slate, inset: (x: 4pt, y: 2pt), radius: 2pt, text(size: 7pt)[#c.reason]))
  v(5pt)
  text(size: 17pt, fill: black)[#c.name]
  if c.household.len() > 1 {
    linebreak()
    small[Household: #c.household.join(", ")]
  }
  v(5pt)
  if c.address.len() > 0 {
    text(size: 12.5pt, fill: black)[#c.address.join("\n")]
  } else {
    small[No address on file]
  }
  if c.phones.len() > 0 {
    linebreak()
    text(size: 9.5pt)[#c.phones.join(" · ")]
  }
  v(6pt)
  line(length: 100%, stroke: 0.4pt + line-color)
  v(2pt)
  let row(k, val) = if val != none and val != "" { grid(columns: (0.95in, 1fr), column-gutter: 4pt, label(k), val); v(1pt) }
  row("First visit", c.firstVisitText)
  row("Invited by", c.invitedBy)
  row("Assignment", c.assignment)
  if c.lastVisit != none {
    row("Last visit", [#c.lastVisit.dateText#if c.lastVisit.workers != "" [, #c.lastVisit.workers]#if c.lastVisit.outcomes != "" [ \ #small[#c.lastVisit.outcomes]]])
  } else {
    row("Last visit", [None yet])
  }
  row("Assigned to", c.assignedTo)
  row("Spiritual", c.spiritual)
  if c.notes != none {
    v(3pt)
    label("Notes")
    linebreak()
    text(size: 8pt)[#c.notes]
  }
}

#let back(c, checks) = {
  grid(columns: (1fr, auto), align: horizon, text(size: 12pt, fill: black)[Visit report], small[#c.name])
  v(6pt)
  let blank(k) = grid(columns: (auto, 1fr), column-gutter: 4pt, align: bottom, label(k), line(length: 100%, stroke: 0.4pt + muted))
  grid(columns: (1fr, 1.4fr), column-gutter: 10pt, blank("Date"), blank("Who went"))
  v(8pt)
  grid(columns: (1fr, 1fr), row-gutter: 5pt, column-gutter: 6pt,
    ..checks.map(k => grid(columns: (auto, 1fr), column-gutter: 4pt, align: horizon, box(width: 7pt, height: 7pt, stroke: 0.6pt + slate), text(size: 8pt)[#k])))
  v(8pt)
  label("Notes")
  for i in range(7) { v(13pt); line(length: 100%, stroke: 0.4pt + muted) }
  v(1fr)
  grid(columns: (1fr, auto), column-gutter: 8pt, align: bottom,
    small[Scan to record this visit. You will be asked to sign in.],
    image(c.qrFile, width: 0.8in))
}

#let cards = data.cards
#let checks = data.checks

#if data.layout == "card" {
  set page(width: 4in, height: 6in, margin: 0.22in)
  for (i, c) in cards.enumerate() {
    if i > 0 { pagebreak() }
    block(height: 100%, front(c))
    pagebreak()
    block(height: 100%, back(c, checks))
  }
} else {
  let w = 4.25in
  let h = 5.5in
  let marks = {
    let m = 0.18in
    let s = 0.4pt + rgb("#B8BEC7")
    place(top + left, dx: w, line(start: (0pt, 0pt), end: (0pt, m), stroke: s))
    place(bottom + left, dx: w, line(start: (0pt, -m), end: (0pt, 0pt), stroke: s))
    place(top + left, dy: h, line(start: (0pt, 0pt), end: (m, 0pt), stroke: s))
    place(top + right, dy: h, line(start: (-m, 0pt), end: (0pt, 0pt), stroke: s))
    place(top + left, dx: w - m / 2, dy: h, line(start: (0pt, 0pt), end: (m, 0pt), stroke: s))
    place(top + left, dx: w, dy: h - m / 2, line(start: (0pt, 0pt), end: (0pt, m), stroke: s))
  }
  set page(paper: "us-letter", margin: 0pt, background: marks)
  let cell(body) = block(width: w, height: h, inset: 0.3in, body)
  let sheets = calc.ceil(cards.len() / 4)
  for s in range(sheets) {
    if s > 0 { pagebreak() }
    let group = cards.slice(s * 4, calc.min(cards.len(), s * 4 + 4))
    let at(i) = if i < group.len() { group.at(i) } else { none }
    grid(columns: (w, w), rows: (h, h), ..range(4).map(i => { let c = at(i); if c != none { cell(front(c)) } else { cell([]) } }))
    pagebreak()
    // Backs: left and right swapped so each lines up behind its front when flipped on the long edge.
    grid(columns: (w, w), rows: (h, h), ..(1, 0, 3, 2).map(i => { let c = at(i); if c != none { cell(back(c, checks)) } else { cell([]) } }))
  }
}
