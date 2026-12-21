<script lang="ts">
	import Section from '#lib/components/Section.svelte';
	import PrintVisitSheets from '#lib/components/PrintVisitSheets.svelte';
	import { fmtDate } from '#lib/format';
	import { dueText } from '#lib/visitation';
	import { call } from '#lib/api';
	import { invalidateAll } from '$app/navigation';
	import AssigneePicker from '#lib/components/AssigneePicker.svelte';
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	import { tick } from 'svelte';
	import WriteLetter from '#lib/components/WriteLetter.svelte';
	import SendLetters from '#lib/components/SendLetters.svelte';
	let { data } = $props();
	type Row = (typeof data.overdue)[number];
	const name = (p: Row) => `${p.preferredName ?? p.firstName} ${p.lastName}`;
	/** One sort for every section (they are the same shape); the default is by due date, as before. */
	const sort = new TableSort<Row>(
		'follow-up',
		{
			name: { label: 'Name', type: 'name', get: (p) => [p.lastName, p.preferredName ?? p.firstName] },
			step: { label: 'Next step', type: 'text', get: (p) => p.nextStep },
			due: { label: 'Due', type: 'date', get: (p) => p.nextStepDue },
			assigned: { label: 'Assigned to', type: 'text', get: (p) => p.assignedToName },
			contact: { label: 'Last contact', type: 'date', get: (p) => p.lastContactDate }
		},
		{ defaultKey: 'due' }
	);
	/** Everyone on the page once, in the order shown, for the one Print visit sheets button. */
	let everyone = $derived([...new Set([...sort.rows(data.mine ?? []), ...sort.rows(data.overdue), ...sort.rows(data.stale), ...sort.rows(data.saved)].map((p) => p.id))]);
	/** The row whose Assign picker is open, in place. */
	let assigning = $state<string | null>(null);
	let assignTo = $state('');
	let error = $state('');
	/** Write a letter from a row: one dialog for the page. */
	let lettering = $state<{ id: string; name: string }>({ id: '', name: '' });
	let writer: ReturnType<typeof WriteLetter> | undefined = $state();
	async function writeTo(id: string, who: string) {
		lettering = { id, name: who };
		await tick();
		writer?.start();
	}
	const ids = (rows: { id: string }[]) => rows.map((p) => p.id);
	async function assign(id: string, assignee: string) {
		error = '';
		try {
			await call('PATCH', `/api/v1/people/${id}/follow-up`, { assignee });
			assigning = null;
			await invalidateAll();
		} catch (e) {
			error = (e as Error).message;
		}
	}
</script>

<svelte:head><title>Visits and follow-up · MannaScript</title></svelte:head>
<div class="spread page-head">
	<div><h1>Visits and follow-up</h1><p>Who needs a visit, and what was promised.</p></div>
	<div class="row">
		{#if everyone.length}<PrintVisitSheets people={everyone} />{/if}
		{#if data.canVisit}<a class="btn" href="/visitors/sheet">Visitation night sheet</a><a class="btn primary" href="/visits/new?back=/visitation/follow-up">Record a visit</a>{/if}
	</div>
</div>

{#if error}<p class="alert error" role="alert">{error}</p>{/if}
<SortBar {sort} stacked />
{#snippet list(rows: Row[], empty: string)}
	{#if rows.length}
		<div class="table-wrap">
			<table class="t t-stack">
				<thead><tr><SortTh {sort} key="name">Name</SortTh><SortTh {sort} key="step">Next step</SortTh><SortTh {sort} key="due">Due</SortTh><SortTh {sort} key="assigned">Assigned to</SortTh><SortTh {sort} key="contact">Last contact</SortTh>{#if data.canVisit || data.canLetter}<th scope="col"><span class="sr-only">Actions</span></th>{/if}</tr></thead>
				<tbody>
					{#each sort.rows(rows) as p (p.id)}
						<tr>
							<th scope="row" class="c-name"><a href="/members/{p.id}" style="text-decoration: none">{name(p)}</a>{#if p.phone}<div class="sub">{p.phone}</div>{/if}</th>
							<td class="c-house">{p.nextStep ?? ''}</td>
							<td class="c-status">{#if p.nextStepDue}{@const due = dueText(p.nextStepDue)}{#if p.overdue}<span class="chip warn" title={fmtDate(p.nextStepDue)}>{due}</span>{:else}<span title={fmtDate(p.nextStepDue)}>{due}</span>{/if}{/if}</td>
							<td class="c-phone">
								{#if assigning === p.id}
									<label class="sr-only" for="as-{p.id}">Assign {name(p)} to</label>
									<AssigneePicker id="as-{p.id}" bind:value={assignTo} nobody="Nobody" />
									<span class="row" style="gap: 8px; margin-top: 4px"><button class="linkbtn small" type="button" disabled={!assignTo} onclick={() => assign(p.id, assignTo)}>Save</button><button class="linkbtn small" type="button" onclick={() => (assigning = null)}>Cancel</button></span>
								{:else if p.assignedToName}{p.assignedToName}
								{:else if data.canVisit}<button class="linkbtn quiet" type="button" onclick={() => { assignTo = ''; assigning = p.id; }}>Assign</button>{/if}
							</td>
							<td class="c-hide">{p.lastContactDate ? fmtDate(p.lastContactDate) : 'Not contacted'}</td>
							{#if data.canVisit || data.canLetter}<td class="c-act"><div class="acts">{#if data.canVisit}<a class="btn small" href="/visits/new?person={p.id}&back=/visitation/follow-up">Record a visit</a>{/if}{#if data.canLetter}<button class="linkbtn small" type="button" onclick={() => writeTo(p.id, name(p))}>Write a letter<span class="sr-only"> to {name(p)}</span></button>{/if}</div></td>{/if}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}<p class="muted">{empty}</p>{/if}
{/snippet}

{#if data.mine}
	<Section title="My follow-ups" subtitle="{data.mine.length} assigned to you{data.mine.some((p) => p.overdue) ? `, ${data.mine.filter((p) => p.overdue).length} overdue` : ''}" icon="person" tint="nv">
		{@render list(data.mine, 'Nothing is assigned to you.')}
	</Section>
{/if}
<Section title="Overdue" subtitle="Next steps past their due date" icon="clock" tint="gd">
	{#snippet actions()}{#if data.canLetter && data.overdue.length}<SendLetters small source="follow_up" personIds={ids(data.overdue)} />{/if}{/snippet}
	{@render list(data.overdue, 'Nothing is overdue.')}
</Section>
<Section title="Not contacted in {data.days} days" subtitle="Visitors and prospects with no visit, call or letter lately" icon="walk" tint="nv">
	{#snippet actions()}{#if data.canLetter && data.stale.length}<SendLetters small source="follow_up" personIds={ids(data.stale)} />{/if}{/snippet}
	{@render list(data.stale, 'Everyone has been contacted.')}
</Section>
<Section title="Saved but not yet baptized" icon="water" tint="gd">
	{#snippet actions()}{#if data.canLetter && data.saved.length}<SendLetters small source="follow_up" personIds={ids(data.saved)} />{/if}{/snippet}
	{@render list(data.saved, 'No one is waiting for baptism.')}
</Section>
{#if data.canLetter && data.missed.hasData}
	<Section title="Missed you" subtitle="Members not on a class roll in 4 weeks, with no letter since" icon="mail" tint="nv" id="missed-you">
		{#snippet actions()}{#if data.missed.people.length}<SendLetters small source="follow_up" personIds={ids(data.missed.people)} label="Send We missed you" />{/if}{/snippet}
		{#if data.missed.people.length}
			<ul class="missed">
				{#each data.missed.people as m (m.id)}
					{@const who = `${m.preferredName ?? m.firstName} ${m.lastName}`}
					<li><a href="/members/{m.id}">{who}</a> <span class="small muted">last on a roll {fmtDate(m.lastAttended)}</span> <button class="linkbtn small" type="button" onclick={() => writeTo(m.id, who)}>Write a letter<span class="sr-only"> to {who}</span></button></li>
				{/each}
			</ul>
		{:else}<p class="muted">Everyone on a class roll has been there lately.</p>{/if}
	</Section>
{/if}

{#if data.canLetter && lettering.id}<WriteLetter bind:this={writer} button={false} personId={lettering.id} name={lettering.name} source="follow_up" onsent={() => invalidateAll()} />{/if}

<style>
	.acts { display: flex; flex-direction: column; gap: 4px; align-items: flex-start; }
	.missed { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .5rem; }
</style>
