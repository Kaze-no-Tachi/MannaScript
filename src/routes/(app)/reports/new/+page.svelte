<script lang="ts">
	import ReportBuilder from '#lib/components/ReportBuilder.svelte';
	let { data } = $props();
</script>

<svelte:head><title>New report · MannaScript</title></svelte:head>
<div class="page-head">
	<p class="small"><a href="/reports/custom">Custom reports</a></p>
	<h1>New report</h1>
	<p>Choose what it lists, filter it, pick the columns, then save it. The preview below follows along.</p>
</div>
<ReportBuilder options={data.options} initial={data.initial} />
