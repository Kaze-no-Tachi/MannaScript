<script lang="ts">
	import { call } from '$lib/api';
	let { data } = $props();
	type Result = { dryRun: boolean; rows: number; counts: Record<string, { create: number; update: number; unchanged: number }>; errors: { row: number; message: string }[]; warnings: string[] };

	const initialPreset = data.options.presets.find((p) => p.id === data.preset);
	let target = $state(initialPreset?.target ?? data.target ?? data.options.targets[0]?.target ?? 'people');
	let presetId = $state(initialPreset?.id ?? '');
	let file: File | null = $state(null);
	let headers = $state<string[]>([]);
	let sample = $state<Record<string, string>[]>([]);
	let rowCount = $state(0);
	let mapping = $state<Record<string, string>>({});
	let preview: Result | null = $state(null);
	let done: Result | null = $state(null);
	let busy = $state(false);
	let error = $state('');

	let presets = $derived(data.options.presets.filter((p) => p.target === target));
	let preset = $derived(presets.find((p) => p.id === presetId) ?? null);
	let fields = $derived(data.options.targets.find((t) => t.target === target)?.fields ?? []);
	let groups = $derived([...new Set(fields.map((f) => f.group))]);

	function reset() {
		headers = [];
		preview = null;
		done = null;
		error = '';
	}
	async function inspect() {
		if (!file) return;
		reset();
		busy = true;
		try {
			const fd = new FormData();
			fd.set('file', file);
			if (presetId) fd.set('preset', presetId);
			const r = await call('POST', '/api/v1/import/inspect', fd);
			headers = r.headers;
			sample = r.sample;
			rowCount = r.rowCount;
			mapping = Object.fromEntries(r.headers.map((h: string) => [h, r.suggested[h] ?? '']));
		} catch (e) {
			error = (e as Error).message;
		} finally {
			busy = false;
		}
	}
	async function run(dryRun: boolean) {
		if (!file) return;
		error = '';
		busy = true;
		try {
			const fd = new FormData();
			fd.set('file', file);
			fd.set('target', target);
			if (presetId) fd.set('preset', presetId);
			fd.set('mapping', JSON.stringify(Object.fromEntries(Object.entries(mapping).filter(([, v]) => v))));
			fd.set('dryRun', String(dryRun));
			const r = await call<Result>('POST', '/api/v1/import', fd);
			if (dryRun) preview = r;
			else done = r;
		} catch (e) {
			error = (e as Error).message;
		} finally {
			busy = false;
		}
	}
	const total = (r: Result) => Object.values(r.counts).reduce((n, c) => n + c.create + c.update, 0);
</script>

<svelte:head><title>Import · MannaScript</title></svelte:head>
<div class="page-head">
	<h1>Import</h1>
	<p>Bring in people, households and giving history from a CSV file. You always see a preview first; nothing is saved until you press Import.</p>
</div>
{#if error}<p class="alert error" role="alert">{error}</p>{/if}

{#if done}
	<section class="card stack">
		<h2 style="margin: 0">Import finished</h2>
		<p>{done.rows} rows read, {total(done)} records added or changed{done.errors.length ? `, ${done.errors.length} rows skipped` : ''}.</p>
		{@render counts(done)}
		<div class="row"><a class="btn primary" href={target === 'giving' ? '/giving' : '/members'}>Open {target === 'giving' ? 'giving units' : 'members'}</a><button class="btn" type="button" onclick={() => { file = null; reset(); }}>Import another file</button></div>
	</section>
{:else}
	<section class="card stack">
		<h2 style="margin: 0">1. Choose the file</h2>
		<div class="form-grid">
			<div class="field">
				<label for="target">What is in the file</label>
				<select id="target" bind:value={target} onchange={() => { presetId = ''; reset(); }}>
					{#each data.options.targets as t}<option value={t.target}>{t.label}</option>{/each}
				</select>
			</div>
			<div class="field">
				<label for="preset">Where it came from</label>
				<select id="preset" bind:value={presetId} onchange={() => { if (file) inspect(); }}>
					<option value="">Another program (match columns by hand)</option>
					{#each presets as p}<option value={p.id}>{p.name}</option>{/each}
				</select>
			</div>
			<div class="field">
				<label for="file">CSV file</label>
				<input id="file" type="file" accept=".csv,text/csv" onchange={(e) => { file = (e.target as HTMLInputElement).files?.[0] ?? null; inspect(); }} />
			</div>
		</div>
		{#if preset && !preset.verified}<p class="alert warn">{preset.note}</p>{/if}
	</section>

	{#if headers.length}
		<section class="card stack">
			<h2 style="margin: 0">2. Match the columns</h2>
			<p class="muted">{rowCount} rows. Pick what each column holds; leave a column on “Skip” to ignore it.</p>
			<div class="table-wrap">
				<table class="t">
					<thead><tr><th scope="col">Column in the file</th><th scope="col">Example</th><th scope="col">MannaScript field</th></tr></thead>
					<tbody>
						{#each headers as h, i}
							<tr>
								<th scope="row">{h}</th>
								<td class="small muted">{sample.map((s) => s[h]).filter(Boolean).slice(0, 2).join(' · ')}</td>
								<td>
									<label class="sr-only" for="map-{i}">Field for {h}</label>
									<select id="map-{i}" bind:value={mapping[h]} onchange={() => (preview = null)}>
										<option value="">Skip</option>
										{#each groups as g}<optgroup label={g}>{#each fields.filter((f) => f.group === g) as f}<option value={f.key}>{f.label}</option>{/each}</optgroup>{/each}
									</select>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
			<div><button class="btn primary" type="button" disabled={busy} onclick={() => run(true)}>{busy ? 'Checking…' : 'Preview'}</button></div>
		</section>
	{/if}

	{#if preview}
		<section class="card stack">
			<h2 style="margin: 0">3. Preview</h2>
			<p>Nothing has been saved yet. This is what will happen:</p>
			{@render counts(preview)}
			<div class="row">
				<button class="btn primary" type="button" disabled={busy} onclick={() => run(false)}>{busy ? 'Importing…' : `Import ${preview.rows - preview.errors.length} rows`}</button>
				<span class="small muted">Rows with problems are skipped. You can fix the file and import it again; nothing is added twice.</span>
			</div>
		</section>
	{/if}
{/if}

{#snippet counts(r: Result)}
	{#each r.warnings as w}<p class="alert warn">{w}</p>{/each}
	<div class="table-wrap">
		<table class="t" style="max-width: 640px">
			<thead><tr><th scope="col">Records</th><th scope="col" class="num">New</th><th scope="col" class="num">Changed</th><th scope="col" class="num">Already there</th></tr></thead>
			<tbody>
				{#each Object.entries(r.counts) as [k, c]}<tr><th scope="row">{k[0].toUpperCase() + k.slice(1)}</th><td class="num">{c.create}</td><td class="num">{c.update}</td><td class="num">{c.unchanged}</td></tr>{/each}
			</tbody>
		</table>
	</div>
	{#if r.errors.length}
		<div class="alert error">
			<strong>{r.errors.length} {r.errors.length === 1 ? 'row has a problem' : 'rows have problems'} and will be skipped:</strong>
			<ul style="margin: 6px 0 0; padding-left: 18px">{#each r.errors.slice(0, 50) as e}<li>Line {e.row}: {e.message}</li>{/each}</ul>
		</div>
	{/if}
{/snippet}
