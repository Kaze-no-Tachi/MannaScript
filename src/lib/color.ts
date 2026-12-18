/** WCAG contrast between two #RRGGBB colors (1 to 21). Shared by the Branding form and its tests. */
function channel(v: number) {
	const c = v / 255;
	return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
export function luminance(hex: string) {
	const n = parseInt(hex.replace('#', ''), 16);
	return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}
export function contrast(a: string, b: string) {
	const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
	return (x + 0.05) / (y + 0.05);
}
/** True when a color is too light to read as text on white paper (below 4.5:1). */
export const tooLightOnWhite = (hex: string) => /^#[0-9a-fA-F]{6}$/.test(hex) && contrast(hex, '#ffffff') < 4.5;
