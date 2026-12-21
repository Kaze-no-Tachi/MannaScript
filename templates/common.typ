// Shared look for printed pieces. Each piece carries the church's own logo, name and colors from
// Settings > Church details > Branding, falling back to MannaScript's book mark, ink and blue when
// nothing is set. Body text always stays near black.
#let _data = json("data.json")
#let _brand = json("brand.json")
#let _church = if type(_data) == dictionary {
  if "church" in _data { _data.church } else if "settings" in _data and type(_data.settings) == dictionary and "church" in _data.settings { _data.settings.church } else { (:) }
} else { (:) }
#let _str(k) = { let v = _church.at(k, default: ""); if v == none { "" } else { v } }
#let _color(k, fallback) = { let v = _str(k); if v == "" { rgb(fallback) } else { rgb(v) } }

#let ink = _color("primaryColor", "#14304D")
#let blue = _color("accentColor", "#1F4E79")
#let gold = rgb("#8A5E12")
#let slate = rgb("#1B2430")
#let muted = rgb("#5B6573")
#let line-color = rgb("#E3E6EB")
#let parchment = rgb("#F7F3EA")
#let church-short = { let s = _str("shortName"); if s == "" { _str("name") } else { s } }

#let setup(doc) = {
  set page(paper: "us-letter", margin: (x: 0.85in, y: 0.8in))
  set text(font: "Libre Caslon Text", size: 10.5pt, fill: slate, lang: "en")
  set par(leading: 0.7em)
  show heading: set text(font: "Libre Caslon Text", fill: ink, weight: "regular")
  show heading.where(level: 1): set text(size: 22pt)
  show heading.where(level: 2): set text(size: 14pt)
  doc
}

// True when the church's only logo is light (it would vanish on white paper) and no logo for white paper
// was uploaded: the church name in the primary color stands in for it. Pieces that already print the name
// beside the logo (letterhead, directory cover, visit sheet) then leave the logo out.
#let name-instead = _brand.at("nameInstead", default: false)

// The church's logo for white paper, or MannaScript's book mark when none is set. bw: the 1-bit copy for
// cheap printing.
#let mark(size: 28pt, bw: false) = {
  if name-instead { return box(text(size: size * 0.45, fill: ink)[#church-short]) }
  let f = if bw and _brand.logoBw != none { _brand.logoBw } else { _brand.logo }
  if f != none { box(image(f, height: size)) } else { box(image("mark.svg", height: size)) }
}

#let _join(..xs) = xs.pos().filter(x => x != none and x != "").join(" · ")
#let church-place(church) = {
  let st = (church.at("state", default: ""), church.at("zip", default: "")).filter(x => x != none and x != "").join(" ")
  (church.at("city", default: ""), st).filter(x => x != none and x != "").join(", ")
}

#let letterhead(church, bw: false) = {
  let cells = if name-instead { () } else { (mark(size: 40pt, bw: bw),) }
  grid(columns: if name-instead { (1fr,) } else { (auto, 1fr) }, column-gutter: 12pt, align: (horizon, horizon),
    ..cells,
    {
      text(size: 18pt, fill: ink)[#church.name]
      let tag = church.at("tagline", default: "")
      if tag != none and tag != "" {
        linebreak()
        text(size: 10pt, style: "italic", fill: blue)[#tag]
      }
      let place = _join(church.address, church-place(church))
      if place != "" {
        linebreak()
        text(size: 9.5pt, fill: muted)[#place]
      }
      let contact = _join(church.phone, church.at("email", default: ""), church.at("website", default: ""))
      if contact != "" {
        linebreak()
        text(size: 9.5pt, fill: muted)[#contact]
      }
    }
  )
  v(4pt)
  line(length: 100%, stroke: 0.8pt + blue)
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
