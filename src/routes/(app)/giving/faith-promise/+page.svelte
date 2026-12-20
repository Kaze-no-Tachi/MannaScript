<script lang="ts">
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	import { goto } from '$app/navigation';
	import { fmtMoney } from '#lib/format';
	let { data } = $props();
	let r = $derived(data.report);
	const sort = new TableSort<(typeof data.report.rows)[number]>(
		'faith-promise',
		{
			envelope: { label: 'Envelope', type: 'text', get: (x) => x.envelope },
			name: { label: 'Giving unit', type: 'text', get: (x) => x.name },
			promised: { label: 'Promised', type: 'number', get: (x) => x.promisedCents },
			given: { label: 'Given', type: 'number', get: (x) => x.givenCents },
			remaining: { label: 'Remaining', type: 'number', get: (x) => x.remainingCents },
			progress: { label: 'Progress', type: 'number', get: (x) => x.percent }
		}
	);
	const thisYear = new Date().getFullYear();
	let years = $derived([...new Set([thisYear + 1, thisYear, thisYear - 1, thisYear - 2, r.year])].sort((a, b) => b - a));
	let pct = $derived(r.promisedCents ? Math.round((r.givenCents / r.promisedCents) * 100) : 0);
</script>

<svelte:head><title>Faith promise · Giving · MannaScript</title></svelte:head>
<div class="spread page-head">
	<div><h1>Faith promise</h1><p>Each giving unit's missions commitment for the year, and what has been given toward it{r.fund ? ` (gifts to ${r.fund.name})` : ''}.</p></div>
	<div class="row">
		<label for="year" class="small" style="font-weight: 600">Year</label>
		<select id="year" style="width: 100px" value={String(r.year)} onchange={(e) => goto(`/giving/faith-promise?year=${(e.target as HTMLSelectElement).value}`)}>{#each years as y}<option value={String(y)}>{y}</option>{/each}</select>
	</div>
</div>

{#if !r.fund}
	<p class="alert info">No fund is marked as the faith promise fund yet. In Giving → Funds, edit the missions fund and tick “Faith promise fund”. Promises are then set on each giving unit's page.</p>
{:else}
	<div class="stats">
		<div class="stat"><div class="lbl">Promised for {r.year}</div><div class="v">{fmtMoney(r.promisedCents)}</div><div class="small muted">{r.rows.length} {r.rows.length === 1 ? 'giving unit' : 'giving units'}</div></div>
		<div class="stat">
			<div class="lbl">Given toward promises</div><div class="v">{fmtMoney(r.givenCents)}</div>
			<div class="bar" role="progressbar" aria-label="Given toward promises" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.min(100, pct)}><div style="width: {Math.min(100, pct)}%"></div></div>
			<div class="small muted" style="margin-top: 6px">{pct}% of the total promised</div>
		</div>
		<div class="stat"><div class="lbl">Given without a promise</div><div class="v">{fmtMoney(r.givenWithoutPromiseCents)}</div><div class="small muted">{r.unitsWithoutPromise} {r.unitsWithoutPromise === 1 ? 'giving unit' : 'giving units'}</div></div>
	</div>
	<SortBar sort={sort} />
	<div class="table-wrap">
		<table class="t">
			<thead><tr><SortTh sort={sort} key="envelope">Envelope</SortTh><SortTh sort={sort} key="name">Giving unit</SortTh><SortTh sort={sort} key="promised" class="num">Promised</SortTh><SortTh sort={sort} key="given" class="num">Given</SortTh><SortTh sort={sort} key="remaining" class="num">Remaining</SortTh><SortTh sort={sort} key="progress">Progress</SortTh></tr></thead>
			<tbody>
				{#each sort.rows(r.rows) as row (row.givingUnitId)}
					<tr>
						<td>{row.envelope ?? ''}</td>
						<th scope="row"><a href="/giving/{row.givingUnitId}?year={r.year}" style="text-decoration: none">{row.name}</a>{#if row.notes}<div class="sub">{row.notes}</div>{/if}</th>
						<td class="num">{fmtMoney(row.promisedCents)}</td>
						<td class="num">{fmtMoney(row.givenCents)}</td>
						<td class="num">{row.remainingCents ? fmtMoney(row.remainingCents) : 'Met'}</td>
						<td style="min-width: 140px"><div class="bar" style="margin-top: 0" aria-hidden="true"><div style="width: {Math.min(100, row.percent ?? 0)}%"></div></div><span class="small muted">{row.percent}%</span></td>
					</tr>
				{:else}<tr><td colspan="6" class="muted">No faith promises recorded for {r.year}. Set one on a giving unit's page.</td></tr>{/each}
			</tbody>
			{#if r.rows.length}<tfoot><tr><td colspan="2">Total</td><td class="num">{fmtMoney(r.promisedCents)}</td><td class="num">{fmtMoney(r.givenCents)}</td><td class="num">{fmtMoney(r.rows.reduce((n, x) => n + x.remainingCents, 0))}</td><td></td></tr></tfoot>{/if}
		</table>
	</div>
{/if}

<style>
	.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 16px; }
	.bar { height: 6px; background: var(--ln); border-radius: 3px; margin-top: 10px; overflow: hidden; }
	.bar > div { height: 100%; background: var(--pr); }
</style>
