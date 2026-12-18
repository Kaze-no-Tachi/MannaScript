<script lang="ts">
	/**
	 * A folding section card: <details open> with a round chevron, a tinted icon tile, a title and an
	 * optional subtitle. Header actions sit in the header row but outside <summary>, so pressing Edit
	 * never folds the card and screen readers do not hear buttons inside the summary. Open or closed is
	 * not remembered between visits.
	 */
	import type { Snippet } from 'svelte';
	import Icon from './Icon.svelte';
	import type { IconName, Tint } from '$lib/icons';
	let {
		title,
		subtitle = '',
		icon,
		tint = 'nv',
		open = true,
		id,
		flush = false,
		actions,
		children,
		...rest
	}: { [key: `data-${string}`]: string | undefined; title: string; subtitle?: string; icon?: IconName; tint?: Tint; open?: boolean; id?: string; flush?: boolean; actions?: Snippet; children: Snippet } = $props();
	const hid = 'sec-' + Math.random().toString(36).slice(2, 9);
	let actsWidth = $state(0);
</script>

<section class="sec-wrap" aria-labelledby={hid} {id} {...rest}>
	<details class="sec" {open}>
		<summary style:padding-right={actions ? (actsWidth ? `${actsWidth + 32}px` : '11rem') : undefined}>
			<span class="cv" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M9 6l6 6-6 6" /></svg></span>
			{#if icon}<span class="tile-icon tint-{tint}"><Icon name={icon} /></span>{/if}
			<span class="sec-title"><h2 id={hid}>{title}</h2>{#if subtitle}<span class="sec-sub">{subtitle}</span>{/if}</span>
		</summary>
		{#if actions}<div class="sec-acts" bind:clientWidth={actsWidth}>{@render actions()}</div>{/if}
		<div class="sec-body" class:flush>{@render children()}</div>
	</details>
</section>
