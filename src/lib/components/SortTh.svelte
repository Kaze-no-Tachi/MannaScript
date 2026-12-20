<script lang="ts" generics="T">
	/**
	 * A sortable column header: a real button inside the <th>, aria-sort on the <th>. The arrow shows only
	 * on the sorted column (a faint two-way arrow on hover for the others). Screen readers hear
	 * "Due, sorted ascending, button". Checkbox, action and menu columns stay plain <th>s.
	 */
	import type { Snippet } from 'svelte';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import ArrowUpDown from '@lucide/svelte/icons/arrow-up-down';
	import type { TableSort } from '#lib/tableSort.svelte';
	let { sort, key, class: cls = '', style = '', children }: { sort: TableSort<T>; key: string; class?: string; style?: string; children: Snippet } = $props();
	let sorted = $derived(sort.ariaSort(key));
	/**
	 * Screen readers hear "Due, sorted ascending, button". The hidden words alone would be read with a
	 * stray space before the comma (they are positioned off-screen), so the sorted column's button is
	 * named outright from its text. Other columns keep their plain text name.
	 */
	let labelEl: HTMLSpanElement | undefined = $state();
	let text = $state('');
	$effect(() => {
		void sorted;
		// Text and elements only: Svelte's own markers are comment nodes, and the hidden words are skipped.
		const parts = labelEl ? [...labelEl.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE || (n instanceof Element && !n.classList.contains('sr-only'))) : [];
		text = parts.map((n) => n.textContent ?? '').join('').replace(/\s+/g, ' ').trim();
	});
	let named = $derived(sorted !== 'none' && text ? `${text}, sorted ${sorted}` : undefined);
</script>

<th scope="col" class="sortable {cls}" {style} aria-sort={sorted}>
	<button type="button" class="sort-btn" onclick={() => sort.toggle(key)} data-sort-key={key} aria-label={named}>
		<span bind:this={labelEl}>{@render children()}{#if sorted !== 'none' && !named}<span class="sr-only">, sorted {sorted}</span>{/if}</span>
		<span class="arrow" class:on={sorted !== 'none'} aria-hidden="true">
			{#if sorted === 'ascending'}<ArrowUp size={14} strokeWidth={2.5} />{:else if sorted === 'descending'}<ArrowDown size={14} strokeWidth={2.5} />{:else}<ArrowUpDown size={14} strokeWidth={2} />{/if}
		</span>
	</button>
</th>

<style>
	.sort-btn { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: .25rem; cursor: pointer; font: inherit; color: inherit; border-radius: .375rem; padding: .125rem .25rem; margin: -.125rem -.25rem; }
	.sort-btn:focus-visible { outline: 2px solid var(--nv); outline-offset: 2px; }
	.sort-btn:hover { color: var(--tx); }
	.num .sort-btn { flex-direction: row-reverse; }
	.arrow { display: inline-flex; opacity: 0; transition: opacity .12s; }
	.arrow.on { opacity: 1; color: var(--tx); }
	.sort-btn:hover .arrow:not(.on), .sort-btn:focus-visible .arrow:not(.on) { opacity: .45; }
	th[aria-sort='ascending'], th[aria-sort='descending'] { color: var(--tx); }
	@media print { .arrow:not(.on) { display: none; } }
</style>
