<script lang="ts">
	import Wordmark from '$lib/components/Wordmark.svelte';
	let { children } = $props();
</script>

<div class="auth">
	<main class="card">
		<div class="brand"><Wordmark size={40} /></div>
		{@render children()}
	</main>
</div>

<style>
	.auth { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px; background: var(--ms-app-bg); }
	main { width: 100%; max-width: 420px; padding: 32px; display: flex; flex-direction: column; gap: 18px; }
	.brand { margin-bottom: 4px; }
	:global(.auth form) { display: flex; flex-direction: column; gap: 14px; }
	:global(.auth h1) { font-size: 1.375rem; }
</style>
