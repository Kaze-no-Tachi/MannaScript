import { describe, it, expect, beforeEach } from 'vitest';
import { mkdtemp, writeFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

describe('backup retention', () => {
	let dir: string;
	beforeEach(async () => {
		dir = await mkdtemp(path.join(tmpdir(), 'ms-ret-'));
		process.env.BACKUP_DIR = dir;
		process.env.BACKUP_RETENTION_DAYS = '30';
	});

	it('removes sets older than 30 days and keeps newer ones', async () => {
		const { pruneBackups } = await import('../../src/lib/server/services/backup');
		for (const n of ['mannascript-20261001-020000', 'mannascript-20261120-020000', 'mannascript-20261216-020000']) {
			await writeFile(path.join(dir, `${n}.dump`), 'x');
			await writeFile(path.join(dir, `${n}-photos.tar.gz`), 'x');
		}
		const removed = await pruneBackups(Date.parse('2026-12-17T00:00:00Z'));
		expect(removed).toEqual(['mannascript-20261001-020000']);
		expect((await readdir(dir)).sort()).toEqual([
			'mannascript-20261120-020000-photos.tar.gz',
			'mannascript-20261120-020000.dump',
			'mannascript-20261216-020000-photos.tar.gz',
			'mannascript-20261216-020000.dump'
		]);
	});
});
