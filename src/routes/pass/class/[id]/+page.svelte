<script lang="ts">
	let { data } = $props();
</script>

<svelte:head><title>{data.cls.name}</title></svelte:head>

<p class="small"><a href="/pass">Your pass</a></p>
<h1>{data.cls.name}</h1>
{#if !data.window.open}
	<p class="alert info" role="status" data-testid="pass-window">{data.window.message}</p>
{:else}
	<p class="muted" data-testid="pass-placeholder">The class roll and this Sunday's report go here.</p>
{/if}
