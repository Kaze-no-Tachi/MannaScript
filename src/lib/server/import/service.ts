import { error } from '@sveltejs/kit';
import { requireAny, can, type Actor } from '../actor';
import { listPresets, getPreset } from './presets';
import { readCsv, runImport, suggestMapping } from './engine';
import { GIVING_FIELDS, PEOPLE_FIELDS, type ImportTarget } from './fields';
import { listCustomFields } from '../services/customFields';

const MAX_FILE = 20 * 1024 * 1024;

export async function importOptions(actor: Actor | null) {
	const a = requireAny(actor, 'people.edit', 'giving.edit');
	const presets = (await listPresets()).filter((p) => (p.target === 'people' ? can(a, 'people.edit') : can(a, 'giving.edit')));
	const custom = can(a, 'people.edit') ? await listCustomFields(a) : [];
	return {
		presets,
		targets: [
			...(can(a, 'people.edit')
				? [{ target: 'people', label: 'People and households', fields: [...PEOPLE_FIELDS.filter((f) => !f.giving || can(a, 'giving.edit')), ...custom.filter((f) => f.active).map((f) => ({ key: `custom.${f.key}`, label: f.label, group: 'Custom fields' }))] }]
				: []),
			...(can(a, 'giving.edit') ? [{ target: 'giving', label: 'Giving history', fields: GIVING_FIELDS }] : [])
		]
	};
}

async function readFile(form: FormData) {
	const file = form.get('file');
	if (!(file instanceof File) || file.size === 0) error(400, 'Choose a CSV file.');
	if (file.size > MAX_FILE) error(413, 'That file is larger than 20 MB. Split it into smaller files.');
	return { name: file.name, text: await file.text() };
}

export async function inspectUpload(actor: Actor | null, form: FormData) {
	requireAny(actor, 'people.edit', 'giving.edit');
	const { text } = await readFile(form);
	const { headers, rows } = readCsv(text);
	const presetId = String(form.get('preset') ?? '');
	const preset = presetId ? await getPreset(presetId) : null;
	return { headers, rowCount: rows.length, sample: rows.slice(0, 5), suggested: suggestMapping(headers, preset) };
}

export async function importUpload(actor: Actor | null, form: FormData) {
	requireAny(actor, 'people.edit', 'giving.edit');
	const target = String(form.get('target') ?? '') as ImportTarget;
	if (target !== 'people' && target !== 'giving') error(400, 'Pick what the file contains.');
	requireAny(actor, target === 'people' ? 'people.edit' : 'giving.edit');
	const { name, text } = await readFile(form);
	const presetId = String(form.get('preset') ?? '');
	const preset = presetId ? await getPreset(presetId) : null;
	if (presetId && !preset) error(400, 'Unknown mapping preset.');
	if (preset && preset.target !== target) error(400, 'That preset is for a different kind of file.');
	let mapping: Record<string, string>;
	const raw = form.get('mapping');
	if (raw) {
		try {
			mapping = JSON.parse(String(raw));
		} catch {
			error(400, 'The column mapping is not valid.');
		}
	} else mapping = suggestMapping(readCsv(text).headers, preset);
	const dryRun = String(form.get('dryRun') ?? 'true') !== 'false';
	return runImport(actor, { target, csv: text, fileName: name, mapping, preset, dryRun });
}
