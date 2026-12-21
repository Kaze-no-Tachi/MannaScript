/**
 * Checks and clean-up for uploaded documents, before anything is stored:
 * - the real type comes from the first bytes, never the name or the browser's word for it;
 * - a PDF with JavaScript, launch actions or embedded files is refused;
 * - pictures lose their metadata (camera, location) and HEIC becomes JPEG.
 * No database or settings here, so the unit tests can use it directly.
 */
import { inflateSync } from 'node:zlib';
import sharp from 'sharp';
import { MAX_DOCUMENT_BYTES } from '#lib/documents';

export type FileKind = 'pdf' | 'jpeg' | 'png' | 'heic';

export class UploadRefused extends Error {}

const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1']);

/** What the file really is, from its first bytes, or null when it is none of the allowed kinds. */
export function sniffType(bytes: Uint8Array): FileKind | null {
	const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	// A PDF must start with %PDF- (readers allow a little junk first; we allow up to 1 KB, as the spec does).
	const head = b.subarray(0, 1024).toString('latin1');
	const at = head.indexOf('%PDF-');
	if (at === 0 || (at > 0 && !/^(MZ|\x7fELF|PK|#!)/.test(head))) return 'pdf';
	if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
	if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
	if (b.length >= 12 && b.subarray(4, 8).toString('latin1') === 'ftyp') {
		const size = b.readUInt32BE(0);
		const end = Math.min(b.length, Math.max(16, size));
		const brands = [b.subarray(8, 12).toString('latin1')];
		for (let i = 16; i + 4 <= end; i += 4) brands.push(b.subarray(i, i + 4).toString('latin1'));
		// AVIF also uses mif1; it needs its own brand to be a picture we can't read, so look for an HEVC one.
		if (brands.some((x) => HEIC_BRANDS.has(x)) && !brands.includes('avif')) return 'heic';
	}
	return null;
}

/** PDF names can hide letters as #xx (/J#61vaScript); undo that before looking. */
const decodeNames = (s: string) => s.replace(/\/[^\s/<>[\]()]+/g, (n) => n.replace(/#([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))));

const ACTIVE = [
	{ re: /\/JavaScript\b|\/JS\b/, why: 'JavaScript' },
	{ re: /\/EmbeddedFiles?\b/, why: 'embedded files' },
	{ re: /\/Launch\b/, why: 'an action that opens another program' },
	{ re: /\/RichMedia\b/, why: 'embedded media' }
];

/**
 * Why a PDF must be refused (JavaScript, embedded files, launch actions, embedded media), or null when it
 * is a plain document. Looks in the file and inside its compressed streams, where object streams keep
 * the dictionaries of newer PDFs.
 */
export function pdfActiveContent(bytes: Uint8Array): string | null {
	const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const texts = [b.toString('latin1')];
	// Every "stream ... endstream": try to inflate it (FlateDecode is by far the most common).
	let at = 0;
	let budget = 64 * 1024 * 1024;
	for (;;) {
		const s = b.indexOf('stream', at, 'latin1');
		if (s < 0) break;
		let start = s + 6;
		if (b[start] === 0x0d) start++;
		if (b[start] === 0x0a) start++;
		const e = b.indexOf('endstream', start, 'latin1');
		if (e < 0) break;
		at = e + 9;
		if (b.subarray(Math.max(0, s - 3), s).toString('latin1') === 'end') continue;
		try {
			const out = inflateSync(b.subarray(start, e), { maxOutputLength: Math.min(budget, 16 * 1024 * 1024) });
			budget -= out.length;
			texts.push(out.toString('latin1'));
		} catch {
			/* not compressed with Flate, or images: nothing to read */
		}
		if (budget <= 0) break;
	}
	for (const t of texts) {
		const names = decodeNames(t);
		for (const a of ACTIVE) if (a.re.test(names)) return a.why;
	}
	return null;
}

export interface PreparedFile {
	kind: FileKind;
	bytes: Buffer;
	contentType: string;
	/** The file name to keep: the uploaded one, with .jpg when a HEIC picture became a JPEG. */
	fileName: string;
}

const CONTENT_TYPE: Record<Exclude<FileKind, 'heic'>, string> = { pdf: 'application/pdf', jpeg: 'image/jpeg', png: 'image/png' };

async function decodeHeic(bytes: Buffer) {
	const { default: decode } = await import('heic-decode');
	const img = await decode({ buffer: bytes });
	return sharp(Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength), { raw: { width: img.width, height: img.height, channels: 4 } });
}

/** Re-encodes a picture: applies the camera's rotation and drops every bit of metadata (EXIF, GPS, XMP). */
async function cleanPicture(kind: 'jpeg' | 'png' | 'heic', bytes: Buffer): Promise<Buffer> {
	const img = kind === 'heic' ? await decodeHeic(bytes) : sharp(bytes, { failOn: 'error', limitInputPixels: 100_000_000 }).rotate();
	return kind === 'png' ? img.png({ compressionLevel: 9 }).toBuffer() : img.jpeg({ quality: 88, mozjpeg: true }).toBuffer();
}

/**
 * Checks an upload and returns what to store, or throws UploadRefused with a plain message for the person.
 */
export async function prepareUpload(fileName: string, input: Uint8Array): Promise<PreparedFile> {
	const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
	if (!bytes.length) throw new UploadRefused(`${fileName} is empty.`);
	if (bytes.length > MAX_DOCUMENT_BYTES) throw new UploadRefused(`${fileName} is too large. The limit is 20 MB a file.`);
	const kind = sniffType(bytes);
	if (!kind) throw new UploadRefused(`${fileName} is not a PDF, JPEG, PNG or HEIC file. Only those can be added.`);
	if (kind === 'pdf') {
		const why = pdfActiveContent(bytes);
		if (why) throw new UploadRefused(`${fileName} was not added: it contains ${why}. Print it to a new PDF, or scan the paper copy, and add that instead.`);
		return { kind, bytes, contentType: CONTENT_TYPE.pdf, fileName };
	}
	let out: Buffer;
	try {
		out = await cleanPicture(kind, bytes);
	} catch {
		throw new UploadRefused(`${fileName} could not be read as a picture.`);
	}
	if (kind === 'heic') return { kind, bytes: out, contentType: 'image/jpeg', fileName: fileName.replace(/\.(heic|heif)$/i, '') + '.jpg' };
	return { kind, bytes: out, contentType: CONTENT_TYPE[kind], fileName };
}
