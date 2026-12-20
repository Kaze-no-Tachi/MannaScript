<script lang="ts">
	import CountForm from '#lib/components/CountForm.svelte';
	let { data } = $props();
</script>

<svelte:head><title>Record a count</title></svelte:head>

<p class="small"><a href="/pass">Your pass</a></p>
<h1>Record a count</h1>
{#if !data.window.open || !data.form}
	<p class="alert info" role="status" data-testid="pass-window">{data.window.message}</p>
{:else}
	<p class="muted">The head count for a service. Sunday school’s number comes from the class reports.</p>
	{#key data.form.date}<CountForm form={data.form} loadUrl="/pass/count/form" saveUrl="/pass/count/form" />{/key}
{/if}
