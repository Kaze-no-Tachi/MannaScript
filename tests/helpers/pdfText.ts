/** The text of a PDF, page by page, for asserting what a printed piece says. */
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

export async function pdfPages(bytes: ArrayBuffer | Buffer) {
	const data = new Uint8Array(bytes instanceof ArrayBuffer ? bytes : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
	const doc = await getDocument({ data, useSystemFonts: false, isEvalSupported: false, disableFontFace: true }).promise;
	const pages: string[] = [];
	for (let i = 1; i <= doc.numPages; i++) {
		const tc = await (await doc.getPage(i)).getTextContent();
		pages.push(tc.items.map((it) => ('str' in it ? it.str : '')).join(' ').replace(/\s+/g, ' '));
	}
	await doc.destroy();
	return pages;
}

export async function pdfText(bytes: ArrayBuffer | Buffer) {
	return (await pdfPages(bytes)).join('\n');
}

/** The URLs of a PDF's link annotations, page by page (a QR code wrapped in a link carries its URL). */
export async function pdfLinks(bytes: ArrayBuffer | Buffer) {
	const data = new Uint8Array(bytes instanceof ArrayBuffer ? bytes.slice(0) : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
	const doc = await getDocument({ data, useSystemFonts: false, isEvalSupported: false, disableFontFace: true }).promise;
	const out: string[] = [];
	for (let i = 1; i <= doc.numPages; i++) for (const a of await (await doc.getPage(i)).getAnnotations()) if (a.url) out.push(a.url as string);
	await doc.destroy();
	return out;
}
