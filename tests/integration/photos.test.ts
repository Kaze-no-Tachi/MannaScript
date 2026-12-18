import { describe, it, expect } from 'vitest';
import sharp from 'sharp';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { as, anon, userOf } from '../helpers/session';
import { makePerson, enrollInClassTaughtBy } from '../helpers/fixtures';

async function photoWithGps() {
	return sharp({ create: { width: 1200, height: 900, channels: 3, background: { r: 31, g: 78, b: 121 } } })
		.jpeg()
		.withExif({ IFD0: { Copyright: 'Test' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '37/1 58/1 0/1' } })
		.toBuffer();
}

describe('photos', () => {
	it('stores a square photo and thumbnail without metadata', async () => {
		const p = await makePerson();
		const clerk = await as('clerk');
		const up = await clerk.upload(`/api/v1/people/${p.id}/photo`, 'photo', new Blob([new Uint8Array(await photoWithGps())], { type: 'image/jpeg' }), 'me.jpg');
		expect(up.status).toBe(201);
		const key = up.body.photoKey;
		const dir = path.join(process.env.DATA_DIR ?? '/tmp/ms-data', 'photos');
		const full = await sharp(await readFile(path.join(dir, `${key}.jpg`))).metadata();
		const thumb = await sharp(await readFile(path.join(dir, `${key}_t.jpg`))).metadata();
		expect([full.width, full.height]).toEqual([800, 800]);
		expect([thumb.width, thumb.height]).toEqual([160, 160]);
		expect(full.exif).toBeUndefined();

		const res = await clerk.fetch(`/photos/${key}?size=thumb`);
		expect(res.status).toBe(200);
		expect(res.headers.get('content-type')).toBe('image/jpeg');
		expect(res.headers.get('cache-control')).toMatch(/private/);
	});

	it('never serves a photo to someone signed out or without directory access', async () => {
		const p = await makePerson();
		const clerk = await as('clerk');
		const png = await sharp({ create: { width: 300, height: 300, channels: 3, background: '#B07A1F' } }).png().toBuffer();
		const key = (await clerk.upload(`/api/v1/people/${p.id}/photo`, 'photo', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'x.png')).body.photoKey;
		expect((await anon().fetch(`/photos/${key}`)).status).toBe(401);
		expect((await (await as('counter')).fetch(`/photos/${key}`)).status).toBe(403);
		const teacher = await as('teacher');
		expect((await teacher.fetch(`/photos/${key}`)).status).toBe(404);
		await enrollInClassTaughtBy(p.id, userOf('teacher').id);
		expect((await teacher.fetch(`/photos/${key}`)).status).toBe(200);
		expect((await (await as('deacon')).upload(`/api/v1/people/${p.id}/photo`, 'photo', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'x.png')).status).toBe(403);
	});

	it('refuses files that are not pictures', async () => {
		const p = await makePerson();
		const r = await (await as('clerk')).upload(`/api/v1/people/${p.id}/photo`, 'photo', new Blob(['not an image'], { type: 'image/jpeg' }), 'x.jpg');
		expect(r.status).toBe(400);
	});
});
