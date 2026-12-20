<script lang="ts">
	import ReportBuilder from '#lib/components/ReportBuilder.svelte';
	let { data } = $props();
</script>

<svelte:head><title>Change {data.def.name} · MannaScript</title></svelte:head>
<div class="page-head">
	<p class="small"><a href="/reports/custom/{data.id}">{data.def.name}</a></p>
	<h1>Change report</h1>
</div>
{#key data.id}<ReportBuilder options={data.options} initial={data.def} id={data.id} />{/key}
