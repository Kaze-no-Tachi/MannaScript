#import "common.typ": *
#let data = json("data.json")
#show: setup

#letterhead(data.church)
#v(10pt)
#heading(level: 1)[Sunday school report]
#text(fill: muted)[#data.dateText · #data.reported of #data.classCount classes reported]
#v(8pt)

// Numbers are text already ("" when a class did not report), so a missing report is a blank, not a zero.
#let num(v) = align(right, v)
#let head = ([*Class*], num[*Enrolled*], num[*Present*], num[*Visitors*], num[*Bibles*], num[*Offering*], num[*Last week*], num[*Last year*])
#let row(c) = (c.name, num(c.enrolled), num(c.present), num(c.visitors), num(c.bibles), num(c.offering), num(c.lastWeek), num(c.lastYear))
#let total(label, t) = (strong(label), num(strong(t.enrolled)), num(strong(t.present)), num(strong(t.visitors)), num(strong(t.bibles)), num(strong(t.offering)), num(strong(t.lastWeek)), num(strong(t.lastYear)))

#for dep in data.departments {
  heading(level: 2, dep.name)
  table(
    columns: (1.8fr, auto, auto, auto, auto, auto, auto, auto),
    stroke: (x, y) => if y > 0 { (top: 0.5pt + line-color) },
    inset: (x: 5pt, y: 5pt),
    table.header(..head),
    ..dep.classes.map(row).flatten(),
    ..total("Department total", dep.totals)
  )
  v(6pt)
}

#v(4pt)
#block(fill: parchment, inset: 8pt, radius: 4pt, width: 100%, table(
  columns: (1.8fr, auto, auto, auto, auto, auto, auto, auto),
  stroke: none,
  inset: (x: 5pt, y: 4pt),
  table.header(..head),
  ..total("Church total", data.totals)
))
#v(6pt)
#text(size: 9pt, fill: muted)[Last week is #data.lastWeekText; last year is #data.lastYearText. The class offering is for this report; the money is counted with the church offering.]
