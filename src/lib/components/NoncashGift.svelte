<script lang="ts">
	/** Record a noncash gift for one giving unit (Treasurer). The church describes it and assigns no value. */
	import Modal from './Modal.svelte';
	import { call } from '#lib/api';
	import { todayIso } from '#lib/format';
	import { NONCASH_ESTIMATES, NONCASH_ESTIMATE_LABEL, noncashNote } from '#lib/givingRules';
	let { open = $bindable(false), unitId, onsaved }: { open?: boolean; unitId: string; onsaved?: () => void } = $props();
	let funds = $state<{ id: string; name: string }[]>([]);
	let estimate = $state('');
	let error = $state('');
	$effect(() => {
		if (open && !funds.length) call<{ id: string; name: string; active: boolean }[]>('GET', '/api/v1/funds').then((f) => (funds = f.filter((x) => x.active)));
	});
	async function save(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		try {
			await call('POST', `/api/v1/giving-units/${unitId}/noncash`, { giftDate: String(fd.get('date')), fundId: String(fd.get('fund')), description: String(fd.get('description')), estimate: estimate || null, notes: String(fd.get('notes') ?? '') });
			open = false;
			estimate = '';
			onsaved?.();
		} catch (err) {
			error = (err as Error).message;
		}
	}
</script>

<Modal icon="gift" tint="nv" bind:open title="Record a noncash gift">
	<form onsubmit={save}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<p class="muted">Property, not money: a vehicle, equipment, supplies. Describe the item; the church does not put a value on it, and the statement describes it without an amount.</p>
		<div class="form-grid">
			<div class="field"><label for="nc-date">Date received</label><input id="nc-date" name="date" type="date" required value={todayIso()} /></div>
			<div class="field"><label for="nc-fund">Fund</label><select id="nc-fund" name="fund" required>{#each funds as f}<option value={f.id}>{f.name}</option>{/each}</select></div>
		</div>
		<div class="field"><label for="nc-desc">Description</label><textarea id="nc-desc" name="description" required minlength="3" placeholder="2014 Ford van, about 120,000 miles, runs"></textarea></div>
		<div class="field">
			<label for="nc-est">The donor's own estimate of its value (optional)</label>
			<select id="nc-est" bind:value={estimate}><option value="">Not given</option>{#each NONCASH_ESTIMATES as k}<option value={k}>{NONCASH_ESTIMATE_LABEL[k]}</option>{/each}</select>
		</div>
		{#if noncashNote(estimate)}<p class="alert info small">{noncashNote(estimate)}</p>{/if}
		<div class="field"><label for="nc-notes">Notes (optional)</label><input id="nc-notes" name="notes" /></div>
		<button class="btn primary" type="submit">Record</button>
	</form>
</Modal>
