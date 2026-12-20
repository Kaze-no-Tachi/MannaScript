<script lang="ts">
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import Modal from '#lib/components/Modal.svelte';
	import { fmtDate, fmtDateTime, fmtMoney } from '#lib/format';
	import { call } from '#lib/api';
	import { NONCASH_ESTIMATE_LABEL } from '#lib/givingRules';
	import RecordGift from '#lib/components/RecordGift.svelte';
	import NoncashGift from '#lib/components/NoncashGift.svelte';
	import NewEnvelope from '#lib/components/NewEnvelope.svelte';
	import FaithPromiseForm from '#lib/components/FaithPromiseForm.svelte';
	import StatementDialog from '#lib/components/StatementDialog.svelte';
	import Section from '#lib/components/Section.svelte';
	import { monthName } from '#lib/format';
	let { data } = $props();
	const sort = new TableSort<(typeof data.contributions)[number]>(
		'unit-history',
		{
			date: { label: 'Date', type: 'date', get: (x) => x.giftDate },
			fund: { label: 'Fund', type: 'text', get: (x) => x.fundName },
			method: { label: 'Method', type: 'text', get: (x) => METHOD[x.method] ?? x.method },
			check: { label: 'Check no.', type: 'text', get: (x) => x.checkNumber },
			envelope: { label: 'Envelope', type: 'text', get: (x) => x.envelopeNumber },
			offering: { label: 'Offering', type: 'text', get: (x) => (x.source === 'direct' ? 'Direct' : x.batchRef) },
			amount: { label: 'Amount', type: 'number', get: (x) => (x.method === 'noncash' ? null : x.amountCents) }
		},
		{ defaultKey: 'date', defaultDir: 'desc' }
	);
	const pendingSort = new TableSort<(typeof data.pending)[number]>(
		'unit-pending',
		{
			date: { label: 'Date', type: 'date', get: (x) => x.giftDate },
			offering: { label: 'Offering', type: 'text', get: (x) => x.batchLabel },
			fund: { label: 'Fund', type: 'text', get: (x) => x.fundName },
			check: { label: 'Check no.', type: 'text', get: (x) => x.checkNumber },
			amount: { label: 'Amount', type: 'number', get: (x) => x.amountCents }
		},
		{ param: 'pending' }
	);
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
	/** Gifts grouped by month, newest first, for the month folds. */
	let months = $derived.by(() => {
		const out: { key: string; label: string; items: typeof data.contributions; total: number }[] = [];
		for (const c of data.contributions) {
			const key = c.giftDate.slice(0, 7);
			let m = out.find((x) => x.key === key);
			if (!m) out.push((m = { key, label: `${monthName(Number(key.slice(5, 7)))} ${key.slice(0, 4)}`, items: [], total: 0 }));
			m.items.push(c);
			m.total += c.amountCents;
		}
		return out;
	});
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

<div class="head-card">
	<div class="mono env" aria-label="Envelope {data.currentEnvelope ?? 'none'}">{data.currentEnvelope ? `#${data.currentEnvelope}` : '#'}</div>
	<div class="who">
		<h1>{u.name}</h1>
		<div class="pills">
			{#if current}<span class="chip info">Envelope {current.envelopeNumber} since {fmtDate(current.startDate)}</span>{/if}
			{#if previous}<span class="chip neutral">Was {previous.envelopeNumber} until {fmtDate(previous.endDate)}</span>{/if}
			{#if !u.active}<span class="chip warn">Inactive</span>{/if}
		</div>
		{#if data.people.length}<p class="small" style="margin-top: .5rem">{#each data.people as p, i}{#if canOpenPeople}<a href="/members/{p.id}" style="font-weight: 700; text-decoration: none">{p.name}</a>{:else}<strong>{p.name}</strong>{/if}{i < data.people.length - 1 ? ' and ' : ''}{/each}</p>{/if}
	</div>
	<div class="acts">
		{#if data.canEdit}<button class="btn" type="button" onclick={() => (open = 'edit')}><Icon name="pencil" size={18} />Edit</button>{/if}
		<button class="btn" type="button" onclick={() => (open = 'statement')}><Icon name="doc" size={18} />Statement</button>
		{#if data.canEntry}<button class="btn primary" type="button" onclick={() => (open = 'gift')}><Icon name="plus" size={18} />Record a gift</button>{/if}
	</div>
</div>

{#if data.imported}
	<div class="alert info">History through {fmtDate(data.imported.through)} was imported{data.imported.source === 'import:servant-keeper' ? ' from Servant Keeper' : ''} on {fmtDate(data.imported.at)}.</div>
{/if}

{#snippet promiseBar()}
	{#if fp && fp.promisedCents}
		<div class="bar" style="margin-top: .625rem" role="progressbar" aria-label="Faith promise progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.min(100, fp.percent ?? 0)}><div style="width: {Math.min(100, fp.percent ?? 0)}%"></div></div>
		<div class="small muted" style="margin-top: 6px">{fp.percent}% of {fmtMoney(fp.promisedCents)} promised{#if data.canEdit}{' · '}<button class="linkbtn small" type="button" onclick={() => { error = ''; open = 'promise'; }}>Change</button>{/if}</div>
	{:else if fp && data.canEdit}
		<div class="small" style="margin-top: 6px"><button class="linkbtn small" type="button" onclick={() => { error = ''; open = 'promise'; }}>Set a faith promise for {data.year}</button></div>
	{/if}
{/snippet}

<Section title="Given in {data.year}" subtitle="Counted gifts; open offerings join when they are closed" icon="coins" tint="nv">
	{#snippet actions()}
		<label for="year" class="sr-only">Year</label>
		<select id="year" class="yearsel" value={String(data.year)} onchange={(e) => goto(`/giving/${u.id}?year=${(e.target as HTMLSelectElement).value}`)}>{#each years as y}<option value={String(y)}>{y}</option>{/each}</select>
	{/snippet}
	<div class="tiles">
		{#each topFunds as f}<div class="tile"><div class="lbl">{f.fundName}</div><div class="v">{fmtMoney(f.cents)}</div>{#if fp && f.fundId === fp.fundId}{@render promiseBar()}{/if}</div>{/each}
		{#if fp && !fpInTop && (fp.promisedCents || data.canEdit)}<div class="tile" data-card="faith-promise"><div class="lbl">{fp.fundName}</div><div class="v">{fmtMoney(fp.givenCents)}</div>{@render promiseBar()}</div>{/if}
		<div class="tile"><div class="lbl">Total for {data.year}</div><div class="v">{fmtMoney(data.totalCents)}</div></div>
		{#if data.pending.length}<div class="tile warn"><div class="lbl">Pending (open offering)</div><div class="v">{fmtMoney(data.pending.reduce((n, g) => n + g.amountCents, 0))}</div></div>{/if}
	</div>
</Section>

{#if data.pending.length}
	<Section title="Pending (open offering)" subtitle="Still being counted; these join the totals when the offering is closed" icon="clock" tint="gy">
		<SortBar sort={pendingSort} />
		<div class="table-wrap">
			<table class="t">
				<thead><tr><SortTh sort={pendingSort} key="date">Date</SortTh><SortTh sort={pendingSort} key="offering">Offering</SortTh><SortTh sort={pendingSort} key="fund">Fund</SortTh><SortTh sort={pendingSort} key="check">Check no.</SortTh><SortTh sort={pendingSort} key="amount" class="num">Amount</SortTh></tr></thead>
				<tbody>
					{#each pendingSort.rows(data.pending) as g (g.id)}
						<tr><td>{fmtDate(g.giftDate)}</td><td><a href="/giving/offerings/{g.batchId}">{g.batchLabel}</a></td><td>{g.fundName}</td><td>{g.checkNumber ?? ''}</td><td class="num">{fmtMoney(g.amountCents)}</td></tr>
					{/each}
				</tbody>
			</table>
		</div>
	</Section>
{/if}

<Section title="Contributions" subtitle="{data.contributions.length} in {data.year}, newest first" icon="list" tint="nv" flush>
	{#snippet actions()}{#if data.canEdit}<button class="btn small" type="button" onclick={() => (open = 'noncash')}>Noncash gift</button>{/if}{/snippet}
	<SortBar {sort} />
	{#each months as m, i (m.key)}
		<details class="mo" open={i < 2}>
			<summary><span class="cv" aria-hidden="true"><Icon name="chevron" size={14} /></span><span>{m.label}</span><span class="small muted" style="font-weight: 500">{m.items.length} {m.items.length === 1 ? 'gift' : 'gifts'}</span><span class="num" style="margin-left: auto">{fmtMoney(m.total)}</span></summary>
			<div class="mo-body table-wrap">
				<table class="t" style="min-width: 44rem">
					<thead><tr><SortTh sort={sort} key="date">Date</SortTh><SortTh sort={sort} key="fund">Fund</SortTh><SortTh sort={sort} key="method">Method</SortTh><SortTh sort={sort} key="check">Check no.</SortTh><SortTh sort={sort} key="envelope">Envelope</SortTh><SortTh sort={sort} key="offering">Offering</SortTh><SortTh sort={sort} key="amount" class="num">Amount</SortTh>{#if data.canEdit}<th scope="col"><span class="sr-only">Actions</span></th>{/if}</tr></thead>
					<tbody>
						{#each sort.rows(m.items) as c (c.id)}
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
								{#if data.canEdit}<td>{#if c.source.startsWith('import:') || c.source === 'manual' || c.source === 'direct'}<button class="linkbtn small danger-link" type="button" onclick={() => { error = ''; correcting = { id: c.id, label: `${fmtMoney(c.amountCents)} on ${fmtDate(c.giftDate)} to ${c.fundName}` }; }} aria-label="Correct the gift of {fmtMoney(c.amountCents)} on {fmtDate(c.giftDate)}">Correct</button>{/if}</td>{/if}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</details>
	{:else}
		<p class="muted" style="padding: .75rem">No gifts recorded for {data.year}.</p>
	{/each}
</Section>

<div class="cols">
	<Section title="Statements issued" subtitle={data.statements.length ? 'Reprint exactly as issued' : 'None yet'} icon="doc" tint="gy">
		{#snippet actions()}<button class="btn small" type="button" onclick={() => (open = 'statement')}><Icon name="doc" size={18} />Statement</button>{/snippet}
		{#if data.statements.length}
			<ul class="plainlist">
				{#each data.statements as st (st.id)}<li><a href="/api/v1/statements/{st.id}/pdf" target="_blank" rel="noopener">{st.periodStart.endsWith('01-01') && st.periodEnd.endsWith('12-31') && st.periodStart.slice(0, 4) === st.periodEnd.slice(0, 4) ? st.year : `${fmtDate(st.periodStart)} to ${fmtDate(st.periodEnd)}`}{st.single ? ' (one giver)' : ''}</a><div class="small muted">{fmtMoney(st.totalCents)}, issued {fmtDateTime(st.issuedAt)}{st.emailedAt ? ', emailed' : ''}</div></li>{/each}
			</ul>
		{:else}<p class="muted">No statements have been issued to this giver.</p>{/if}
	</Section>
	<Section title="Envelope numbers" subtitle="Gifts keep the number in use on their date" icon="clock" tint="gy">
		{#snippet actions()}{#if data.canEdit}<button class="btn small" type="button" onclick={() => (open = 'envelope')}>New envelope number</button>{/if}{/snippet}
		{#if data.assignments.length}
			<ul class="plainlist">{#each data.assignments as a}<li><strong>#{a.envelopeNumber}</strong><div class="small muted">{fmtDate(a.startDate)} to {a.endDate ? fmtDate(a.endDate) : 'now'}</div></li>{/each}</ul>
		{:else}<p class="muted">No envelope number.</p>{/if}
	</Section>
</div>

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
	.mono.env { background: var(--pr); color: var(--onp); font-size: 1.75rem; }
	.yearsel { width: 7rem; min-height: 2.375rem; padding: .25rem .625rem; font-size: 1rem; }
	.plainlist { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .75rem; }
	.note { color: var(--gd); }
	.danger-link { color: var(--rk); }
</style>
