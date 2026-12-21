<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { call } from '#lib/api';
	import Section from '#lib/components/Section.svelte';
	import ConnectedApps from '#lib/components/ConnectedApps.svelte';
	import { browserSupportsWebAuthn, startRegistration } from '@simplewebauthn/browser';
	import { onMount } from 'svelte';
	import { fmtDate } from '#lib/format';
	let { data, form } = $props();
	let canPasskey = $state(false);
	onMount(() => (canPasskey = browserSupportsWebAuthn()));
	let pkName = $state('');
	let signInMsg = $state('');
	let signInErr = $state('');
	async function signInStep(fn: () => Promise<unknown>, ok: string) {
		signInMsg = '';
		signInErr = '';
		try {
			await fn();
			signInMsg = ok;
			await invalidateAll();
		} catch (e) {
			const m = (e as Error).message;
			signInErr = /not allowed|abort|cancel|timed out/i.test(m) ? 'The passkey was not saved.' : m;
		}
	}
	const addPasskey = () =>
		signInStep(async () => {
			const optionsJSON = await call<Parameters<typeof startRegistration>[0]['optionsJSON']>('POST', '/api/v1/me/passkeys/options', {});
			const response = await startRegistration({ optionsJSON });
			await call('POST', '/api/v1/me/passkeys', { name: pkName.trim() || 'Passkey', response });
			pkName = '';
		}, 'Passkey added. Next time, choose Sign in with a passkey.');
	const removePasskey = (id: string) => signInStep(() => call('DELETE', `/api/v1/me/passkeys/${id}`), 'Passkey removed.');
	const renamePasskey = (id: string, name: string) => signInStep(() => call('PATCH', `/api/v1/me/passkeys/${id}`, { name }), 'Saved.');
	const disconnectGoogle = () => signInStep(() => call('DELETE', '/api/v1/me/google'), 'Google is disconnected.');
	const GOOGLE_MSG: Record<string, string> = { connected: 'Google is connected. You can now sign in with Google.', mismatch: 'That Google account uses a different email address from your MannaScript account, so it was not connected.', expired: 'That took too long. Try connecting Google again.', failed: 'Google could not be reached. Try again.', cancelled: 'Connecting Google was cancelled.' };
	let theme = $derived(data.me.theme);
	/** With JavaScript the theme changes at once; without it the form posts and the page reloads. */
	async function pickTheme(t: 'system' | 'light' | 'dark') {
		theme = t;
		const d = document.documentElement;
		d.setAttribute('data-theme-pref', t);
		if (t === 'system') d.setAttribute('data-theme', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
		else d.setAttribute('data-theme', t);
		await call('PATCH', '/api/v1/me/preferences', { theme: t });
	}
	let large = $derived(data.me.largeType);
	let turningOff = $state(false);
	async function toggle() {
		large = !large;
		await call('PATCH', '/api/v1/me/preferences', { largeType: large });
		document.documentElement.classList.toggle('large-type', large);
		await invalidateAll();
	}
	const canExport = $derived((data.me.perms as string[]).includes('people.view') || (data.me.perms as string[]).includes('giving.view'));
	let digestMsg = $state('');
	async function setDigest(key: string, label: string, on: boolean) {
		await call('PUT', '/api/v1/me/digests', { key, on });
		digestMsg = on ? `You'll get "${label}".` : `You won't get "${label}".`;
		await invalidateAll();
	}
	const seesGiving = $derived((data.me.perms as string[]).some((p) => p.startsWith('giving.')));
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
					<div class="row"><button class="btn danger" type="submit">Turn off two-factor sign-in</button><button class="btn" type="button" data-close onclick={() => (turningOff = false)}>Cancel</button></div>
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
<Section title="Ways to sign in" subtitle="Passkeys and Google sit beside your password" icon="key" tint="nv" data-signin-ways="">
	{#if page.url.searchParams.get('google') && GOOGLE_MSG[page.url.searchParams.get('google')!]}<p class="alert {page.url.searchParams.get('google') === 'connected' ? 'ok' : 'error'}" role="status">{GOOGLE_MSG[page.url.searchParams.get('google')!]}</p>{/if}
	{#if signInMsg}<p class="alert ok" role="status">{signInMsg}</p>{/if}
	{#if signInErr}<p class="alert error" role="alert">{signInErr}</p>{/if}
	<div class="form-stack">
		<h3 class="h3">Passkeys</h3>
		<p class="muted small">Sign in with your fingerprint, face or device PIN instead of a password. A passkey counts as two-factor sign-in.</p>
		{#if data.passkeys.length}
			<ul class="pk">
				{#each data.passkeys as k (k.id)}
					<li>
						<input aria-label="Passkey name" value={k.name} onchange={(e) => renamePasskey(k.id, (e.target as HTMLInputElement).value)} maxlength="60" />
						<span class="small muted">Added {fmtDate(k.createdAt.toString().slice(0, 10))}{k.lastUsedAt ? `, last used ${fmtDate(k.lastUsedAt.toString().slice(0, 10))}` : ', not used yet'}</span>
						<button class="linkbtn small" type="button" onclick={() => removePasskey(k.id)}>Remove</button>
					</li>
				{/each}
			</ul>
		{:else}<p class="small">No passkeys yet.</p>{/if}
		{#if canPasskey}
			<div class="row" style="align-items: flex-end">
				<div class="field"><label for="pkn">Name for a new passkey</label><input id="pkn" bind:value={pkName} placeholder="for example My phone" maxlength="60" /></div>
				<button class="btn" type="button" onclick={addPasskey}>Add a passkey</button>
			</div>
		{:else}<p class="small muted">This browser cannot make passkeys.</p>{/if}
		{#if data.google}
			<h3 class="h3" style="margin-top: 1rem">Google</h3>
			{#if data.ways.google}
				<p class="small">Google is connected: you can choose Sign in with Google.</p>
				<div><button class="btn" type="button" onclick={disconnectGoogle}>Disconnect Google</button></div>
			{:else}
				<p class="small">Sign in with the Google account that uses {data.me.email}.</p>
				<div><a class="btn" href="/auth/google?connect=1">Connect Google</a></div>
			{/if}
		{/if}
	</div>
</Section>
<Section title="Sign-ins and sessions" subtitle="Where you are signed in, and recent sign-ins to your account" icon="clock" tint="gy" id="sessions">
	<p class="muted small" style="margin-bottom: .75rem">See your last sign-in, failed sign-ins and every device you are signed in on, and sign out the ones you don't use.</p>
	<a class="btn" href="/settings/users/{data.me.userId}">Your sign-ins and sessions</a>
</Section>
<Section title="Connected apps" subtitle="AI assistants and tools that use MannaScript as you (MCP)" icon="layers" tint="nv" id="apps">
	<ConnectedApps />
</Section>
{#if data.digests.some((d) => d.churchOn)}
	<Section title="Emails" subtitle="Weekly emails you can turn off for yourself" icon="mail" tint="nv" id="emails">
		<p class="muted" style="margin-bottom: .75rem">Password links and security notices always come.</p>
		{#if digestMsg}<p class="alert ok" role="status">{digestMsg}</p>{/if}
		<div class="form-stack">
			{#each data.digests.filter((d) => d.churchOn) as d (d.key)}
				<label class="switch"><input type="checkbox" role="switch" checked={d.mine} onchange={(e) => setDigest(d.key, d.label, (e.currentTarget as HTMLInputElement).checked)} /> {d.label}</label>
			{/each}
		</div>
	</Section>
{/if}
{#if canExport}
	<Section title="Your church's data" subtitle="Everything you have access to, as CSV files and photos in a zip" icon="upload" tint="gy" id="data">
		<p class="muted" style="margin-bottom: 1rem">The church can always leave with its data.</p>
		<a class="btn" href="/api/v1/export">Download my data</a>
	</Section>
{/if}

<style>
	.choices { display: flex; flex-wrap: wrap; gap: .5rem; }
	.pk { list-style: none; padding: 0; margin: 0; display: grid; gap: .5rem; }
	.pk li { display: flex; flex-wrap: wrap; align-items: center; gap: .75rem; }
	.pk input { max-width: 16rem; }
	.h3 { font-size: 1rem; margin: 0; }
</style>
