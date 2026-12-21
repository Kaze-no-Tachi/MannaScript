<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import ReportView from '#lib/components/ReportView.svelte';
	import RangePicker from '#lib/components/RangePicker.svelte';
	import SendLetters from '#lib/components/SendLetters.svelte';
	import { call } from '#lib/api';
	import { SUBJECT_LABEL } from '#lib/reportFields';
	import { RANGE_PRESETS } from '#lib/reports';
	let { data } = $props();

	const base = $derived(`/api/v1/reports/custom/${data.def.id}/run`);
	// The range in the address goes to every export, so what is printed is what is on screen.
	const rangeQs = $derived.by(() => {
		const q = new URLSearchParams();
		for (const k of ['range', 'from', 'to']) {
			const v = page.url.searchParams.get(k);
			if (v) q.set(k, v);
		}
		const s = q.toString();
		return s ? `&${s}` : '';
	});
	const labels = $derived(data.def.subject === 'people' || data.def.subject === 'households');
	let err = $state('');
	async function remove() {
		if (!confirm(`Delete the report "${data.def.name}"? People it was shared with will no longer see it.`)) return;
		try {
			await call('DELETE', `/api/v1/reports/custom/${data.def.id}`);
			await goto('/reports/custom');
		} catch (e) {
			err = (e as Error).message;
		}
	}
</script>

<svelte:head><title>{data.def.name} · MannaScript</title></svelte:head>
<div class="spread page-head">
	<div>
		<p class="small"><a href="/reports/custom">Custom reports</a></p>
		<h1>{data.def.name}</h1>
		<p>{SUBJECT_LABEL[data.def.subject]}{data.def.description ? ` · ${data.def.description}` : ''}</p>
	</div>
	<div class="row">
		{#if labels && data.report.rows.length}<SendLetters source="report" reportId={data.def.id} count={data.report.rows.length} />{/if}
		{#if data.def.mine}
			<a class="btn" href="/reports/custom/{data.def.id}/edit">Change</a>
			<button class="btn" type="button" onclick={remove}>Delete</button>
		{:else}
			<a class="btn" href="/reports/new?from={data.def.id}">Save a copy</a>
		{/if}
	</div>
</div>
{#if err}<p class="alert error" role="alert">{err}</p>{/if}
{#if data.def.filters.date && data.report.range}
	<RangePicker range={data.report.range} presets={RANGE_PRESETS} />
{/if}
{#if data.def.subject === 'households'}
	<p class="small muted labels"><a href="{base}?format=labels{rangeQs}" target="_blank" rel="noopener">Mailing labels</a> (Avery 5160, 30 to a sheet).</p>
{:else if labels}
	<p class="small muted labels">Mailing labels: <a href="{base}?format=labels{rangeQs}" target="_blank" rel="noopener">one per household</a> or <a href="{base}?format=labels&per=person{rangeQs}" target="_blank" rel="noopener">one per person</a> (Avery 5160, 30 to a sheet).</p>
{/if}
{#key JSON.stringify([data.report.columns.map((c) => c.key), data.report.range])}
	<ReportView report={data.report} csvUrl="{base}?format=csv{rangeQs}" pdfUrl="{base}?format=pdf{rangeQs}" />
{/key}

<style>
	.row { display: flex; gap: .5rem; flex-wrap: wrap; }
	.labels { margin: .5rem 0; }
</style>
