<script lang="ts">
	import { enhance } from '$app/forms';
	import AddToHomeScreen from './AddToHomeScreen.svelte';
	let { data, form } = $props();
</script>

<svelte:head><title>Church pass</title></svelte:head>

{#if data.mode === 'home'}
	<h1>Your pass</h1>
	<p class="alert {data.window.open ? 'ok' : 'info'}" role="status" data-testid="pass-window">{data.window.message}</p>
	<div class="jobs">
		{#if data.jobs.usher}<a class="btn big primary" href="/pass/count">Record a count</a>{/if}
		{#each data.jobs.classes as c (c.id)}<a class="btn big primary" href="/pass/class/{c.id}">{c.name}</a>{/each}
		{#if !data.jobs.usher && !data.jobs.classes.length}<p class="muted">This pass has nothing to do right now. If you usher or teach, tell the church office.</p>{/if}
	</div>
	<AddToHomeScreen open={data.fresh} />
{:else}
	<h1>Set up this phone</h1>
	{#if data.inactive}<p class="alert warn" role="alert" data-testid="pass-inactive">The pass on this phone isn't active any more.{data.mailReady ? ' Ask for a new link below.' : ''}</p>{/if}
	{#if !data.mailReady}
		<p>Ask the church office to set up your phone.</p>
	{:else if form?.sent}
		<p class="alert ok" role="status" data-testid="pass-sent">{form.sent}</p>
		<p class="muted">Open the link on this phone. You can close this page.</p>
	{:else}
		<p>Ushers and teachers use this page on their own phone at church. Type the email the church has for you and we'll send a link to set up this phone.</p>
		<form method="POST" action="?/send" use:enhance class="stack">
			<div class="field"><label for="pass-email">Email</label><input id="pass-email" name="email" type="email" required autocomplete="email" inputmode="email" /></div>
			<button class="btn big primary" type="submit">Send me a link</button>
		</form>
	{/if}
{/if}

<style>
	.jobs { display: grid; gap: .75rem; margin: 1rem 0; }
	.stack { display: grid; gap: .875rem; }
	.field { max-width: none; }
</style>
