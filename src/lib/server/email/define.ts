/**
 * What every email template is: a fixed structure with an editable subject line and opening paragraph.
 * The subject and opening may use {placeholders} from the template's list; everything else (the
 * security wording, links and expiry lines) is fixed in code.
 */
import { renderLayout, type Brand, type EmailContent } from './layout';

export type EmailGroup = 'account' | 'passes' | 'visitation' | 'sundaySchool' | 'giving' | 'admins' | 'pastor' | 'system';

export const GROUP_LABEL: Record<EmailGroup, string> = {
	account: 'Account',
	passes: 'Passes and visit links',
	visitation: 'Visitation',
	sundaySchool: 'Sunday school and attendance',
	giving: 'Giving',
	admins: 'Administrators',
	pastor: 'Pastor',
	system: 'Other'
};

export interface EmailDef<P = any> {
	key: string;
	label: string;
	group: EmailGroup;
	/** Required emails can't be turned off. */
	required: boolean;
	/** Optional emails: on or off when the church has not chosen. */
	defaultOn: boolean;
	/** A digest: each recipient can turn it off for themselves, and it carries an unsubscribe link. */
	digest: boolean;
	/** One line for Settings, Email. */
	description: string;
	/** Default subject line, with {placeholders}. */
	subject: string;
	/** Default opening paragraph, with {placeholders}. */
	intro: string;
	/** Placeholders the subject and opening may use, with what each is. {church} is always available. */
	vars: Record<string, string>;
	/** Fictional sample content for previews and the test send. */
	sample: P;
	/** Placeholder values for one email. */
	values(p: P): Record<string, string>;
	/** Everything but the opening paragraph. */
	content(p: P): Omit<EmailContent, 'intro'>;
	/** False for the test email: its wording is not editable. */
	editable?: boolean;
}

export const defineEmail = <P>(d: EmailDef<P>) => d;

export interface Override {
	enabled?: boolean;
	subject?: string;
	intro?: string;
}

const PLACEHOLDER = /\{([a-zA-Z]+)\}/g;

/** The placeholders a text uses that the template doesn't have. */
export function unknownPlaceholders(def: EmailDef, text: string) {
	const known = new Set(['church', ...Object.keys(def.vars)]);
	return [...text.matchAll(PLACEHOLDER)].map((m) => m[1]).filter((k) => !known.has(k));
}

export function fill(text: string, values: Record<string, string>) {
	return text.replace(PLACEHOLDER, (all, k: string) => (k in values ? values[k] : all));
}

/** Renders one email: subject, HTML and plain text. */
export function renderEmail<P>(def: EmailDef<P>, params: P, brand: Brand, override: Override = {}, opts: { logoSrc?: string; unsubscribeUrl?: string } = {}) {
	const values = { church: brand.name, ...def.values(params) };
	const subject = fill(override.subject?.trim() || def.subject, values).replace(/\s+/g, ' ').trim();
	const intro = fill(override.intro?.trim() || def.intro, values);
	const content: EmailContent = { ...def.content(params), intro, unsubscribeUrl: opts.unsubscribeUrl };
	const { html, text } = renderLayout(brand, content, { subject, logoSrc: opts.logoSrc });
	return { subject, html, text };
}

// ---------------------------------------------------------------------------
// Wording helpers
// ---------------------------------------------------------------------------

/** "A", "A and B", "A, B and C". */
export function plainList(items: string[]) {
	if (items.length <= 1) return items[0] ?? '';
	return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** Roles in plain words: "a Clerk and Treasurer", "an Administrator". */
export function rolesInWords(names: string[]) {
	if (!names.length) return 'a user with no roles yet';
	const list = plainList(names);
	return `${/^[aeiou]/i.test(list) ? 'an' : 'a'} ${list}`;
}

export const count = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

/** "Tuesday, December 22 at 2:14 pm" in the church's time zone. */
export function when(d: Date, timeZone: string) {
	const day = d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone });
	const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone }).toLowerCase().replace(/\s/g, ' ');
	return `${day} at ${time}`;
}

/** "December 22" from an ISO date. */
export function shortDate(iso: string) {
	const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
	return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
}
