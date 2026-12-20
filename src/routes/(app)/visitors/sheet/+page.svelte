<script lang="ts">
	import Section from '#lib/components/Section.svelte';
	import PrintVisitSheets from '#lib/components/PrintVisitSheets.svelte';
	import { goto } from '$app/navigation';
	import { fmtDate } from '#lib/format';
	import { OUTCOME_LABEL } from '#lib/visitation';

	let { data } = $props();
	let team = $derived<string[]>(data.sheet.filters.team);
	let zip = $derived(data.sheet.filters.zip ?? '');
	let count = $derived(data.sheet.groups.reduce((n, g) => n + g.entries.length, 0));
	function apply(e: SubmitEvent) {
		e.preventDefault();
		const q = new URLSearchParams();
		if (team.length) q.set('team', team.join(','));
		if (zip.trim()) q.set('zip', zip.trim());
		goto(`/visitors/sheet${q.size ? '?' + q : ''}`, { replace: true });
	}
	const back = $derived(encodeURIComponent('/visitors/sheet' + data.query));
</script>

<svelte:head><title>Visitation sheet · MannaScript</title></svelte:head>
<a class="back" href="/visitors">Visitors</a>
<div class="spread page-head">
	<div><h1>Visitation sheet</h1><p>Everyone with a follow-up assigned, grouped by who is assigned. Print it for visitation night, then come back here to record each visit.</p></div>
	<div class="row">
		{#if count}<PrintVisitSheets query={'sheet=1' + (data.query ? '&' + data.query.replace(/^\?/, '') : '')} label="Visit sheets" />{/if}
		<a class="btn primary" href="/api/v1/pdf/visitation-sheet{data.query}" download>Download PDF</a>
	</div>
</div>

<form class="card" onsubmit={apply}>
	<fieldset>
		<legend>Team</legend>
		<p class="small muted">Leave everyone unticked for all assignees.</p>
		<div class="row" style="gap: 12px">
			{#each data.pickers.teams as t (t.id)}<label class="row" style="gap: 6px"><input type="checkbox" value="team:{t.id}" bind:group={team} /> {t.name}</label>{/each}
			{#each data.pickers.workers as w (w.id)}<label class="row" style="gap: 6px"><input type="checkbox" value="person:{w.id}" bind:group={team} /> {w.name}</label>{/each}
		</div>
	</fieldset>
	<div class="row" style="align-items: flex-end; margin-top: 12px">
		<div class="field" style="max-width: 200px"><label for="zip">Area (ZIP code)</label><input id="zip" inputmode="numeric" bind:value={zip} placeholder="All areas" /></div>
		<button class="btn" type="submit">Show</button>
	</div>
</form>

<p class="small muted">{count} {count === 1 ? 'stop' : 'stops'}.</p>
{#each data.sheet.groups as g (g.assigneeId)}
	<Section title={g.assignee} icon="walk" tint="nv">
		{#each g.entries as e (e.key)}
			<div class="stop">
				<div>
					<strong>{e.names}</strong>
					<div class="small">{e.address.join(', ')}{#if e.phone}{e.address.length ? ' · ' : ''}{e.phone}{/if}</div>
					<div class="small muted">
						{#if e.lastContactDate}Last contact {fmtDate(e.lastContactDate)} ({e.lastContactOutcomes.map((o) => OUTCOME_LABEL[o as keyof typeof OUTCOME_LABEL] ?? o).join(', ')}){:else}Not contacted{/if}
						{#if e.nextStep}{' · '}Next: {e.nextStep}{#if e.nextStepDue}, by {fmtDate(e.nextStepDue)}{/if}{/if}
					</div>
				</div>
				<div class="row" style="gap: 8px">
					{#each e.personIds as p}<a class="btn small" href="/visits/new?person={p.id}&back={back}">Record a visit{e.personIds.length > 1 ? `: ${p.name.split(' ')[0]}` : ''}</a>{/each}
				</div>
			</div>
		{/each}
	</Section>
{:else}
	<p class="muted">Nobody is assigned for follow-up{data.sheet.filters.zip ? ' in this area' : ''}.</p>
{/each}

<style>
	.stop { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 10px 0; border-top: 1px solid var(--ln); }
	.stop:first-of-type { border-top: 0; }
</style>
