<script lang="ts">
	/**
	 * The date range above a report: This year, Last year, Last 12 months, Last 90 days, or a custom range.
	 * Changes go in the URL (?range=..., and from and to for a custom range) so a link or a bookmark keeps
	 * them; other parameters in the URL stay.
	 */
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { RANGE_LABEL, RANGE_PRESETS, type DateRange, type RangePreset } from '#lib/reports';

	let { range, presets = RANGE_PRESETS.filter((p) => p !== 'last_90_days') }: { range: DateRange; presets?: readonly RangePreset[] } = $props();
	let preset = $derived<RangePreset>(range.preset);
	let from = $derived(range.from);
	let to = $derived(range.to);

	function apply(next: RangePreset) {
		const q = new URLSearchParams(page.url.search);
		q.set('range', next);
		if (next === 'custom') {
			q.set('from', from);
			q.set('to', to);
		} else {
			q.delete('from');
			q.delete('to');
		}
		goto(`?${q}`, { reset: false });
	}
</script>

<div class="range" role="group" aria-label="Date range">
	<div class="field">
		<label for="rp-preset">Dates</label>
		<select id="rp-preset" value={preset} onchange={(e) => { preset = (e.currentTarget as HTMLSelectElement).value as RangePreset; apply(preset); }}>
			{#each presets as p (p)}<option value={p}>{RANGE_LABEL[p]}</option>{/each}
		</select>
	</div>
	{#if preset === 'custom'}
		<div class="field"><label for="rp-from">From</label><input id="rp-from" type="date" bind:value={from} max={to} onchange={() => apply('custom')} /></div>
		<div class="field"><label for="rp-to">To</label><input id="rp-to" type="date" bind:value={to} min={from} onchange={() => apply('custom')} /></div>
	{/if}
</div>

<style>
	.range { display: flex; gap: .75rem; flex-wrap: wrap; align-items: end; }
	.range .field { margin: 0; }
</style>
