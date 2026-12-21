// Visit sheets: one stop per half-letter sheet, two to a landscape letter page, one side only. Cut once
// down the middle. Top half: who and where, in big print. Bottom half: the visit report to fill in by
// hand, and a QR code to a visit link that works without signing in until the time printed under it.
// Body text at least 12 pt; the name at least 20 pt. Never notes or giving; spiritual status only when
// the printer has spiritual.view (the server leaves it out otherwise).
#import "common.typ": *
#let data = json("data.json")
#set text(font: "Libre Caslon Text", size: 12pt, fill: slate, lang: "en")
#set par(leading: 0.5em)

#let label(t) = text(size: 12pt, fill: muted)[#t]

#let stop-half(s) = {
  if name-instead { text(size: 12pt, fill: muted)[#church-short] } else {
    grid(columns: (auto, 1fr), column-gutter: 8pt, align: horizon,
      mark(size: 22pt, bw: true), text(size: 12pt, fill: muted)[#church-short])
  }
  v(6pt)
  text(size: 22pt, fill: black)[#s.name]
  if s.household.len() > 1 {
    linebreak()
    text(size: 12pt)[Household: #s.household.join(", ")]
  }
  v(6pt)
  if s.address.len() > 0 {
    text(size: 16pt, fill: black)[#s.address.join("\n")]
  } else {
    label[No address on file]
  }
  if s.phones.len() > 0 {
    linebreak()
    text(size: 14pt, fill: black)[#s.phones.join("   ")]
  }
  v(6pt)
  text(size: 12pt)[*#s.reason*#if s.assignment != none and s.assignment != "" [: #s.assignment]]
  linebreak()
  if s.lastVisit != none {
    text(size: 12pt)[Last visit #s.lastVisit.dateText#if s.lastVisit.workers != "" [ by #s.lastVisit.workers]#if s.lastVisit.outcomes != "" [: #s.lastVisit.outcomes]]
  } else {
    text(size: 12pt)[Not visited yet#if s.firstVisitText != none [; first came #s.firstVisitText]]
  }
  if s.spiritual != none {
    linebreak()
    text(size: 12pt)[#s.spiritual]
  }
}

#let report-half(s, checks) = {
  line(length: 100%, stroke: 0.6pt + slate)
  v(4pt)
  grid(columns: (1fr, auto), align: horizon, text(size: 14pt, fill: black)[Visit report], text(size: 12pt, fill: muted)[#s.name])
  v(6pt)
  let blank(k) = grid(columns: (auto, 1fr), column-gutter: 5pt, align: bottom, label(k), line(length: 100%, stroke: 0.5pt + muted))
  grid(columns: (1fr, 1.5fr), column-gutter: 10pt, blank("Date"), blank("Who went"))
  v(8pt)
  grid(columns: (1fr, 1fr), row-gutter: 6pt, column-gutter: 8pt,
    ..checks.map(k => grid(columns: (auto, 1fr), column-gutter: 5pt, align: horizon, box(width: 10pt, height: 10pt, stroke: 0.7pt + slate), text(size: 12pt)[#k])))
  v(6pt)
  grid(columns: (1fr, auto), column-gutter: 10pt,
    {
      label("Notes and next step")
      for i in range(3) { v(17pt); line(length: 100%, stroke: 0.5pt + muted) }
    },
    {
      align(center, {
        link(s.qrUrl, image(s.qrFile, width: 1.05in))
        block(width: 1.3in, text(size: 12pt, fill: muted)[#s.qrLabel])
        if s.qrUntil != "" { block(width: 1.3in, text(size: 9pt, fill: muted)[#s.qrUntil]) }
      })
    })
}

#let w = 5.5in
#let h = 8.5in
// A dashed cut line down the middle of the page.
#set page(width: 11in, height: 8.5in, margin: 0pt,
  background: place(top + left, dx: w, line(start: (0pt, 0.2in), end: (0pt, h - 0.2in), stroke: (paint: rgb("#B8BEC7"), thickness: 0.5pt, dash: "dashed"))))

#let cell(s) = block(width: w, height: h, inset: (x: 0.4in, y: 0.35in), {
  block(height: 50%, stop-half(s))
  report-half(s, data.checks)
})

#let sheets = data.sheets
#for p in range(calc.ceil(sheets.len() / 2)) {
  if p > 0 { pagebreak() }
  let a = sheets.at(p * 2)
  let b = if p * 2 + 1 < sheets.len() { sheets.at(p * 2 + 1) } else { none }
  grid(columns: (w, w), rows: (h,), cell(a), if b != none { cell(b) } else { block(width: w, height: h) })
}
