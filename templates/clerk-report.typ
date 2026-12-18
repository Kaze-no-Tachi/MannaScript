#import "common.typ": *
#let data = json("data.json")
#show: setup

#letterhead(data.church)
#v(12pt)
#heading(level: 1)[Annual clerk's report, #data.year]
#text(fill: muted)[Prepared #data.date]
#v(10pt)

#let row(label, n) = (label, align(right, str(n)))
#table(
  columns: (1fr, auto),
  stroke: (x, y) => if y > 0 { (top: 0.5pt + line-color) },
  inset: (x: 6pt, y: 7pt),
  table.header([*On the roll, January 1*], align(right)[*#data.rollAtStart*]),
  ..data.received.map(r => row([Received #r.label], r.count)).flatten(),
  [*Total received*], align(right)[*#data.totalReceived*],
  ..data.dismissed.map(r => row([#r.label], r.count)).flatten(),
  [*Total dismissed*], align(right)[*#data.totalDismissed*],
  [*Net change*], align(right)[*#data.netText*],
  [*On the roll, December 31*], align(right)[*#data.rollAtEnd*],
  ..if data.baptismsHere != none { ([Baptisms here], align(right)[#data.baptismsHere]) } else { () }
)

#v(12pt)
#for group in data.received + data.dismissed {
  if group.names.len() > 0 {
    heading(level: 2, group.title)
    for n in group.names [
      - #n.name, #n.dateText#if n.church != none [ (#n.church)]
    ]
    v(6pt)
  }
}

#v(18pt)
#signature("Church Clerk" + if data.church.clerkName != "" [, #data.church.clerkName] else [])
