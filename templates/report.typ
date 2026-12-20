// Any report (reports.md): the church's letterhead, the report's name and date range, an optional
// chart, then one table (grouped, with group and overall totals when the report has them) and page
// numbers. Every cell arrives as text already formatted by the server; `right` marks number columns.
#import "common.typ": *
#let data = json("data.json")
#show: setup
#set page(
  flipped: data.landscape,
  margin: if data.landscape { (x: 0.6in, y: 0.7in) } else { (x: 0.75in, y: 0.75in) },
  footer: context [
    #set text(size: 8.5pt, fill: muted)
    #data.title#if data.rangeText != "" [ · #data.rangeText]
    #h(1fr)
    Page #counter(page).display() of #counter(page).final().first()
  ],
)

#letterhead(data.church)
#v(8pt)
#heading(level: 1)[#data.title]
#text(fill: muted)[#data.subtitleLine]
#if data.note != "" { v(4pt); text(style: "italic")[#data.note] }
#if data.hiddenText != "" { v(4pt); text(size: 9pt, fill: muted)[#data.hiddenText] }
#v(8pt)

#for c in data.charts {
  block(breakable: false, {
    text(size: 10pt, weight: "bold", fill: ink)[#c.title]
    v(2pt)
    image(c.file, width: 100%)
  })
  v(6pt)
}

#let cols = data.columns
#let cell(c, v) = if c.right { align(right, v) } else { v }
#let size = if cols.len() > 8 { 8pt } else if cols.len() > 5 { 9pt } else { 10pt }
#set text(size: size)
#let widths = cols.map(c => if c.right { auto } else { 1fr })
#let head = cols.map(c => cell(c, strong(c.label)))
#let line-of(r) = cols.enumerate().map(((i, c)) => cell(c, r.at(i)))
#let total-of(label, t) = cols.enumerate().map(((i, c)) => {
  if i == 0 { strong(label) } else { cell(c, strong(t.at(i))) }
})

#table(
  columns: widths,
  stroke: (x, y) => if y > 0 { (top: 0.5pt + line-color) },
  inset: (x: 4pt, y: 4.5pt),
  table.header(repeat: true, ..head),
  ..if data.groups.len() > 0 {
    data.groups.map(g => (
      table.cell(colspan: cols.len(), fill: parchment, inset: (x: 4pt, y: 5pt), strong(g.label + " (" + str(g.count) + ")")),
      ..g.rows.map(line-of).flatten(),
      ..if g.totals != none { total-of("Total", g.totals) } else { () },
    )).flatten()
  } else {
    data.rows.map(line-of).flatten()
  },
  ..if data.totals != none { total-of(data.totalsLabel, data.totals) } else { () },
)
#v(4pt)
#text(size: 8.5pt, fill: muted)[#data.footnote]
