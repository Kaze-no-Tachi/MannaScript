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
