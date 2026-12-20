<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { call } from '#lib/api';
	import { fmtDateLong } from '#lib/format';
	let { data } = $props();
	let p = $derived(data.proposal);
	/** personId to the class id chosen ('' leaves Sunday school classes for now). */
	let choice = $state<Record<string, string>>({});
	let msg = $state('');
	let error = $state('');
	let busy = $state(false);
	$effect.pre(() => {
		const next: Record<string, string> = {};
		for (const r of data.proposal.rows) next[r.personId] = r.kind === 'graduate' ? '' : (r.toClassId ?? r.currentClassId);
		choice = next;
	});
	const groups = $derived([
		{ key: 'move', title: 'Moving up', note: 'The class their grade or age fits next year.' },
		{ key: 'stay', title: 'Staying in their class', note: 'Their class still fits next year.' },
		{ key: 'graduate', title: 'Graduating seniors', note: 'Finished grade 12: pick an adult class, or leave them in none.' },
		{ key: 'no_class', title: 'No class fits', note: 'No class rule fits their grade or age: pick one.' },
		{ key: 'cant_place', title: "Can't place: add a grade or birth date", note: 'Without a grade or birth date there is nothing to go by.' }
	]);
	let changes = $derived(p.rows.filter((r) => (choice[r.personId] ?? r.currentClassId) !== r.currentClassId));
	const young = $derived(p.classes.filter((c) => c.audience !== 'adult'));
	const adult = $derived(p.classes.filter((c) => c.audience === 'adult'));
	async function apply() {
		if (!confirm(`Apply promotion for ${changes.length} ${changes.length === 1 ? 'student' : 'students'}? Old classes end the day before promotion Sunday; history is kept.`)) return;
		error = '';
		busy = true;
		try {
			const r = await call<{ moved: number; left: number }>('POST', '/api/v1/sunday-school/promotion', { moves: changes.map((c) => ({ personId: c.personId, from: c.currentClassId, to: choice[c.personId] || null })) });
			msg = `Promotion applied: ${r.moved} moved${r.left ? `, ${r.left} left their class` : ''}.`;
			await invalidateAll();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			busy = false;
		}
	}
	async function setGrade(personId: string, grade: string) {
		error = '';
		try {
			await call('PUT', '/api/v1/sunday-school/grades', { personId, grade });
			await invalidateAll();
		} catch (e) {
			error = (e as Error).message;
		}
	}
	async function saveDate(e: SubmitEvent) {
		e.preventDefault();
		const v = String(new FormData(e.currentTarget as HTMLFormElement).get('date') ?? '');
		error = '';
		try {
			await call('PATCH', '/api/v1/settings/sunday-school', { promotionDate: v });
			msg = 'Promotion Sunday saved.';
			await invalidateAll();
		} catch (err) {
			error = (err as Error).message;
		}
	}
</script>

<svelte:head><title>Promotion · Sunday school · MannaScript</title></svelte:head>
<div class="spread page-head">
	<div><h1>Promotion Sunday</h1><p>{fmtDateLong(p.date)}. Children and youth move up by grade or age; adults are never moved.</p></div>
	<form class="row" onsubmit={saveDate} style="align-items: flex-end">
		<div class="field"><label for="pr-date">Promotion Sunday</label><input id="pr-date" name="date" type="date" value={data.settings.promotionDate ?? ''} aria-describedby="pr-date-h" /><span class="hint" id="pr-date-h">Blank: the first Sunday of September</span></div>
		<button class="btn" type="submit">Save date</button>
	</form>
</div>
{#if error}<p class="alert error" role="alert">{error}</p>{/if}
{#if msg}<p class="alert ok" role="status">{msg}</p>{/if}

{#if !p.rows.length}
	<p class="muted">No students in children's or youth classes.</p>
{:else}
	{#each groups as gr (gr.key)}
		{@const rows = p.rows.filter((r) => r.kind === gr.key)}
		{#if rows.length}
			<section class="grp" aria-labelledby="pg-{gr.key}">
				<h2 id="pg-{gr.key}">{gr.title} <span class="small muted">{rows.length}</span></h2>
				<p class="small muted">{gr.note}</p>
				<div class="table-wrap">
					<table class="t t-stack">
						<thead><tr><th>Student</th><th>Now in</th><th>{gr.key === 'cant_place' ? 'Grade' : 'Grade or age'}</th><th>Next year</th></tr></thead>
						<tbody>
							{#each rows as r (r.personId)}
								<tr>
									<th scope="row"><a href="/members/{r.personId}">{r.name}</a></th>
									<td>{r.currentClass}</td>
									<td>
										{#if gr.key === 'cant_place'}
											<label class="sr-only" for="gr-{r.personId}">School grade for {r.name}</label>
											<select id="gr-{r.personId}" onchange={(e) => setGrade(r.personId, (e.currentTarget as HTMLSelectElement).value)}><option value="">Choose a grade</option><option value="0">Kindergarten</option>{#each Array.from({ length: 12 }, (_, i) => i + 1) as g}<option value={g}>Grade {g}</option>{/each}</select>
										{:else}{[r.grade, r.age !== null ? `age ${r.age}` : ''].filter(Boolean).join(', ')}{/if}
									</td>
									<td>
										<label class="sr-only" for="to-{r.personId}">Next year's class for {r.name}</label>
										<select id="to-{r.personId}" bind:value={choice[r.personId]}>
											<optgroup label="Children and youth">{#each young as c}<option value={c.id}>{c.name}{c.id === r.currentClassId ? ' (stays)' : ''}</option>{/each}</optgroup>
											{#if adult.length}<optgroup label="Adults">{#each adult as c}<option value={c.id}>{c.name}</option>{/each}</optgroup>{/if}
											<option value="">No class</option>
										</select>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			</section>
		{/if}
	{/each}
	<div class="form-foot">
		<span class="note">{changes.length} {changes.length === 1 ? 'change' : 'changes'}{p.canApply ? '' : `. Promotion can be applied on or after ${fmtDateLong(p.date)}.`}</span>
		<button class="btn primary" type="button" disabled={busy || !p.canApply || !changes.length} onclick={apply}>Apply promotion</button>
	</div>
{/if}

<style>
	.grp { margin-bottom: 1.5rem; }
	.grp h2 { font-size: 1.25rem; margin: 0; }
	.grp > p { margin: .25rem 0 .625rem; }
</style>
