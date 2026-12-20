<script lang="ts">
	/**
	 * Any report on screen (reports.md): its note, the "columns hidden" line, charts, then one table
	 * that sorts by its headers (within each group when grouped), with group and overall totals, and
	 * CSV, PDF and (for people and households) mailing-label buttons. Give it a ReportResult from the
	 * server; the server has already dropped columns the viewer can't see.
	 */
	import { untrack } from 'svelte';
	import SortTh from './SortTh.svelte';
	import SortBar from './SortBar.svelte';
	import { TableSort, type SortColumn } from '#lib/tableSort.svelte';
	import type { SortType } from '#lib/sort';
	import { cellText, type ColumnType, type ReportResult, type ReportRow } from '#lib/reports';
	import { chartSvg, type ChartColors } from '#lib/reportChart';

	let {
		report,
		csvUrl = null,
		pdfUrl = null,
		labelsUrl = null,
		param = 'sort'
	}: { report: ReportResult; csvUrl?: string | null; pdfUrl?: string | null; labelsUrl?: string | null; param?: string } = $props();

	const SORT_TYPE: Record<ColumnType, SortType> = { text: 'text', name: 'name', int: 'number', cents: 'number', percent: 'number', days: 'number', date: 'date', month: 'text' };
	const RIGHT = new Set<ColumnType>(['int', 'cents', 'percent', 'days']);
	// The screen follows the theme; the PDF uses print colors.
	const SCREEN: ChartColors = { main: 'var(--pr)', prior: 'var(--mu)', grid: 'var(--ln)', text: 'var(--mu)' };

	// One TableSort per report: the page wraps this in {#key} when the report or its columns change, so
	// reading them once here is right.
	const sort = untrack(
		() =>
			new TableSort<ReportRow>(
				`report-${report.id}`,
				Object.fromEntries(report.columns.map((c) => [c.key, { label: c.label, type: SORT_TYPE[c.type], get: (r: ReportRow) => r[c.key] } satisfies SortColumn<ReportRow>])),
				{ param }
			)
	);
	const hasTotals = $derived(report.columns.some((c) => c.total));
	const totalCell = (t: Record<string, number> | undefined, key: string, type: ColumnType) => (t && t[key] !== undefined ? cellText(type, t[key]) : '');
</script>

<div class="report">
	{#if report.note}<p class="alert info" data-testid="report-note">{report.note}</p>{/if}
	{#if report.hidden}<p class="small muted" data-testid="report-hidden">{report.hidden.reason}</p>{/if}

	<div class="bar">
		<span class="small muted" data-testid="report-count">{report.rows.length} {report.rows.length === 1 ? 'row' : 'rows'}</span>
		<span class="spacer"></span>
		{#if csvUrl}<a class="btn small" href={csvUrl} download>CSV</a>{/if}
		{#if pdfUrl}<a class="btn small" href={pdfUrl} target="_blank" rel="noopener">PDF</a>{/if}
		{#if labelsUrl}<a class="btn small" href={labelsUrl} target="_blank" rel="noopener">Mailing labels</a>{/if}
	</div>

	{#each report.charts ?? [] as c, i (i)}
		<figure class="card chart">
			<figcaption><strong>{c.title}</strong></figcaption>
			<!-- Built by chartSvg from numbers only, with every text escaped: no markup from people. -->
			{@html chartSvg(c, SCREEN)}
		</figure>
	{/each}

	{#if report.rows.length}
		<SortBar {sort} />
		<div class="table-wrap">
			<table class="t" data-testid="report-table">
				<thead>
					<tr>
						{#each report.columns as c (c.key)}<SortTh {sort} key={c.key} class={RIGHT.has(c.type) ? 'num' : ''}>{c.label}</SortTh>{/each}
					</tr>
				</thead>
				{#if report.groups?.length}
					{#each report.groups as g (g.label)}
						<tbody>
							<tr class="group"><th scope="rowgroup" colspan={report.columns.length}>{g.label} <span class="muted small">({g.rows.length})</span></th></tr>
							{#each sort.rows(g.rows) as r, i (i)}
								<tr>
									{#each report.columns as c (c.key)}
										<td class={RIGHT.has(c.type) ? 'num' : ''}>{#if c.hrefKey && r[c.hrefKey]}<a href={String(r[c.hrefKey])}>{cellText(c.type, r[c.key]) || 'Add'}</a>{:else}{cellText(c.type, r[c.key])}{/if}</td>
									{/each}
								</tr>
							{/each}
							{#if hasTotals}
								<tr class="subtotal">
									{#each report.columns as c, i (c.key)}<td class={RIGHT.has(c.type) ? 'num' : ''}>{i === 0 ? 'Total' : totalCell(g.totals, c.key, c.type)}</td>{/each}
								</tr>
							{/if}
						</tbody>
					{/each}
				{:else}
					<tbody>
						{#each sort.rows(report.rows) as r, i (i)}
							<tr>
								{#each report.columns as c (c.key)}
									<td class={RIGHT.has(c.type) ? 'num' : ''}>{#if c.hrefKey && r[c.hrefKey]}<a href={String(r[c.hrefKey])}>{cellText(c.type, r[c.key]) || 'Add'}</a>{:else}{cellText(c.type, r[c.key])}{/if}</td>
								{/each}
							</tr>
						{/each}
					</tbody>
				{/if}
				{#if hasTotals}
					<tfoot>
						<tr class="total">
							{#each report.columns as c, i (c.key)}<td class={RIGHT.has(c.type) ? 'num' : ''}>{i === 0 ? (report.groups?.length ? 'Total, all' : 'Total') : totalCell(report.totals, c.key, c.type)}</td>{/each}
						</tr>
					</tfoot>
				{/if}
			</table>
		</div>
	{:else}
		<p class="muted" data-testid="report-empty">Nothing to show for this range.</p>
	{/if}
</div>

<style>
	.report { display: grid; gap: .875rem; }
	.bar { display: flex; align-items: center; gap: .5rem; flex-wrap: wrap; }
	.spacer { flex: 1; }
	.chart { margin: 0; padding: .875rem 1rem; }
	.chart :global(svg) { width: 100%; height: auto; display: block; margin-top: .375rem; }
	.group th { text-align: left; background: var(--sf2); font-weight: 700; }
	.subtotal td, .total td { font-weight: 700; }
	.total td { border-top: 2px solid var(--ln); }
	@media print { .bar { display: none; } }
</style>
