<script lang="ts">
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	import Section from '#lib/components/Section.svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { tick } from 'svelte';
	import Modal from '#lib/components/Modal.svelte';
	import { fmtDate, fmtMoney } from '#lib/format';
	import { call, fieldError, type ApiError } from '#lib/api';

	let { data } = $props();
	const sort = new TableSort<(typeof data.entries)[number]>(
		'offering-entries',
		{
			envelope: { label: 'Envelope', type: 'text', get: (x) => x.envelopeNumber },
			name: { label: 'Name', type: 'text', get: (x) => x.name ?? 'Loose or unidentified' },
			gifts: { label: 'Gifts', type: 'text', get: (x) => x.gifts.map((g) => g.fundName).join(', ') },
			method: { label: 'Method', type: 'text', get: (x) => x.method },
			check: { label: 'Check no.', type: 'text', get: (x) => x.checkNumber },
			amount: { label: 'Amount', type: 'number', get: (x) => x.totalCents }
		}
	);
	let b = $derived(data.batch);
	let canOpenUnits = $derived((data.me.perms as string[]).includes('giving.view'));
	let s = $derived(data.summary);
	let envelope = $state('');
	let anonymous = $state(false);
	let who = $state<{ name: string } | null>(null);
	let lookupMsg = $state('');
	let amounts = $state<Record<string, string>>({});
	let otherMethod = $state(false);
	let bought = $state(false);
	let benefitDesc = $state('');
	let benefitValue = $state('');
	let benefitToken = $state(false);
	let benefitError = $state('');
	let receiptFor = $state<{ id: string; name: string } | null>(null);
	let checkNumber = $state('');
	let error = $state('');
	let envError = $state('');
	let amountError = $state('');
	let firstAmount: HTMLInputElement | undefined = $state();
	let busy = $state(false);
	let envInput: HTMLInputElement | undefined = $state();
	let open = $state<'' | 'sign' | 'reopen' | 'totals'>('');
	let dlgError = $state('');
	let timer: ReturnType<typeof setTimeout>;

	const cents = (v: string) => Math.round(Number((v || '0').replace(/[$,\s]/g, '')) * 100);
	let entryTotal = $derived(Object.values(amounts).reduce((n, v) => n + (cents(v) || 0), 0));

	function lookup() {
		clearTimeout(timer);
		who = null;
		lookupMsg = '';
		const n = envelope.trim();
		if (!n) return;
		timer = setTimeout(async () => {
			try {
				const r = await call<{ name: string }>('GET', `/api/v1/envelopes/${encodeURIComponent(n)}?date=${b.batchDate}`);
				if (envelope.trim() === n) who = r;
			} catch {
				if (envelope.trim() === n) lookupMsg = `No giving unit has envelope ${n}.`;
			}
		}, 150);
	}

	function reset() {
		envelope = '';
		amounts = {};
		checkNumber = '';
		who = null;
		lookupMsg = '';
		anonymous = false;
		otherMethod = false;
		bought = false;
		benefitDesc = '';
		benefitValue = '';
		benefitToken = false;
	}

	async function add(e: SubmitEvent) {
		e.preventDefault();
		error = envError = amountError = benefitError = '';
		const gifts = data.funds.map((f) => ({ fundId: f.id, amountCents: cents(amounts[f.id] ?? '') })).filter((g) => g.amountCents > 0);
		if (!anonymous && !envelope.trim()) envError = 'Type the envelope number, or tick Loose cash.';
		if (!gifts.length) amountError = 'Enter an amount.';
		if (bought) {
			if (anonymous) benefitError = 'A payment that bought something needs an envelope number, not Loose cash.';
			else if (gifts.length !== 1) benefitError = 'Enter a payment that bought something on its own, to one fund.';
			else if (!benefitDesc.trim()) benefitError = 'Describe what the giver received.';
			else if (!(cents(benefitValue) > 0)) benefitError = 'Enter the estimated value.';
		}
		if (envError || amountError || benefitError) return;
		busy = true;
		try {
			const r = await call<{ contributionId: string; disclosure: boolean; name: string | null }>('POST', `/api/v1/batches/${b.id}/entries`, {
				envelopeNumber: anonymous ? undefined : envelope.trim(),
				anonymous,
				method: otherMethod ? 'other' : undefined,
				checkNumber: otherMethod ? '' : checkNumber.trim(),
				gifts,
				benefit: bought ? { description: benefitDesc.trim(), valueCents: cents(benefitValue), token: benefitToken } : undefined
			});
			receiptFor = r.disclosure ? { id: r.contributionId, name: r.name ?? '' } : null;
			reset();
			await invalidateAll();
			await tick();
			envInput?.focus();
		} catch (err) {
			const message = (err as Error).message;
			if ((err as ApiError).status === 422 || fieldError(err, 'envelopeNumber')) envError = fieldError(err, 'envelopeNumber') || message;
			else if (fieldError(err, 'gifts')) amountError = fieldError(err, 'gifts');
			else if (fieldError(err, 'benefit')) benefitError = fieldError(err, 'benefit');
			else error = message;
		} finally {
			busy = false;
		}
	}
	async function act(fn: () => Promise<unknown>, after?: () => void) {
		dlgError = '';
		error = '';
		try {
			await fn();
			open = '';
			after?.();
			await invalidateAll();
		} catch (err) {
			if (open) dlgError = (err as Error).message;
			else error = (err as Error).message;
		}
	}
	function removeEntry(id: string) {
		if (confirm('Remove this gift from the offering?')) act(() => call('DELETE', `/api/v1/batches/${b.id}/entries/${id}`));
	}
	function signOff(e: SubmitEvent) {
		e.preventDefault();
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		act(() => call('POST', `/api/v1/batches/${b.id}/sign-off`, { email: String(fd.get('email')), password: String(fd.get('password')), code: String(fd.get('code') ?? '') || undefined }));
	}
	function reopen(e: SubmitEvent) {
		e.preventDefault();
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		act(() => call('POST', `/api/v1/batches/${b.id}/reopen`, { reason: String(fd.get('reason')) }));
	}
	function saveTotals(e: SubmitEvent) {
		e.preventDefault();
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		act(() => call('PATCH', `/api/v1/batches/${b.id}`, { expectedCashCents: cents(String(fd.get('cash'))), expectedCheckCents: cents(String(fd.get('checks'))) }));
	}
	function close() {
		act(() => call('POST', `/api/v1/batches/${b.id}/close`), () => goto('/giving/offerings'));
	}
	const diff = (c: number) => (c === 0 ? 'Balanced' : `${c > 0 ? 'Over' : 'Short'} ${fmtMoney(Math.abs(c))}`);
</script>

<svelte:head><title>{b.label}, {fmtDate(b.batchDate)} · Offerings · MannaScript</title></svelte:head>
<a class="back" href="/giving/offerings">Back to offerings</a>
<div class="spread">
	<div>
		<div class="row" style="gap: 10px"><h1>{b.label}</h1>{#if b.status === 'closed'}<span class="chip good">Closed</span>{:else}<span class="chip warn">Open</span>{/if}</div>
		<p class="muted" style="margin-top: 6px">{fmtDate(b.batchDate)} · counted by {b.openedByName}{#if b.secondCounterName}{' · '}signed off by {b.secondCounterName}{/if}{#if b.reopenCount}{' · '}reopened {b.reopenCount} {b.reopenCount === 1 ? 'time' : 'times'}{/if}</p>
	</div>
	<div class="row">
		<a class="btn" href="/api/v1/batches/{b.id}/deposit" target="_blank" rel="noopener">Deposit report</a>
		{#if data.can.reopen}<button class="btn" type="button" onclick={() => (open = 'reopen')}>Reopen</button>{/if}
	</div>
</div>

<div class="stats">
	<div class="stat"><div class="lbl">Cash: counted {fmtMoney(b.expectedCashCents)}</div><div class="v">{fmtMoney(s.cashCents)}</div><div class="small" class:bad={s.cashDiffCents !== 0} class:ok={s.cashDiffCents === 0}>{diff(s.cashDiffCents)}</div></div>
	<div class="stat"><div class="lbl">Checks: counted {fmtMoney(b.expectedCheckCents)}</div><div class="v">{fmtMoney(s.checkCents)}</div><div class="small" class:bad={s.checkDiffCents !== 0} class:ok={s.checkDiffCents === 0}>{diff(s.checkDiffCents)}</div></div>
	<div class="stat"><div class="lbl">Total entered</div><div class="v">{fmtMoney(s.totalCents)}</div><div class="small muted">{data.entries.length} {data.entries.length === 1 ? 'gift' : 'gifts'}{s.otherCents ? `, ${fmtMoney(s.otherCents)} other` : ''}</div></div>
</div>

{#if error}<p class="alert error" role="alert">{error}</p>{/if}

{#if data.can.work}
	<Section title="Enter a gift" icon="coins" tint="nv">
		<p class="small muted" style="margin-bottom: 14px">Type the envelope number, then the amounts. A check number makes it a check; leave it blank for cash. Press Enter to add it.</p>
		<form class="entry" onsubmit={add} novalidate>
			<div class="field env">
				<label for="env">Envelope</label>
				<!-- svelte-ignore a11y_autofocus -->
				<input id="env" bind:this={envInput} bind:value={envelope} oninput={() => { envError = ''; lookup(); }} disabled={anonymous} autocomplete="off" inputmode="numeric" autofocus aria-describedby="who env-err" aria-invalid={envError ? 'true' : undefined} />
				<span id="who" class="who" aria-live="polite">{#if anonymous}Loose cash or unidentified{:else if who}{who.name}{:else if lookupMsg}<span class="bad">{lookupMsg}</span>{/if}</span>
				<span id="env-err" class="err" role="alert">{envError}</span>
			</div>
			<div class="amounts" role="group" aria-label="Amounts" aria-describedby="amt-err">
				{#each data.funds as f, i}
					<div class="field amt">
						<label for="f-{f.id}">{f.name}</label>
						{#if i === 0}
							<input id="f-{f.id}" bind:this={firstAmount} bind:value={amounts[f.id]} oninput={() => (amountError = '')} inputmode="decimal" autocomplete="off" placeholder="0.00" />
						{:else}
							<input id="f-{f.id}" bind:value={amounts[f.id]} oninput={() => (amountError = '')} inputmode="decimal" autocomplete="off" placeholder="0.00" />
						{/if}
					</div>
				{/each}
				<span id="amt-err" class="err" role="alert">{amountError}</span>
			</div>
			{#if otherMethod}
				<div class="field amt"><span class="label">Method</span><span class="other">Other (card, transfer)</span></div>
			{:else}
				<div class="field amt"><label for="chk">Check no.</label><input id="chk" bind:value={checkNumber} autocomplete="off" inputmode="numeric" placeholder="Blank for cash" /></div>
			{/if}
			<div class="field add">
				<span class="label" aria-hidden="true">&nbsp;</span>
				<button class="btn primary" type="submit" disabled={busy}>Add {entryTotal ? fmtMoney(entryTotal) : ''}</button>
			</div>
		</form>
		<div class="row" style="margin-top: 8px; gap: 18px">
			<label class="checkbox"><input type="checkbox" bind:checked={anonymous} onchange={async () => { if (anonymous) { who = null; envError = ''; await tick(); firstAmount?.focus(); } }} /> Loose cash (no envelope)</label>
			<button class="linkbtn small" type="button" onclick={() => (otherMethod = !otherMethod)}>{otherMethod ? 'Back to cash or check' : 'Other method (card, bank transfer)'}</button>
			<button class="linkbtn small" type="button" aria-expanded={bought} onclick={() => { bought = !bought; benefitError = ''; }}>{bought ? 'Nothing was received for it' : 'Giver received something (a banquet ticket)'}</button>
		</div>
		{#if bought}
			<fieldset class="benefit">
				<legend>What the giver received</legend>
				<p class="small muted">For a payment that was partly a gift and partly for goods or services. Give a good-faith estimate of their value. Intangible religious benefits do not count.</p>
				<div class="row" style="gap: 12px; align-items: flex-start">
					<div class="field" style="flex: 1; min-width: 220px"><label for="b-desc">Goods or services</label><input id="b-desc" bind:value={benefitDesc} placeholder="for example two missions banquet dinners" aria-describedby="b-err" /></div>
					<div class="field amt"><label for="b-val">Estimated value</label><input id="b-val" bind:value={benefitValue} inputmode="decimal" placeholder="0.00" aria-describedby="b-err" /></div>
				</div>
				<label class="checkbox"><input type="checkbox" bind:checked={benefitToken} /> Only a low-cost item with the church's name or logo (a mug, a calendar)</label>
				<span id="b-err" class="err" role="alert">{benefitError}</span>
			</fieldset>
		{/if}
		{#if receiptFor}
			<p class="alert info" role="status">The gift{receiptFor.name ? ` from ${receiptFor.name}` : ''} needs a written disclosure (IRC 6115). <a href="/api/v1/contributions/{receiptFor.id}/receipt" target="_blank" rel="noopener">Print the receipt</a> to hand to the giver now.</p>
		{/if}
	</Section>
{/if}

<SortBar sort={sort} />
<div class="table-wrap">
	<table class="t">
		<thead><tr><SortTh sort={sort} key="envelope">Envelope</SortTh><SortTh sort={sort} key="name">Name</SortTh><SortTh sort={sort} key="gifts">Gifts</SortTh><SortTh sort={sort} key="method">Method</SortTh><SortTh sort={sort} key="check">Check no.</SortTh><SortTh sort={sort} key="amount" class="num">Amount</SortTh>{#if data.can.work}<th scope="col"><span class="sr-only">Actions</span></th>{/if}</tr></thead>
		<tbody>
			{#each sort.rows(data.entries) as e (e.entryId)}
				<tr>
					<td>{e.envelopeNumber ?? ''}</td>
					<td>{#if e.name && e.givingUnitId && canOpenUnits}<a href="/giving/{e.givingUnitId}">{e.name}</a>{:else}{e.name ?? 'Loose or unidentified'}{/if}</td>
					<td class="small">{e.gifts.map((g) => `${g.fundName} ${fmtMoney(g.amountCents)}`).join(', ')}{#if e.benefit}<div class="sub">Received {e.benefit.description} ({fmtMoney(e.benefit.valueCents)}){#if e.benefit.status && !e.benefit.status.insubstantial}{' · '}<a href="/api/v1/contributions/{e.contributionId}/receipt" target="_blank" rel="noopener">Receipt</a>{:else}{' · '}insubstantial{/if}</div>{/if}</td>
					<td>{e.method === 'check' ? 'Check' : e.method === 'cash' ? 'Cash' : 'Other'}</td>
					<td>{e.checkNumber ?? ''}</td>
					<td class="num">{fmtMoney(e.totalCents)}</td>
					{#if data.can.work}<td><button class="linkbtn small" type="button" onclick={() => removeEntry(e.entryId)} aria-label="Remove gift of {fmtMoney(e.totalCents)}">Remove</button></td>{/if}
				</tr>
			{:else}<tr><td colspan="7" class="muted">No gifts entered yet.</td></tr>{/each}
		</tbody>
	</table>
</div>

{#if data.can.work}
	<Section title="Close the offering" icon="lock" tint="nv">
		{#if s.problems.length}
			<ul class="small" style="margin: 0; padding-left: 18px">{#each s.problems as p}<li>{p}</li>{/each}</ul>
		{:else}
			<p class="alert ok">Balanced. Close the offering to lock it.</p>
		{/if}
		<div class="row">
			<button class="btn primary" type="button" onclick={close} disabled={s.problems.length > 0}>Close offering</button>
			{#if data.secondCounterRequired && !b.secondSignedAt}<button class="btn" type="button" onclick={() => (open = 'sign')}>Second counter sign-off</button>{/if}
			<button class="btn" type="button" onclick={() => (open = 'totals')}>Change counted totals</button>
		</div>
	</Section>
{/if}

<Modal icon="shield" tint="nv" open={open === 'sign'} onclose={() => (open = '')} title="Second counter sign-off">
	<form onsubmit={signOff}>
		{#if dlgError}<p class="alert error" role="alert">{dlgError}</p>{/if}
		<p class="muted">The second counter checks the totals, then signs in here with their own account. They do not need to sign out the first counter.</p>
		<div class="field"><label for="so-email">Their email</label><input id="so-email" name="email" type="email" autocomplete="off" required /></div>
		<div class="field"><label for="so-pw">Their password</label><input id="so-pw" name="password" type="password" autocomplete="off" required /></div>
		<div class="field"><label for="so-code">Their two-factor code (if they use it)</label><input id="so-code" name="code" inputmode="numeric" autocomplete="off" /></div>
		<button class="btn primary" type="submit">Sign off</button>
	</form>
</Modal>
<Modal icon="lock" tint="rk" open={open === 'reopen'} onclose={() => (open = '')} title="Reopen this offering">
	<form onsubmit={reopen}>
		{#if dlgError}<p class="alert error" role="alert">{dlgError}</p>{/if}
		<p class="muted">Reopening unlocks the offering so gifts can be corrected. The reason is kept in the audit log.</p>
		<div class="field"><label for="reason">Reason</label><textarea id="reason" name="reason" required minlength="5"></textarea></div>
		<button class="btn primary" type="submit">Reopen</button>
	</form>
</Modal>
<Modal icon="coins" tint="nv" open={open === 'totals'} onclose={() => (open = '')} title="Counted totals">
	<form onsubmit={saveTotals}>
		{#if dlgError}<p class="alert error" role="alert">{dlgError}</p>{/if}
		<div class="form-grid">
			<div class="field"><label for="t-cash">Counted cash</label><input id="t-cash" name="cash" inputmode="decimal" value={(b.expectedCashCents / 100).toFixed(2)} /></div>
			<div class="field"><label for="t-checks">Total of checks</label><input id="t-checks" name="checks" inputmode="decimal" value={(b.expectedCheckCents / 100).toFixed(2)} /></div>
		</div>
		<button class="btn primary" type="submit">Save</button>
	</form>
</Modal>

<style>
	.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 16px; }
	.entry { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-start; }
	.entry .env { width: 220px; }
	.entry .amt { width: 140px; }
	.who { min-height: 1.25em; font-size: .8125rem; font-weight: 600; color: var(--ok); }
	.err { display: block; min-height: 1.25em; font-size: .8125rem; color: var(--rk); }
	.amounts { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-start; position: relative; padding-bottom: 1.4em; }
	.amounts .err { position: absolute; left: 0; bottom: 0; }
	.other { min-height: 40px; display: flex; align-items: center; font-size: .875rem; }
	.label { font-size: .8125rem; font-weight: 600; }
	.bad { color: var(--rk); }
	.benefit { margin-top: 12px; border: 1px solid var(--fb); border-radius: 8px; padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; }
	.benefit legend { font-weight: 600; font-size: .875rem; padding: 0 4px; }
	.ok { color: var(--ok); }
</style>
