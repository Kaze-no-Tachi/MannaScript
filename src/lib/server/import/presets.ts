import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { config } from '../config';

export const presetSchema = z.object({
	id: z.string(),
	name: z.string(),
	target: z.enum(['people', 'giving']),
	source: z.string().default('csv'),
	verified: z.boolean().default(false),
	note: z.string().default(''),
	dateOrder: z.enum(['MDY', 'YMD', 'DMY']).default('MDY'),
	defaultBatchRef: z.string().optional(),
	/** CSV header -> MannaScript field key */
	columns: z.record(z.string(), z.string()),
	/** field key -> { value in the file -> value MannaScript understands } */
	values: z.record(z.string(), z.record(z.string(), z.string())).default({})
});
export type Preset = z.infer<typeof presetSchema>;

/** Mapping presets are plain JSON files in import-presets/, so they can be corrected without code changes. */
export async function listPresets(): Promise<Preset[]> {
	let files: string[] = [];
	try {
		files = (await readdir(config.presetsDir)).filter((f) => f.endsWith('.json'));
	} catch {
		return [];
	}
	const out: Preset[] = [];
	for (const f of files.sort()) {
		out.push(presetSchema.parse(JSON.parse(await readFile(path.join(config.presetsDir, f), 'utf8'))));
	}
	return out;
}

export async function getPreset(id: string) {
	return (await listPresets()).find((p) => p.id === id) ?? null;
}
