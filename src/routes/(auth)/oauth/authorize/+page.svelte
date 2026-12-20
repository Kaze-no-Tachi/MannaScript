<script lang="ts">
	let { data } = $props();
</script>

<svelte:head><title>Connect {data.app} · MannaScript</title></svelte:head>

<h1>Connect {data.app}?</h1>
<p><strong>{data.app}</strong> wants to use MannaScript as you, {data.user}, with your permissions. It returns to {data.returnHost}.</p>
<div>
	<p class="lbl">It will be able to:</p>
	<ul class="scopes">
		{#each data.scopes as s (s.key)}<li>{s.text}</li>{/each}
	</ul>
</div>
<p class="small muted">What the app reads is sent to the AI service behind it. Every call is recorded in the audit log. You can disconnect it at any time in Settings › My account › Connected apps.</p>
<form method="POST" action="?/allow{data.params.replace(/^\?/, '&')}">
	<button class="btn primary" type="submit">Allow</button>
</form>
<form method="POST" action="?/deny{data.params.replace(/^\?/, '&')}">
	<button class="btn" type="submit" style="width: 100%">Deny</button>
</form>

<style>
	.scopes { margin: .5rem 0 0; padding-left: 1.25rem; display: flex; flex-direction: column; gap: .5rem; }
	.lbl { font-weight: 700; margin: 0; }
</style>
