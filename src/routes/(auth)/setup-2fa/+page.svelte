<script lang="ts">
	let { data, form } = $props();
</script>

<svelte:head><title>Set up two-factor sign-in · MannaScript</title></svelte:head>

<h1>Set up two-factor sign-in</h1>
{#if data.enabled}
	<p class="alert ok">Two-factor sign-in is already on for your account.</p>
	<a class="btn" href="/">Go to MannaScript</a>
{:else if form?.step === 2}
	<p>1. In an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password and others), add an account by scanning this code.</p>
	<div class="qr">{@html form.qr}</div>
	<p class="small muted">Can't scan? Enter this key by hand: <code>{form.secret}</code></p>
	<p>2. Save these backup codes somewhere safe. Each works once if you lose your phone.</p>
	<ul class="codes">{#each form.backupCodes as c}<li><code>{c}</code></li>{/each}</ul>
	{#if form?.message}<p class="alert error" role="alert">{form.message}</p>{/if}
	<form method="POST" action="?/verify">
		<input type="hidden" name="qr" value={form.qr} />
		<input type="hidden" name="secret" value={form.secret} />
		<input type="hidden" name="backupCodes" value={form.backupCodes.join(',')} />
		<div class="field">
			<label for="code">3. Enter the 6-digit code from the app</label>
			<input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" required />
		</div>
		<button class="btn primary" type="submit">Turn on two-factor sign-in</button>
	</form>
{:else}
	{#if data.required}
		<p class="alert info">Your administrator requires two-factor sign-in for this account. Set it up to continue.</p>
	{/if}
	<p class="muted">Two-factor sign-in asks for a 6-digit code from your phone each time you sign in, so a stolen password alone is not enough. You will need an authenticator app.</p>
	{#if form?.message}<p class="alert error" role="alert">{form.message}</p>{/if}
	<form method="POST" action="?/start">
		<div class="field">
			<label for="password">Confirm your password</label>
			<input id="password" name="password" type="password" autocomplete="current-password" required />
		</div>
		<button class="btn primary" type="submit">Start</button>
	</form>
{/if}
{#if !data.required}<a href="/settings">Back to settings</a>{/if}
<form method="POST" action="/sign-out"><button class="linkbtn" type="submit">Sign out</button></form>

<style>
	.qr :global(svg) { width: 200px; height: 200px; }
	.codes { columns: 2; padding-left: 18px; margin: 0; }
	code { font-size: .875rem; background: var(--ms-neutral-bg); padding: 2px 6px; border-radius: 4px; word-break: break-all; }
</style>
