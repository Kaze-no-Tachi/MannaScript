#import "common.typ": *
#let data = json("data.json")
#show: setup

#align(center + horizon)[
  #if not name-instead [
    #mark(size: 96pt)
    #v(16pt)
  ]
  #text(size: 30pt, fill: ink)[#data.church.name]
  #let tag = data.church.at("tagline", default: "")
  #if tag != none and tag != "" [
    #v(2pt)
    #text(size: 13pt, style: "italic", fill: blue)[#tag]
  ]
  #v(10pt)
  #text(size: 17pt, style: "italic", fill: blue)[Pictorial Directory]
  #v(6pt)
  #text(size: 11pt, fill: muted)[#data.date]
  #v(18pt)
  #let place = (data.church.address, church-place(data.church)).filter(x => x != none and x != "").join(" · ")
  #if place != "" [#text(size: 11pt)[#place] \ ]
  #if data.church.phone != "" [#text(size: 11pt)[#data.church.phone] \ ]
  #let times = data.church.at("serviceTimes", default: ())
  #if times.len() > 0 [
    #v(10pt)
    #for t in times [#text(size: 11pt)[#t] \ ]
  ]
  #if data.church.pastorName != "" [
    #v(10pt)
    #text(size: 11pt, fill: muted)[Pastor] \
    #text(size: 13pt, fill: ink)[#data.church.pastorName]
  ]
]

#pagebreak()
#set page(header: context {
  set text(size: 8pt, fill: muted)
  [#church-short · Pictorial directory]
  h(1fr)
  data.date
}, footer: context {
  set text(size: 8pt, fill: muted)
  [#church-short · Pictorial directory]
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
    // The street may wrap; "City, ST ZIP" (the last line) stays together.
    for (i, l) in h.address.enumerate() {
      linebreak()
      if i == h.address.len() - 1 { box(text(size: 8.5pt, fill: muted)[#l]) } else { text(size: 8.5pt, fill: muted)[#l] }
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
