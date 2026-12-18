<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import Modal from '$lib/components/Modal.svelte';
	import { fmtDate, fmtMoney } from '$lib/format';
	import { call } from '$lib/api';
	let { data } = $props();
	let open = $state(false);
	let error = $state('');
	const today = new Date();
	const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
	const label = today.getDay() === 0 ? (today.getHours() < 15 ? 'Sunday morning' : 'Sunday evening') : today.getDay() === 3 ? 'Wednesday evening' : 'Offering';
	const cents = (v: FormDataEntryValue | null) => Math.round(Number(String(v ?? '0').replace(/[$,\s]/g, '') || 0) * 100);

	async function create(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		try {
			const b = await call('POST', '/api/v1/batches', { batchDate: String(fd.get('date')), label: String(fd.get('label')), expectedCashCents: cents(fd.get('cash')), expectedCheckCents: cents(fd.get('checks')) });
			goto(`/batches/${b.id}`);
		} catch (err) {
			error = (err as Error).message;
		}
	}
	async function setSecond(v: boolean) {
		await call('PATCH', '/api/v1/settings/giving', { secondCounterRequired: v });
		await invalidateAll();
	}
</script>

<svelte:head><title>Batches · MannaScript</title></svelte:head>
<div class="spread page-head">
	<div><h1>Batches</h1><p>{data.seesAll ? 'Each count of the offering, open and closed.' : 'Your open counts. A count disappears from your list once it is closed.'}</p></div>
	{#if data.canOpen}<button class="btn primary" type="button" onclick={() => (open = true)}>Start a count</button>{/if}
</div>
{#if data.canSettings}
	<label class="checkbox"><input type="checkbox" checked={data.settings.secondCounterRequired} onchange={(e) => setSecond((e.target as HTMLInputElement).checked)} /> Require a second counter to sign off before a batch closes</label>
{/if}
<div class="table-wrap">
	<table class="t">
		<thead><tr><th scope="col">Date</th><th scope="col">Batch</th><th scope="col">Status</th><th scope="col">Counted by</th><th scope="col" class="num">Gifts</th><th scope="col" class="num">Cash</th><th scope="col" class="num">Checks</th><th scope="col" class="num">Total</th></tr></thead>
		<tbody>
			{#each data.batches as b (b.id)}
				{@const balanced = b.cashCents === b.expectedCashCents && b.checkCents === b.expectedCheckCents}
				<tr>
					<td>{fmtDate(b.batchDate)}</td>
					<th scope="row"><a href="/batches/{b.id}" style="text-decoration: none">{b.label}</a></th>
					<td>{#if b.status === 'closed'}<span class="chip good">Closed</span>{:else if balanced && b.entries}<span class="chip good">Balanced, open</span>{:else}<span class="chip warn">Open</span>{/if}</td>
					<td>{b.openedByName}</td>
					<td class="num">{b.entries}</td>
					<td class="num">{fmtMoney(b.cashCents)}</td>
					<td class="num">{fmtMoney(b.checkCents)}</td>
					<td class="num">{fmtMoney(b.totalCents)}</td>
				</tr>
			{:else}<tr><td colspan="8" class="muted">No batches yet.{#if data.canOpen} Press “Start a count”.{/if}</td></tr>{/each}
		</tbody>
	</table>
</div>

<Modal bind:open title="Start a count">
	<form onsubmit={create}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<p class="muted">Count the cash and add up the checks first. Enter those totals here; the batch closes only when the gifts you enter match them.</p>
		<div class="form-grid">
			<div class="field"><label for="b-date">Date</label><input id="b-date" name="date" type="date" required value={iso} /></div>
			<div class="field"><label for="b-label">Service</label><input id="b-label" name="label" required value={label} /></div>
			<div class="field"><label for="b-cash">Counted cash</label><input id="b-cash" name="cash" inputmode="decimal" required placeholder="0.00" /></div>
			<div class="field"><label for="b-checks">Total of checks</label><input id="b-checks" name="checks" inputmode="decimal" required placeholder="0.00" /></div>
		</div>
		<button class="btn primary" type="submit">Start entering gifts</button>
	</form>
</Modal>
