<script lang="ts">
	let { data, form } = $props();
</script>

<svelte:head><title>Set your password · MannaScript</title></svelte:head>

<h1>Set your password</h1>
<p class="muted">For {data.email}. Use at least 10 characters. A short sentence is easy to remember and hard to guess.</p>
{#if form?.message}<p class="alert error" role="alert">{form.message}</p>{/if}
<form method="POST">
	<input type="email" name="username" autocomplete="username" value={data.email} hidden />
	<div class="field">
		<label for="password">New password</label>
		<input id="password" name="password" type="password" autocomplete="new-password" minlength="10" required />
	</div>
	<div class="field">
		<label for="confirm">Type it again</label>
		<input id="confirm" name="confirm" type="password" autocomplete="new-password" minlength="10" required />
	</div>
	<button class="btn primary" type="submit">Save password</button>
</form>
