<script lang="ts">
	let { data, form } = $props();
	let backup = $state(false);
</script>

<svelte:head><title>Two-factor code · MannaScript</title></svelte:head>

<h1>Enter your code</h1>
<p class="muted">{backup ? 'Enter one of the backup codes you saved when you set up two-factor sign-in.' : 'Open your authenticator app and enter the 6-digit code for MannaScript.'}</p>
{#if form?.message}<p class="alert error" role="alert">{form.message} {#if form.restart}<a href="/sign-in">Sign in again</a>{/if}</p>{/if}
<form method="POST">
	<input type="hidden" name="next" value={data.next} />
	<input type="hidden" name="mode" value={backup ? 'backup' : 'totp'} />
	<div class="field">
		<label for="code">{backup ? 'Backup code' : '6-digit code'}</label>
		<input id="code" name="code" inputmode={backup ? 'text' : 'numeric'} autocomplete="one-time-code" required />
	</div>
	<button class="btn primary" type="submit">Continue</button>
</form>
<button class="linkbtn" type="button" onclick={() => (backup = !backup)}>{backup ? 'Use the app code instead' : 'Use a backup code'}</button>
