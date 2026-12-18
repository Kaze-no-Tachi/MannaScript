<script lang="ts">
	import type { Snippet } from 'svelte';
	let {
		open = $bindable(false),
		title,
		onclose,
		children
	}: { open?: boolean; title: string; onclose?: () => void; children: Snippet } = $props();
	let dlg: HTMLDialogElement | undefined = $state();
	const id = 'dlg-' + Math.random().toString(36).slice(2, 8);
	$effect(() => {
		if (!dlg) return;
		if (open && !dlg.open) dlg.showModal();
		if (!open && dlg.open) dlg.close();
	});
	function closed() {
		open = false;
		onclose?.();
	}
</script>

<dialog bind:this={dlg} aria-labelledby={id} onclose={closed}>
	<div class="head">
		<h2 {id}>{title}</h2>
		<button class="btn small" type="button" onclick={() => dlg?.close()}>Close</button>
	</div>
	{#if open}{@render children()}{/if}
</dialog>

<style>
	.head { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 14px; }
	.head h2 { margin: 0; }
	dialog :global(form) { display: flex; flex-direction: column; gap: 14px; }
</style>
