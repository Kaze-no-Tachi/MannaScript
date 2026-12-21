<script lang="ts">
	import Section from '#lib/components/Section.svelte';
	import { invalidateAll } from '$app/navigation';
	import { call } from '#lib/api';
	import { fmtDate, fmtDateTime } from '#lib/format';
	import { bytesText, dollarsText, rateText } from '#lib/storageEstimate';
	let { data } = $props();
	let busy = $state(false);
	let error = $state('');
	const now = $derived(data.now);
	const r2 = $derived(data.r2);
	const biggest = $derived(Math.max(1, ...data.growth.map((m) => m.total)));
	const monthName = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
	const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
	const gb = (n: number) => n.toFixed(n >= 10 ? 1 : 2);
	async function countNow() {
		busy = true;
		error = '';
		try {
			await call('POST', '/api/v1/settings/storage');
			await invalidateAll();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head><title>Storage · MannaScript</title></svelte:head>

<p class="muted">
	Documents and photos are kept {now.backend === 'r2' ? 'in Cloudflare R2' : 'on this server (local storage)'}. Counted {fmtDateTime(now.at)}{data.lastNightly ? `; the last nightly count was ${fmtDate(data.lastNightly)}` : ''}.
</p>

{#if data.warnings.length}
	<div class="warnings" data-testid="storage-warnings">
		{#each data.warnings as w (w.text)}<p class="alert warn" role="alert">{w.text}</p>{/each}
	</div>
{/if}
{#if error}<p class="alert error" role="alert">{error}</p>{/if}

<Section title="Now" subtitle="What MannaScript is using today" icon="database" tint="nv" id="now">
	{#snippet actions()}<button class="btn" type="button" onclick={countNow} disabled={busy}>{busy ? 'Counting…' : 'Count again now'}</button>{/snippet}
	<div class="table-wrap">
		<table class="t" aria-label="Storage now">
			<thead><tr><th scope="col">What</th><th scope="col" class="num">Files</th><th scope="col" class="num">Size</th></tr></thead>
			<tbody>
				<tr><th scope="row">Database</th><td class="num">–</td><td class="num" data-testid="db-bytes">{bytesText(now.databaseBytes)}</td></tr>
				<tr><th scope="row">Documents</th><td class="num" data-testid="doc-count">{now.documents.count}</td><td class="num">{bytesText(now.documents.bytes)}</td></tr>
				{#each now.documents.byCategory as c (c.category)}
					<tr class="sub"><th scope="row">{c.category}</th><td class="num">{c.count}</td><td class="num">{bytesText(c.bytes)}</td></tr>
				{/each}
				<tr><th scope="row">Photos</th><td class="num" data-testid="photo-count">{now.photos.count}</td><td class="num">{bytesText(now.photos.bytes)}</td></tr>
				<tr><th scope="row">Backups on this server</th><td class="num">{now.localBackups.count}</td><td class="num">{bytesText(now.localBackups.bytes)}</td></tr>
				<tr>
					<th scope="row">Off-site backup copies</th>
					{#if !now.offsite.configured}<td colspan="2" class="num muted">No off-site storage is set</td>
					{:else if !now.offsite.countedAt}<td colspan="2" class="num muted">Counted tonight</td>
					{:else}<td class="num">{now.offsite.count}</td><td class="num">{bytesText(now.offsite.bytes)}</td>{/if}
				</tr>
			</tbody>
		</table>
	</div>
	{#each now.disks as d (d.label)}
		{@const used = pct(d.used, d.total)}
		<div class="disk">
			<div class="disk-head"><span class="lbl">Server disk: {d.label}</span><span>{bytesText(d.used)} used, {bytesText(d.free)} free</span></div>
			<div class="bar" role="meter" aria-label="Server disk used: {d.label}" aria-valuemin="0" aria-valuemax="100" aria-valuenow={used} aria-valuetext="{used}% used">
				<span class:full={used > 80} style="width: {used}%"></span>
			</div>
		</div>
	{/each}
</Section>

<Section title="Growth" subtitle="Added each month, the last 6 months" icon="chart" tint="gn" id="growth">
	<div class="table-wrap">
		<table class="t" aria-label="Growth by month">
			<thead><tr><th scope="col">Month</th><th scope="col" class="num">Documents</th><th scope="col" class="num">Photos</th><th scope="col" class="num">Backups</th><th scope="col">Added</th></tr></thead>
			<tbody>
				{#each data.growth as m (m.month)}
					<tr>
						<th scope="row">{monthName(m.month)}</th>
						<td class="num">{bytesText(m.documents)}</td>
						<td class="num">{bytesText(m.photos)}</td>
						<td class="num">{m.backups === null ? '–' : `${m.backups < 0 ? '-' : ''}${bytesText(Math.abs(m.backups))}`}</td>
						<td class="growbar">{#if m.total > 0}<span style="width: {pct(m.total, biggest)}%"></span>{/if}<span class="sr-only">{bytesText(m.total)}</span></td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	<p data-testid="projection"><strong>{data.projection.text}</strong></p>
	<p class="small muted">Backups show the change in the backups kept on this server, from the nightly counts.</p>
</Section>

<Section title="R2 estimate" subtitle="What Cloudflare R2 costs for these files" icon="coins" tint="gd" id="r2">
	<div class="r2 card-row">
		<div><div class="lbl">{r2.usingR2 ? 'Stored in R2' : 'Would be stored in R2'}</div><div class="big" data-testid="r2-gb">{gb(r2.estimate.month.gbMonth)} GB-month</div></div>
		<div><div class="lbl">This month</div><div class="big" data-testid="r2-month">{r2.estimate.month.overFree ? dollarsText(r2.estimate.month.dollars) : 'Free'}</div></div>
		<div><div class="lbl">Next 12 months</div><div class="big" data-testid="r2-year">{r2.estimate.yearDollars > 0 ? dollarsText(r2.estimate.yearDollars) : 'Free'}</div></div>
	</div>
	<p>
		{#if !r2.usingR2}Documents and photos are on this server now. If they moved to R2 they would use about {gb(r2.estimate.month.gbMonth)} GB-month.{/if}
		R2 is free up to {r2.pricing.freeGBMonth} GB-month, then {rateText(r2.pricing.dollarsPerGBMonth)} per GB-month. In a year at this rate: about {gb(r2.estimate.gbMonthInAYear)} GB-month.
	</p>
	{#if r2.operations}
		<p data-testid="r2-ops">Operations this month: {r2.operations.classA.toLocaleString('en-US')} writes and listings, {r2.operations.classB.toLocaleString('en-US')} reads (free up to {r2.pricing.freeClassA.toLocaleString('en-US')} and {r2.pricing.freeClassB.toLocaleString('en-US')}).</p>
	{/if}
	<p class="small muted">Rates as of {fmtDate(r2.pricing.setOn)}. Off-site backup copies count when that bucket is in R2 too.</p>
</Section>

<style>
	.warnings { display: grid; gap: .5rem; margin-bottom: 1rem; }
	tr.sub th { padding-left: 1.75rem; font-weight: 500; color: var(--t2); }
	.disk { margin-top: 1.25rem; }
	.disk-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: .5rem; margin-bottom: .4rem; }
	.bar { height: .875rem; border-radius: 999px; background: var(--sf2); overflow: hidden; }
	.bar span { display: block; height: 100%; background: var(--nv); border-radius: 999px; }
	.bar span.full { background: var(--wn); }
	.growbar { min-width: 8rem; }
	.growbar span:not(.sr-only) { display: block; height: .75rem; min-width: 2px; border-radius: 999px; background: var(--gn); }
	.card-row { display: flex; flex-wrap: wrap; gap: 2rem; margin-bottom: 1rem; }
	.big { font-size: 1.375rem; font-weight: 800; color: var(--tx); }
</style>
