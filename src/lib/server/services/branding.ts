/**
 * The church's logos. Two can be uploaded: one for dark backgrounds (logoKey: the navy sidebar, the sign-in
 * page) and one for white paper (paperLogoKey: letters, statements, the directory, visit sheets, email).
 * printLogo() picks what goes on white: the white-paper logo, else the other logo unless it is mostly light
 * (it would vanish), else the church name in the primary color. Files live beside member photos. A new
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
import { isMostlyLight } from '../logoLight';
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

export type LogoFor = 'dark' | 'paper';
const settingFor = (which: LogoFor) => (which === 'paper' ? 'paperLogoKey' : 'logoKey');

export async function uploadLogo(actor: Actor | null, file: File | null, which: LogoFor = 'dark') {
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
	return updateChurch(a, { [settingFor(which)]: key }, { allowLogo: true });
}

/** Takes a logo off (files stay, for reprints of earlier statements). */
export async function removeLogo(actor: Actor | null, which: LogoFor = 'dark') {
	const a = requireAny(actor, 'admin.settings');
	return updateChurch(a, { [settingFor(which)]: null }, { allowLogo: true });
}

const lightCache = new Map<string, boolean>();
/** isMostlyLight for a stored logo, remembered per key (a key's files never change). */
export async function logoIsLight(key: string | null | undefined): Promise<boolean> {
	const f = await logoFiles(key);
	if (!f || !key) return false;
	if (!lightCache.has(key)) lightCache.set(key, await isMostlyLight(await readFile(f.web)));
	return lightCache.get(key)!;
}

/**
 * What prints on white paper for these church details: the white-paper logo, or the other logo when it
 * is not mostly light, or (nameInstead) the church name in the primary color when the only logo is light.
 * No logo at all: key null and nameInstead false (pieces show MannaScript's book mark).
 */
export async function printLogo(church: { logoKey?: string | null; paperLogoKey?: string | null } | null | undefined) {
	if (church?.paperLogoKey && (await logoFiles(church.paperLogoKey))) return { key: church.paperLogoKey, nameInstead: false };
	if (church?.logoKey && (await logoFiles(church.logoKey))) {
		return (await logoIsLight(church.logoKey)) ? { key: null, nameInstead: true } : { key: church.logoKey, nameInstead: false };
	}
	return { key: null, nameInstead: false };
}

/** Signed-in users only. */
export async function readLogo(actor: Actor | null, key: string, style: LogoStyle) {
	requireSignedIn(actor);
	const f = await logoFiles(key);
	if (!f) error(404, 'No logo.');
	const p = style === 'bw' ? f.bw : style === 'print' ? f.print : f.web;
	return { body: await readFile(p), type: p.endsWith('.svg') ? 'image/svg+xml' : 'image/png' };
}

/**
 * The logo as a small data URL, for the sign-in and pass pages (no session to fetch it with). They are
 * light pages, so this is the logo for white paper, as printed (none when the only logo is light).
 */
export async function logoDataUrl() {
	const f = await logoFiles((await printLogo(await getChurch())).key);
	if (!f) return null;
	const small = await sharp(await readFile(f.web)).resize(160, 160, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
	return `data:image/png;base64,${small.toString('base64')}`;
}
