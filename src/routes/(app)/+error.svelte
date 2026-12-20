<script lang="ts">
	/** Errors inside the app keep the sidebar: a plain sentence, a search box and the way back. */
	import { page } from '$app/state';
	const notFound = $derived(page.status === 404);
</script>

<svelte:head><title>{notFound ? 'Not found' : 'Something went wrong'} · MannaScript</title></svelte:head>
<div class="card err" data-testid="error-page">
	<h1>{notFound ? "That page doesn't exist." : page.status === 403 ? 'Your role cannot open this page.' : 'Something went wrong.'}</h1>
	{#if !notFound && page.error?.message}<p class="muted">{page.error.message}</p>{/if}
	{#if notFound}
		<form method="GET" action="/members" class="row">
			<label class="sr-only" for="err-q">Search people</label>
			<input id="err-q" name="q" type="search" placeholder="Search people by name" />
			<button class="btn" type="submit">Search</button>
		</form>
	{/if}
	<p><a href="/">Back to the dashboard</a></p>
</div>

<style>
	.err { max-width: 40rem; margin: 2rem auto; padding: 1.5rem; display: grid; gap: 1rem; }
	.err h1 { font-size: 1.5rem; margin: 0; }
	.err p { margin: 0; }
	.err input { flex: 1 1 14rem; }
</style>
