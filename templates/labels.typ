// Mailing labels on Avery 5160: 30 to a US letter sheet, 3 across and 10 down, each 2 5/8 by 1 inch.
// The measurements come from src/lib/labels.ts (data.layout), where the layout is tested.
#let data = json("data.json")
#let L = data.layout
#set page(width: L.pageWidth * 1in, height: L.pageHeight * 1in, margin: (top: L.marginTop * 1in, left: L.marginLeft * 1in, right: 0in, bottom: 0in))
#set text(font: "Libre Caslon Text", size: 9.5pt, fill: rgb("#1B2430"))
#set par(leading: 0.35em)

#for (i, sheet) in data.sheets.enumerate() {
  if i > 0 { pagebreak() }
  grid(
    columns: (L.labelWidth * 1in,) * L.columns,
    rows: (L.labelHeight * 1in,) * L.rows,
    column-gutter: L.gutter * 1in,
    ..sheet.map(l => box(width: 100%, height: 100%, inset: (x: 0.14in, y: 0.1in), clip: true, align(horizon, {
      text(weight: "bold")[#l.name]
      for line in l.lines { linebreak(); line }
    })))
  )
}
