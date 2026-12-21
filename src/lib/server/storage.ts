/**
 * One storage layer for documents and photos, with two backends:
 *   local: files under config.filesDir (the files volume, /data/files in Docker), for self-hosters and tests.
 *   r2:    a private Cloudflare R2 bucket (S3-compatible), chosen by FILES_STORAGE and the R2_* settings.
 *
 * Keys are `<area>/<random id>[suffix]` (documents/…, photos/…), never an uploaded file name. Nothing here
 * checks permissions or writes the audit log: callers do that first, and files are only ever streamed
 * through MannaScript, never by a public or presigned link.
 */
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { config } from './config';

export type StorageArea = 'documents' | 'photos';

export interface StoredFile {
	key: string;
	size: number;
	sha256: string;
}

export interface FileStream {
	body: ReadableStream<Uint8Array>;
	size: number;
}

export interface StorageBackend {
	readonly name: 'local' | 'r2';
	/** Writes the bytes under key, replacing any file there. */
	put(key: string, bytes: Buffer, contentType: string): Promise<StoredFile>;
	/** The file as a stream, or null when there is none. */
	open(key: string): Promise<FileStream | null>;
	/** The whole file, or null when there is none. */
	read(key: string): Promise<Buffer | null>;
	/** Size, or null when there is none. */
	stat(key: string): Promise<{ size: number } | null>;
	/** Removes the file; no error when it is already gone. */
	remove(key: string): Promise<void>;
	/** Every file whose key starts with prefix. */
	list(prefix: string): AsyncIterable<{ key: string; size: number }>;
}

const KEY = /^(documents|photos)\/[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/;

/** Refuses anything that is not a key this layer made (no slashes beyond the area, no dot-dot). */
export function checkKey(key: string): string {
	if (!KEY.test(key) || key.includes('..')) throw new Error(`Bad storage key: ${key}`);
	return key;
}

/** A new random key in an area, with an optional suffix such as `.jpg` or `_t.jpg`. */
export function newKey(area: StorageArea, suffix = ''): string {
	return checkKey(`${area}/${randomUUID()}${suffix}`);
}

export function sha256(bytes: Buffer): string {
	return createHash('sha256').update(bytes).digest('hex');
}

class LocalStorage implements StorageBackend {
	readonly name = 'local' as const;
	constructor(private readonly root: string) {}

	private file(key: string) {
		return path.join(this.root, ...checkKey(key).split('/'));
	}

	async put(key: string, bytes: Buffer): Promise<StoredFile> {
		const file = this.file(key);
		await mkdir(path.dirname(file), { recursive: true });
		const tmp = `${file}.partial-${randomUUID()}`;
		await writeFile(tmp, bytes);
		await rename(tmp, file);
		return { key, size: bytes.length, sha256: sha256(bytes) };
	}

	async open(key: string): Promise<FileStream | null> {
		const s = await this.stat(key);
		if (!s) return null;
		const body = Readable.toWeb(createReadStream(this.file(key))) as ReadableStream<Uint8Array>;
		return { body, size: s.size };
	}

	async read(key: string): Promise<Buffer | null> {
		try {
			return await readFile(this.file(key));
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
			throw e;
		}
	}

	async stat(key: string) {
		try {
			const s = await stat(this.file(key));
			return s.isFile() ? { size: s.size } : null;
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
			throw e;
		}
	}

	async remove(key: string) {
		await rm(this.file(key), { force: true });
	}

	async *list(prefix: string) {
		const area = prefix.split('/')[0];
		if (area !== 'documents' && area !== 'photos') throw new Error(`Bad storage prefix: ${prefix}`);
		const dir = path.join(this.root, area);
		let names: string[];
		try {
			names = await readdir(dir);
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code === 'ENOENT') return;
			throw e;
		}
		for (const name of names.sort()) {
			const key = `${area}/${name}`;
			if (!key.startsWith(prefix) || name.includes('.partial-')) continue;
			const s = await stat(path.join(dir, name));
			if (s.isFile()) yield { key, size: s.size };
		}
	}
}

let cached: { id: string; backend: StorageBackend } | null = null;

/** The backend the settings choose. Settings are read each call, so tests can switch with environment variables. */
export function storage(): StorageBackend {
	const id = config.filesStorage === 'r2' ? `r2:${JSON.stringify(config.r2)}` : `local:${config.filesDir}`;
	if (cached?.id === id) return cached.backend;
	let backend: StorageBackend;
	if (config.filesStorage === 'r2') {
		// The R2 backend (src/lib/server/storage-r2.ts) is added with the storage work.
		throw new Error('The R2 storage backend is not available yet; set FILES_STORAGE=local.');
	} else backend = new LocalStorage(config.filesDir);
	cached = { id, backend };
	return backend;
}
