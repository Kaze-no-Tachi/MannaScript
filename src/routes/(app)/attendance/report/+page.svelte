<script lang="ts">
	import { goto } from '$app/navigation';
	import Report from './Report.svelte';
	let { data } = $props();
</script>

<svelte:head><title>Attendance report · MannaScript</title></svelte:head>
<div class="spread page-head">
	<div><h1>Attendance report</h1><p>Head counts for each service. Sunday school’s numbers come from the class reports.</p></div>
	<div class="row">
		<label class="sr-only" for="ar-year">Year</label>
		<select id="ar-year" value={String(data.report.year)} onchange={(e) => goto(`?year=${(e.currentTarget as HTMLSelectElement).value}`)}>
			{#each data.report.years as y (y)}<option value={String(y)}>{y}</option>{/each}
		</select>
		{#if data.canRecord}<a class="btn primary" href="/attendance">Record a count</a>{/if}
	</div>
</div>
{#key data.report.year}<Report report={data.report} />{/key}
