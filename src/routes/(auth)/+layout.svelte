<script lang="ts">
	import Wordmark from '$lib/components/Wordmark.svelte';
	let { children } = $props();
</script>

<div class="auth">
	<div class="col">
		<div class="brand"><Wordmark size={44} /></div>
		<main class="card">
			{@render children()}
		</main>
	</div>
</div>

<style>
	.auth { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 1.5rem; }
	.col { width: 100%; max-width: 30rem; display: flex; flex-direction: column; align-items: center; gap: 1.25rem; }
	.brand { display: flex; justify-content: center; }
	main { width: 100%; padding: 2rem; display: flex; flex-direction: column; gap: 1.125rem; border-radius: 1.375rem; }
	:global(.auth form) { display: flex; flex-direction: column; gap: 1.125rem; }
	:global(.auth .field) { max-width: none; }
	:global(.auth h1) { font-size: 1.75rem; }
	:global(.auth form .btn.primary) { width: 100%; }
</style>
