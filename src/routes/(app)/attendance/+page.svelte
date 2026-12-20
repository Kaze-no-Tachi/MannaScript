<script lang="ts">
	import CountForm from '#lib/components/CountForm.svelte';
	let { data } = $props();
</script>

<svelte:head><title>Record a count · MannaScript</title></svelte:head>
<div class="spread page-head">
	<div><h1>Record a count</h1><p>The head count for a service. Sunday school’s number comes from the class reports.</p></div>
	{#if data.canReport}<a class="btn" href="/attendance/report">Attendance report</a>{/if}
</div>
{#key data.form.date}<CountForm form={data.form} />{/key}
