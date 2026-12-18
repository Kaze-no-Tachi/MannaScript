<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { call } from '$lib/api';
	let { data, form } = $props();
	let large = $state(data.me.largeType);
	let turningOff = $state(false);
	async function toggle() {
		large = !large;
		await call('PATCH', '/api/v1/me/preferences', { largeType: large });
		document.documentElement.classList.toggle('large-type', large);
		await invalidateAll();
	}
	const canExport = (data.me.perms as string[]).includes('people.view') || (data.me.perms as string[]).includes('giving.view');
	const seesGiving = (data.me.perms as string[]).some((p) => p.startsWith('giving.'));
</script>

<svelte:head><title>Settings · MannaScript</title></svelte:head>
<div class="page-head"><h1>Settings</h1><p>{data.me.name} · {data.me.email}</p></div>
{#if page.url.searchParams.get('2fa') === 'on'}<p class="alert ok" role="status">Two-factor sign-in is on. You will be asked for a code from your app each time you sign in.</p>{/if}
{#if page.url.searchParams.get('2fa') === 'off'}<p class="alert ok" role="status">Two-factor sign-in is off.</p>{/if}
<section class="card stack" style="gap: 12px">
	<h2 style="margin: 0">Display</h2>
	<label class="checkbox"><input type="checkbox" checked={large} onchange={toggle} /> Large type (makes all text and buttons bigger)</label>
</section>
<section class="card stack" style="gap: 12px">
	<h2 style="margin: 0">Two-factor sign-in</h2>
	{#if data.me.twoFactorEnabled}
		<p>Two-factor sign-in is <strong>on</strong>.{#if data.me.twoFactorRequired} Your administrator requires it for this account.{/if}</p>
		{#if !data.me.twoFactorRequired}
			{#if form?.message}<p class="alert error" role="alert">{form.message}</p>{/if}
			{#if turningOff}
				<form method="POST" action="?/disableTwoFactor" class="stack" style="gap: 10px; max-width: 360px">
					<div class="field"><label for="pw">Confirm your password</label><input id="pw" name="password" type="password" autocomplete="current-password" required /></div>
					<div class="row"><button class="btn danger" type="submit">Turn off two-factor sign-in</button><button class="btn" type="button" onclick={() => (turningOff = false)}>Cancel</button></div>
				</form>
			{:else}
				<div><button class="btn" type="button" onclick={() => (turningOff = true)}>Turn off</button></div>
			{/if}
		{/if}
	{:else}
		<p>Two-factor sign-in is <strong>off</strong>. Turning it on means a stolen password alone cannot open your account.{#if seesGiving} Your role can see giving records, so it is recommended.{/if}</p>
		<div><a class="btn primary" href="/setup-2fa">Turn on two-factor sign-in</a></div>
	{/if}
	<p class="muted small">You are signed out after {data.me.idleMinutes} minutes without activity. To change your password, ask your administrator for a password link.</p>
</section>
{#if canExport}
	<section class="card stack" style="gap: 12px">
		<h2 style="margin: 0">Your church's data</h2>
		<p class="muted">Download everything you have access to as CSV files and photos in a zip. The church can always leave with its data.</p>
		<div><a class="btn" href="/api/v1/export">Download export</a></div>
	</section>
{/if}
