/**
 * Decides whether an uploaded SVG logo is safe to keep. MannaScript does not try to rewrite SVG: an
 * SVG that holds anything active or outside (scripts, event handlers, links other than to its own
 * parts, embedded or outside images, fonts, style imports, entities, foreign HTML, animation) is
 * refused with a request for a PNG instead. Plain drawing survives untouched.
 */
const REFUSE: [RegExp, string][] = [
	[/<!DOCTYPE|<!ENTITY/i, 'a document type or entity'],
	[/<\s*script\b/i, 'a script'],
	[/\son[a-z]+\s*=/i, 'an event handler'],
	[/<\s*(animate|animateMotion|animateTransform|set|discard)\b/i, 'animation'],
	[/javascript\s*:/i, 'a script link'],
	[/<\s*foreignObject\b/i, 'embedded HTML'],
	[/<\s*(iframe|embed|object|audio|video|canvas)\b/i, 'embedded content'],
	[/<\s*image\b/i, 'an embedded or outside image'],
	[/<\s*(font|font-face)\b|@font-face/i, 'an embedded font'],
	[/@import/i, 'a style import'],
	[/\b(?:xlink:)?href\s*=\s*["']\s*(?!#)/i, 'a link outside the drawing'],
	[/url\(\s*["']?\s*(?!#)/i, 'an outside reference'],
	[/<\?(?!xml\s)/i, 'a processing instruction']
];

export function svgProblem(text: string): string | null {
	const t = text.replace(/^\uFEFF/, '').trim();
	for (const [re, what] of REFUSE) if (re.test(t)) return `it contains ${what}`;
	if (!/^(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)*<svg\b/i.test(t)) return 'it is not an SVG drawing';
	return null;
}
