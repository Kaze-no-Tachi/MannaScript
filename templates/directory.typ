#import "common.typ": *
#let data = json("data.json")
#show: setup

#align(center + horizon)[
  #mark(size: 72pt)
  #v(14pt)
  #text(size: 30pt, fill: ink)[#data.church.name]
  #v(4pt)
  #text(size: 17pt, style: "italic", fill: blue)[Pictorial Directory]
  #v(10pt)
  #text(size: 11pt, fill: muted)[#data.date]
]

#pagebreak()
#set page(footer: context {
  set text(size: 8pt, fill: muted)
  [#data.church.name · Pictorial directory]
  h(1fr)
  counter(page).display()
})

#grid(
  columns: (1fr, 1fr, 1fr),
  column-gutter: 16pt,
  row-gutter: 18pt,
  ..data.households.map(h => block(breakable: false, width: 100%, {
    if h.photo != none {
      image(h.photo, width: 100%, height: 1.75in, fit: "cover")
    } else {
      rect(width: 100%, height: 1.75in, fill: parchment, stroke: none,
        align(center + horizon, text(size: 26pt, fill: rgb("#C9BFA8"))[#h.initials]))
    }
    v(5pt)
    text(size: 12pt, fill: ink)[#h.name]
    linebreak()
    text(size: 9pt)[#h.people.join(", ")]
    for l in h.address {
      linebreak()
      text(size: 8.5pt, fill: muted)[#l]
    }
    if h.phone != none {
      linebreak()
      text(size: 8.5pt, fill: muted)[#h.phone]
    }
    if h.at("tags", default: ()).len() > 0 {
      linebreak()
      text(size: 8pt, fill: gold)[#h.tags.join(" · ")]
    }
  }))
)
