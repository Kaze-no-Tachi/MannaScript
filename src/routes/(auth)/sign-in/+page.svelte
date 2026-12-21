<script lang="ts">
	import { goto } from '$app/navigation';
	import { browserSupportsWebAuthn, startAuthentication } from '@simplewebauthn/browser';
	import { onMount } from 'svelte';
	let { data, form } = $props();
	let passkeys = $state(false);
	let pkError = $state('');
	let busy = $state(false);
	onMount(() => (passkeys = browserSupportsWebAuthn()));
	const GOOGLE_ERRORS: Record<string, string> = {
		unknown: "This Google account isn't set up for MannaScript. Ask your church office.",
		expired: 'That Google sign-in took too long. Try again.',
		cancelled: 'Google sign-in was cancelled.',
		failed: 'Google could not be reached. Try again, or sign in with your password.'
	};
	async function passkey() {
		pkError = '';
		busy = true;
		try {
			const r1 = await fetch('/auth/passkey/options', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
			const optionsJSON = await r1.json();
			const response = await startAuthentication({ optionsJSON });
			const r2 = await fetch('/auth/passkey', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ response, next: data.next }) });
			const body = await r2.json();
			if (!r2.ok) throw new Error(body.error ?? 'That passkey did not work.');
			await goto(body.next, { invalidateAll: true });
		} catch (e) {
			const m = (e as Error).message;
			pkError = /not allowed|abort|cancel|timed out/i.test(m) ? 'The passkey was not used. Try again, or sign in with your password.' : m;
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head><title>Sign in · MannaScript</title></svelte:head>

<div class="church">
	{#if data.church.logo}<img src={data.church.logo} alt="" />{/if}
	<div class="cname">{data.church.name}</div>
</div>
<h1>Sign in</h1>
{#if data.idle}<p class="alert info">You were signed out after a period of no activity. Please sign in again.</p>{/if}
{#if data.reset}<p class="alert ok">Your password is set. Sign in with it now.</p>{/if}
{#if form?.message}<p class="alert error" role="alert">{form.message}</p>{/if}
{#if data.googleError && GOOGLE_ERRORS[data.googleError]}<p class="alert error" role="alert">{GOOGLE_ERRORS[data.googleError]}</p>{/if}
{#if pkError}<p class="alert error" role="alert">{pkError}</p>{/if}
<form method="POST">
	<input type="hidden" name="next" value={data.next} />
	<div class="field">
		<label for="email">Email</label>
		<input id="email" name="email" type="email" autocomplete="username" required defaultValue={form?.email ?? ''} />
	</div>
	<div class="field">
		<label for="password">Password</label>
		<input id="password" name="password" type="password" autocomplete="current-password" required />
	</div>
	<button class="btn primary" type="submit">Sign in</button>
</form>
{#if data.google || passkeys}
	<div class="or" aria-hidden="true"><span>or</span></div>
	<div class="alt">
		{#if passkeys}<button class="btn" type="button" onclick={passkey} disabled={busy}>Sign in with a passkey</button>{/if}
		{#if data.google}<a class="btn" href="/auth/google{data.next ? `?next=${encodeURIComponent(data.next)}` : ''}">Sign in with Google</a>{/if}
	</div>
{/if}
<p class="small muted">Forgot your password? Ask your church's MannaScript administrator for a reset link.</p>

<style>
	.church { display: flex; align-items: center; gap: 12px; margin-bottom: 1rem; }
	.church img { width: 56px; height: 56px; object-fit: contain; }
	.cname { font-family: var(--font-brand); font-size: 1.25rem; color: var(--tx); }
	.or { display: flex; align-items: center; gap: .75rem; margin: 1.25rem 0 1rem; color: var(--mu); font-size: .875rem; }
	.or::before, .or::after { content: ''; flex: 1; height: 1px; background: var(--ln); }
	.alt { display: grid; gap: .6rem; margin-bottom: 1rem; }
	.alt .btn { justify-content: center; }
</style>
