<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import Modal from '$lib/components/Modal.svelte';
	import { fmtDate, fmtDateTime, fmtMoney } from '$lib/format';
	import { call } from '$lib/api';
	import { NONCASH_ESTIMATES, NONCASH_ESTIMATE_LABEL, noncashNote } from '$lib/givingRules';
	let { data } = $props();
	let u = $derived(data.unit);
	let canOpenPeople = $derived((data.me.perms as string[]).includes('people.view'));
	let open = $state<'' | 'envelope' | 'edit' | 'noncash' | 'promise'>('');
	let fp = $derived(data.faithPromise);
	let fpInTop = $derived(fp ? data.fundTotals.slice(0, 3).some((f) => f.fundId === fp.fundId) : false);
	function promise(e: SubmitEvent) {
		e.preventDefault();
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		const cents = Math.round(Number(String(fd.get('amount') || '0').replace(/[$,\s]/g, '')) * 100);
		act(() => call('PUT', `/api/v1/giving-units/${u.id}/faith-promise`, { year: data.year, amountCents: cents, notes: String(fd.get('notes') ?? '') }));
	}
	let estimate = $state('');
	let error = $state('');
	const METHOD: Record<string, string> = { cash: 'Cash', check: 'Check', other: 'Other', noncash: 'Noncash' };
	let current = $derived(data.assignments.find((a) => a.endDate === null));
	let previous = $derived(data.assignments.find((a) => a.endDate !== null));
	let years = $derived([...new Set([new Date().getFullYear(), ...data.years])].sort((a, b) => b - a));
	let topFunds = $derived(data.fundTotals.slice(0, 3));
	async function act(fn: () => Promise<unknown>) {
		error = '';
		try {
			await fn();
			open = '';
			await invalidateAll();
		} catch (e) {
			error = (e as Error).message;
		}
	}
	function assign(e: SubmitEvent) {
		e.preventDefault();
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		act(() => call('POST', `/api/v1/giving-units/${u.id}/envelopes`, { envelopeNumber: String(fd.get('n')), startDate: String(fd.get('d')) }));
	}
	function save(e: SubmitEvent) {
		e.preventDefault();
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		act(() => call('PATCH', `/api/v1/giving-units/${u.id}`, { name: String(fd.get('name')), notes: String(fd.get('notes') ?? ''), active: fd.get('active') === 'on' }));
	}
	function noncash(e: SubmitEvent) {
		e.preventDefault();
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		act(() => call('POST', `/api/v1/giving-units/${u.id}/noncash`, { giftDate: String(fd.get('date')), fundId: String(fd.get('fund')), description: String(fd.get('description')), estimate: estimate || null, notes: String(fd.get('notes') ?? '') }));
	}
	let correcting = $state<{ id: string; label: string } | null>(null);
	function voidGift(e: SubmitEvent) {
		e.preventDefault();
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		const id = correcting!.id;
		act(() => call('POST', `/api/v1/contributions/${id}/void`, { reason: String(fd.get('reason') ?? '') }), ).then(() => { if (!error) correcting = null; });
	}
</script>

<svelte:head><title>{u.name} · Giving · MannaScript</title></svelte:head>
<a class="back" href="/giving">Back to giving units</a>

<div class="spread">
	<div>
		<div class="row" style="gap: 12px">
			{#if data.currentEnvelope}<span class="env">#{data.currentEnvelope}</span>{/if}
			<h1>{u.name}</h1>
		</div>
		<p class="muted" style="margin-top: 6px">
			Giving unit{#if current}{' · '}Envelope {current.envelopeNumber} since {fmtDate(current.startDate)}{#if previous}{' '}(was {previous.envelopeNumber} until {fmtDate(previous.endDate)}){/if}{/if}
			{#if data.people.length}{' · '}{#each data.people as p, i}{#if canOpenPeople}<a href="/members/{p.id}" style="font-weight: 600; text-decoration: none">{p.name}</a>{:else}<strong>{p.name}</strong>{/if}{i < data.people.length - 1 ? ' and ' : ''}{/each}{/if}
		</p>
	</div>
	<div class="row">
		<label for="year" class="small" style="font-weight: 600">Year</label>
		<select id="year" style="width: 100px" value={String(data.year)} onchange={(e) => goto(`/giving/${u.id}?year=${(e.target as HTMLSelectElement).value}`)}>{#each years as y}<option value={String(y)}>{y}</option>{/each}</select>
		{#if data.canEdit}<button class="btn" type="button" onclick={() => { error = ''; estimate = ''; open = 'noncash'; }}>Noncash gift</button><button class="btn" type="button" onclick={() => (open = 'envelope')}>New envelope number</button><button class="btn" type="button" onclick={() => (open = 'edit')}>Edit</button>{/if}
		<a class="btn" href="/api/v1/giving-units/{u.id}/statement?year={data.year}" target="_blank" rel="noopener">Statement preview</a>
	</div>
</div>

{#if data.imported}
	<div class="alert info">History through {fmtDate(data.imported.through)} was imported{data.imported.source === 'import:servant-keeper' ? ' from Servant Keeper' : ''} on {fmtDate(data.imported.at)}.</div>
{/if}

<div class="stats">
	{#snippet promiseBar()}
		{#if fp && fp.promisedCents}
			<div class="bar" role="progressbar" aria-label="Faith promise progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.min(100, fp.percent ?? 0)}><div style="width: {Math.min(100, fp.percent ?? 0)}%"></div></div>
			<div class="small muted" style="margin-top: 6px">{fp.percent}% of {fmtMoney(fp.promisedCents)} promised{#if data.canEdit}{' · '}<button class="linkbtn small" type="button" onclick={() => { error = ''; open = 'promise'; }}>Change</button>{/if}</div>
		{:else if fp && data.canEdit}
			<div class="small" style="margin-top: 6px"><button class="linkbtn small" type="button" onclick={() => { error = ''; open = 'promise'; }}>Set a faith promise for {data.year}</button></div>
		{/if}
	{/snippet}
	{#each topFunds as f}<div class="stat"><div class="lbl">{f.fundName}</div><div class="v">{fmtMoney(f.cents)}</div>{#if fp && f.fundId === fp.fundId}{@render promiseBar()}{/if}</div>{/each}
	{#if fp && !fpInTop && (fp.promisedCents || data.canEdit)}<div class="stat" data-card="faith-promise"><div class="lbl">{fp.fundName}</div><div class="v">{fmtMoney(fp.givenCents)}</div>{@render promiseBar()}</div>{/if}
	<div class="stat"><div class="lbl">Total for {data.year}</div><div class="v">{fmtMoney(data.totalCents)}</div></div>
</div>

{#if data.pending.length}
	<section class="card subtle" aria-labelledby="pending-h">
		<h2 id="pending-h" style="margin-bottom: 4px">Pending (open offering)</h2>
		<p class="small muted" style="margin-bottom: 12px">These gifts are in an offering that is still being counted. They join the totals when the offering is closed.</p>
		<div class="table-wrap">
			<table class="t">
				<thead><tr><th scope="col">Date</th><th scope="col">Offering</th><th scope="col">Fund</th><th scope="col">Check no.</th><th scope="col" class="num">Amount</th></tr></thead>
				<tbody>
					{#each data.pending as g (g.id)}
						<tr><td>{fmtDate(g.giftDate)}</td><td><a href="/giving/offerings/{g.batchId}">{g.batchLabel}</a></td><td>{g.fundName}</td><td>{g.checkNumber ?? ''}</td><td class="num">{fmtMoney(g.amountCents)}</td></tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>
{/if}

<h2 style="margin: 4px 0 0">Contributions, newest first</h2>
<div class="table-wrap">
	<table class="t" style="min-width: 760px">
		<thead><tr><th scope="col">Date</th><th scope="col">Fund</th><th scope="col">Method</th><th scope="col">Check no.</th><th scope="col">Envelope</th><th scope="col">Offering</th><th scope="col" class="num">Amount</th>{#if data.canEdit}<th scope="col"><span class="sr-only">Actions</span></th>{/if}</tr></thead>
		<tbody>
			{#each data.contributions as c (c.id)}
				<tr>
					<td>{fmtDate(c.giftDate)}</td>
					<td>
						{c.fundName}
						{#if c.noncashDescription}<div class="sub">{c.noncashDescription}{#if c.noncashEstimate}{' · '}donor's estimate {NONCASH_ESTIMATE_LABEL[c.noncashEstimate as keyof typeof NONCASH_ESTIMATE_LABEL]}{/if}</div>{/if}
						{#if c.noncashNote}<div class="sub note">{c.noncashNote}</div>{/if}
						{#if c.benefit}<div class="sub">Received {c.benefit.description} ({fmtMoney(c.benefit.valueCents)}){#if c.benefit.status && !c.benefit.status.insubstantial}{' · '}deductible {fmtMoney(c.benefit.status.deductibleCents)}{' · '}<a href="/api/v1/contributions/{c.id}/receipt" target="_blank" rel="noopener">Receipt</a>{:else}{' · '}insubstantial, fully deductible{/if}</div>{/if}
					</td>
					<td>{METHOD[c.method]}</td>
					<td>{c.checkNumber ?? ''}</td>
					<td>{c.envelopeNumber ?? ''}</td>
					<td>{c.batchRef ?? ''}</td>
					<td class="num">{c.method === 'noncash' ? 'No value' : fmtMoney(c.amountCents)}</td>
					{#if data.canEdit}<td>{#if c.source.startsWith('import:') || c.source === 'manual'}<button class="linkbtn small" type="button" onclick={() => { error = ''; correcting = { id: c.id, label: `${fmtMoney(c.amountCents)} on ${fmtDate(c.giftDate)} to ${c.fundName}` }; }} aria-label="Correct the gift of {fmtMoney(c.amountCents)} on {fmtDate(c.giftDate)}">Correct</button>{/if}</td>{/if}
				</tr>
			{:else}<tr><td colspan="8" class="muted">No gifts recorded for {data.year}.</td></tr>{/each}
		</tbody>
		{#if data.contributions.length}<tfoot><tr><td colspan="6">{data.contributions.length} shown</td><td class="num">{fmtMoney(data.totalCents)}</td>{#if data.canEdit}<td></td>{/if}</tr></tfoot>{/if}
	</table>
</div>

{#if data.statements.length}
	<section class="card" aria-labelledby="issued-h">
		<h2 id="issued-h">Statements issued</h2>
		<ul style="margin: 0; padding-left: 18px">
			{#each data.statements as st (st.id)}<li><a href="/api/v1/statements/{st.id}/pdf" target="_blank" rel="noopener">{st.year}{st.periodEnd.endsWith('12-31') ? '' : ` through ${fmtDate(st.periodEnd)}`}</a>: {fmtMoney(st.totalCents)}, issued {fmtDateTime(st.issuedAt)}{st.emailedAt ? ', emailed' : ''}</li>{/each}
		</ul>
	</section>
{/if}

{#if data.assignments.length > 1}
	<section class="card">
		<h2>Envelope numbers</h2>
		<ul style="margin: 0; padding-left: 18px">{#each data.assignments as a}<li>#{a.envelopeNumber}: {fmtDate(a.startDate)} to {a.endDate ? fmtDate(a.endDate) : 'now'}</li>{/each}</ul>
	</section>
{/if}

<Modal open={correcting !== null} onclose={() => (correcting = null)} title="Correct a gift">
	<form onsubmit={voidGift}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<p>This voids the gift of <strong>{correcting?.label}</strong>. It leaves the totals and statements but stays in the audit log with your reason. If the right amount is different, record it afterwards with Record a gift.</p>
		<div class="field"><label for="void-reason">Reason</label><textarea id="void-reason" name="reason" required minlength="5"></textarea></div>
		<button class="btn primary" type="submit">Void this gift</button>
	</form>
</Modal>

<Modal open={open === 'noncash'} onclose={() => (open = '')} title="Record a noncash gift">
	<form onsubmit={noncash}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<p class="muted">Property, not money: a vehicle, equipment, supplies. Describe the item; the church does not put a value on it, and the statement describes it without an amount.</p>
		<div class="form-grid">
			<div class="field"><label for="nc-date">Date received</label><input id="nc-date" name="date" type="date" required value={new Date().toISOString().slice(0, 10)} /></div>
			<div class="field"><label for="nc-fund">Fund</label><select id="nc-fund" name="fund" required>{#each data.funds.filter((f) => f.active) as f}<option value={f.id}>{f.name}</option>{/each}</select></div>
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

<Modal open={open === 'promise'} onclose={() => (open = '')} title="Faith promise for {data.year}">
	<form onsubmit={promise}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<p class="muted">What {u.name} has promised to give to {fp?.fundName ?? 'missions'} in {data.year}. Progress counts gifts to that fund in {data.year}. Enter 0 to remove the promise.</p>
		<div class="form-grid">
			<div class="field"><label for="fp-amt">Amount promised for the year</label><input id="fp-amt" name="amount" inputmode="decimal" required value={fp?.promisedCents ? (fp.promisedCents / 100).toFixed(2) : ''} placeholder="1200.00" /></div>
			<div class="field"><label for="fp-notes">Notes (optional)</label><input id="fp-notes" name="notes" value={fp?.notes ?? ''} placeholder="$100 a month" /></div>
		</div>
		<button class="btn primary" type="submit">Save</button>
	</form>
</Modal>

<Modal open={open === 'envelope'} onclose={() => (open = '')} title="New envelope number">
	<form onsubmit={assign}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<p class="muted">Gifts already recorded keep the number that was in use on their date.</p>
		<div class="form-grid">
			<div class="field"><label for="n">Envelope number</label><input id="n" name="n" required /></div>
			<div class="field"><label for="d">In use from</label><input id="d" name="d" type="date" required value="{new Date().getFullYear() + 1}-01-01" /></div>
		</div>
		<button class="btn primary" type="submit">Save</button>
	</form>
</Modal>
<Modal open={open === 'edit'} onclose={() => (open = '')} title="Edit giving unit">
	<form onsubmit={save}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<div class="field"><label for="un">Statement name</label><input id="un" name="name" required value={u.name} /></div>
		<div class="field"><label for="unotes">Notes</label><textarea id="unotes" name="notes">{u.notes ?? ''}</textarea></div>
		<label class="checkbox"><input type="checkbox" name="active" checked={u.active} /> Active</label>
		<button class="btn primary" type="submit">Save</button>
	</form>
</Modal>

<style>
	.env { background: var(--ms-ink-blue); color: #fff; font-weight: 700; font-size: 1.25rem; padding: 4px 12px; border-radius: 8px; }
	.bar { height: 6px; background: var(--ms-line-soft); border-radius: 3px; margin-top: 10px; overflow: hidden; }
	.bar > div { height: 100%; background: var(--ms-ink-blue); }
	.note { color: var(--ms-gold, #8A5E12); }
	.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 16px; }
</style>
