/**
 * The R2 backend of the storage layer (src/lib/server/storage.ts): a private Cloudflare R2 bucket reached
 * with the S3 API. Only MannaScript reads and writes it; there are no public or presigned links.
 * Each object carries its SHA-256 in its metadata. Operations are counted by month (setting r2_ops) for
 * the Storage page, which shows them as a count: a church stays far inside R2's free operations.
 */
import { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand, DeleteObjectCommand, ListObjectsV2Command, NoSuchKey, NotFound } from '@aws-sdk/client-s3';
import type { FileStream, ListedFile, StorageBackend, StoredFile } from './storage';
import { checkKey, sha256 } from './storage';

export interface R2Settings {
	accountId: string;
	accessKeyId: string;
	secretAccessKey: string;
	bucket: string;
	/** Only for tests and S3-compatible stand-ins; R2 itself is reached through the account id. */
	endpoint: string;
}

/** The S3 client for R2 (or the stand-in at endpoint). Plain requests every S3-compatible store accepts. */
export function r2Client(s: R2Settings) {
	return new S3Client({
		region: 'auto',
		endpoint: s.endpoint || `https://${s.accountId}.r2.cloudflarestorage.com`,
		forcePathStyle: Boolean(s.endpoint),
		credentials: { accessKeyId: s.accessKeyId, secretAccessKey: s.secretAccessKey },
		requestChecksumCalculation: 'WHEN_REQUIRED',
		responseChecksumValidation: 'WHEN_REQUIRED'
	});
}

const missing = (e: unknown) => e instanceof NoSuchKey || e instanceof NotFound || (e as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode === 404;

/** Class A: writes and listings. Class B: reads. (Cloudflare's own split; deletes are free.) */
type OpClass = 'a' | 'b';

/** Adds to this month's operation count. Never fails a file operation. */
function countOp(kind: OpClass) {
	void (async () => {
		const { db } = await import('./db');
		const { sql } = await import('drizzle-orm');
		const month = new Date().toISOString().slice(0, 7);
		const a = kind === 'a' ? 1 : 0;
		const b = kind === 'b' ? 1 : 0;
		await db.execute(sql`
			insert into setting (key, value) values ('r2_ops', jsonb_build_object('month', ${month}::text, 'a', ${a}::int, 'b', ${b}::int))
			on conflict (key) do update set value = case when setting.value->>'month' = ${month}
				then jsonb_build_object('month', ${month}::text, 'a', coalesce((setting.value->>'a')::int, 0) + ${a}, 'b', coalesce((setting.value->>'b')::int, 0) + ${b})
				else excluded.value end, updated_at = now()`);
	})().catch(() => {});
}

export class R2Storage implements StorageBackend {
	readonly name = 'r2' as const;
	private readonly client: S3Client;
	private readonly bucket: string;
	/** Set false in scripts and tests that have no database for the operation count. */
	countOps = true;

	constructor(s: R2Settings) {
		this.client = r2Client(s);
		this.bucket = s.bucket;
	}

	private op(kind: OpClass) {
		if (this.countOps) countOp(kind);
	}

	async put(key: string, bytes: Buffer, contentType: string): Promise<StoredFile> {
		const hash = sha256(bytes);
		this.op('a');
		await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: checkKey(key), Body: bytes, ContentType: contentType, ContentLength: bytes.length, Metadata: { sha256: hash } }));
		return { key, size: bytes.length, sha256: hash };
	}

	async open(key: string): Promise<FileStream | null> {
		this.op('b');
		try {
			const r = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: checkKey(key) }));
			if (!r.Body) return null;
			return { body: r.Body.transformToWebStream() as ReadableStream<Uint8Array>, size: Number(r.ContentLength ?? 0) };
		} catch (e) {
			if (missing(e)) return null;
			throw e;
		}
	}

	async read(key: string): Promise<Buffer | null> {
		this.op('b');
		try {
			const r = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: checkKey(key) }));
			return r.Body ? Buffer.from(await r.Body.transformToByteArray()) : null;
		} catch (e) {
			if (missing(e)) return null;
			throw e;
		}
	}

	async stat(key: string) {
		this.op('b');
		try {
			const r = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: checkKey(key) }));
			return { size: Number(r.ContentLength ?? 0) };
		} catch (e) {
			if (missing(e)) return null;
			throw e;
		}
	}

	async remove(key: string) {
		await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: checkKey(key) }));
	}

	async *list(prefix: string): AsyncIterable<ListedFile> {
		let token: string | undefined;
		do {
			this.op('a');
			const r = await this.client.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, ContinuationToken: token }));
			for (const o of r.Contents ?? []) {
				if (!o.Key) continue;
				yield { key: o.Key, size: Number(o.Size ?? 0), modifiedAt: o.LastModified ?? new Date(0), tag: String(o.ETag ?? '').replace(/"/g, '') };
			}
			token = r.IsTruncated ? r.NextContinuationToken : undefined;
		} while (token);
	}
}
