# Documents on people and households, and letters kept as PDFs

Let the office attach files to a person or a household (a letter of transfer that came in, a baptism certificate, a signed form, a scanned card), and keep every letter MannaScript makes as a PDF in the same place. This changes one earlier decision: letters were never stored as PDFs; now each one is. Run after the letters snapshot fix if it hasn't landed (letter_log keeps the merged values), or include it. No em dashes in any UI text.

## Storage: Cloudflare R2, with local as the fallback

- **One storage layer** (`src/lib/server/storage.ts`) with two backends: `r2` (S3-compatible, using `@aws-sdk/client-s3` against the R2 endpoint) and `local` (a `files` volume at `/data/files`, for self-hosters and tests). Chosen by settings: `FILES_STORAGE=r2|local`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_FILES_BUCKET`. Add them to `.env.example`, both compose files, DEPLOY.md and the Dokploy notes. Without R2 settings it uses local.
- **Its own bucket,** `mannascript-files` (private, no public access, no custom domain), separate from the backup bucket. The R2 API token is scoped to Object Read and Write on that one bucket.
- **Objects are named by a random id** under `documents/`, never by the uploaded name, and are written with their SHA-256. Files are always streamed **through MannaScript** after the permission check and audit entry, never by a public or presigned link, so every open is checked and logged.
- **Photos** move to the same layer (`photos/`), with a one-time `pnpm files:migrate` command that copies the existing photos volume into R2, checks each by hash, and reports; the photos volume stays until someone removes it by hand.
- **Backups:** R2 has no undo, so a nightly job copies new and changed objects to the off-site backup bucket under `files/` (incremental, by hash; deletions follow the 30-day purge). The Backups page shows the last copy and its object count. On `local`, the nightly backup adds a `files` archive beside the database dump as before.
- A `document` table: id, person or household, title, category, original file name, content type, size, SHA-256, storage key, `source` (`upload`, `letter` or `letter_of_transfer`), the letter log id when it's a letter, visibility, uploaded by and when, soft delete. Audited.

## Storage page (Settings, Storage; `admin.settings`)

One page that answers "how much are we using and what will it cost":

- **Now:** database size (`pg_database_size`), documents (count and bytes, by category), photos (count and bytes), local backups on the server (count and bytes), off-site backup copies (count and bytes, from the bucket listing, cached daily), and the server's disk (used and free for the volumes MannaScript writes to) as a bar.
- **Growth:** bytes added per month for the last 6 months (from document and photo dates, and backup sizes), and a projection: "At this rate: about 1.4 GB more in a year."
- **R2 estimate:** total GB-months stored in R2 (files plus off-site backups) against Cloudflare's free 10 GB-month, and above that the cost at $0.015 per GB-month, for this month and projected for a year. Show the rates used and the date they were set, and keep them in one constant with a comment to check https://developers.cloudflare.com/r2/pricing/ when they change. Operations are well inside the free tier for a church and are shown as a count, not a cost.
- **Warnings** (also an admin badge on Settings): server disk over 80% used, a single upload category growing much faster than usual, or the R2 estimate leaving the free tier. Wording says what to do ("Move files to R2" when on local, "Delete old local backups" when backups fill the disk).
- A nightly job records the numbers so the growth chart doesn't have to scan everything on each visit.

## Uploading

- A **Documents** section on person and household pages (open by default, like the others): a list of title, category, date, size and who added it, newest first, sortable; each opens or downloads.
- **Add a document:** a drop zone or "Choose a file", a title (filled from the file name, editable), a category (Letter, Certificate, Form, Correspondence, Other; editable list in Settings), and visibility. Several files at once.
- **Allowed:** PDF, JPEG, PNG, HEIC (converted to JPEG on upload), up to 20 MB each. Check the real type by its first bytes, not the name. Strip image metadata (location) from photos on upload. A PDF with JavaScript or embedded files is refused with a plain message.
- **A line under the drop zone:** "Don't upload ID cards, Social Security numbers or bank details."
- **Phone friendly:** on a phone, "Add a document" offers the camera, so a paper form can be photographed and filed.

## Who sees what

- **Visibility per document:** People (anyone with `people.view`, the default), Leaders (`prayer.leaders` or a new `documents.leaders` if prayer isn't built yet), or Pastor only (`pastoral.view`).
- Upload and delete need `people.edit` (Pastor only documents need `pastoral.view` too). Delete is a soft delete with a reason; files are purged 30 days after deletion by a nightly job, and the purge is audited.
- **Every open and download is audited** (who, which document). Files are served with `Content-Disposition`, `X-Content-Type-Options: nosniff`, a sandboxing `Content-Security-Policy`, and `Cache-Control: private, no-store`.
- Documents never go through the MCP, visit links, passes or the Without Ceasing bridge. Custom reports can count documents by category but never open them.

## Letters become documents

- When a letter is **printed** (the PDF is first made) or **emailed**, save that exact PDF as a document on the person, or on the household for a household letter: title "First-time visitor letter, Dec 21, 2026", category Letter, source `letter`, linked to its letter log entry, visibility People.
- A batch saves one document per letter (one per household by default), not the combined batch PDF.
- The person's Letters list and the Documents section both open the stored PDF. Reprinting opens the stored file; the snapshot rebuild stays only as a fallback for letters made before this change (and saves the rebuilt PDF so it's kept from then on).
- The letter of transfer, when printed or sent, is saved the same way (category Letter, source `letter_of_transfer`).
- Contribution statements are **not** saved here: they stay in Statements, which already keeps each run, and giving stays behind `giving.view`.

## Checks

- Unit: the R2 estimate (under, at and over the free 10 GB-month), the yearly projection; type sniffing (a .pdf that is really an exe is refused), HEIC conversion, metadata stripped, PDF with JavaScript refused, visibility filtering.
- Integration: upload, open, download and delete are audited; a Leaders document is 403 for a member-level role; purge after 30 days; backup and restore include files. Run the storage tests against both backends (local, and R2 through a local S3-compatible test server such as MinIO in the test stack); the photo migration copies and verifies every file.
- Playwright: upload a PDF to a household, see it listed; print a first-time visitor letter and find its PDF under the person's Documents; batch letters to three households and find one PDF on each.
- DECISIONS.md: "Letters are now kept as PDFs in the person's or household's Documents; uploaded documents carry a visibility and every open is audited (December 2026)."
