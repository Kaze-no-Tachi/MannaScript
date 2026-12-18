<script lang="ts">
	let { data, form } = $props();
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
<form method="POST">
	<input type="hidden" name="next" value={data.next} />
	<div class="field">
		<label for="email">Email</label>
		<input id="email" name="email" type="email" autocomplete="username" required value={form?.email ?? ''} />
	</div>
	<div class="field">
		<label for="password">Password</label>
		<input id="password" name="password" type="password" autocomplete="current-password" required />
	</div>
	<button class="btn primary" type="submit">Sign in</button>
</form>
<p class="small muted">Forgot your password? Ask your church's MannaScript administrator for a reset link.</p>

<style>
	.church { display: flex; align-items: center; gap: 12px; margin-bottom: 1rem; }
	.church img { width: 56px; height: 56px; object-fit: contain; }
	.cname { font-family: var(--font-brand); font-size: 1.25rem; color: var(--tx); }
</style>
