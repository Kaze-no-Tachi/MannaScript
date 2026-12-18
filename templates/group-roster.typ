#import "common.typ": *
#let data = json("data.json")
#show: setup

#letterhead(data.church)
#v(10pt)
#heading(level: 1)[#data.name]
#text(fill: muted)[#data.kind#if data.meets != "" [ · Meets #data.meets] · #data.people.len() people · #data.date]
#v(10pt)

#let cell(p) = if data.photos {
  (
    if p.photo != none { box(clip: true, radius: 4pt, image(p.photo, width: 0.55in, height: 0.55in, fit: "cover")) } else { box(width: 0.55in, height: 0.55in, fill: parchment, radius: 4pt, align(center + horizon, text(fill: muted)[#p.initials])) },
  )
} else { () }

#table(
  columns: if data.photos { (auto, 1.6fr, auto, 1.3fr, auto, 1.6fr) } else { (1.6fr, auto, 1.3fr, auto, 1.6fr) },
  stroke: (x, y) => if y > 0 { (top: 0.5pt + line-color) },
  inset: (x: 5pt, y: 6pt),
  align: horizon,
  table.header(..if data.photos { ([],) } else { () }, [*Name*], [*Role*], [*Household*], [*Phone*], [*Email*]),
  ..data.people.map(p => (..cell(p), [*#p.name*], p.role, p.household, p.phone, text(size: 9pt, p.email))).flatten()
)
