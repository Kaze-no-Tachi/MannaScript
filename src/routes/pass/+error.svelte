<script lang="ts">
	/** A pass link that is unknown, used or expired: one plain sentence. A pass without the job: why. */
	import { page } from '$app/state';
</script>

<svelte:head>
	<title>Church pass</title>
	<meta name="robots" content="noindex, nofollow" />
	<meta name="referrer" content="no-referrer" />
</svelte:head>

<div class="gone" data-testid="pass-error">
	{#if page.status === 404}
		<h1>This link isn't active.</h1>
		<p><a href="/pass">Ask for a new link</a></p>
	{:else if page.status === 403}
		<h1>{page.error?.message}</h1>
		<p><a href="/pass">Back to your pass</a></p>
	{:else if page.status === 429}
		<h1>Too many tries.</h1>
		<p>Wait a few minutes and try again.</p>
	{:else}
		<h1>Something went wrong.</h1>
		<p>Try again in a minute.</p>
	{/if}
</div>

<style>
	.gone { max-width: 40rem; margin: 3rem auto; padding: 1.5rem; }
	h1 { font-size: 1.5rem; margin: 0 0 .5rem; }
</style>
