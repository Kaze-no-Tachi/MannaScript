<script lang="ts">
	import ReportView from '#lib/components/ReportView.svelte';
	import RangePicker from '#lib/components/RangePicker.svelte';
	import { rangeText } from '#lib/reports';
	let { data } = $props();
	const r = $derived(data.report);
	// The same range for the files as on screen.
	const params = $derived.by(() => {
		const q = new URLSearchParams(data.query);
		const keep = new URLSearchParams();
		for (const k of ['range', 'from', 'to']) if (q.get(k)) keep.set(k, q.get(k)!);
		return keep;
	});
	const file = (format: string) => `/api/v1/reports/standard/${r.id}?${new URLSearchParams([...params, ['format', format]])}`;
</script>

<svelte:head><title>{r.title} · Reports · MannaScript</title></svelte:head>
<div class="page-head">
	<p class="small"><a href="/reports">Reports</a> › {data.section}</p>
	<h1>{r.title}</h1>
	<p>{r.subtitle ?? data.description}</p>
	{#if r.range && data.usesRange}<p class="small muted" data-testid="report-range">{rangeText(r.range)}</p>{/if}
</div>
{#if data.usesRange && r.range}
	<div class="range-bar"><RangePicker range={r.range} /></div>
{/if}
{#key `${r.id}:${r.range?.from}:${r.range?.to}:${r.columns.map((c) => c.key).join(',')}`}
	<ReportView report={r} csvUrl={file('csv')} pdfUrl={file('pdf')} />
{/key}

<style>
	.range-bar { margin-bottom: 1rem; }
</style>
