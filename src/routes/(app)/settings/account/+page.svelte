<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { call } from '$lib/api';
	import Section from '$lib/components/Section.svelte';
	let { data, form } = $props();
	let theme = $state(data.me.theme);
	/** With JavaScript the theme changes at once; without it the form posts and the page reloads. */
	async function pickTheme(t: 'system' | 'light' | 'dark') {
		theme = t;
		const d = document.documentElement;
		d.setAttribute('data-theme-pref', t);
		if (t === 'system') d.setAttribute('data-theme', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
		else d.setAttribute('data-theme', t);
		await call('PATCH', '/api/v1/me/preferences', { theme: t });
	}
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
<p class="muted" style="margin-top: -.75rem">Signed in as {data.me.name} · {data.me.email}</p>
{#if page.url.searchParams.get('2fa') === 'on'}<p class="alert ok" role="status">Two-factor sign-in is on. You will be asked for a code from your app each time you sign in.</p>{/if}
{#if page.url.searchParams.get('2fa') === 'off'}<p class="alert ok" role="status">Two-factor sign-in is off.</p>{/if}
<Section title="Display" subtitle="How MannaScript looks for you, on every device" icon="gear" tint="gy">
	<form method="POST" action="?/theme" class="form-stack" onsubmit={(e) => e.preventDefault()}>
		<fieldset>
			<legend>Colors</legend>
			<div class="choices">
				{#each [['system', 'Match this device'], ['light', 'Light'], ['dark', 'Dark']] as [v, label]}
					<label class="choice"><input type="radio" name="theme" value={v} checked={theme === v} onchange={() => pickTheme(v as 'system' | 'light' | 'dark')} /> {label}</label>
				{/each}
			</div>
		</fieldset>
		<noscript><div><button class="btn" type="submit" formaction="?/theme">Save colors</button></div></noscript>
	</form>
	<label class="checkbox" style="margin-top: 1rem"><input type="checkbox" checked={large} onchange={toggle} /> Large type (makes all text and buttons bigger)</label>
</Section>
<Section title="Two-factor sign-in" subtitle="A code from your phone each time you sign in" icon="shield" tint="nv">
	<div class="form-stack">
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
	</div>
</Section>
{#if canExport}
	<Section title="Your church's data" subtitle="Everything you have access to, as CSV files and photos in a zip" icon="upload" tint="gy">
		<p class="muted" style="margin-bottom: 1rem">The church can always leave with its data.</p>
		<a class="btn" href="/api/v1/export">Download export</a>
	</Section>
{/if}

<style>
	.choices { display: flex; flex-wrap: wrap; gap: .5rem; }
</style>
