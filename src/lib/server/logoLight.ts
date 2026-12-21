/** Whether a logo would nearly vanish on white paper (see branding.ts, printLogo). */
import sharp from 'sharp';

/**
 * True when a picture would nearly vanish on white paper: it has see-through parts (a picture with its
 * own solid background always shows) and at least three quarters of its solid pixels are light
 * (relative luminance 0.8 or more, about #E0E0E0 and up).
 */
export async function isMostlyLight(png: Buffer): Promise<boolean> {
	const { data, info } = await sharp(png).ensureAlpha().resize(200, 200, { fit: 'inside', withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true });
	const lin = (v: number) => {
		const c = v / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	};
	let solid = 0;
	let light = 0;
	let clear = 0;
	for (let i = 0; i < data.length; i += info.channels) {
		if (data[i + 3] < 128) {
			clear++;
			continue;
		}
		solid++;
		if (0.2126 * lin(data[i]) + 0.7152 * lin(data[i + 1]) + 0.0722 * lin(data[i + 2]) >= 0.8) light++;
	}
	if (!solid || clear / (solid + clear) < 0.05) return false;
	return light / solid >= 0.75;
}
