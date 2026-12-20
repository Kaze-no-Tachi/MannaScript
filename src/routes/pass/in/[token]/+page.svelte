<script lang="ts">
	let { data } = $props();
</script>

<svelte:head><title>Set up this phone</title></svelte:head>

<h1>Set up this phone for {data.view.name}?</h1>
<p>Anything entered here is recorded under your name.</p>
<form method="POST" action="?/use">
	<button class="btn big primary" type="submit">Use this phone</button>
</form>
<p class="small muted" style="margin-top: 1rem">Next you can add the page to your home screen, so it is one tap away on Sunday.</p>
