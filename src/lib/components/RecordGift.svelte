<script lang="ts">
	/**
	 * Record a gift: one gift outside any offering (a check in the mail, cash handed over mid-week).
	 * Saved one at a time; the form stays open for the next one. Treasurer only (giving.entry).
	 */
	import Modal from './Modal.svelte';
	import { call, fieldError } from '$lib/api';
	import { fmtMoney, toCents, todayIso } from '$lib/format';

	type Giver = { id: string; name: string; envelopeNumber: string | null };
	let { open = $bindable(false), giver = null, onsaved }: { open?: boolean; giver?: Giver | null; onsaved?: () => void } = $props();

	let funds = $state<{ id: string; name: string }[]>([]);
	let query = $state('');
	let results = $state<Giver[]>([]);
	let picked = $state<Giver | null>(null);
	let date = $state(todayIso());
	let amounts = $state<Record<string, string>>({});
	let checkNumber = $state('');
	let other = $state(false);
	let notes = $state('');
	let bought = $state(false);
	let benefitDesc = $state('');
	let benefitValue = $state('');
	let benefitToken = $state(false);
	let error = $state('');
	let giverError = $state('');
	let amountError = $state('');
	let benefitError = $state('');
	let busy = $state(false);
	let saved = $state<{ name: string; totalCents: number; method: string; receipt: string | null } | null>(null);
	let timer: ReturnType<typeof setTimeout>;

	let who = $derived(giver ?? picked);
	let total = $derived(Object.values(amounts).reduce((n, v) => n + (toCents(v) || 0), 0));

	$effect(() => {
		if (open && !funds.length) {
			call<{ id: string; name: string; active: boolean }[]>('GET', '/api/v1/funds').then((f) => (funds = f.filter((x) => x.active).map((x) => ({ id: x.id, name: x.name }))));
		}
	});

	function search() {
		clearTimeout(timer);
		giverError = '';
		const q = query.trim();
		if (!q) {
			results = [];
			return;
		}
		timer = setTimeout(async () => {
			const r = await call<Giver[]>('GET', `/api/v1/givers?q=${encodeURIComponent(q)}`);
			if (query.trim() === q) results = r;
		}, 150);
	}
	function pick(g: Giver) {
		picked = g;
		results = [];
		query = '';
	}
	function clearEntry() {
		amounts = {};
		checkNumber = '';
		other = false;
		notes = '';
		bought = false;
		benefitDesc = '';
		benefitValue = '';
		benefitToken = false;
		if (!giver) picked = null;
	}
	async function save(e: SubmitEvent) {
		e.preventDefault();
		error = giverError = amountError = benefitError = '';
		const gifts = funds.map((f) => ({ fundId: f.id, amountCents: toCents(amounts[f.id]) })).filter((g) => g.amountCents > 0);
		if (!who) giverError = 'Pick the giver: type an envelope number or a name.';
		if (!gifts.length) amountError = 'Enter an amount.';
		if (bought) {
			if (gifts.length !== 1) benefitError = 'Enter a payment that bought something on its own, to one fund.';
			else if (!benefitDesc.trim()) benefitError = 'Describe what the giver received.';
			else if (!(toCents(benefitValue) > 0)) benefitError = 'Enter the estimated value.';
		}
		if (giverError || amountError || benefitError) return;
		busy = true;
		try {
			const r = await call<{ name: string; totalCents: number; method: string; contributionId: string; disclosure: boolean }>('POST', '/api/v1/gifts', {
				givingUnitId: who!.id,
				giftDate: date,
				method: other ? 'other' : undefined,
				checkNumber: other ? '' : checkNumber.trim(),
				notes,
				gifts,
				benefit: bought ? { description: benefitDesc.trim(), valueCents: toCents(benefitValue), token: benefitToken } : undefined
			});
			saved = { name: r.name, totalCents: r.totalCents, method: r.method, receipt: r.disclosure ? `/api/v1/contributions/${r.contributionId}/receipt` : null };
			clearEntry();
			onsaved?.();
		} catch (err) {
			if (fieldError(err, 'gifts')) amountError = fieldError(err, 'gifts');
			else if (fieldError(err, 'benefit')) benefitError = fieldError(err, 'benefit');
			else if (fieldError(err, 'givingUnitId')) giverError = fieldError(err, 'givingUnitId');
			else error = (err as Error).message;
		} finally {
			busy = false;
		}
	}
	function closed() {
		saved = null;
		error = '';
		clearEntry();
	}
</script>

<Modal bind:open title="Record a gift" onclose={closed}>
	<form onsubmit={save} novalidate class="stack" style="gap: 12px">
		{#if saved}
			<p class="alert ok" role="status">Saved: {fmtMoney(saved.totalCents)} {saved.method === 'check' ? 'check' : saved.method === 'cash' ? 'cash' : ''} from {saved.name}. It counts in their giving now. Record another?{#if saved.receipt}{' '}This gift needs a written disclosure (IRC 6115): <a href={saved.receipt} target="_blank" rel="noopener">print the receipt</a>.{/if}</p>
		{:else}
			<p class="small muted" style="margin: 0">One gift that is not part of a Sunday offering: a check in the mail, or money handed to you during the week. It counts as soon as it is saved.</p>
		{/if}
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<div class="field">
			{#if giver}
				<span class="label">Giver</span>
				<div class="locked">{giver.name}{giver.envelopeNumber ? ` · envelope ${giver.envelopeNumber}` : ''}</div>
			{:else if picked}
				<span class="label">Giver</span>
				<div class="locked">{picked.name}{picked.envelopeNumber ? ` · envelope ${picked.envelopeNumber}` : ''} <button class="linkbtn small" type="button" onclick={() => (picked = null)}>Change</button></div>
			{:else}
				<label for="rg-q">Giver (envelope number or name)</label>
				<!-- svelte-ignore a11y_autofocus -->
				<input id="rg-q" bind:value={query} oninput={search} autocomplete="off" autofocus aria-describedby="rg-giver-err" aria-invalid={giverError ? 'true' : undefined} />
				{#if results.length}
					<ul class="results" aria-label="Matching givers">{#each results as g (g.id)}<li><button type="button" class="linkbtn" onclick={() => pick(g)}>{g.envelopeNumber ? `#${g.envelopeNumber} · ` : ''}{g.name}</button></li>{/each}</ul>
				{:else if query.trim()}
					<span class="small muted">No giver matches yet.</span>
				{/if}
				<span id="rg-giver-err" class="err" role="alert">{giverError}</span>
			{/if}
		</div>
		<div class="field" style="max-width: 200px"><label for="rg-date">Date received</label><input id="rg-date" type="date" bind:value={date} required /></div>
		<div class="amounts" role="group" aria-label="Amounts" aria-describedby="rg-amt-err">
			{#each funds as f (f.id)}<div class="field amt"><label for="rg-f-{f.id}">{f.name}</label><input id="rg-f-{f.id}" bind:value={amounts[f.id]} oninput={() => (amountError = '')} inputmode="decimal" autocomplete="off" placeholder="0.00" /></div>{/each}
		</div>
		<span id="rg-amt-err" class="err" role="alert">{amountError}</span>
		<div class="row" style="gap: 12px; align-items: flex-end">
			{#if other}
				<div class="field amt"><span class="label">Method</span><span class="otherm">Other (card, transfer)</span></div>
			{:else}
				<div class="field amt"><label for="rg-chk">Check no.</label><input id="rg-chk" bind:value={checkNumber} inputmode="numeric" autocomplete="off" placeholder="Blank for cash" /></div>
			{/if}
			<div class="field" style="flex: 1; min-width: 200px"><label for="rg-notes">Note (optional)</label><input id="rg-notes" bind:value={notes} placeholder="Came by mail" /></div>
		</div>
		<div class="row" style="gap: 18px">
			<button class="linkbtn small" type="button" onclick={() => (other = !other)}>{other ? 'Back to cash or check' : 'Other method (card, bank transfer)'}</button>
			<button class="linkbtn small" type="button" aria-expanded={bought} onclick={() => { bought = !bought; benefitError = ''; }}>{bought ? 'Nothing was received for it' : 'Giver received something (a banquet ticket)'}</button>
		</div>
		{#if bought}
			<fieldset class="benefit">
				<legend>What the giver received</legend>
				<div class="row" style="gap: 12px; align-items: flex-start">
					<div class="field" style="flex: 1; min-width: 200px"><label for="rg-b-desc">Goods or services</label><input id="rg-b-desc" bind:value={benefitDesc} placeholder="Two tickets to the missions banquet" /></div>
					<div class="field amt"><label for="rg-b-val">Estimated value</label><input id="rg-b-val" bind:value={benefitValue} inputmode="decimal" placeholder="0.00" /></div>
				</div>
				<label class="checkbox"><input type="checkbox" bind:checked={benefitToken} /> Only a low-cost item with the church's name or logo</label>
				<span class="err" role="alert">{benefitError}</span>
			</fieldset>
		{/if}
		<div class="row">
			<button class="btn primary" type="submit" disabled={busy}>Save gift{total ? ` of ${fmtMoney(total)}` : ''}</button>
			{#if saved}<button class="btn" type="button" onclick={() => (open = false)}>Done</button>{/if}
		</div>
	</form>
</Modal>

<style>
	.amounts { display: flex; flex-wrap: wrap; gap: 12px; }
	.amt { width: 140px; }
	.label { font-size: .8125rem; font-weight: 600; }
	.locked { min-height: 40px; display: flex; align-items: center; gap: 10px; font-weight: 600; }
	.otherm { min-height: 40px; display: flex; align-items: center; font-size: .875rem; }
	.err { display: block; min-height: 1.25em; font-size: .8125rem; color: var(--ms-danger); }
	.results { list-style: none; margin: 4px 0 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
	.benefit { border: 1px solid var(--ms-line); border-radius: 8px; padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; }
	.benefit legend { font-weight: 600; font-size: .875rem; padding: 0 4px; }
</style>
