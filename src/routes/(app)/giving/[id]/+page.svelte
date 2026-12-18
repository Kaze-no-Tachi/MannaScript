<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import Modal from '$lib/components/Modal.svelte';
	import { fmtDate, fmtDateTime, fmtMoney } from '$lib/format';
	import { call } from '$lib/api';
	import { NONCASH_ESTIMATE_LABEL } from '$lib/givingRules';
	import RecordGift from '$lib/components/RecordGift.svelte';
	import NoncashGift from '$lib/components/NoncashGift.svelte';
	import NewEnvelope from '$lib/components/NewEnvelope.svelte';
	import FaithPromiseForm from '$lib/components/FaithPromiseForm.svelte';
	import StatementDialog from '$lib/components/StatementDialog.svelte';
	let { data } = $props();
	let u = $derived(data.unit);
	let canOpenPeople = $derived((data.me.perms as string[]).includes('people.view'));
	let open = $state<'' | 'envelope' | 'edit' | 'noncash' | 'promise' | 'gift' | 'statement'>('');
	const refresh = () => invalidateAll();
	let fp = $derived(data.faithPromise);
	let fpInTop = $derived(fp ? data.fundTotals.slice(0, 3).some((f) => f.fundId === fp.fundId) : false);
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
	function save(e: SubmitEvent) {
		e.preventDefault();
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		act(() => call('PATCH', `/api/v1/giving-units/${u.id}`, { name: String(fd.get('name')), notes: String(fd.get('notes') ?? ''), active: fd.get('active') === 'on' }));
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
		{#if data.canEntry}<button class="btn primary" type="button" onclick={() => (open = 'gift')}>Record a gift</button>{/if}
		{#if data.canEdit}<button class="btn" type="button" onclick={() => (open = 'noncash')}>Noncash gift</button>{/if}
		<button class="btn" type="button" onclick={() => (open = 'statement')}>Statement</button>
		{#if data.canEdit}<button class="btn" type="button" onclick={() => (open = 'envelope')}>New envelope number</button><button class="btn" type="button" onclick={() => (open = 'edit')}>Edit</button>{/if}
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
					<td>{c.source === 'direct' ? 'Direct' : (c.batchRef ?? '')}</td>
					<td class="num">{c.method === 'noncash' ? 'No value' : fmtMoney(c.amountCents)}</td>
					{#if data.canEdit}<td>{#if c.source.startsWith('import:') || c.source === 'manual' || c.source === 'direct'}<button class="linkbtn small" type="button" onclick={() => { error = ''; correcting = { id: c.id, label: `${fmtMoney(c.amountCents)} on ${fmtDate(c.giftDate)} to ${c.fundName}` }; }} aria-label="Correct the gift of {fmtMoney(c.amountCents)} on {fmtDate(c.giftDate)}">Correct</button>{/if}</td>{/if}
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
			{#each data.statements as st (st.id)}<li><a href="/api/v1/statements/{st.id}/pdf" target="_blank" rel="noopener">{st.periodStart.endsWith('01-01') && st.periodEnd.endsWith('12-31') && st.periodStart.slice(0, 4) === st.periodEnd.slice(0, 4) ? st.year : `${fmtDate(st.periodStart)} to ${fmtDate(st.periodEnd)}`}{st.single ? ' (one giver)' : ''}</a>: {fmtMoney(st.totalCents)}, issued {fmtDateTime(st.issuedAt)}{st.emailedAt ? ', emailed' : ''}</li>{/each}
		</ul>
	</section>
{/if}

{#if data.assignments.length > 1}
	<section class="card">
		<h2>Envelope numbers</h2>
		<ul style="margin: 0; padding-left: 18px">{#each data.assignments as a}<li>#{a.envelopeNumber}: {fmtDate(a.startDate)} to {a.endDate ? fmtDate(a.endDate) : 'now'}</li>{/each}</ul>
	</section>
{/if}

<Modal icon="coins" tint="rk" open={correcting !== null} onclose={() => (correcting = null)} title="Correct a gift">
	<form onsubmit={voidGift}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<p>This voids the gift of <strong>{correcting?.label}</strong>. It leaves the totals and statements but stays in the audit log with your reason. If the right amount is different, record it afterwards with Record a gift.</p>
		<div class="field"><label for="void-reason">Reason</label><textarea id="void-reason" name="reason" required minlength="5"></textarea></div>
		<button class="btn primary" type="submit">Void this gift</button>
	</form>
</Modal>



<RecordGift bind:open={() => open === 'gift', (v) => (open = v ? 'gift' : '')} giver={{ id: u.id, name: u.name, envelopeNumber: data.currentEnvelope }} onsaved={refresh} />
<NoncashGift bind:open={() => open === 'noncash', (v) => (open = v ? 'noncash' : '')} unitId={u.id} onsaved={refresh} />
<NewEnvelope bind:open={() => open === 'envelope', (v) => (open = v ? 'envelope' : '')} unitId={u.id} onsaved={refresh} />
<FaithPromiseForm bind:open={() => open === 'promise', (v) => (open = v ? 'promise' : '')} unitId={u.id} unitName={u.name} year={data.year} current={fp} onsaved={refresh} />
<StatementDialog bind:open={() => open === 'statement', (v) => (open = v ? 'statement' : '')} unitId={u.id} unitName={u.name} onissued={refresh} />

<Modal icon="coins" tint="nv" open={open === 'edit'} onclose={() => (open = '')} title="Edit giving unit">
	<form onsubmit={save}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<div class="field"><label for="un">Statement name</label><input id="un" name="name" required value={u.name} /></div>
		<div class="field"><label for="unotes">Notes</label><textarea id="unotes" name="notes">{u.notes ?? ''}</textarea></div>
		<label class="checkbox"><input type="checkbox" name="active" checked={u.active} /> Active</label>
		<button class="btn primary" type="submit">Save</button>
	</form>
</Modal>

<style>
	.env { background: var(--pr); color: var(--onp); font-weight: 700; font-size: 1.25rem; padding: 4px 12px; border-radius: 8px; }
	.bar { height: 6px; background: var(--ln); border-radius: 3px; margin-top: 10px; overflow: hidden; }
	.bar > div { height: 100%; background: var(--pr); }
	.note { color: var(--gd); }
	.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 16px; }
</style>
