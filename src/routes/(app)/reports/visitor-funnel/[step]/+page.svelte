<script lang="ts">
	import ReportView from '#lib/components/ReportView.svelte';
	import { rangeText } from '#lib/reports';
	let { data } = $props();
	const r = $derived(data.report);
</script>

<svelte:head><title>{r.title} · Reports · MannaScript</title></svelte:head>
<div class="page-head">
	<p class="small"><a href="/reports">Reports</a> › <a href={data.back}>Visitor funnel</a></p>
	<h1>{r.title}</h1>
	<p>{r.subtitle}{r.range ? `: ${rangeText(r.range)}` : ''}</p>
</div>
{#key r.id + (r.range?.from ?? '') + (r.range?.to ?? '')}<ReportView report={r} />{/key}
