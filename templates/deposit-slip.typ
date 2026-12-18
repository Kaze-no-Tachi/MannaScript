#import "common.typ": *
#let data = json("data.json")
#show: setup

#letterhead(data.church)
#v(10pt)
#heading(level: 1)[Deposit slip]
#text(fill: muted)[#data.dateText#if data.account != "" [ · #data.account] · #data.status]
#v(10pt)

#table(
  columns: (1fr, auto),
  stroke: (x, y) => if y > 0 { (top: 0.5pt + line-color) },
  inset: (x: 6pt, y: 6pt),
  [*Currency and coin*], align(right)[*#money(data.cashCents)*],
  [*Checks (#data.checks.len())*], align(right)[*#money(data.checkCents)*],
  [*Total deposit*], align(right)[*#money(data.totalCents)*],
)

#v(8pt)
#heading(level: 2)[Checks]
#table(
  columns: (auto, 1fr, auto),
  stroke: (x, y) => if y > 0 { (top: 0.5pt + line-color) },
  inset: (x: 6pt, y: 5pt),
  table.header([*\#*], [*Check no.*], align(right)[*Amount*]),
  ..data.checks.enumerate().map(((i, c)) => (str(i + 1), c.checkNumber, align(right, money(c.amountCents)))).flatten()
)

#v(8pt)
#heading(level: 2)[What is in this deposit]
#table(
  columns: (auto, 1fr, auto),
  stroke: (x, y) => if y > 0 { (top: 0.5pt + line-color) },
  inset: (x: 6pt, y: 5pt),
  ..data.items.map(i => (i.dateText, i.label, align(right, money(i.cents)))).flatten()
)

#v(16pt)
#grid(columns: (1fr, 1fr), column-gutter: 24pt, signature("Prepared by"), signature("Taken to the bank by"))
