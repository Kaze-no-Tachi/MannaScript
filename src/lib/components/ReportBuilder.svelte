<script lang="ts">
	/**
	 * The custom report builder (reports.md part 2): what it lists, filters, columns (add, remove, and
	 * reorder by dragging or with the Up and Down buttons), group and total, sort, and who it is shared
	 * with. The preview below runs on the server as things change: the first 50 rows, the totals and the
	 * row count. Only subjects and fields this person can see are offered; the server checks again.
	 */
	import { goto } from '$app/navigation';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import GripVertical from '@lucide/svelte/icons/grip-vertical';
	import X from '@lucide/svelte/icons/x';
	import { call, fieldError } from '#lib/api';
	import ReportView from './ReportView.svelte';
	import Section from './Section.svelte';
	import { RANGE_LABEL, RANGE_PRESETS, type ReportResult } from '#lib/reports';
	import {
		DATE_FIELDS,
		DEFAULT_COLUMNS,
		FIELDS,
		MISSING,
		MISSING_LABEL,
		SUBJECT_BLURB,
		SUBJECT_FILTERS,
		SUBJECT_LABEL,
		type FieldDef,
		type ReportDefinition,
		type ReportFilters,
		type Subject
	} from '#lib/reportFields';
	import { OUTCOME_LABEL, OUTCOMES } from '#lib/visitation';

	interface Options {
		subjects: Subject[];
		custom: { key: string; label: string; type: string }[];
		groups: { id: string; name: string; kind: string }[];
		funds: { id: string; name: string }[];
		services: { id: string; name: string }[];
		roles: { key: string; name: string }[];
		perms: string[];
	}
	let { options, initial = null, id = null }: { options: Options; initial?: ReportDefinition | null; id?: string | null } = $props();

	const STATUS_CHOICES: [string, string][] = [
		['', 'Anyone'],
		['members', 'Members'],
		['roll', 'On the roll (members and non-resident)'],
		['non_resident', 'Non-resident members'],
		['attenders', 'Attenders'],
		['visitors', 'Visitors and prospects'],
		['prospects', 'Prospects'],
		['nonmembers', 'Not on the roll'],
		['former', 'Former members and deceased']
	];
	const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

	// Writable deriveds: they start from the page's data and the builder changes them.
	let def = $derived<ReportDefinition>(
		initial ? structuredClone($state.snapshot(initial)) : { name: '', description: '', subject: options.subjects[0], filters: {}, columns: [...DEFAULT_COLUMNS[options.subjects[0]]], groupBy: null, sort: null, sharedRoles: [] }
	);
	const held = $derived(new Set(options.perms));
	const canSee = (f: { giving?: boolean; needs?: string[] }) => (!f.giving || held.has('giving.view')) && (f.needs ?? []).every((p) => held.has(p));
	/** Every field of this subject this person may use, custom fields included for People. */
	const fields = $derived<FieldDef[]>([
		...FIELDS[def.subject].filter(canSee),
		...(def.subject === 'people' ? options.custom.map((c) => ({ key: c.key, label: c.label, type: c.type === 'date' ? ('date' as const) : ('text' as const) })) : [])
	]);
	const fieldOf = (k: string) => fields.find((f) => f.key === k);
	const unused = $derived(fields.filter((f) => !def.columns.includes(f.key)));
	const groupable = $derived(fields.filter((f) => f.group));
	const offered = $derived(SUBJECT_FILTERS[def.subject]);
	const dateFields = $derived(DATE_FIELDS[def.subject]);

	function setSubject(s: Subject) {
		if (s === def.subject) return;
		def = { ...def, subject: s, filters: {}, columns: DEFAULT_COLUMNS[s].filter((k) => FIELDS[s].some((f) => f.key === k && canSee(f))), groupBy: null, sort: null };
	}
	function setFilter<K extends keyof ReportFilters>(k: K, v: ReportFilters[K] | '' | undefined | null) {
		const f = { ...def.filters };
		if (v === '' || v === undefined || v === null || (Array.isArray(v) && !v.length)) delete f[k];
		else f[k] = v as ReportFilters[K];
		def = { ...def, filters: f };
	}
	function toggleMissing(m: (typeof MISSING)[number], on: boolean) {
		const cur = new Set(def.filters.missing ?? []);
		if (on) cur.add(m);
		else cur.delete(m);
		setFilter('missing', MISSING.filter((x) => cur.has(x)));
	}
	function setDate(part: 'field' | 'preset' | 'from' | 'to', v: string) {
		const d = { ...(def.filters.date ?? { field: dateFields[0]?.key ?? '', preset: 'this_year' as const }) };
		if (part === 'field' && !v) return setFilter('date', undefined);
		(d as Record<string, string>)[part] = v;
		setFilter('date', d);
	}

	// Columns
	function addColumn(k: string) {
		if (k && !def.columns.includes(k)) def = { ...def, columns: [...def.columns, k] };
	}
	function removeColumn(k: string) {
		def = { ...def, columns: def.columns.filter((c) => c !== k), sort: def.sort?.key === k ? null : def.sort };
	}
	function move(from: number, to: number) {
		if (to < 0 || to >= def.columns.length || from === to) return;
		const cols = [...def.columns];
		const [c] = cols.splice(from, 1);
		cols.splice(to, 0, c);
		def = { ...def, columns: cols };
	}
	let dragging = $state<number | null>(null);
	let over = $state<number | null>(null);

	function toggleRole(k: string, on: boolean) {
		const cur = new Set(def.sharedRoles ?? []);
		if (on) cur.add(k);
		else cur.delete(k);
		def = { ...def, sharedRoles: options.roles.map((r) => r.key).filter((x) => cur.has(x)) };
	}

	// The live preview, a moment after the last change.
	let preview = $state<(ReportResult & { totalRows: number }) | null>(null);
	let previewErr = $state('');
	let loading = $state(false);
	let seq = 0;
	$effect(() => {
		const body = $state.snapshot(def);
		const mine = ++seq;
		const t = setTimeout(async () => {
			loading = true;
			try {
				const r = await call<ReportResult & { totalRows: number }>('POST', '/api/v1/reports/custom/preview', { ...body, name: body.name || 'Preview' });
				if (mine === seq) {
					preview = r;
					previewErr = '';
				}
			} catch (e) {
				if (mine === seq) previewErr = (e as Error).message;
			} finally {
				if (mine === seq) loading = false;
			}
		}, 350);
		return () => clearTimeout(t);
	});

	let saving = $state(false);
	let err = $state<unknown>(null);
	async function save(e: SubmitEvent) {
		e.preventDefault();
		saving = true;
		err = null;
		try {
			const body = $state.snapshot(def);
			const r = id ? await call<{ id: string }>('PATCH', `/api/v1/reports/custom/${id}`, body) : await call<{ id: string }>('POST', '/api/v1/reports/custom', body);
			await goto(`/reports/custom/${r.id}`);
		} catch (e2) {
			err = e2;
		} finally {
			saving = false;
		}
	}
	const message = $derived(err ? (err as Error).message : '');
	const previewKey = $derived(preview ? JSON.stringify([preview.columns.map((c) => c.key), def.groupBy]) : '');
</script>

<form class="builder" onsubmit={save} aria-label="Build a report" data-guard>
	{#if message}<p class="alert error" role="alert">{message}</p>{/if}

	<Section title="What it lists" icon="list" tint="nv" id="rb-subject">
		<div class="subjects" role="radiogroup" aria-label="What the report lists">
			{#each options.subjects as s (s)}
				<label class="choice" class:on={def.subject === s}>
					<input type="radio" name="subject" value={s} checked={def.subject === s} onchange={() => setSubject(s)} />
					<span><strong>{SUBJECT_LABEL[s]}</strong><span class="small muted">{SUBJECT_BLURB[s]}</span></span>
				</label>
			{/each}
		</div>
	</Section>

	<Section title="Filters" icon="search" tint="nv" id="rb-filters">
		<div class="form-grid">
			{#if offered.includes('person')}
				<div class="field"><label for="rb-q">Name or text</label><input id="rb-q" value={def.filters.q ?? ''} oninput={(e) => setFilter('q', e.currentTarget.value)} /></div>
				<div class="field">
					<label for="rb-status">Status</label>
					<select id="rb-status" value={def.filters.status ?? ''} onchange={(e) => setFilter('status', e.currentTarget.value)}>{#each STATUS_CHOICES as [v, l] (v)}<option value={v}>{l}</option>{/each}</select>
				</div>
				<div class="field">
					<label for="rb-gender">Gender</label>
					<select id="rb-gender" value={def.filters.gender ?? ''} onchange={(e) => setFilter('gender', e.currentTarget.value as 'male' | 'female')}><option value="">Anyone</option><option value="male">Male</option><option value="female">Female</option></select>
				</div>
				<div class="field">
					<label for="rb-role">Household role</label>
					<select id="rb-role" value={def.filters.householdRole ?? ''} onchange={(e) => setFilter('householdRole', e.currentTarget.value as ReportFilters['householdRole'])}><option value="">Any</option><option value="head">Head</option><option value="spouse">Spouse</option><option value="child">Child</option><option value="other">Other</option></select>
				</div>
				<div class="field narrow"><label for="rb-agemin">Age from</label><input id="rb-agemin" type="number" min="0" max="130" value={def.filters.ageMin ?? ''} oninput={(e) => setFilter('ageMin', e.currentTarget.value === '' ? undefined : Number(e.currentTarget.value))} /></div>
				<div class="field narrow"><label for="rb-agemax">Age to</label><input id="rb-agemax" type="number" min="0" max="130" value={def.filters.ageMax ?? ''} oninput={(e) => setFilter('ageMax', e.currentTarget.value === '' ? undefined : Number(e.currentTarget.value))} /></div>
				<div class="field">
					<label for="rb-bmonth">Birthday month</label>
					<select id="rb-bmonth" value={String(def.filters.birthdayMonth ?? '')} onchange={(e) => setFilter('birthdayMonth', e.currentTarget.value ? Number(e.currentTarget.value) : undefined)}><option value="">Any</option>{#each MONTHS as m, i (m)}<option value={String(i + 1)}>{m}</option>{/each}</select>
				</div>
			{/if}
			{#if offered.includes('household')}
				<div class="field"><label for="rb-hq">Household name</label><input id="rb-hq" value={def.filters.q ?? ''} oninput={(e) => setFilter('q', e.currentTarget.value)} /></div>
				<div class="field">
					<label for="rb-hstatus">Someone living there is</label>
					<select id="rb-hstatus" value={def.filters.status ?? ''} onchange={(e) => setFilter('status', e.currentTarget.value)}>{#each STATUS_CHOICES as [v, l] (v)}<option value={v}>{l}</option>{/each}</select>
				</div>
			{/if}
			{#if offered.includes('person') || offered.includes('household')}
				<div class="field"><label for="rb-tags">Tags</label><input id="rb-tags" value={def.filters.tags ?? ''} placeholder="shut-in, needs a ride" aria-describedby="rb-tags-h" oninput={(e) => setFilter('tags', e.currentTarget.value)} /><span class="hint" id="rb-tags-h">Separate tags with commas</span></div>
				{#if def.filters.tags}
					<div class="field narrow">
						<label for="rb-tagmode">Match</label>
						<select id="rb-tagmode" value={def.filters.tagMode ?? 'all'} onchange={(e) => setFilter('tagMode', e.currentTarget.value as 'all' | 'any')}><option value="all">All tags</option><option value="any">Any tag</option></select>
					</div>
				{/if}
			{/if}
			{#if offered.includes('group') && options.groups.length}
				<div class="field">
					<label for="rb-group">Group or class</label>
					<select id="rb-group" value={def.filters.groupId ?? ''} onchange={(e) => setFilter('groupId', e.currentTarget.value)}>
						<option value="">Any</option>
						{#each options.groups as g (g.id)}<option value={g.id}>{g.name}{g.kind === 'class' ? ' (Sunday school)' : ''}</option>{/each}
					</select>
				</div>
			{/if}
			{#if offered.includes('person') && options.custom.length}
				<div class="field">
					<label for="rb-ck">Custom field</label>
					<select id="rb-ck" value={def.filters.customKey ?? ''} onchange={(e) => setFilter('customKey', e.currentTarget.value)}><option value="">None</option>{#each options.custom as c (c.key)}<option value={c.key.slice(7)}>{c.label}</option>{/each}</select>
				</div>
				{#if def.filters.customKey}<div class="field"><label for="rb-cv">Equals</label><input id="rb-cv" value={def.filters.customValue ?? ''} oninput={(e) => setFilter('customValue', e.currentTarget.value)} /></div>{/if}
			{/if}
			{#if offered.includes('fund')}
				<div class="field"><label for="rb-fund">Fund</label><select id="rb-fund" value={def.filters.fundId ?? ''} onchange={(e) => setFilter('fundId', e.currentTarget.value)}><option value="">Any</option>{#each options.funds as f (f.id)}<option value={f.id}>{f.name}</option>{/each}</select></div>
			{/if}
			{#if offered.includes('method')}
				<div class="field"><label for="rb-method">Method</label><select id="rb-method" value={def.filters.method ?? ''} onchange={(e) => setFilter('method', e.currentTarget.value as ReportFilters['method'])}><option value="">Any</option><option value="cash">Cash</option><option value="check">Check</option><option value="other">Other</option><option value="noncash">Noncash</option></select></div>
			{/if}
			{#if offered.includes('outcome')}
				<div class="field"><label for="rb-outcome">Outcome</label><select id="rb-outcome" value={def.filters.outcome ?? ''} onchange={(e) => setFilter('outcome', e.currentTarget.value)}><option value="">Any</option>{#each OUTCOMES as o (o)}<option value={o}>{OUTCOME_LABEL[o]}</option>{/each}</select></div>
			{/if}
			{#if offered.includes('recordType')}
				<div class="field"><label for="rb-rtype">Record</label><select id="rb-rtype" value={def.filters.recordType ?? ''} onchange={(e) => setFilter('recordType', e.currentTarget.value as ReportFilters['recordType'])}><option value="">Salvations and baptisms</option><option value="salvation">Salvations</option><option value="baptism">Baptisms</option></select></div>
			{/if}
			{#if offered.includes('service')}
				<div class="field"><label for="rb-service">Service</label><select id="rb-service" value={def.filters.serviceId ?? ''} onchange={(e) => setFilter('serviceId', e.currentTarget.value)}><option value="">Any</option>{#each options.services as s (s.id)}<option value={s.id}>{s.name}</option>{/each}</select></div>
			{/if}
			{#if dateFields.length}
				<div class="field">
					<label for="rb-dfield">Dates by</label>
					<select id="rb-dfield" value={def.filters.date?.field ?? ''} onchange={(e) => setDate('field', e.currentTarget.value)}><option value="">Any date</option>{#each dateFields as d (d.key)}<option value={d.key}>{d.label}</option>{/each}</select>
				</div>
				{#if def.filters.date}
					<div class="field">
						<label for="rb-dpreset">Range</label>
						<select id="rb-dpreset" value={def.filters.date.preset} onchange={(e) => setDate('preset', e.currentTarget.value)} aria-describedby="rb-dpreset-h">{#each RANGE_PRESETS as p (p)}<option value={p}>{RANGE_LABEL[p]}</option>{/each}</select>
						<span class="hint" id="rb-dpreset-h">Moves with time: This year is always this year.</span>
					</div>
					{#if def.filters.date.preset === 'custom'}
						<div class="field"><label for="rb-dfrom">From</label><input id="rb-dfrom" type="date" value={def.filters.date.from ?? ''} onchange={(e) => setDate('from', e.currentTarget.value)} /></div>
						<div class="field"><label for="rb-dto">To</label><input id="rb-dto" type="date" value={def.filters.date.to ?? ''} onchange={(e) => setDate('to', e.currentTarget.value)} /></div>
					{/if}
				{/if}
			{/if}
		</div>
		{#if offered.includes('missing')}
			<fieldset class="missing">
				<legend>Missing information</legend>
				{#each MISSING.filter((m) => (def.subject === 'households' ? m === 'address' || m === 'phone' : m !== 'baptism' || held.has('spiritual.view'))) as m (m)}
					<label class="check"><input type="checkbox" checked={def.filters.missing?.includes(m) ?? false} onchange={(e) => toggleMissing(m, e.currentTarget.checked)} />{MISSING_LABEL[m]}</label>
				{/each}
			</fieldset>
		{/if}
	</Section>

	<Section title="Columns" icon="layers" tint="nv" id="rb-columns">
		<ol class="cols" aria-label="Columns, in order">
			{#each def.columns as k, i (k)}
				{@const f = fieldOf(k)}
				<li
					class="col"
					class:over={over === i && dragging !== null && dragging !== i}
					draggable="true"
					ondragstart={(e) => {
						dragging = i;
						e.dataTransfer?.setData('text/plain', k);
					}}
					ondragover={(e) => {
						e.preventDefault();
						over = i;
					}}
					ondragleave={() => (over = over === i ? null : over)}
					ondrop={(e) => {
						e.preventDefault();
						if (dragging !== null) move(dragging, i);
						dragging = null;
						over = null;
					}}
					ondragend={() => {
						dragging = null;
						over = null;
					}}
					data-testid="rb-column"
				>
					<span class="grip" aria-hidden="true"><GripVertical size={16} /></span>
					<span class="nm">{f?.label ?? k}{#if f?.giving}<span class="chip neutral">Giving</span>{/if}</span>
					<button type="button" class="icon-btn" disabled={i === 0} onclick={() => move(i, i - 1)} aria-label="Move {f?.label ?? k} up"><ArrowUp size={16} /></button>
					<button type="button" class="icon-btn" disabled={i === def.columns.length - 1} onclick={() => move(i, i + 1)} aria-label="Move {f?.label ?? k} down"><ArrowDown size={16} /></button>
					<button type="button" class="icon-btn" disabled={def.columns.length === 1} onclick={() => removeColumn(k)} aria-label="Remove {f?.label ?? k}"><X size={16} /></button>
				</li>
			{/each}
		</ol>
		{#if fieldError(err, 'columns')}<span class="err">{fieldError(err, 'columns')}</span>{/if}
		{#if unused.length}
			<div class="field add">
				<label for="rb-add">Add a column</label>
				<select id="rb-add" value="" onchange={(e) => { addColumn(e.currentTarget.value); e.currentTarget.value = ''; }}>
					<option value="">Choose a field</option>
					{#each unused as f (f.key)}<option value={f.key}>{f.label}{f.giving ? ' (giving)' : ''}</option>{/each}
				</select>
			</div>
		{/if}
		<div class="form-grid">
			<div class="field">
				<label for="rb-group-by">Group by</label>
				<select id="rb-group-by" value={def.groupBy ?? ''} onchange={(e) => (def = { ...def, groupBy: e.currentTarget.value || null })} aria-describedby="rb-group-by-h">
					<option value="">No grouping</option>
					{#each groupable as f (f.key)}<option value={f.key}>{f.label}</option>{/each}
				</select>
				<span class="hint" id="rb-group-by-h">Each group shows its count, and sums of money and counts</span>
			</div>
			<div class="field">
				<label for="rb-sort">Sort by</label>
				<select id="rb-sort" value={def.sort?.key ?? ''} onchange={(e) => (def = { ...def, sort: e.currentTarget.value ? { key: e.currentTarget.value, dir: def.sort?.dir ?? 'asc' } : null })}>
					<option value="">The usual order</option>
					{#each def.columns as k (k)}<option value={k}>{fieldOf(k)?.label ?? k}</option>{/each}
				</select>
			</div>
			{#if def.sort}
				<div class="field narrow">
					<label for="rb-dir">Order</label>
					<select id="rb-dir" value={def.sort.dir} onchange={(e) => (def = { ...def, sort: { key: def.sort!.key, dir: e.currentTarget.value as 'asc' | 'desc' } })}><option value="asc">Ascending</option><option value="desc">Descending</option></select>
				</div>
			{/if}
		</div>
	</Section>

	<Section title="Name and sharing" icon="key" tint="nv" id="rb-save">
		<div class="form-grid">
			<div class="field wide">
				<label for="rb-name">Report name</label>
				<input id="rb-name" value={def.name} maxlength="120" required oninput={(e) => (def = { ...def, name: e.currentTarget.value })} />
				{#if fieldError(err, 'name')}<span class="err">{fieldError(err, 'name')}</span>{/if}
			</div>
			<div class="field wide"><label for="rb-desc">Description <span class="muted small">(optional)</span></label><input id="rb-desc" value={def.description ?? ''} maxlength="500" oninput={(e) => (def = { ...def, description: e.currentTarget.value })} /></div>
		</div>
		<fieldset class="roles">
			<legend>Share with</legend>
			<p class="small muted">Shared reports appear under Church reports for these roles. Each person sees only the columns their own role allows.</p>
			{#each options.roles as r (r.key)}
				<label class="check"><input type="checkbox" checked={def.sharedRoles?.includes(r.key) ?? false} onchange={(e) => toggleRole(r.key, e.currentTarget.checked)} />{r.name}</label>
			{/each}
		</fieldset>
		<div class="row"><button class="btn primary" type="submit" disabled={saving}>{id ? 'Save changes' : 'Save report'}</button><a class="btn" href={id ? `/reports/custom/${id}` : '/reports/custom'}>Cancel</a></div>
	</Section>
</form>

<section class="preview" aria-labelledby="rb-preview-h" aria-busy={loading}>
	<h2 id="rb-preview-h">Preview {#if preview}<span class="small muted" data-testid="rb-preview-count">{preview.totalRows} {preview.totalRows === 1 ? 'row' : 'rows'}{preview.totalRows > preview.rows.length ? `, showing the first ${preview.rows.length}` : ''}</span>{/if}</h2>
	{#if previewErr}<p class="alert error" role="alert">{previewErr}</p>{/if}
	{#if preview}
		{#key previewKey}<ReportView report={preview} param="psort" />{/key}
	{:else if !previewErr}<p class="muted">Loading the preview.</p>{/if}
</section>

<style>
	.builder { display: grid; gap: 1rem; }
	.subjects { display: grid; grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr)); gap: .5rem; }
	.choice { display: flex; gap: .75rem; align-items: center; padding: .75rem .875rem; border: 1px solid var(--ln); border-radius: var(--r-ctl); background: var(--sf); cursor: pointer; }
	.choice.on { border-color: var(--pr); box-shadow: inset 0 0 0 1px var(--pr); }
	.choice > span { display: flex; flex-direction: column; }
	.missing, .roles { border: 0; padding: 0; margin: .75rem 0 0; display: flex; flex-wrap: wrap; gap: .5rem 1.25rem; }
	.missing legend, .roles legend { font-weight: 700; margin-bottom: .375rem; width: 100%; }
	.roles p { width: 100%; margin: 0 0 .25rem; }
	.check { display: inline-flex; gap: .5rem; align-items: center; }
	.cols { list-style: none; padding: 0; margin: 0 0 .75rem; display: grid; gap: .375rem; max-width: 34rem; }
	.col { display: flex; align-items: center; gap: .375rem; padding: .375rem .5rem; border: 1px solid var(--ln); border-radius: var(--r-ctl); background: var(--sf); }
	.col.over { border-color: var(--pr); box-shadow: inset 0 2px 0 var(--pr); }
	.grip { color: var(--mu); cursor: grab; display: inline-flex; }
	.nm { flex: 1; display: flex; gap: .5rem; align-items: center; }
	.icon-btn { background: none; border: 1px solid transparent; border-radius: 6px; padding: .25rem; color: var(--mu); cursor: pointer; display: inline-flex; }
	.icon-btn:hover:not(:disabled) { border-color: var(--ln); color: var(--tx); }
	.icon-btn:disabled { opacity: .35; cursor: default; }
	.add { max-width: 20rem; }
	.row { display: flex; gap: .5rem; margin-top: 1rem; }
	.preview { margin-top: 1.5rem; }
	.preview h2 { font-size: 1.125rem; display: flex; gap: .75rem; align-items: baseline; flex-wrap: wrap; }
</style>
