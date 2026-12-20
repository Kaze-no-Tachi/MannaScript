<script lang="ts">
	import Section from '#lib/components/Section.svelte';
	import PrintVisitSheets from '#lib/components/PrintVisitSheets.svelte';
	import { fmtDate } from '#lib/format';
	let { data } = $props();
	type Row = (typeof data.overdue)[number];
	const name = (p: Row) => `${p.preferredName ?? p.firstName} ${p.lastName}`;
</script>

<svelte:head><title>Visits and follow-up · MannaScript</title></svelte:head>
<div class="spread page-head">
	<div><h1>Visits and follow-up</h1><p>Who needs a visit, and what was promised.</p></div>
	{#if data.canVisit}<div class="row"><a class="btn" href="/visitors/sheet">Visitation night sheet</a><a class="btn primary" href="/visits/new?back=/visitation/follow-up">Record a visit</a></div>{/if}
</div>

{#snippet list(rows: Row[], empty: string)}
	{#if rows.length}
		<div class="table-wrap">
			<table class="t">
				<thead><tr><th scope="col">Name</th><th scope="col">Next step</th><th scope="col">Due</th><th scope="col">Assigned to</th><th scope="col">Last contact</th>{#if data.canVisit}<th scope="col"><span class="sr-only">Actions</span></th>{/if}</tr></thead>
				<tbody>
					{#each rows as p (p.id)}
						<tr>
							<th scope="row"><a href="/members/{p.id}" style="text-decoration: none">{name(p)}</a>{#if p.phone}<div class="sub">{p.phone}</div>{/if}</th>
							<td>{p.nextStep ?? ''}</td>
							<td>{#if p.nextStepDue}<span class:chip={p.overdue} class:warn={p.overdue}>{fmtDate(p.nextStepDue)}</span>{/if}</td>
							<td>{p.assignedToName ?? 'Nobody'}</td>
							<td>{p.lastContactDate ? fmtDate(p.lastContactDate) : 'Not contacted'}</td>
							{#if data.canVisit}<td><a class="linkbtn small" href="/visits/new?person={p.id}&back=/visitation/follow-up">Record a visit</a></td>{/if}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}<p class="muted">{empty}</p>{/if}
{/snippet}

{#if data.mine}
	<Section title="My follow-ups" subtitle="{data.mine.length} assigned to you{data.mine.some((p) => p.overdue) ? `, ${data.mine.filter((p) => p.overdue).length} overdue` : ''}" icon="person" tint="nv">
		{#snippet actions()}{#if data.mine?.length}<PrintVisitSheets small people={data.mine.map((p) => p.id)} label="Print visit sheets" />{/if}{/snippet}
		{@render list(data.mine, 'Nothing is assigned to you.')}
	</Section>
{/if}
<Section title="Overdue" subtitle="Next steps past their due date" icon="clock" tint="gd">
	{#snippet actions()}{#if data.overdue.length}<PrintVisitSheets small people={data.overdue.map((p) => p.id)} label="Print visit sheets" />{/if}{/snippet}
	{@render list(data.overdue, 'Nothing is overdue.')}
</Section>
<Section title="Not contacted in {data.days} days" subtitle="Visitors and prospects with no visit or call lately" icon="walk" tint="nv">
	{#snippet actions()}{#if data.stale.length}<PrintVisitSheets small people={data.stale.map((p) => p.id)} label="Print visit sheets" />{/if}{/snippet}
	{@render list(data.stale, 'Everyone has been contacted.')}
</Section>
<Section title="Saved but not yet baptized" icon="water" tint="gd">
	{@render list(data.saved, 'No one is waiting for baptism.')}
</Section>
