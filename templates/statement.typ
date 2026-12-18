#import "common.typ": *
#let data = json("data.json")
#let s = data.settings
#show: setup
#set page(footer: context {
  let name = query(selector(<stmt>).before(here())).last().value
  set text(size: 8.5pt, fill: muted)
  grid(columns: (1fr, auto), name + " · " + s.periodText, [Page #counter(page).display()])
})

#let rule-table(columns, ..cells) = table(
  columns: columns,
  stroke: (x, y) => if y > 0 { (top: 0.5pt + line-color) },
  inset: (x: 5pt, y: 5pt),
  ..cells
)
#let methodText(g) = if g.method == "check" { if g.checkNumber != none { "Check " + g.checkNumber } else { "Check" } } else if g.method == "cash" { "Cash" } else { "Other" }

#for (i, st) in data.statements.enumerate() {
  if i > 0 { pagebreak() }
  counter(page).update(1)
  [#metadata(st.name) <stmt>]
  letterhead(s.church)
  if data.preview {
    v(4pt)
    align(center, text(fill: gold, size: 11pt)[*Preview, not yet issued.* Gifts may still change before the statement is run.])
  }
  v(14pt)
  grid(columns: (1fr, auto),
    {
      [*#st.name*]
      for l in st.address [ \ #l]
    },
    align(right)[#s.issuedText#if st.envelope != none [ \ #text(fill: muted)[Envelope #st.envelope]]]
  )
  v(14pt)
  heading(level: 1)[#s.at("title", default: "Contribution statement")]
  if s.at("title", default: "Contribution statement") == "Contribution statement" { text(fill: muted)[#s.periodText] }
  v(4pt)
  if s.message != "" { par(s.message) }
  v(6pt)

  // Summary
  let summary = st.byFund.map(f => (f.fund, align(right, money(f.cents)))).flatten()
  rule-table((1fr, auto),
    ..summary,
    [*Total contributed*], align(right)[*#money(st.totalCents)*],
    ..if st.benefits.len() > 0 {(
      [Less the value of goods or services provided (below)], align(right)[#money(st.deductibleCents - st.totalCents)],
      [*Deductible contributions*], align(right)[*#money(st.deductibleCents)*],
    )} else { () }
  )

  if st.gifts.len() > 0 {
    v(8pt)
    heading(level: 2)[Contributions]
    rule-table((auto, 1fr, auto, auto),
      table.header([*Date*], [*Fund*], [*Method*], align(right)[*Amount*]),
      ..st.gifts.map(g => (g.dateText, g.fund, methodText(g), align(right, money(g.amountCents)))).flatten()
    )
  }

  if st.benefits.len() > 0 {
    v(8pt)
    heading(level: 2)[Payments for which goods or services were provided]
    rule-table((auto, 1fr, auto, auto, auto),
      table.header([*Date*], [*Goods or services*], align(right)[*Paid*], align(right)[*Est. value*], align(right)[*Deductible*]),
      ..st.benefits.map(b => (b.dateText, b.description + " (" + b.fund + ")", align(right, money(b.amountCents)), align(right, money(b.valueCents)), align(right, money(b.deductibleCents)))).flatten()
    )
    text(size: 9pt, fill: muted)[The deductible amount of each of these payments is limited to the amount paid over the church's good-faith estimate of the value of the goods or services provided (Internal Revenue Code sections 170(f)(8) and 6115).]
  }

  if st.noncash.len() > 0 {
    v(8pt)
    heading(level: 2)[Noncash gifts]
    rule-table((auto, auto, 1fr),
      table.header([*Date*], [*Fund*], [*Description*]),
      ..st.noncash.map(n => (n.dateText, n.fund, n.description)).flatten()
    )
    text(size: 9pt, fill: muted)[The church does not assign a value to noncash gifts. The donor is responsible for determining their value.]
  }

  v(10pt)
  block(fill: parchment, inset: 10pt, radius: 3pt, width: 100%, breakable: false)[
    #s.acknowledgment
    #if st.benefits.len() > 0 [ This does not apply to the payments listed under "Payments for which goods or services were provided," where the goods or services and the church's good-faith estimate of their value are shown.]
  ]
  v(12pt)
  block(breakable: false, {
    signature(if s.signerName != "" { s.signerName + if s.signerTitle != "" { ", " + s.signerTitle } else { "" } } else { s.signerTitle })
    linebreak()
    text(size: 9.5pt, fill: muted)[#s.church.name]
  })
}
