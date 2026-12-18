#import "common.typ": *
#let data = json("data.json")
#show: setup
#set page(margin: (x: 0.7in, y: 0.7in), footer: context {
  set text(size: 8pt, fill: muted)
  [#data.church.name · Visitation sheet · #data.date]
  h(1fr)
  counter(page).display()
})

#let tick(label) = box[#box(width: 7pt, height: 7pt, stroke: 0.5pt + muted, baseline: 0pt) #label]

#let entry(e) = block(breakable: false, width: 100%, inset: (y: 8pt), stroke: (bottom: 0.5pt + line-color), {
  grid(columns: (1fr, 1fr), column-gutter: 14pt,
    {
      text(size: 12pt, fill: ink)[#e.names]
      for l in e.address { linebreak(); text(size: 9.5pt)[#l] }
      if e.phone != "" { linebreak(); text(size: 9.5pt)[#e.phone] }
    },
    {
      set text(size: 9pt)
      if e.firstVisit != "" [First visit: #e.firstVisit \ ]
      [Last contact: #e.lastContact]
      if e.nextStep != "" [ \ Next step: #e.nextStep]
    }
  )
  v(4pt)
  text(size: 8.5pt, fill: muted, ("Visited", "Not home", "Left a card", "Gospel presented", "Saved", "Prayed with").map(tick).join(h(10pt)))
  v(6pt)
  for i in range(3) { line(length: 100%, stroke: 0.4pt + rgb("#C9CED6")); v(14pt) }
})

#letterhead(data.church)
#v(6pt)
= Visitation sheet
#text(fill: muted)[#data.date#if data.area != "" [ · ZIP #data.area]]
#v(8pt)

#if data.groups.len() == 0 [
  Nobody is assigned for follow-up#if data.area != "" [ in this area].
]

#for (i, g) in data.groups.enumerate() {
  if i > 0 { pagebreak() }
  heading(level: 2)[#g.assignee]
  text(size: 9pt, fill: muted)[#g.entries.len() #if g.entries.len() == 1 [stop] else [stops]]
  v(4pt)
  for e in g.entries { entry(e) }
}
