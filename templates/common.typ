// Shared look for MannaScript printed pieces: Libre Caslon Text, brand ink colors, the church book mark.
#let ink = rgb("#14304D")
#let blue = rgb("#1F4E79")
#let gold = rgb("#8A5E12")
#let slate = rgb("#1B2430")
#let muted = rgb("#5B6573")
#let line-color = rgb("#E3E6EB")
#let parchment = rgb("#F7F3EA")

#let setup(doc) = {
  set page(paper: "us-letter", margin: (x: 0.85in, y: 0.8in))
  set text(font: "Libre Caslon Text", size: 10.5pt, fill: slate, lang: "en")
  set par(leading: 0.7em)
  show heading: set text(font: "Libre Caslon Text", fill: ink, weight: "regular")
  show heading.where(level: 1): set text(size: 22pt)
  show heading.where(level: 2): set text(size: 14pt)
  doc
}

#let mark(size: 28pt) = box(image("mark.svg", height: size))

#let letterhead(church) = {
  grid(columns: (auto, 1fr), column-gutter: 12pt, align: (horizon, horizon),
    mark(size: 40pt),
    {
      text(size: 18pt, fill: ink)[#church.name]
      if church.address != "" or church.city != "" {
        linebreak()
        text(size: 9.5pt, fill: muted)[#(church.address, church.city).filter(x => x != "").join(" · ")]
      }
      if church.phone != "" {
        linebreak()
        text(size: 9.5pt, fill: muted)[#church.phone]
      }
    }
  )
  v(4pt)
  line(length: 100%, stroke: 0.6pt + line-color)
}

#let signature(label) = box(width: 2.6in, {
  v(28pt)
  line(length: 100%, stroke: 0.6pt + slate)
  text(size: 9.5pt, fill: muted)[#label]
})

// Cents to $1,234.56.
#let money(c) = {
  let neg = c < 0
  let v = calc.abs(c)
  let d = str(calc.quo(v, 100))
  let parts = ()
  while d.len() > 3 { parts.insert(0, d.slice(d.len() - 3)); d = d.slice(0, d.len() - 3) }
  parts.insert(0, d)
  (if neg { "-" } else { "" }) + "$" + parts.join(",") + "." + str(calc.rem(v, 100) + 100).slice(1)
}
