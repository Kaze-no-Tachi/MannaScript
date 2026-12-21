// Letters (letters.md): the church letterhead, the date, the name and address placed for a #10 window
// envelope (unless the church turned that off), the greeting, the body, the closing and signature, and
// an optional P.S. One letter after another, each starting on a new page. A long body flows on to a
// second page; the type never shrinks. The address box comes from src/lib/letters.ts (data.layout),
// where its fit inside the window is tested.
#import "common.typ": *
#let data = json("data.json")
#show: setup
#set text(size: 11pt)
#set par(leading: 0.62em, spacing: 1.05em)
#let L = data.layout
#let mt = 0.8in
#let ml = 0.85in

#let line-runs(line) = for r in line { if r.bold { strong(r.text) } else { r.text } }
#let paragraph(p) = par(for (i, line) in p.lines.enumerate() {
  if i > 0 { linebreak() }
  line-runs(line)
})
#let address(lines) = {
  set par(leading: 0.45em, spacing: 0pt)
  for (i, l) in lines.enumerate() {
    if i > 0 { linebreak() }
    l
  }
}

#for (i, l) in data.letters.enumerate() {
  if i > 0 { pagebreak() }
  if data.window {
    // Everything above the greeting sits in a block as tall as the bottom of the address box, so the
    // name and address land in the window wherever the letterhead ends.
    block(width: 100%, height: (L.top + L.height) * 1in - mt + 0.25in, spacing: 0pt, {
      place(top + left, dx: L.left * 1in - ml, dy: L.top * 1in - mt, block(width: L.width * 1in, height: L.height * 1in, clip: true, address(l.address)))
      letterhead(data.church)
      v(6pt)
      align(right, l.date)
    })
  } else {
    letterhead(data.church)
    v(10pt)
    align(right, l.date)
    v(8pt)
    address(l.address)
    v(18pt)
  }
  par(l.greeting)
  for p in l.body { paragraph(p) }
  v(6pt)
  block(breakable: false, {
    par(l.closing)
    if l.signature.image != none {
      v(2pt)
      image(l.signature.image, height: 0.55in)
      v(-2pt)
    } else {
      v(26pt)
    }
    l.signature.name
    if l.signature.title != "" {
      linebreak()
      text(fill: muted)[#l.signature.title]
    }
  })
  if l.ps != "" {
    v(12pt)
    par[P.S. #l.ps]
  }
}
