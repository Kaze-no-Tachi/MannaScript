<script lang="ts">
	import CustomReportList from '#lib/components/CustomReportList.svelte';
	let { data } = $props();
</script>

<svelte:head><title>Custom reports · MannaScript</title></svelte:head>
<div class="spread page-head">
	<div>
		<h1>Custom reports</h1>
		<p>Reports you build from people, households, gifts, visits, spiritual records and attendance. Each one runs fresh when it is opened, and shows only what the person opening it may see.</p>
	</div>
	<a class="btn primary" href="/reports/new">New report</a>
</div>
<CustomReportList mine={data.reports.mine} shared={data.reports.shared} />
