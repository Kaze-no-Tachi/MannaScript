# MannaScript brand

**Mark: the church book.** An open record book with one grain of manna (the gold dot) above the gutter.

**Tagline:** "The church book, kept for your generations." From Exodus 16:33: "Take a pot, and put an omer full of manna therein, and lay it up before the LORD, to be kept for your generations."

## Files

| File | Use |
| --- | --- |
| `logo-mark.svg` | Mark at 48 px and up (has the ruled lines) |
| `logo-mark-small.svg` | Mark under 48 px (heavier strokes, no ruled lines) |
| `favicon.svg` | Browser tab icon |
| `logo-lockup.svg` | Mark + wordmark on light backgrounds |
| `logo-lockup-dark.svg` | Mark + wordmark on deep ink |
| `tokens.json`, `tokens.css` | Colors, fonts, radii for the app |

The lockups set the wordmark as live text in Libre Caslon Text. Convert the text to outlines before sending a lockup to a printer.

## Wordmark

"Manna" upright in deep ink (#14304D), "Script" italic in ink blue (#1F4E79), Libre Caslon Text. One word, no space.

## Color rules

- Manna gold (#B07A1F) is for the logo dot and graphic marks only. It is too light for text; use gold text (#8A5E12) for small gold words.
- Ink blue is the one action color in the app. Status colors (good, warn, neutral) are only for status chips.
- Parchment is for printed pieces (statements, letters, directory) and brand surfaces, not app backgrounds.

## Type

- **Libre Caslon Text** (Google Fonts): wordmark and printed output.
- **Inter** (Google Fonts): the whole app UI.

Self-hosted installs must bundle both fonts locally (no Google Fonts calls at runtime).
