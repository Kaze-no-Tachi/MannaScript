<script lang="ts">
	/** "Record an offering": enter the counted cash and checks for one service's offering, then go to the entry screen. */
	import { goto } from '$app/navigation';
	import Modal from './Modal.svelte';
	import { call } from '#lib/api';
	import { fmtMoney } from '#lib/format';
	let { open = $bindable(false), title = 'Record an offering' }: { open?: boolean; title?: string } = $props();
	let error = $state('');
	/** The counted totals as typed, for the running total in the footer. */
	let cash = $state('');
	let checks = $state('');
	const now = new Date();
	const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
	const label = now.getDay() === 0 ? (now.getHours() < 15 ? 'Sunday morning' : 'Sunday evening') : now.getDay() === 3 ? 'Wednesday evening' : 'Offering';
	const cents = (v: FormDataEntryValue | null) => Math.round(Number(String(v ?? '0').replace(/[$,\s]/g, '') || 0) * 100);

	async function create(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		try {
			const b = await call('POST', '/api/v1/batches', { batchDate: String(fd.get('date')), label: String(fd.get('label')), expectedCashCents: cents(fd.get('cash')), expectedCheckCents: cents(fd.get('checks')) });
			goto(`/giving/offerings/${b.id}`);
		} catch (err) {
			error = (err as Error).message;
		}
	}
</script>

<Modal icon="coins" tint="nv" bind:open {title}>
	<form onsubmit={create}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<p class="muted">Count the cash and add up the checks first, and enter those totals here. Then you enter each gift; the offering is finished when the gifts match the totals. For one gift that came by mail or during the week, use Record a gift instead.</p>
		<div class="form-grid">
			<div class="field"><label for="b-date">Date</label><input id="b-date" name="date" type="date" required value={iso} /></div>
			<div class="field"><label for="b-label">Service</label><input id="b-label" name="label" required value={label} /></div>
			<div class="field"><label for="b-cash">Counted cash</label><input id="b-cash" name="cash" inputmode="decimal" required placeholder="0.00" bind:value={cash} /></div>
			<div class="field"><label for="b-checks">Total of checks</label><input id="b-checks" name="checks" inputmode="decimal" required placeholder="0.00" bind:value={checks} /></div>
		</div>
		<div class="row foot">
			<span class="sum" aria-live="polite">Total {fmtMoney((cents(cash) || 0) + (cents(checks) || 0))}</span>
			<button class="btn primary" type="submit">Start entering gifts</button>
		</div>
	</form>
</Modal>
