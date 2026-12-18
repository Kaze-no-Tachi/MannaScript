/**
 * The church's logo for printed pieces and the sign-in page. Files live beside member photos. A new
 * logo gets a new key and old files are kept, so a statement issued with an earlier logo reprints as
 * issued. Raster logos are trimmed and kept at most 1200px on the long side, with a 1-bit black copy
 * for cheap printing; SVG is kept as uploaded only when it passes the safety check (svgCheck.ts).
 */
import { error } from '@sveltejs/kit';
import { randomUUID } from 'node:crypto';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { config } from '../config';
import { requireAny, requireSignedIn, type Actor } from '../actor';
import { svgProblem } from '../svgCheck';
import { getChurch, updateChurch } from './settings';

const MAX_BYTES = 2 * 1024 * 1024;
const KEY = /^[0-9a-f-]{36}$/;

export type LogoStyle = 'print' | 'bw' | 'web';

function dir() {
	return path.join(config.photosDir, 'branding');
}
const exists = (p: string) => access(p).then(() => true, () => false);

/** Paths for a logo key: print (SVG or color PNG), bw (1-bit PNG), web (small PNG for screens). */
export async function logoFiles(key: string | null | undefined) {
	if (!key || !KEY.test(key)) return null;
	const svg = path.join(dir(), `${key}.svg`);
	const png = path.join(dir(), `${key}.png`);
	const print = (await exists(svg)) ? svg : (await exists(png)) ? png : null;
	if (!print) return null;
	return { print, bw: path.join(dir(), `${key}_bw.png`), web: path.join(dir(), `${key}_web.png`) };
}

export async function uploadLogo(actor: Actor | null, file: File | null) {
	const a = requireAny(actor, 'admin.settings');
	if (!file || typeof file.arrayBuffer !== 'function' || !file.size) error(400, 'Choose a logo to upload.');
	if (file.size > MAX_BYTES) error(413, 'That logo is too large (2 MB limit).');
	const buf = Buffer.from(await file.arrayBuffer());
	const head = buf.subarray(0, 512).toString('utf8').replace(/^\uFEFF/, '').trimStart();
	const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name) || head.startsWith('<');
	const key = randomUUID();
	await mkdir(dir(), { recursive: true });
	let source: ReturnType<typeof sharp>;
	if (isSvg) {
		const problem = svgProblem(buf.toString('utf8'));
		if (problem) error(400, `That SVG cannot be used safely because ${problem}. Upload the logo as a PNG instead.`);
		source = sharp(buf, { density: 300, failOn: 'error' });
	} else {
		if (file.type && !['image/png', 'image/jpeg', 'image/jpg'].includes(file.type)) error(400, 'Upload the logo as a PNG, JPG or SVG.');
		source = sharp(buf, { failOn: 'error', limitInputPixels: 80_000_000 }).rotate();
	}
	let color: Buffer;
	try {
		color = await source.clone().trim().resize(1200, 1200, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
	} catch {
		error(400, 'That file could not be read as a picture.');
	}
	const bw = await sharp(color).flatten({ background: '#ffffff' }).greyscale().threshold(170).png({ palette: true, colours: 2 }).toBuffer();
	const web = await sharp(color).resize(480, 480, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
	if (isSvg) await writeFile(path.join(dir(), `${key}.svg`), buf);
	else await writeFile(path.join(dir(), `${key}.png`), color);
	await writeFile(path.join(dir(), `${key}_bw.png`), bw);
	await writeFile(path.join(dir(), `${key}_web.png`), web);
	return updateChurch(a, { logoKey: key }, { allowLogo: true });
}

/** Takes the logo off printed pieces (files stay, for reprints of earlier statements). */
export async function removeLogo(actor: Actor | null) {
	const a = requireAny(actor, 'admin.settings');
	return updateChurch(a, { logoKey: null }, { allowLogo: true });
}

/** Signed-in users only. */
export async function readLogo(actor: Actor | null, key: string, style: LogoStyle) {
	requireSignedIn(actor);
	const f = await logoFiles(key);
	if (!f) error(404, 'No logo.');
	const p = style === 'bw' ? f.bw : style === 'print' ? f.print : f.web;
	return { body: await readFile(p), type: p.endsWith('.svg') ? 'image/svg+xml' : 'image/png' };
}

/** The current logo as a small data URL, for the sign-in page (which has no session to fetch it with). */
export async function logoDataUrl() {
	const f = await logoFiles((await getChurch()).logoKey);
	if (!f) return null;
	const small = await sharp(await readFile(f.web)).resize(160, 160, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
	return `data:image/png;base64,${small.toString('base64')}`;
}
