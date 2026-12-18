<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import Avatar from '$lib/components/Avatar.svelte';
	import StatusChip from '$lib/components/StatusChip.svelte';
	import Modal from '$lib/components/Modal.svelte';
	import RecordEvent from '$lib/components/RecordEvent.svelte';
	import TagBar from '$lib/components/TagBar.svelte';
	import PrintCards from '$lib/components/PrintCards.svelte';
	let selected = $state<string[]>([]);
	let recording = $state<{ id: string; name: string } | null>(null);
	import { fmtDate } from '$lib/format';
	import { call } from '$lib/api';
	import { OUTCOME_LABEL, SOURCES, SOURCE_LABEL } from '$lib/visitation';

	let { data } = $props();
	let q = $state(data.params.q ?? '');
	let timer: ReturnType<typeof setTimeout>;
	let assigning = $state<{ id: string; name: string; assignedToId: string | null; nextStep: string | null; nextStepDue: string | null } | null>(null);
	let error = $state('');
	const statusPills = [
		['nonmembers', 'All'],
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
			...(data.canVisit ? [['mine', 'Assigned to me']] : [])
		] as [string, string][]
	);
	let status = $derived(data.params.status ?? 'nonmembers');
	let filter = $derived(data.params.filter ?? '');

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
			await call('PATCH', `/api/v1/people/${assigning!.id}/follow-up`, { assignedTo: String(fd.get('assignedTo') ?? ''), nextStep: String(fd.get('nextStep') ?? ''), nextStepDue: String(fd.get('nextStepDue') ?? '') });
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
		{#if data.people.length}<PrintCards people={selected.length ? selected : data.people.map((x) => x.id)} label={selected.length ? `Print cards (${selected.length})` : 'Print cards'} />{/if}
		{#if data.canVisit}<a class="btn" href="/visitors/sheet">Visitation sheet</a><a class="btn" href="/visits/new?back=/visitors">Record a visit</a>{/if}
		{#if data.canEdit}<a class="btn primary" href="/members/new?joining=visitor">Add a visitor</a>{/if}
	</div>
</div>
<div class="row">
	<div class="field" style="flex: 1 1 260px; max-width: 380px">
		<label for="vq" class="sr-only">Search visitors</label>
		<input id="vq" type="search" placeholder="Search by name or household" bind:value={q} oninput={() => { clearTimeout(timer); timer = setTimeout(() => go({ q }), 250); }} />
	</div>
	<div role="group" aria-label="Status" class="row" style="gap: 8px">
		{#each statusPills as [k, label]}<button class="pill" aria-pressed={status === k} onclick={() => go({ status: k })}>{label}</button>{/each}
	</div>
</div>
<div class="row">
	<div role="group" aria-label="Follow-up" class="row" style="gap: 8px">
		{#each filterPills as [k, label]}<button class="pill" aria-pressed={filter === k} onclick={() => go({ filter: k })}>{label}</button>{/each}
	</div>
	<label for="src" class="small" style="font-weight: 600">Source</label>
	<select id="src" style="max-width: 200px" value={data.params.source ?? ''} onchange={(e) => go({ source: (e.target as HTMLSelectElement).value })}>
		<option value="">Any</option>{#each SOURCES as s}<option value={s}>{SOURCE_LABEL[s]}</option>{/each}
	</select>
</div>

{#if data.canTag}<TagBar kind="person" known={data.tags} bind:selected canEdit={data.canEdit} />{/if}
<div class="table-wrap">
	<table class="t" style="min-width: 1100px">
		<thead>
			<tr>
				{#if data.canEdit && data.canTag}<th scope="col" style="width: 2.5rem"><input type="checkbox" aria-label="Select all" checked={selected.length > 0 && selected.length === data.people.length} onchange={(e) => (selected = (e.target as HTMLInputElement).checked ? data.people.map((x) => x.id) : [])} /></th>{/if}
				<th scope="col">Name</th>
				<th scope="col">Status</th>
				<th scope="col">First visit</th>
				<th scope="col" class="num">Visits</th>
				<th scope="col">Last contact</th>
				<th scope="col">Assigned to</th>
				<th scope="col">Next step</th>
				<th scope="col"><span class="sr-only">Actions</span></th>
			</tr>
		</thead>
		<tbody>
			{#each data.people as p (p.id)}
				<tr class:needs={p.needsFollowUp}>
					{#if data.canEdit && data.canTag}<td><input type="checkbox" aria-label="Select {p.preferredName ?? p.firstName} {p.lastName}" bind:group={selected} value={p.id} /></td>{/if}
					<th scope="row">
						<div class="row" style="gap: 10px; flex-wrap: nowrap">
							<Avatar photoKey={p.photoKey} first={p.preferredName ?? p.firstName} last={p.lastName} />
							<div>
								<a href="/members/{p.id}" style="font-weight: 600; text-decoration: none">{p.preferredName ?? p.firstName} {p.lastName}</a>
								{#if p.tags.length}<div class="tagpills">{#each p.tags as t (t.id)}<a class="chip info" href="?tags={encodeURIComponent(t.name)}">{t.name}</a>{/each}</div>{/if}
								<div class="sub">{#if p.householdId && p.householdName}<a href="/households/{p.householdId}">{p.householdName}</a>{/if}{#if p.phone}{p.householdName ? ' · ' : ''}{p.phone}{/if}</div>
							</div>
						</div>
					</th>
					<td><StatusChip status={p.status} />{#if p.savedNotBaptized}{' '}<span class="chip warn">Saved, not baptized</span>{/if}</td>
					<td>{fmtDate(p.firstVisitDate)}</td>
					<td class="num">{p.timesVisited}</td>
					<td>{#if p.lastContactDate}{fmtDate(p.lastContactDate)}<div class="sub">{outcomes(p.lastContactOutcomes)}</div>{:else}<span class="chip warn">Not contacted</span>{/if}</td>
					<td>{p.assignedToName ?? ''}</td>
					<td>{p.nextStep ?? ''}{#if p.nextStepDue}<div class="sub" class:late={p.overdue}>{p.overdue ? 'Overdue, ' : 'Due '}{fmtDate(p.nextStepDue)}</div>{/if}</td>
					<td>
						<div class="actions">
							{#if data.canVisit}
								<a class="linkbtn small" href="/visits/new?person={p.id}&back=/visitors">Record a visit</a>
								<button class="linkbtn small" type="button" onclick={() => { error = ''; assigning = { id: p.id, name: `${p.preferredName ?? p.firstName} ${p.lastName}`, assignedToId: p.assignedToId, nextStep: p.nextStep, nextStepDue: p.nextStepDue }; }}>Assign</button>
							{/if}
							{#if data.canRecord}<button class="linkbtn small" type="button" onclick={() => (recording = { id: p.id, name: `${p.preferredName ?? p.firstName} ${p.lastName}` })}>Record an event</button>{/if}
							{#if data.canEdit}<a class="linkbtn small" href="/members/{p.id}/join">Join</a>{/if}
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

{#if recording}<RecordEvent bind:open={() => recording !== null, (v) => { if (!v) recording = null; }} personId={recording.id} personName={recording.name} preselect="spiritual" onsaved={() => invalidateAll()} />{/if}

<Modal icon="walk" tint="nv" open={assigning !== null} onclose={() => (assigning = null)} title="Assign follow-up">
	<form onsubmit={saveAssign}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<p>Who follows up with <strong>{assigning?.name}</strong>, and what is next?</p>
		<div class="field"><label for="as-user">Assigned to</label><select id="as-user" name="assignedTo" value={assigning?.assignedToId ?? ''}><option value="">Nobody</option>{#each data.workers as w}<option value={w.id}>{w.name}</option>{/each}</select></div>
		<div class="field"><label for="as-step">Next step</label><input id="as-step" name="nextStep" value={assigning?.nextStep ?? ''} /></div>
		<div class="field"><label for="as-due">Due</label><input id="as-due" name="nextStepDue" type="date" value={assigning?.nextStepDue ?? ''} /></div>
		<button class="btn primary" type="submit">Save</button>
	</form>
</Modal>

<style>
	.actions { display: flex; flex-direction: column; gap: 4px; align-items: flex-start; }
	.late { color: var(--rk); font-weight: 600; }
	tr.needs th { box-shadow: inset 3px 0 0 var(--mark-gold); }
	.tagpills { display: flex; flex-wrap: wrap; gap: .25rem; margin: .25rem 0; }
	.tagpills .chip { font-size: .8125rem; padding: .125rem .5rem; text-decoration: none; }
</style>
