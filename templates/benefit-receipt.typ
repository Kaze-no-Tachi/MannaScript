#import "common.typ": *
#let data = json("data.json")
#show: setup

#letterhead(data.church)
#v(18pt)
#grid(columns: (1fr, auto),
  {
    [*#data.name*]
    for l in data.address [ \ #l]
  },
  align(right)[#data.date]
)
#v(14pt)
#heading(level: 1)[Receipt for your payment]
#v(4pt)
Thank you for your gift to #data.church.name.

#v(6pt)
#table(
  columns: (1fr, auto),
  stroke: (x, y) => if y > 0 { (top: 0.5pt + line-color) },
  inset: (x: 6pt, y: 6pt),
  [Date received], align(right)[#data.giftDateText],
  [Fund], align(right)[#data.fund],
  [Amount paid], align(right)[#money(data.amountCents)],
  [Goods or services provided (#data.benefit)], align(right)[#money(data.valueCents)],
  [*Deductible portion*], align(right)[*#money(data.deductibleCents)*],
)

#v(10pt)
#block(fill: parchment, inset: 10pt, radius: 3pt, width: 100%)[
  *Disclosure (Internal Revenue Code section 6115).* The amount of your contribution that is deductible for federal income tax purposes is limited to the excess of the money (and the value of any property) you contributed over the value of the goods or services provided by #data.church.name. For your payment of #money(data.amountCents), the church provided these goods or services: #data.benefit. The church's good-faith estimate of their value is #money(data.valueCents), so the deductible portion is #money(data.deductibleCents).
]

#v(8pt)
#text(size: 9.5pt, fill: muted)[Keep this receipt with your tax records. This payment will also appear, with this disclosure, on your year-end giving statement.#if data.envelope != "" [ Envelope #data.envelope.]]

#v(14pt)
#signature(data.signer)
