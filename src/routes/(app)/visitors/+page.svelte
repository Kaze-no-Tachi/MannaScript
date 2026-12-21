<script lang="ts">
	import { untrack, onDestroy, tick } from 'svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import Avatar from '#lib/components/Avatar.svelte';
	import StatusChip from '#lib/components/StatusChip.svelte';
	import Modal from '#lib/components/Modal.svelte';
	import RecordEvent from '#lib/components/RecordEvent.svelte';
	import TagBar from '#lib/components/TagBar.svelte';
	import PrintVisitSheets from '#lib/components/PrintVisitSheets.svelte';
	import WriteLetter from '#lib/components/WriteLetter.svelte';
	import SendLetters from '#lib/components/SendLetters.svelte';
	let selected = $state<string[]>([]);
	let recording = $state<{ id: string; name: string } | null>(null);
	/** Write a letter from a row's menu: one dialog for the page. */
	let lettering = $state<{ id: string; name: string }>({ id: '', name: '' });
	let writer: ReturnType<typeof WriteLetter> | undefined = $state();
	async function writeTo(id: string, name: string) {
		lettering = { id, name };
		await tick();
		writer?.start();
	}
	import { fmtDate, householdShort } from '#lib/format';
	import { call } from '#lib/api';
	import { OUTCOME_LABEL, SOURCES, SOURCE_LABEL, dueText } from '#lib/visitation';

	import AssigneePicker from '#lib/components/AssigneePicker.svelte';
	import RowMenu from '#lib/components/RowMenu.svelte';
	import { parseTagParam } from '#lib/tags';
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	let { data } = $props();
	type Row = (typeof data.people)[number];
	/** The default order is the server's: needs follow-up first, then the newest first visit. */
	const sort = new TableSort<Row>('visitors', {
		name: { label: 'Name', type: 'name', get: (p) => [p.lastName, p.preferredName ?? p.firstName] },
		status: { label: 'Status', type: 'status', get: (p) => p.status },
		first: { label: 'First visit', type: 'date', get: (p) => p.firstVisitDate },
		visits: { label: 'Visits', type: 'number', get: (p) => p.timesVisited },
		contact: { label: 'Last contact', type: 'date', get: (p) => p.lastContactDate },
		assigned: { label: 'Assigned to', type: 'text', get: (p) => p.assignedToName },
		next: { label: 'Next step (by due date)', type: 'date', get: (p) => p.nextStepDue }
	});
	let rows = $derived(sort.rows(data.people));
	let q = $state(untrack(() => data.params.q ?? ''));
	// Back, Forward or Clear all change the search in the address: show it, unless someone is typing in the box.
	$effect.pre(() => {
		const v = data.params.q ?? '';
		untrack(() => {
			if (document.activeElement?.id !== 'vq') q = v;
		});
	});
	let timer: ReturnType<typeof setTimeout>;
	// A search typed just before leaving must not pull the user back here after they've gone.
	onDestroy(() => clearTimeout(timer));
	let assigning = $state<{ id: string; name: string; assignee: string | null; assigneeName: string | null; nextStep: string | null; nextStepDue: string | null } | null>(null);
	let error = $state('');
	const statusPills = [
		['nonmembers', 'All'],
		['new', 'Visitors and prospects'],
		['visitors', 'Visitors'],
		['attenders', 'Attenders'],
		['prospects', 'Prospects']
	] as const;
	let filterPills = $derived(
		[
			['', 'Everyone'],
			['not_contacted', 'Not contacted'],
			['overdue', 'Overdue'],
			['stale', `No contact in ${data.staleDays} days`],
			['saved', 'Saved, not yet baptized'],
			...(data.canLetter ? [['no_letter', 'First visit, no letter yet']] : []),
			...(data.canVisit ? [['mine', 'Assigned to me']] : [])
		] as [string, string][]
	);
	let status = $derived(data.params.status ?? 'nonmembers');
	let filter = $derived(data.params.filter ?? '');
	/** What the list is filtered by now, each one removable, for the "Active filters" line. */
	type ActiveFilter = { key: string; label: string; clear: Record<string, string> };
	let activeFilters = $derived(
		([
			data.params.q ? { key: 'q', label: `"${data.params.q}"`, clear: { q: '' } } : null,
			status !== 'nonmembers' ? { key: 'status', label: statusPills.find(([k]) => k === status)?.[1] ?? status, clear: { status: '' } } : null,
			filter ? { key: 'filter', label: filterPills.find(([k]) => k === filter)?.[1] ?? filter, clear: { filter: '' } } : null,
			data.params.source ? { key: 'source', label: `Source: ${SOURCE_LABEL[data.params.source as keyof typeof SOURCE_LABEL] ?? data.params.source}`, clear: { source: '' } } : null,
			parseTagParam(data.params.tags ?? null).length ? { key: 'tags', label: `Tags: ${parseTagParam(data.params.tags ?? null).join(', ')}`, clear: { tags: '', tagMode: '' } } : null
		] as (ActiveFilter | null)[]).filter((x): x is ActiveFilter => x !== null)
	);

	function go(patch: Record<string, string>) {
		const u = new URL(page.url.href);
		for (const [k, v] of Object.entries(patch)) {
			if (!v || (k === 'status' && v === 'nonmembers')) u.searchParams.delete(k);
			else u.searchParams.set(k, v);
		}
		goto(u.pathname + u.search, { reset: false, replace: true });
	}
	const outcomes = (o: string[]) => o.map((x) => OUTCOME_LABEL[x as keyof typeof OUTCOME_LABEL] ?? x).join(', ');

	async function saveAssign(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		try {
			await call('PATCH', `/api/v1/people/${assigning!.id}/follow-up`, { assignee: String(fd.get('assignee') ?? ''), nextStep: String(fd.get('nextStep') ?? ''), nextStepDue: String(fd.get('nextStepDue') ?? '') });
			assigning = null;
			await invalidateAll();
		} catch (err) {
			error = (err as Error).message;
		}
	}
</script>

<svelte:head><title>Visitors · MannaScript</title></svelte:head>
<div class="spread page-head">
	<div><h1>Visitors</h1><p>Visitors, prospects and attenders. Those who need follow-up come first, then the newest first visit.</p></div>
	<div class="row">
		{#if data.people.length}<SendLetters source="visitors" personIds={rows.map((x) => x.id).filter((id) => !selected.length || selected.includes(id))} label={selected.length ? `Send a letter (${selected.length})` : 'Send a letter'} />{/if}
		{#if data.people.length}<PrintVisitSheets people={rows.map((x) => x.id).filter((id) => !selected.length || selected.includes(id))} label={selected.length ? `Print visit sheets (${selected.length})` : 'Print visit sheets'} />{/if}
		{#if data.canVisit}<a class="btn" href="/visitors/sheet">Visitation sheet</a><a class="btn" href="/visits/new?back=/visitors">Record a visit</a>{/if}
		{#if data.canEdit}<a class="btn primary" href="/members/new?joining=visitor">Add a visitor</a>{/if}
	</div>
</div>
<div class="filterbar" role="search" aria-label="Filter visitors">
	<div class="fb-field fb-q">
		<label for="vq" class="sr-only">Search visitors</label>
		<input id="vq" type="search" placeholder="Search by name or household" bind:value={q} oninput={() => { clearTimeout(timer); timer = setTimeout(() => go({ q }), 250); }} />
	</div>
	<div class="fb-field">
		<label for="vtype" class="small">Type</label>
		<select id="vtype" value={status} onchange={(e) => go({ status: (e.target as HTMLSelectElement).value })}>{#each statusPills as [k, label]}<option value={k}>{label}</option>{/each}</select>
	</div>
	<div class="fb-field">
		<label for="vfu" class="small">Follow-up</label>
		<select id="vfu" value={filter} onchange={(e) => go({ filter: (e.target as HTMLSelectElement).value })}>{#each filterPills as [k, label]}<option value={k}>{label}</option>{/each}</select>
	</div>
	<div class="fb-field">
		<label for="src" class="small">Source</label>
		<select id="src" value={data.params.source ?? ''} onchange={(e) => go({ source: (e.target as HTMLSelectElement).value })}>
			<option value="">Any</option>{#each SOURCES as s}<option value={s}>{SOURCE_LABEL[s]}</option>{/each}
		</select>
	</div>
	{#if data.canTag}<div class="fb-tags"><TagBar kind="person" known={data.tags} bind:selected canEdit={data.canEdit} /></div>{/if}
</div>
{#if activeFilters.length}
	<div class="active" aria-label="Active filters">
		<span class="small muted">Active filters:</span>
		{#each activeFilters as f (f.key)}<button type="button" class="chip info" onclick={() => { if (f.key === 'q') q = ''; go(f.clear); }} aria-label="Stop filtering by {f.label}">{f.label} ×</button>{/each}
		<button type="button" class="linkbtn small" onclick={() => { q = ''; goto('/visitors', { replace: true }); }}>Clear all</button>
	</div>
{/if}
<SortBar {sort} stacked />
<div class="table-wrap">
	<table class="t t-stack" style="min-width: 1100px">
		<thead>
			<tr>
				{#if data.canEdit && data.canTag}<th scope="col" style="width: 2.5rem"><input type="checkbox" aria-label="Select all" checked={selected.length > 0 && selected.length === data.people.length} onchange={(e) => (selected = (e.target as HTMLInputElement).checked ? data.people.map((x) => x.id) : [])} /></th>{/if}
				<SortTh {sort} key="name">Name</SortTh>
				<SortTh {sort} key="status">Status</SortTh>
				<SortTh {sort} key="first">First visit</SortTh>
				<SortTh {sort} key="visits" class="num">Visits</SortTh>
				<SortTh {sort} key="contact">Last contact</SortTh>
				<SortTh {sort} key="assigned">Assigned to</SortTh>
				<SortTh {sort} key="next">Next step</SortTh>
				<th scope="col"><span class="sr-only">Actions</span></th>
			</tr>
		</thead>
		<tbody>
			{#each rows as p (p.id)}
				<tr>
					{#if data.canEdit && data.canTag}<td class="c-check"><input type="checkbox" aria-label="Select {p.preferredName ?? p.firstName} {p.lastName}" bind:group={selected} value={p.id} /></td>{/if}
					<th scope="row" class="c-name">
						<div class="row" style="gap: 10px; flex-wrap: nowrap">
							<Avatar photoKey={p.photoKey} first={p.preferredName ?? p.firstName} last={p.lastName} />
							<div>
								<a href="/members/{p.id}" style="font-weight: 600; text-decoration: none">{p.preferredName ?? p.firstName} {p.lastName}</a>
								{#if p.tags.length}<div class="tagpills">{#each p.tags as t (t.id)}<a class="chip info" href="?tags={encodeURIComponent(t.name)}">{t.name}</a>{/each}</div>{/if}
								<div class="sub">{#if p.householdId && p.householdName}<a href="/households/{p.householdId}">{householdShort(p.householdName)}</a>{/if}{#if p.phone}{p.householdName ? ' · ' : ''}{p.phone}{/if}</div>
							</div>
						</div>
					</th>
					<td class="c-status"><StatusChip status={p.status} />{#if p.savedNotBaptized}{' '}<span class="chip warn">Saved, not baptized</span>{/if}</td>
					<td class="c-hide">{fmtDate(p.firstVisitDate)}</td>
					<td class="num c-hide">{p.timesVisited}</td>
					<td class="c-phone">{#if p.lastContactDate}{fmtDate(p.lastContactDate)}<div class="sub">{outcomes(p.lastContactOutcomes)}</div>{:else}<span class="chip warn">Not contacted</span>{/if}</td>
					<td class="c-hide">{p.assignedToName ?? ''}</td>
					<td class="c-house">{p.nextStep ?? ''}{#if p.nextStepDue}<div class="sub" class:late={p.overdue} title={fmtDate(p.nextStepDue)}>{dueText(p.nextStepDue)}</div>{/if}</td>
					<td class="c-act">
						<div class="actions">
							{#if data.canVisit}<a class="btn small" href="/visits/new?person={p.id}&back=/visitors">Record a visit</a>{/if}
							{#if data.canVisit || data.canRecord || data.canEdit || data.canLetter}
								<RowMenu label="More for {p.preferredName ?? p.firstName} {p.lastName}">
									{#if data.canVisit}<button role="menuitem" type="button" onclick={() => { error = ''; assigning = { id: p.id, name: `${p.preferredName ?? p.firstName} ${p.lastName}`, assignee: p.assignee, assigneeName: p.assignedToName, nextStep: p.nextStep, nextStepDue: p.nextStepDue }; }}>Assign</button>{/if}
									{#if data.canRecord}<button role="menuitem" type="button" onclick={() => (recording = { id: p.id, name: `${p.preferredName ?? p.firstName} ${p.lastName}` })}>Record an event</button>{/if}
									{#if data.canLetter}<button role="menuitem" type="button" onclick={() => writeTo(p.id, `${p.preferredName ?? p.firstName} ${p.lastName}`)}>Write a letter</button>{/if}
									{#if data.canEdit}<a role="menuitem" href="/members/{p.id}/join">Receive as member</a>{/if}
								</RowMenu>
							{/if}
						</div>
					</td>
				</tr>
			{:else}
				<tr><td colspan="9" class="muted">Nobody here.</td></tr>
			{/each}
		</tbody>
	</table>
</div>
<p class="small muted">{data.people.length} {data.people.length === 1 ? 'person' : 'people'}.</p>

{#if data.canLetter && lettering.id}<WriteLetter bind:this={writer} button={false} personId={lettering.id} name={lettering.name} source="visitors" onsent={() => invalidateAll()} />{/if}

{#if recording}<RecordEvent bind:open={() => recording !== null, (v) => { if (!v) recording = null; }} personId={recording.id} personName={recording.name} preselect="spiritual" onsaved={() => invalidateAll()} />{/if}

<Modal icon="walk" tint="nv" open={assigning !== null} onclose={() => (assigning = null)} title="Assign follow-up">
	<form onsubmit={saveAssign}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<p>Who follows up with <strong>{assigning?.name}</strong>, and what is next?</p>
		<div class="field"><label for="as-user">Assigned to</label>{#key assigning?.id}<AssigneePicker id="as-user" value={assigning?.assignee ?? ''} label={assigning?.assigneeName ?? ''} nobody="Nobody" />{/key}</div>
		<div class="field"><label for="as-step">Next step</label><input id="as-step" name="nextStep" value={assigning?.nextStep ?? ''} /></div>
		<div class="field"><label for="as-due">Due</label><input id="as-due" name="nextStepDue" type="date" value={assigning?.nextStepDue ?? ''} /></div>
		<button class="btn primary" type="submit">Save</button>
	</form>
</Modal>

<style>
	.actions { display: flex; flex-direction: column; gap: 4px; align-items: flex-start; }
	.late { color: var(--rk); font-weight: 600; }
	.filterbar { display: flex; flex-wrap: wrap; align-items: flex-end; gap: .5rem .75rem; margin-bottom: .5rem; }
	.fb-field { display: flex; flex-direction: column; gap: .25rem; }
	.fb-field label { font-weight: 600; }
	.fb-field select { min-width: 9rem; }
	.fb-q { flex: 1 1 16rem; max-width: 22rem; }
	.fb-tags { flex: 1 1 18rem; }
	.fb-tags :global(.tagbar) { margin: 0; }
	.active { display: flex; flex-wrap: wrap; align-items: center; gap: .375rem .5rem; margin-bottom: .75rem; }
	.active .chip { cursor: pointer; border: 0; }
	.tagpills { display: flex; flex-wrap: wrap; gap: .25rem; margin: .25rem 0; }
	.tagpills .chip { font-size: .8125rem; padding: .125rem .5rem; text-decoration: none; }
</style>
