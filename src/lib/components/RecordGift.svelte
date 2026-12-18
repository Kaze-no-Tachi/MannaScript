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

<Modal bind:open title="Record a gift" subtitle="One gift, not part of an offering. It counts right away." icon="coins" onclose={closed}>
	<form onsubmit={save} novalidate>
		{#if saved}
			<p class="alert ok" role="status">Saved: {fmtMoney(saved.totalCents)} {saved.method === 'check' ? 'check' : saved.method === 'cash' ? 'cash' : ''} from {saved.name}. It counts in their giving now. Record another?{#if saved.receipt}{' '}This gift needs a written disclosure (IRC 6115): <a href={saved.receipt} target="_blank" rel="noopener">print the receipt</a>.{/if}</p>
		{/if}
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<details class="mo" open>
			<summary><span class="cv" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M9 6l6 6-6 6" /></svg></span>Giver</summary>
			<div class="mo-body">
				{#if who}
					<div class="giver">
						{#if who.envelopeNumber}<span class="chip info">#{who.envelopeNumber}</span>{/if}
						<div style="flex: 1; min-width: 0"><div class="gname">{who.name}</div>{#if giver}<div class="small muted">Filled in from this page</div>{/if}</div>
						{#if !giver}<button class="linkbtn" type="button" onclick={() => (picked = null)}>Change</button>{/if}
					</div>
				{:else}
					<div class="field wide">
						<label for="rg-q">Envelope number or name</label>
						<!-- svelte-ignore a11y_autofocus -->
						<input id="rg-q" bind:value={query} oninput={search} autocomplete="off" autofocus aria-describedby="rg-giver-err" aria-invalid={giverError ? 'true' : undefined} />
						{#if results.length}
							<ul class="results" aria-label="Matching givers">{#each results as g (g.id)}<li><button type="button" class="pickrow" onclick={() => pick(g)}>{#if g.envelopeNumber}<span class="chip info">#{g.envelopeNumber}</span>{/if}<span>{g.name}</span></button></li>{/each}</ul>
						{:else if query.trim()}
							<span class="hint">No giver matches yet.</span>
						{/if}
						<span id="rg-giver-err" class="err">{giverError}</span>
					</div>
				{/if}
			</div>
		</details>
		<details class="mo" open>
			<summary><span class="cv" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M9 6l6 6-6 6" /></svg></span>Amounts</summary>
			<div class="mo-body" role="group" aria-label="Amounts" aria-describedby="rg-amt-err">
				{#each funds as f (f.id)}
					<div class="amtrow"><label for="rg-f-{f.id}">{f.name}</label><input id="rg-f-{f.id}" bind:value={amounts[f.id]} oninput={() => (amountError = '')} inputmode="decimal" autocomplete="off" placeholder="0.00" /></div>
				{/each}
				<div class="total"><span>Total</span><span>{fmtMoney(total)}</span></div>
				<span id="rg-amt-err" class="err">{amountError}</span>
			</div>
		</details>
		<details class="mo" open>
			<summary><span class="cv" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M9 6l6 6-6 6" /></svg></span>Payment</summary>
			<div class="mo-body form-stack">
				<div class="form-grid">
					<div class="field mid"><label for="rg-date">Date received</label><input id="rg-date" type="date" bind:value={date} required /></div>
					{#if other}
						<div class="field mid"><span class="label">Method</span><span class="otherm">Other (card, transfer)</span></div>
					{:else}
						<div class="field mid"><label for="rg-chk">Check number</label><input id="rg-chk" bind:value={checkNumber} inputmode="numeric" autocomplete="off" aria-describedby="rg-chk-h" /><span class="hint" id="rg-chk-h">Blank for cash</span></div>
					{/if}
				</div>
				<div class="field wide"><label for="rg-notes">Note</label><input id="rg-notes" bind:value={notes} aria-describedby="rg-notes-h" /><span class="hint" id="rg-notes-h">Optional, for example "came by mail"</span></div>
				<div class="row" style="gap: 1.125rem">
					<button class="linkbtn small" type="button" onclick={() => (other = !other)}>{other ? 'Back to cash or check' : 'Other method (card, bank transfer)'}</button>
					<button class="linkbtn small" type="button" aria-expanded={bought} onclick={() => { bought = !bought; benefitError = ''; }}>{bought ? 'Nothing was received for it' : 'Giver received something (a banquet ticket)'}</button>
				</div>
				{#if bought}
					<fieldset class="form-stack">
						<legend>What the giver received</legend>
						<div class="field wide"><label for="rg-b-desc">Goods or services</label><input id="rg-b-desc" bind:value={benefitDesc} placeholder="for example two missions banquet dinners" /></div>
						<div class="field mid"><label for="rg-b-val">Estimated value</label><input id="rg-b-val" bind:value={benefitValue} inputmode="decimal" placeholder="0.00" /></div>
						<label class="checkbox"><input type="checkbox" bind:checked={benefitToken} /> Only a low-cost item with the church's name or logo</label>
						<span class="err">{benefitError}</span>
					</fieldset>
				{/if}
			</div>
		</details>
		<div class="row foot">
			{#if saved}<button class="btn" type="button" onclick={() => (open = false)}>Done</button>{:else}<button class="btn" type="button" onclick={() => (open = false)}>Cancel</button>{/if}
			<button class="btn primary" type="submit" disabled={busy}>Save gift{total ? ` of ${fmtMoney(total)}` : ''}</button>
		</div>
	</form>
</Modal>

<style>
	.giver { display: flex; align-items: center; gap: .75rem; background: var(--sf); border-radius: .875rem; padding: .75rem .875rem; }
	.gname { font-weight: 800; }
	.amtrow { display: flex; align-items: center; gap: .75rem; margin-bottom: .625rem; }
	.amtrow label { flex: 1; font-weight: 600; }
	.amtrow input { width: 8.5rem; text-align: right; }
	.total { display: flex; justify-content: space-between; border-top: 1px solid var(--ln); padding-top: .75rem; font-size: 1.1875rem; font-weight: 800; font-variant-numeric: tabular-nums; }
	.otherm { min-height: 3.125rem; display: flex; align-items: center; }
	.err { display: block; min-height: 1.25em; font-size: .9375rem; color: var(--rk); }
	.results { list-style: none; margin: 4px 0 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
	.pickrow { width: 100%; display: flex; align-items: center; gap: .625rem; text-align: left; min-height: 2.75rem; padding: .375rem .75rem; border-radius: .75rem; border: 1.5px solid var(--fb); background: var(--sf); color: var(--tx); font: 600 1rem var(--font); cursor: pointer; }
	.mo .mo-body { padding-top: .25rem; }
</style>
