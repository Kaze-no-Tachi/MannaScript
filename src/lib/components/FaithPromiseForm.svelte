<script lang="ts">
	/** Set or change a unit's faith promise for a year; 0 removes it. */
	import Modal from './Modal.svelte';
	import { call } from '#lib/api';
	import { toCents } from '#lib/format';
	type FP = { fundName: string; promisedCents: number; notes: string | null };
	let { open = $bindable(false), unitId, unitName, year, current = null, onsaved }: { open?: boolean; unitId: string; unitName: string; year: number; current?: FP | null; onsaved?: () => void } = $props();
	let error = $state('');
	async function save(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		try {
			await call('PUT', `/api/v1/giving-units/${unitId}/faith-promise`, { year, amountCents: toCents(String(fd.get('amount'))), notes: String(fd.get('notes') ?? '') });
			open = false;
			onsaved?.();
		} catch (err) {
			error = (err as Error).message;
		}
	}
</script>

<Modal icon="heart" tint="nv" bind:open title="Faith promise for {year}">
	<form onsubmit={save}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<p class="muted">What {unitName} has promised to give to {current?.fundName ?? 'missions'} in {year}. Progress counts gifts to that fund in {year}. Enter 0 to remove the promise.</p>
		<div class="form-grid">
			<div class="field"><label for="fp-amt">Amount promised for the year</label><input id="fp-amt" name="amount" inputmode="decimal" required value={current?.promisedCents ? (current.promisedCents / 100).toFixed(2) : ''} placeholder="1200.00" /></div>
			<div class="field"><label for="fp-notes">Notes (optional)</label><input id="fp-notes" name="notes" value={current?.notes ?? ''} placeholder="for example $100 a month" /></div>
		</div>
		<button class="btn primary" type="submit">Save</button>
	</form>
</Modal>
