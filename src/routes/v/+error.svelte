<script lang="ts">
	/** A visit link that is unknown, expired or revoked: one plain sentence, nothing else of MannaScript. */
	import { page } from '$app/state';
</script>

<svelte:head>
	<title>Your visits</title>
	<meta name="robots" content="noindex, nofollow" />
	<meta name="referrer" content="no-referrer" />
</svelte:head>

<main class="gone" data-testid="expired">
	{#if page.status === 404}
		<h1>This link has expired.</h1>
		<p>Ask your visitation leader for a new one.</p>
	{:else}
		<h1>Something went wrong.</h1>
		<p>Try the link again in a minute.</p>
	{/if}
</main>

<style>
	.gone { max-width: 40rem; margin: 3rem auto; padding: 1.5rem; }
	h1 { font-size: 1.5rem; margin: 0 0 .5rem; }
</style>
