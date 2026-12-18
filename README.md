# MannaScript

The church book, kept for your generations.

MannaScript is web-based church management software for independent Baptist churches: the membership roll, salvation and baptism records, giving by envelope number, and (later) Sunday school. Churches can self-host it with Docker for free or use paid hosting.

## Status

Planning. Phase 1 (membership, access control, giving records, Servant Keeper import, Docker install) has not been built yet.

## What's here

| Path | What it is |
| --- | --- |
| `docs/PRD.md` | Product requirements, phases and decisions |
| `docs/data-model.png` | Core data model |
| `docs/mockups/` | Screen mockups as HTML (open in a browser) and PNG screenshots |
| `brand/` | Logo files, colors, fonts and brand rules |
| `prompts/phase-1-build.md` | The prompt that has Claude build and test phase 1 on its own |
| `CLAUDE.md` | Standing rules Claude Code reads automatically in this repo |

## Building phase 1

Open Claude Code at the root of this folder and paste the contents of `prompts/phase-1-build.md` (everything below the line).
