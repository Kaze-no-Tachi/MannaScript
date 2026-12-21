import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import sharp from 'sharp';
import { pdfActiveContent, prepareUpload, sniffType, UploadRefused } from '#lib/server/documentFiles';
import { titleFromFileName, uploadableBy, visibleTo, fmtBytes } from '#lib/documents';

const pdf = (body = '') =>
	Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R${body}>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/MediaBox[0 0 200 200]/Parent 2 0 R>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n`, 'latin1');

/** A PDF whose catalog sits in a compressed object stream, as newer PDFs keep it. */
function pdfWithStream(inner: string) {
	const data = deflateSync(Buffer.from(inner, 'latin1'));
	return Buffer.concat([Buffer.from(`%PDF-1.5\n4 0 obj<</Type/ObjStm/N 1/First 4/Filter/FlateDecode/Length ${data.length}>>stream\n`, 'latin1'), data, Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1')]);
}

async function refused(name: string, bytes: Buffer) {
	try {
		await prepareUpload(name, bytes);
	} catch (e) {
		expect(e).toBeInstanceOf(UploadRefused);
		return (e as Error).message;
	}
	throw new Error('expected the upload to be refused');
}

describe('the real type, from the first bytes', () => {
	it('knows PDF, JPEG, PNG and HEIC', async () => {
		expect(sniffType(pdf())).toBe('pdf');
		expect(sniffType(await sharp({ create: { width: 4, height: 4, channels: 3, background: '#336' } }).jpeg().toBuffer())).toBe('jpeg');
		expect(sniffType(await sharp({ create: { width: 4, height: 4, channels: 3, background: '#336' } }).png().toBuffer())).toBe('png');
		expect(sniffType(readFileSync('tests/fixtures/documents/sample.heic'))).toBe('heic');
	});

	it('refuses a .pdf that is really a program, whatever its name says', async () => {
		const exe = Buffer.concat([Buffer.from('MZ\x90\x00\x03\x00\x00\x00', 'latin1'), Buffer.alloc(200), Buffer.from('%PDF-1.4 hidden', 'latin1')]);
		expect(sniffType(exe)).toBeNull();
		expect(await refused('Baptism certificate.pdf', exe)).toBe('Baptism certificate.pdf is not a PDF, JPEG, PNG or HEIC file. Only those can be added.');
	});

	it('refuses a Word file, a zip and plain text', async () => {
		expect(sniffType(Buffer.from('PK\x03\x04 word/document.xml', 'latin1'))).toBeNull();
		expect(sniffType(Buffer.from('Dear Brother Demoford,', 'utf8'))).toBeNull();
		expect(sniffType(Buffer.from('<html><script>alert(1)</script>', 'utf8'))).toBeNull();
	});

	it('refuses an empty file and one over 20 MB', async () => {
		expect(await refused('empty.pdf', Buffer.alloc(0))).toMatch(/is empty/);
		expect(await refused('big.pdf', Buffer.concat([pdf(), Buffer.alloc(20 * 1024 * 1024)]))).toMatch(/20 MB/);
	});
});

describe('PDFs that could run something are refused', () => {
	it('lets a plain PDF through unchanged', async () => {
		const plain = pdf();
		expect(pdfActiveContent(plain)).toBeNull();
		const r = await prepareUpload('Transfer.pdf', plain);
		expect(r).toMatchObject({ kind: 'pdf', contentType: 'application/pdf', fileName: 'Transfer.pdf' });
		expect(r.bytes.equals(plain)).toBe(true);
	});

	it('refuses JavaScript, in plain sight, hidden by #xx escapes, or inside a compressed stream', async () => {
		expect(pdfActiveContent(pdf('/OpenAction<</S/JavaScript/JS(app.alert(1))>>'))).toBe('JavaScript');
		expect(pdfActiveContent(pdf('/OpenAction<</S/J#61vaScript/J#53(x)>>'))).toBe('JavaScript');
		expect(pdfActiveContent(pdfWithStream('1 0 <</Type/Catalog/Names<</JavaScript 5 0 R>>>>'))).toBe('JavaScript');
		expect(await refused('Signed form.pdf', pdf('/OpenAction<</S/JavaScript/JS(app.alert(1))>>'))).toBe(
			'Signed form.pdf was not added: it contains JavaScript. Print it to a new PDF, or scan the paper copy, and add that instead.'
		);
	});

	it('refuses embedded files and launch actions', () => {
		expect(pdfActiveContent(pdf('/Names<</EmbeddedFiles 6 0 R>>'))).toBe('embedded files');
		expect(pdfActiveContent(pdf('/OpenAction<</S/Launch/F(cmd.exe)>>'))).toBe('an action that opens another program');
	});
});

describe('pictures', () => {
	it('turns HEIC into JPEG', async () => {
		const r = await prepareUpload('IMG_0042.HEIC', readFileSync('tests/fixtures/documents/sample.heic'));
		expect(r).toMatchObject({ kind: 'heic', contentType: 'image/jpeg', fileName: 'IMG_0042.jpg' });
		const m = await sharp(r.bytes).metadata();
		expect(m.format).toBe('jpeg');
		expect([m.width, m.height]).toEqual([64, 48]);
	});

	it('strips the metadata, location included, from a photo of a paper form', async () => {
		const withGps = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#cdb' } })
			.withExif({ IFD0: { Make: 'Sample Phone', Model: 'Example' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '38/1 0/1 0/1', GPSLongitudeRef: 'W', GPSLongitude: '87/1 0/1 0/1' } })
			.jpeg()
			.toBuffer();
		expect((await sharp(withGps).metadata()).exif).toBeDefined();
		const r = await prepareUpload('form.jpg', withGps);
		const m = await sharp(r.bytes).metadata();
		expect(m.exif).toBeUndefined();
		expect(m.xmp).toBeUndefined();
		expect(r.bytes.includes(Buffer.from('Sample Phone'))).toBe(false);
		expect(r.contentType).toBe('image/jpeg');
	});

	it('keeps a PNG a PNG, without metadata', async () => {
		const png = await sharp({ create: { width: 10, height: 10, channels: 4, background: '#fff0' } }).withMetadata({ exif: { IFD0: { Copyright: 'Sample' } } }).png().toBuffer();
		const r = await prepareUpload('scan.png', png);
		expect(r.contentType).toBe('image/png');
		expect((await sharp(r.bytes).metadata()).exif).toBeUndefined();
	});

	it('refuses a broken picture with a plain message', async () => {
		expect(await refused('card.jpg', Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01, 0x02]))).toBe('card.jpg could not be read as a picture.');
	});
});

describe('who sees which documents', () => {
	it('People needs people.view; Leaders also documents.leaders; Pastor only pastoral.view', () => {
		expect(visibleTo([])).toEqual([]);
		expect(visibleTo(['documents.leaders', 'pastoral.view'])).toEqual([]);
		expect(visibleTo(['people.view'])).toEqual(['people']);
		expect(visibleTo(['people.view', 'documents.leaders'])).toEqual(['people', 'leaders']);
		expect(visibleTo(['people.view', 'pastoral.view'])).toEqual(['people', 'pastor']);
		expect(visibleTo(['people.view', 'documents.leaders', 'pastoral.view'])).toEqual(['people', 'leaders', 'pastor']);
	});

	it('adding needs people.edit, and only the visibilities the person can open themselves', () => {
		expect(uploadableBy(['people.view', 'documents.leaders'])).toEqual([]);
		expect(uploadableBy(['people.view', 'people.edit'])).toEqual(['people']);
		expect(uploadableBy(['people.view', 'people.edit', 'documents.leaders', 'pastoral.view'])).toEqual(['people', 'leaders', 'pastor']);
	});

	it('a title from the file name, and sizes in plain words', () => {
		expect(titleFromFileName('Baptism_certificate.pdf')).toBe('Baptism certificate');
		expect(titleFromFileName('IMG_0042.HEIC')).toBe('IMG 0042');
		expect(titleFromFileName('.pdf')).toBe('Document');
		expect(fmtBytes(512)).toBe('512 bytes');
		expect(fmtBytes(2048)).toBe('2 KB');
		expect(fmtBytes(1.5 * 1024 * 1024)).toBe('1.5 MB');
	});
});
