#import "common.typ": *
#let data = json("data.json")
#show: setup
#let money(c) = {
  let neg = c < 0
  let v = calc.abs(c)
  let d = str(calc.quo(v, 100))
  let parts = ()
  while d.len() > 3 { parts.insert(0, d.slice(d.len() - 3)); d = d.slice(0, d.len() - 3) }
  parts.insert(0, d)
  (if neg { "-" } else { "" }) + "$" + parts.join(",") + "." + str(calc.rem(v, 100) + 100).slice(1)
}

#letterhead(data.church)
#v(10pt)
#heading(level: 1)[Deposit report]
#text(fill: muted)[#data.label · #data.dateText · #data.statusText]
#v(10pt)

#table(
  columns: (1fr, auto),
  stroke: (x, y) => if y > 0 { (top: 0.5pt + line-color) },
  inset: (x: 6pt, y: 6pt),
  [*Currency and coin*], align(right)[*#money(data.cashCents)*],
  [*Checks (#data.checks.len())*], align(right)[*#money(data.checkCents)*],
  [*Total deposit*], align(right)[*#money(data.cashCents + data.checkCents)*],
)
#if data.otherCents != 0 [#text(size: 9pt, fill: muted)[Other gifts recorded in this offering but not in the deposit: #money(data.otherCents).]]

#v(8pt)
#heading(level: 2)[Checks]
#table(
  columns: (auto, 1fr, auto),
  stroke: (x, y) => if y > 0 { (top: 0.5pt + line-color) },
  inset: (x: 6pt, y: 5pt),
  table.header([*Check no.*], [*From*], align(right)[*Amount*]),
  ..data.checks.map(c => (c.checkNumber, c.name, align(right, money(c.amountCents)))).flatten()
)

#v(8pt)
#heading(level: 2)[By fund]
#table(
  columns: (1fr, auto),
  stroke: (x, y) => if y > 0 { (top: 0.5pt + line-color) },
  inset: (x: 6pt, y: 5pt),
  ..data.byFund.map(f => (f.fundName, align(right, money(f.cents)))).flatten()
)

#v(16pt)
#grid(columns: (1fr, 1fr), column-gutter: 24pt,
  signature("Counted by " + data.openedBy),
  signature(if data.secondCounter != none { "Second counter " + data.secondCounter } else { "Second counter" })
)
