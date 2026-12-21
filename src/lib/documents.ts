/**
 * Documents on people and households (documents.md), the parts shared by the server, the pages and the tests.
 * Safe to import on the client.
 */

export const VISIBILITIES = ['people', 'leaders', 'pastor'] as const;
export type Visibility = (typeof VISIBILITIES)[number];

export const VISIBILITY_LABEL: Record<Visibility, string> = {
	people: 'People',
	leaders: 'Leaders',
	pastor: 'Pastor only'
};

export const VISIBILITY_HINT: Record<Visibility, string> = {
	people: 'Anyone who can see people',
	leaders: 'Leaders only (roles with “Open documents marked for leaders”)',
	pastor: 'Only those who can read pastoral notes'
};

export const DEFAULT_CATEGORIES = ['Letter', 'Certificate', 'Form', 'Correspondence', 'Other'];

/** Biggest upload, per file. */
export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;

/** What the file chooser offers. The server checks the real type by its first bytes. */
export const ACCEPT = 'application/pdf,image/jpeg,image/png,image/heic,image/heif,.pdf,.jpg,.jpeg,.png,.heic,.heif';

export const SOURCE_LABEL: Record<string, string> = {
	upload: 'Uploaded',
	letter: 'Letter',
	letter_of_transfer: 'Letter of transfer'
};

/**
 * The visibilities someone may open: People needs people.view; Leaders also documents.leaders;
 * Pastor only needs pastoral.view (and people.view, to reach the person at all).
 */
export function visibleTo(perms: Iterable<string>): Visibility[] {
	const has = new Set(perms);
	if (!has.has('people.view')) return [];
	const out: Visibility[] = ['people'];
	if (has.has('documents.leaders')) out.push('leaders');
	if (has.has('pastoral.view')) out.push('pastor');
	return out;
}

/** The visibilities someone may give a document they upload: the ones they can open themselves. */
export function uploadableBy(perms: Iterable<string>): Visibility[] {
	const has = new Set(perms);
	if (!has.has('people.edit')) return [];
	return visibleTo(has);
}

/** A title from a file name: no extension, separators become spaces. */
export function titleFromFileName(name: string): string {
	const base = name.replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
	return (base || 'Document').slice(0, 200);
}

/** "1.4 MB" */
export function fmtBytes(n: number): string {
	if (n < 1024) return `${n} bytes`;
	if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
	return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
