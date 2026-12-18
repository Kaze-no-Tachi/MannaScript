<script lang="ts">
	/**
	 * A dialog: a rounded card on the scrim, a header with an icon tile, title and one-line subtitle, and
	 * the body. Forms in the body stack their fields; the last button row is the footer, primary on the right.
	 */
	import type { Snippet } from 'svelte';
	import Icon from './Icon.svelte';
	import type { IconName, Tint } from '$lib/icons';
	let {
		open = $bindable(false),
		title,
		subtitle = '',
		icon,
		tint = 'nv',
		onclose,
		children
	}: { open?: boolean; title: string; subtitle?: string; icon?: IconName; tint?: Tint; onclose?: () => void; children: Snippet } = $props();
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
		{#if icon}<span class="tile-icon tint-{tint}"><Icon name={icon} /></span>{/if}
		<div class="tt">
			<h2 {id}>{title}</h2>
			{#if subtitle}<p class="st">{subtitle}</p>{/if}
		</div>
		<button class="btn small" type="button" onclick={() => dlg?.close()}>Close</button>
	</div>
	<div class="body">{#if open}{@render children()}{/if}</div>
</dialog>

<style>
	.head { display: flex; align-items: flex-start; gap: 12px; padding: 1.25rem 1.375rem .875rem; }
	.tt { flex: 1; min-width: 0; }
	.head h2 { margin: 0; font-size: 1.375rem; font-weight: 800; line-height: 1.25; }
	.st { margin-top: 2px; font-size: 1rem; color: var(--mu); }
	.body { padding: 0 1.375rem 1.375rem; max-height: calc(100vh - 10rem); overflow-y: auto; }
	.body :global(form) { display: flex; flex-direction: column; gap: 1.125rem; }
	.body :global(form > .btn:last-child), .body :global(form > .row:last-child), .body :global(.foot) { align-self: flex-end; justify-content: flex-end; margin-top: .25rem; }
</style>
