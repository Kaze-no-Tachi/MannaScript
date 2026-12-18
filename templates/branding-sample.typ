#import "common.typ": *
#let data = json("data.json")
#show: setup

#letterhead(data.church)
#v(14pt)
#heading(level: 1)[Print sample]
#text(fill: muted)[#data.dateText]
#v(8pt)
This page shows the church's logo, name and colors as they print on letters, statements, the directory and visitor cards. Body text, like this paragraph, always prints near black so it stays easy to read.
#v(8pt)
#heading(level: 2)[A section heading]
#line(length: 100%, stroke: 1pt + blue)
#v(4pt)
#table(
  columns: (1fr, auto),
  stroke: (x, y) => if y > 0 { (top: 0.5pt + line-color) },
  fill: (x, y) => if y == 0 { ink },
  inset: (x: 6pt, y: 6pt),
  table.header(text(fill: white)[*Table heading*], align(right, text(fill: white)[*Amount*])),
  [A row of a table], align(right)[\$12.00],
  [Another row], align(right)[\$345.67],
)
#v(10pt)
#if data.church.serviceTimes.len() > 0 [
  #heading(level: 2)[Service times]
  #for t in data.church.serviceTimes [#t \ ]
]
#v(10pt)
#grid(columns: (auto, auto), column-gutter: 24pt, align: horizon,
  [Logo in color: #mark(size: 48pt)], [For cheap printing: #mark(size: 48pt, bw: true)])
