<script lang="ts">
	/** My reports and Church reports (shared with one of my roles), on Custom reports and at the end of Reports. */
	import Section from './Section.svelte';
	import { SUBJECT_LABEL, type Subject } from '#lib/reportFields';
	import { fmtDate } from '#lib/format';

	interface Summary {
		id: string;
		name: string;
		description: string | null;
		subject: Subject;
		ownerName: string;
		sharedRoles: string[];
		updatedAt: string;
	}
	let { mine, shared }: { mine: Summary[]; shared: Summary[] } = $props();
</script>

<Section title="My reports" subtitle="Reports you saved" icon="list" tint="nv" id="my-reports">
	{#if mine.length}
		<ul class="reports">
			{#each mine as r (r.id)}
				<li data-testid="my-report">
					<a href="/reports/custom/{r.id}"><strong>{r.name}</strong></a>
					<span class="small muted">{SUBJECT_LABEL[r.subject]}{r.sharedRoles.length ? ` · shared with ${r.sharedRoles.length} ${r.sharedRoles.length === 1 ? 'role' : 'roles'}` : ''} · changed {fmtDate(r.updatedAt.slice(0, 10))}</span>
					{#if r.description}<span class="small">{r.description}</span>{/if}
				</li>
			{/each}
		</ul>
	{:else}
		<p class="muted">No saved reports yet. <a href="/reports/new">Build one</a>: choose what it lists, the filters and the columns.</p>
	{/if}
</Section>

{#if shared.length}
	<Section title="Church reports" subtitle="Shared with your role" icon="usersRound" tint="nv" id="church-reports">
		<ul class="reports">
			{#each shared as r (r.id)}
				<li data-testid="shared-report">
					<a href="/reports/custom/{r.id}"><strong>{r.name}</strong></a>
					<span class="small muted">{SUBJECT_LABEL[r.subject]} · from {r.ownerName}</span>
					{#if r.description}<span class="small">{r.description}</span>{/if}
				</li>
			{/each}
		</ul>
	</Section>
{/if}

<style>
	.reports { list-style: none; padding: 0; margin: 0; display: grid; gap: .625rem; }
	.reports li { display: flex; flex-direction: column; gap: .125rem; }
</style>
