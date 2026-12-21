<script lang="ts">
	/**
	 * A dialog: a rounded card on the scrim, a header with an icon tile, title and one-line subtitle, and
	 * the body. Forms in the body stack their fields; the last button row is the footer, primary on the right.
	 *
	 * Closing after typing (Escape, Close, or a button marked data-close such as Cancel) asks "Discard your
	 * changes?" with Keep editing as the default. Closing because the form was saved (open set to false by
	 * the caller) never asks, and does not call onclose.
	 */
	import type { Snippet } from 'svelte';
	import Icon from './Icon.svelte';
	import type { IconName, Tint } from '#lib/icons';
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
		if (open && !dlg.open) {
			dirty = false;
			asking = false;
			dlg.showModal();
		}
		if (!open && dlg.open) dlg.close();
	});

	/** Something was typed or changed since the dialog opened. */
	let dirty = $state(false);
	let asking = $state(false);
	let keepBtn: HTMLButtonElement | undefined = $state();
	let then: (() => void) | null = null;
	let bypass = false;
	function ask(next: () => void) {
		if (!dirty) return next();
		then = next;
		asking = true;
		queueMicrotask(() => keepBtn?.focus());
	}
	function discard() {
		dirty = false;
		asking = false;
		const next = then;
		then = null;
		next?.();
	}
	function keep() {
		asking = false;
		then = null;
	}
	function oncancel(e: Event) {
		e.preventDefault();
		if (asking) return keep();
		ask(() => dlg?.close());
	}
	function onclickcapture(e: MouseEvent) {
		if (bypass || !dirty) return;
		const el = (e.target as HTMLElement).closest<HTMLElement>('[data-close]');
		if (!el) return;
		e.preventDefault();
		e.stopPropagation();
		ask(() => {
			bypass = true;
			el.click();
			bypass = false;
		});
	}
	/**
	 * onclose runs only when the dialog closed itself (Escape, Close, a data-close button, or dlg.close()
	 * from inside). When the caller set open to false, for example to switch to another dialog, it already
	 * knows, and calling onclose then would undo the switch.
	 */
	function closed() {
		const self = open;
		open = false;
		if (self) onclose?.();
	}
</script>

<dialog bind:this={dlg} aria-labelledby={id} onclose={closed} {oncancel}>
	<div class="head">
		{#if icon}<span class="tile-icon tint-{tint}"><Icon name={icon} /></span>{/if}
		<div class="tt">
			<h2 {id}>{title}</h2>
			{#if subtitle}<p class="st">{subtitle}</p>{/if}
		</div>
		<button class="btn small" type="button" onclick={() => ask(() => dlg?.close())}>Close</button>
	</div>
	{#if asking}
		<div class="ask" role="alertdialog" aria-labelledby="{id}-ask" aria-modal="true">
			<p id="{id}-ask"><strong>Discard your changes?</strong> What you typed here has not been saved.</p>
			<div class="row"><button class="btn primary" type="button" bind:this={keepBtn} onclick={keep}>Keep editing</button><button class="btn danger" type="button" onclick={discard}>Discard</button></div>
		</div>
	{/if}
	<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
	<div class="body" oninput={() => (dirty = true)} onchange={() => (dirty = true)} {onclickcapture} inert={asking}>{#if open}{@render children()}{/if}</div>
</dialog>

<style>
	.ask { margin: 0 1.375rem 1rem; padding: 1rem 1.125rem; border-radius: 1rem; background: var(--gdb); color: var(--tx); display: grid; gap: .75rem; }
	.ask p { margin: 0; }
	.head { display: flex; align-items: flex-start; gap: 12px; padding: 1.25rem 1.375rem .875rem; }
	.tt { flex: 1; min-width: 0; }
	.head h2 { margin: 0; font-size: 1.375rem; font-weight: 800; line-height: 1.25; }
	.st { margin-top: 2px; font-size: 1rem; color: var(--mu); }
	.body { padding: 0 1.375rem 1.375rem; max-height: calc(100vh - 10rem); overflow-y: auto; }
	.body :global(form) { display: flex; flex-direction: column; gap: 1.125rem; }
	.body :global(form > .btn:last-child), .body :global(form > .row:last-child), .body :global(.foot) { align-self: flex-end; justify-content: flex-end; margin-top: .25rem; }
	/* The footer row stays in view in a tall dialog, so Save never sits below the fold. */
	.body :global(.foot) { position: sticky; bottom: -1.375rem; z-index: 1; align-self: stretch; margin: .25rem -1.375rem -1.375rem; padding: .875rem 1.375rem 1.125rem; background: var(--sf); border-top: 1px solid var(--ln); align-items: center; }
	.body :global(.foot .sum) { margin-right: auto; font-weight: 800; font-variant-numeric: tabular-nums; }
</style>
