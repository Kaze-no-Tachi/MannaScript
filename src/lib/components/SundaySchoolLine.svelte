<script lang="ts">
	/**
	 * A person's Sunday school line: their class and teacher, what they teach, their school grade, and the
	 * last 13 Sundays as dots (present, absent when their class reported, or no report that week).
	 */
	import { invalidateAll } from '$app/navigation';
	import Section from './Section.svelte';
	import { call } from '#lib/api';
	import { fmtDate } from '#lib/format';
	let { personId, ss }: {
		personId: string;
		ss: {
			classes: { id: string; name: string; teachers: string | null }[];
			teaches: { id: string; name: string; role: string }[];
			grade: string;
			gradeValue: number | null;
			dots: { date: string; mark: 'present' | 'absent' | 'none' }[];
			firstCame: { date: string; how: string } | null;
			canSetGrade: boolean;
		};
	} = $props();
	let error = $state('');
	const present = $derived(ss.dots.filter((d) => d.mark === 'present').length);
	const label = { present: 'present', absent: 'absent', none: 'no report' } as const;
	async function setGrade(v: string) {
		error = '';
		try {
			await call('PUT', '/api/v1/sunday-school/grades', { personId, grade: v });
			await invalidateAll();
		} catch (e) {
			error = (e as Error).message;
		}
	}
</script>

<Section title="Sunday school" subtitle={ss.classes.length ? ss.classes.map((c) => c.name).join(', ') : ss.teaches.length ? 'Teaches' : 'Not in a class'} icon="book" tint="nv" id="sunday-school">
	{#if error}<p class="alert error" role="alert">{error}</p>{/if}
	{#each ss.classes as c (c.id)}
		<div class="kv"><div class="k">Class</div><div class="v"><a href="/sunday-school/classes/{c.id}">{c.name}</a>{c.teachers ? `, ${c.teachers}` : ''}</div></div>
	{/each}
	{#each ss.teaches as c (c.id)}
		<div class="kv"><div class="k">{c.role}</div><div class="v"><a href="/sunday-school/classes/{c.id}">{c.name}</a></div></div>
	{/each}
	{#if ss.firstCame}<div class="kv"><div class="k">First came</div><div class="v">{ss.firstCame.how}, {fmtDate(ss.firstCame.date)}</div></div>{/if}
	<div class="kv">
		<div class="k">School grade</div>
		<div class="v">
			{#if ss.canSetGrade}
				<label class="sr-only" for="ss-grade">School grade</label>
				<select id="ss-grade" class="hsel" value={ss.gradeValue === null ? '' : String(ss.gradeValue)} onchange={(e) => setGrade((e.currentTarget as HTMLSelectElement).value)}>
					<option value="">Not in school, or not known</option>
					<option value="-1">Preschool</option>
					<option value="0">Kindergarten</option>
					{#each Array.from({ length: 12 }, (_, i) => i + 1) as g}<option value={String(g)}>Grade {g}</option>{/each}
					<option value="13">Finished school</option>
				</select>
			{:else}{ss.grade || 'Not recorded'}{/if}
		</div>
	</div>
	{#if ss.classes.length}
		<div class="kv">
			<div class="k">Last 13 Sundays: {present} present</div>
			<ol class="dots" aria-label="Last 13 Sundays">
				{#each ss.dots as d (d.date)}<li class="dot {d.mark}" title="{fmtDate(d.date)}: {label[d.mark]}"><span class="sr-only">{fmtDate(d.date)}: {label[d.mark]}</span></li>{/each}
			</ol>
			<div class="small muted legend"><span class="dot present" aria-hidden="true"></span> present <span class="dot absent" aria-hidden="true"></span> absent <span class="dot none" aria-hidden="true"></span> no report</div>
		</div>
	{/if}
</Section>

<style>
	.dots { list-style: none; margin: .375rem 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: .3125rem; }
	.dot { display: inline-block; width: .875rem; height: .875rem; border-radius: 50%; vertical-align: middle; }
	.dot.present { background: var(--ok); }
	.dot.absent { background: transparent; border: 2px solid var(--rk); }
	.dot.none { background: var(--ln); }
	.legend { margin-top: .375rem; display: flex; flex-wrap: wrap; align-items: center; gap: .25rem .5rem; }
</style>
