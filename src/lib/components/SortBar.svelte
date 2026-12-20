<script lang="ts" generics="T">
	/**
	 * Above a sortable table: "Reset sort" when the sort is not the default, and, for a list that stacks
	 * at phone width (its headers are hidden there), a small "Sort by" select with the same columns
	 * (`keys` when only some columns are shown).
	 */
	import type { TableSort } from '#lib/tableSort.svelte';
	let { sort, stacked = false, keys }: { sort: TableSort<T>; stacked?: boolean; keys?: string[] } = $props();
	let cols = $derived(Object.entries(sort.columns).filter(([k]) => !keys || keys.includes(k)));
	const uid = `sortby-${Math.random().toString(36).slice(2, 8)}`;
	let value = $derived(sort.key ? `${sort.key}:${sort.dir}` : '');
	function pick(v: string) {
		if (!v) return sort.reset();
		const [k, d] = v.split(':');
		sort.set(k, d === 'desc' ? 'desc' : 'asc');
	}
</script>

{#if stacked || !sort.isDefault}
	<div class="sortbar" class:stacked>
		{#if stacked}
			<span class="sortby">
				<label for={uid}>Sort by</label>
				<select id={uid} {value} onchange={(e) => pick((e.currentTarget as HTMLSelectElement).value)}>
					{#if !sort.defaultKey}<option value="">Usual order</option>{/if}
					{#each cols as [k, c] (k)}
						<option value="{k}:asc">{c.label}, ascending</option>
						<option value="{k}:desc">{c.label}, descending</option>
					{/each}
				</select>
			</span>
		{/if}
		{#if !sort.isDefault}<button class="linkbtn small reset" type="button" onclick={() => sort.reset()}>Reset sort</button>{/if}
	</div>
{/if}

<style>
	.sortbar { display: flex; align-items: center; justify-content: flex-end; gap: .75rem; margin: 0 0 .375rem; min-height: 1.5rem; }
	@media (min-width: 641px) { .sortbar.stacked:not(:has(.reset)) { display: none; } }
	.sortby { display: none; align-items: center; gap: .5rem; font-size: .9375rem; }
	.sortby label { font-weight: 700; color: var(--mu); }
	.sortby select { min-height: 2.25rem; padding: .25rem .5rem; font-size: .9375rem; width: auto; }
	@media (max-width: 640px) {
		.sortbar.stacked { justify-content: space-between; }
		.stacked .sortby { display: inline-flex; }
	}
	@media print { .sortbar { display: none; } }
</style>
