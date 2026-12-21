<script lang="ts">
	let { data, form } = $props();
</script>

<svelte:head><title>Stop these emails · MannaScript</title><meta name="robots" content="noindex" /></svelte:head>

{#if form?.done || data.off}
	<h1>You're unsubscribed</h1>
	<p>You won't get "{data.label}" emails anymore. If you sign in to MannaScript, you can turn them back on under Settings, My account.</p>
{:else}
	<h1>Stop these emails?</h1>
	<p>You'll stop getting "{data.label}". Other emails from the church, such as password links, still come.</p>
	<form method="POST">
		<button class="btn primary" type="submit">Stop these emails</button>
	</form>
{/if}
