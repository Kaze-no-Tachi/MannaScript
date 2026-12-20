<script lang="ts">
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	import Section from '#lib/components/Section.svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { fmtDate, fmtDateTime, fmtMoney } from '#lib/format';
	import { call } from '#lib/api';
	let { data } = $props();
	const sort = new TableSort<(typeof data.runs)[number]>(
		'statement-runs',
		{
			run: { label: 'Run', type: 'date', get: (x) => x.createdAt },
			period: { label: 'Period', type: 'date', get: (x) => x.periodStart },
			by: { label: 'By', type: 'name', get: (x) => x.createdByName },
			count: { label: 'Statements', type: 'number', get: (x) => x.statementCount },
			emailed: { label: 'Emailed', type: 'number', get: (x) => x.emailed },
			total: { label: 'Total', type: 'number', get: (x) => x.totalCents }
		},
		{ defaultKey: 'run', defaultDir: 'desc' }
	);
	/** Enough rows for the wording already there (about 70 characters a line), so none of it hides behind a scroll bar. */
	const rowsFor = (t: string | null | undefined) => Math.max(3, (t ?? '').split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 70)), 0) + 1);
	let o = $derived(data.overview);
	let period = $state('year');
	let busy = $state(false);
	let error = $state('');
	let saved = $state('');
	let settingsError = $state('');
	const thisYear = new Date().getFullYear();
	let years = $derived([...new Set([thisYear, thisYear - 1, o.year])].sort((a, b) => b - a));
	const PERIOD_LABEL: Record<string, string> = { year: 'Full year', q1: 'Through March 31', q2: 'Through June 30', q3: 'Through September 30' };

	async function run() {
		error = '';
		busy = true;
		try {
			const r = await call<{ id: string }>('POST', '/api/v1/statement-runs', { year: o.year, period });
			await goto(`/giving/statements/${r.id}`);
		} catch (e) {
			error = (e as Error).message;
		} finally {
			busy = false;
		}
	}
	async function saveSettings(e: SubmitEvent) {
		e.preventDefault();
		settingsError = saved = '';
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		try {
			await call('PATCH', '/api/v1/settings/statements', { message: String(fd.get('message')), acknowledgment: String(fd.get('ack')), signerName: String(fd.get('signerName')), signerTitle: String(fd.get('signerTitle')) });
			saved = 'Saved. New statement runs use this wording; statements already issued keep theirs.';
			await invalidateAll();
		} catch (err) {
			settingsError = (err as Error).message;
		}
	}
	function target() {
		if (o.daysLeft > 1) return `${o.daysLeft} days left`;
		if (o.daysLeft === 1) return '1 day left';
		if (o.daysLeft === 0) return 'Today';
		return `${-o.daysLeft} ${o.daysLeft === -1 ? 'day' : 'days'} past`;
	}
</script>

<svelte:head><title>Statements · Giving · MannaScript</title></svelte:head>
<div class="spread page-head">
	<div><h1>Statements</h1><p>Year-end contribution statements for every giving unit, for printing and by email. Non-deductible funds stay off.</p></div>
	<div class="row">
		<label for="year" class="small" style="font-weight: 600">Year</label>
		<select id="year" style="width: 100px" value={String(o.year)} onchange={(e) => goto(`/giving/statements?year=${(e.target as HTMLSelectElement).value}`)}>{#each years as y}<option value={String(y)}>{y}</option>{/each}</select>
	</div>
</div>

<div class="stats">
	<div class="stat" data-card="target"><div class="lbl">Mail {o.year} statements by</div><div class="v">{fmtDate(o.targetDate)}</div><div class="small" class:bad={o.daysLeft < 0} class:muted={o.daysLeft >= 0}>{target()}</div></div>
	<div class="stat"><div class="lbl">Giving units with deductible gifts in {o.year}</div><div class="v">{o.unitsWithGifts}</div></div>
	<div class="stat"><div class="lbl">Open offerings dated {o.year}</div><div class="v">{o.openOfferings}</div><div class="small muted">{o.openOfferings ? 'Their gifts are not on statements until closed.' : 'Everything is counted.'}</div></div>
</div>
<p class="small muted" style="margin-top: -6px">January 31 is the customary target: donors need their statements in hand before they file (IRC 170(f)(8)).</p>

{#if o.canRun}
	<Section title="Run statements for {o.year}" icon="doc" tint="nv">
		{#if o.openOfferings}<p class="alert warn">{o.openOfferings} {o.openOfferings === 1 ? 'offering' : 'offerings'} dated {o.year} {o.openOfferings === 1 ? 'is' : 'are'} still open. Close {o.openOfferings === 1 ? 'it' : 'them'} first, or the gifts in {o.openOfferings === 1 ? 'it' : 'them'} will not be on the statements.</p>{/if}
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<fieldset class="row" style="gap: 16px; border: 0; padding: 0; margin: 0">
			<legend class="small" style="font-weight: 600; margin-bottom: 6px">Period</legend>
			{#each Object.entries(PERIOD_LABEL) as [k, label]}<label class="checkbox"><input type="radio" name="period" value={k} bind:group={period} /> {label}</label>{/each}
		</fieldset>
		<p class="small muted" style="margin: 0">A run makes one statement per giving unit and keeps each exactly as issued. You can print them all as one PDF, email those with an address, and reprint any one later. Running again makes a new set; the earlier one is kept.</p>
		<div><button class="btn primary" type="button" onclick={run} disabled={busy}>{busy ? 'Running…' : `Run ${PERIOD_LABEL[period].toLowerCase()} statements`}</button></div>
	</Section>
{/if}

<h2 style="margin: 4px 0 0">Statement runs</h2>
<SortBar sort={sort} />
<div class="table-wrap">
	<table class="t">
		<thead><tr><SortTh sort={sort} key="run">Run</SortTh><SortTh sort={sort} key="period">Period</SortTh><SortTh sort={sort} key="by">By</SortTh><SortTh sort={sort} key="count" class="num">Statements</SortTh><SortTh sort={sort} key="emailed" class="num">Emailed</SortTh><SortTh sort={sort} key="total" class="num">Total</SortTh><th scope="col"><span class="sr-only">Print</span></th></tr></thead>
		<tbody>
			{#each sort.rows(data.runs) as r (r.id)}
				<tr>
					<th scope="row"><a href="/giving/statements/{r.id}" style="text-decoration: none">{fmtDateTime(r.createdAt)}</a></th>
					<td>{fmtDate(r.periodStart)} to {fmtDate(r.periodEnd)}</td>
					<td>{r.createdByName}</td>
					<td class="num">{r.statementCount}</td>
					<td class="num">{r.emailed} of {r.withEmail}{#if r.sending}<span class="small muted"> (sending)</span>{/if}</td>
					<td class="num">{fmtMoney(r.totalCents)}</td>
					<td><a href="/api/v1/statement-runs/{r.id}/pdf" target="_blank" rel="noopener">PDF</a></td>
				</tr>
			{:else}<tr><td colspan="7" class="muted">No statements have been run yet.</td></tr>{/each}
		</tbody>
	</table>
</div>

<Section title="Statement wording" icon="doc" tint="gy">
	{#if o.canRun}
		<form class="stack" style="gap: 12px" onsubmit={saveSettings}>
			{#if settingsError}<p class="alert error" role="alert">{settingsError}</p>{/if}
			{#if saved}<p class="alert ok" role="status">{saved}</p>{/if}
			<div class="field"><label for="msg">Message at the top</label><textarea id="msg" name="message" rows={rowsFor(data.settings.message)}>{data.settings.message}</textarea></div>
			<div class="field">
				<label for="ack">Acknowledgment</label>
				<textarea id="ack" name="ack" rows={rowsFor(data.settings.acknowledgment)} required minlength="20" aria-describedby="ack-help">{data.settings.acknowledgment}</textarea>
				<span id="ack-help" class="small muted">Required by IRC 170(f)(8) and IRS Publication 1771. The default: “{data.settings.defaultAcknowledgment}” Payments that bought something are listed with their value, and the statement says so.</span>
			</div>
			<div class="form-grid">
				<div class="field"><label for="sn">Signed by (name)</label><input id="sn" name="signerName" value={data.settings.signerName} /></div>
				<div class="field"><label for="st">Title</label><input id="st" name="signerTitle" value={data.settings.signerTitle} /></div>
			</div>
			<div><button class="btn" type="submit">Save wording</button></div>
		</form>
	{:else}
		<p class="small">{data.settings.message}</p>
		<p class="small"><strong>Acknowledgment:</strong> {data.settings.acknowledgment}</p>
	{/if}
</Section>

<style>
	.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 16px; }
	.bad { color: var(--rk); }
</style>
