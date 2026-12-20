<script lang="ts">
	/**
	 * A row's "More" menu: a button that opens a short list of actions. Keyboard: Enter or Space opens it,
	 * arrow keys move between items, Escape closes it and returns focus to the button.
	 */
	import type { Snippet } from 'svelte';
	let { label, children }: { label: string; children: Snippet } = $props();
	let open = $state(false);
	let root: HTMLDivElement | undefined = $state();
	let button: HTMLButtonElement | undefined = $state();
	const id = 'rm-' + Math.random().toString(36).slice(2, 8);
	const items = () => [...(root?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];

	/** Fixed to the button, so a table's scroll box cannot clip it. */
	let pos = $state({ top: 0, right: 0 });
	function toggle() {
		open = !open;
		if (open && button) {
			const r = button.getBoundingClientRect();
			pos = { top: r.bottom + 4, right: Math.max(8, window.innerWidth - r.right) };
		}
		if (open) queueMicrotask(() => items()[0]?.focus());
	}
	function close(focus = true) {
		open = false;
		if (focus) button?.focus();
	}
	function key(e: KeyboardEvent) {
		if (!open) return;
		const list = items();
		const i = list.indexOf(document.activeElement as HTMLElement);
		if (e.key === 'Escape') {
			e.preventDefault();
			close();
		} else if (e.key === 'ArrowDown') {
			e.preventDefault();
			list[(i + 1) % list.length]?.focus();
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			list[(i - 1 + list.length) % list.length]?.focus();
		} else if (e.key === 'Tab') close(false);
	}
	function outside(e: MouseEvent) {
		if (open && root && !root.contains(e.target as Node)) close(false);
	}
</script>

<svelte:window onclick={outside} onresize={() => open && close(false)} onscroll={() => open && close(false)} />
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="rowmenu" bind:this={root} onkeydown={key}>
	<button bind:this={button} class="linkbtn small" type="button" aria-haspopup="menu" aria-expanded={open} aria-controls={id} aria-label={label} onclick={toggle}>More</button>
	{#if open}
		<!-- svelte-ignore a11y_click_events_have_key_events -->
		<div class="menu" role="menu" {id} tabindex="-1" style="top: {pos.top}px; right: {pos.right}px" onclick={() => close(false)}>
			{@render children()}
		</div>
	{/if}
</div>

<style>
	.rowmenu { position: relative; display: inline-block; }
	.menu { position: fixed; z-index: 50; min-width: 12rem; display: flex; flex-direction: column; padding: .375rem; background: var(--sf); border: 1px solid var(--ln); border-radius: .75rem; box-shadow: var(--spop, 0 8px 24px rgba(0, 0, 0, .18)); }
	.menu :global([role='menuitem']) { display: block; width: 100%; text-align: left; padding: .5rem .75rem; border: 0; border-radius: .5rem; background: none; color: var(--tx); font: 600 .9375rem var(--font); text-decoration: none; cursor: pointer; }
	.menu :global([role='menuitem']:hover), .menu :global([role='menuitem']:focus-visible) { background: var(--nvb); color: var(--nv); outline: none; }
</style>
