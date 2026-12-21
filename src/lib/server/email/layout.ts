/**
 * The one email layout: a header with the church's logo and name, the body, at most one button with its
 * link written out under it, and a footer with the church's name, address and phone and a line saying why
 * the email came. HTML (tables and inline styles, so Outlook shows it) plus a plain-text version.
 *
 * Large readable type, a dark-mode style for clients that honor it, no images but the logo (attached
 * inline, never fetched), and no tracking of any kind: no pixels, no rewritten links.
 *
 * Pure functions: no database, so templates can be rendered in unit tests and previews.
 */

export interface Brand {
	name: string;
	/** "120 Church Street, Springfield, IL 62701" or empty. */
	address: string;
	phone: string;
	website: string;
	/** Text and button color. */
	primary: string;
	/** A thin rule under the header. */
	accent: string;
	/** True when a logo is attached inline as cid:logo (or given as logoSrc for a preview). */
	hasLogo: boolean;
}

export type Block =
	| { p: string }
	| { strong: string }
	| { list: string[] }
	| { rows: [string, string][] }
	| { small: string }
	| { heading: string };

export interface EmailContent {
	/** Shown by mail apps next to the subject; hidden in the body. */
	preheader?: string;
	/** "Hello Pat," */
	greeting?: string;
	/** The opening paragraph (the part an administrator may edit). */
	intro: string;
	/** Fixed body blocks after the opening. */
	blocks?: Block[];
	button?: { label: string; url: string };
	/** Fixed lines after the button: expiry, "If you didn't ask for this...". */
	after?: Block[];
	/** Footer: why they got this email. */
	why: string;
	/** Digests: a one-click unsubscribe link for this person and this email only. */
	unsubscribeUrl?: string;
}

export const DEFAULT_BRAND_PRIMARY = '#1E4E86';
export const DEFAULT_BRAND_ACCENT = '#8A5E12';

export function esc(s: string) {
	return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const HEX = /^#[0-9a-fA-F]{6}$/;
/** A color dark enough for white button text; the brand navy otherwise. */
function safeColor(c: string, fallback: string) {
	if (!HEX.test(c)) return fallback;
	const n = parseInt(c.slice(1), 16);
	const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
		const x = v / 255;
		return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
	});
	const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
	// White text needs at least 4.5:1.
	return (1.05 / (lum + 0.05)) >= 4.5 ? c : fallback;
}

const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

function blockHtml(b: Block, color: string): string {
	const p = `margin:0 0 16px 0;font-size:18px;line-height:1.55;`;
	if ('p' in b) return `<p class="tx" style="${p}color:#1C2430;">${esc(b.p)}</p>`;
	if ('strong' in b) return `<p class="tx" style="${p}color:#1C2430;font-weight:700;">${esc(b.strong)}</p>`;
	if ('heading' in b) return `<h2 class="tx" style="margin:24px 0 8px 0;font-size:19px;line-height:1.35;font-weight:800;color:${color};">${esc(b.heading)}</h2>`;
	if ('small' in b) return `<p class="mu" style="margin:0 0 14px 0;font-size:15px;line-height:1.5;color:#4A5868;">${esc(b.small)}</p>`;
	if ('list' in b)
		return `<ul class="tx" style="margin:0 0 16px 0;padding:0 0 0 22px;font-size:18px;line-height:1.55;color:#1C2430;">${b.list.map((x) => `<li style="margin:0 0 6px 0;">${esc(x)}</li>`).join('')}</ul>`;
	return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px 0;border-collapse:collapse;width:100%;">${b.rows
		.map(([k, v]) => `<tr><td class="mu" style="padding:6px 12px 6px 0;font-size:16px;color:#4A5868;vertical-align:top;white-space:nowrap;">${esc(k)}</td><td class="tx" style="padding:6px 0;font-size:17px;color:#1C2430;font-weight:700;vertical-align:top;">${esc(v)}</td></tr>`)
		.join('')}</table>`;
}

function blockText(b: Block): string {
	if ('p' in b) return b.p;
	if ('strong' in b) return b.strong;
	if ('heading' in b) return b.heading.toUpperCase();
	if ('small' in b) return b.small;
	if ('list' in b) return b.list.map((x) => `- ${x}`).join('\n');
	return b.rows.map(([k, v]) => `${k}: ${v}`).join('\n');
}

/** Renders one email. logoSrc is cid:logo when sending, a data URL in a preview. */
export function renderLayout(brand: Brand, c: EmailContent, opts: { subject: string; logoSrc?: string } = { subject: '' }) {
	const color = safeColor(brand.primary, DEFAULT_BRAND_PRIMARY);
	const accent = HEX.test(brand.accent) ? brand.accent : DEFAULT_BRAND_ACCENT;
	const logo = brand.hasLogo ? (opts.logoSrc ?? 'cid:logo') : null;
	const footerLines = [brand.name, brand.address, brand.phone].filter(Boolean);
	const body = [
		c.greeting ? blockHtml({ p: c.greeting }, color) : '',
		blockHtml({ p: c.intro }, color),
		...(c.blocks ?? []).map((b) => blockHtml(b, color)),
		c.button
			? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 12px 0;"><tr><td class="btn" bgcolor="${color}" style="border-radius:10px;background:${color};"><a href="${esc(c.button.url)}" style="display:inline-block;padding:15px 26px;font-family:${FONT};font-size:18px;font-weight:700;line-height:1.2;color:#ffffff;text-decoration:none;border-radius:10px;">${esc(c.button.label)}</a></td></tr></table>
<p class="mu" style="margin:0 0 20px 0;font-size:15px;line-height:1.5;color:#4A5868;">If the button doesn't work, copy this link into your browser:<br><a href="${esc(c.button.url)}" class="ln" style="color:${color};word-break:break-all;">${esc(c.button.url)}</a></p>`
			: '',
		...(c.after ?? []).map((b) => blockHtml(b, color))
	].join('\n');
	const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${esc(opts.subject)}</title>
<style>
body { margin:0; padding:0; }
a { color:${color}; }
@media (prefers-color-scheme: dark) {
	body, .bg { background:#14181E !important; }
	.card { background:#1E242C !important; border-color:#2E3742 !important; }
	.tx { color:#E8EDF3 !important; }
	.mu { color:#A9B4C2 !important; }
	.ln, a.ln { color:#8FBCF2 !important; }
	.hd { color:#E8EDF3 !important; }
}
@media (max-width: 620px) { .card { border-radius:0 !important; } .pad { padding:24px 20px !important; } }
</style>
</head>
<body class="bg" style="margin:0;padding:0;background:#F2F4F7;font-family:${FONT};">
${c.preheader ? `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#F2F4F7;">${esc(c.preheader)}</div>` : ''}
<table role="presentation" class="bg" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F2F4F7;">
<tr><td align="center" style="padding:24px 8px;">
<table role="presentation" class="card" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #DDE3EA;border-radius:14px;">
<tr><td class="pad" style="padding:28px 32px 18px 32px;border-bottom:3px solid ${accent};">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
${logo ? `<td style="padding:0 14px 0 0;vertical-align:middle;"><img src="${esc(logo)}" alt="" width="56" height="56" style="display:block;width:56px;height:56px;object-fit:contain;border:0;"></td>` : ''}
<td style="vertical-align:middle;"><div class="hd" style="font-family:${FONT};font-size:22px;line-height:1.25;font-weight:800;color:${color};">${esc(brand.name)}</div></td>
</tr></table>
</td></tr>
<tr><td class="pad" style="padding:28px 32px 12px 32px;font-family:${FONT};">
${body}
</td></tr>
<tr><td class="pad" style="padding:18px 32px 28px 32px;border-top:1px solid #DDE3EA;font-family:${FONT};">
<p class="mu" style="margin:0 0 8px 0;font-size:15px;line-height:1.5;color:#4A5868;">${footerLines.map(esc).join('<br>')}</p>
<p class="mu" style="margin:0;font-size:14px;line-height:1.5;color:#4A5868;">${esc(c.why)}${c.unsubscribeUrl ? ` <a href="${esc(c.unsubscribeUrl)}" class="ln" style="color:${color};">Stop these emails</a>.` : ''}</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
	const main = [c.greeting ?? '', c.intro, ...(c.blocks ?? []).map(blockText), c.button ? `${c.button.label}:\n${c.button.url}` : '', ...(c.after ?? []).map(blockText)].filter(Boolean);
	const foot = [footerLines.join('\n'), c.why, c.unsubscribeUrl ? `Stop these emails: ${c.unsubscribeUrl}` : ''].filter(Boolean);
	const text = `${main.join('\n\n')}\n\n--\n${foot.join('\n\n')}\n`;
	return { html, text };
}
