<script lang="ts">
	/**
	 * "Add a person" on a household page: someone already in MannaScript (type-ahead by name, showing their
	 * household and status, then their relationship to the head and Move into this household), or someone
	 * new (the add-person form). Uses the same move as "Move to another household" on the person page.
	 */
	import Modal from './Modal.svelte';
	import StatusChip from './StatusChip.svelte';
	import { call } from '#lib/api';
	import { goto } from '$app/navigation';

	let { open = $bindable(false), householdId, householdName, onmoved }: { open?: boolean; householdId: string; householdName: string; onmoved?: () => void } = $props();

	type Match = { id: string; firstName: string; lastName: string; preferredName: string | null; householdId: string | null; householdName: string | null; status: string };
	let mode = $state<'existing' | 'new'>('existing');
	let query = $state('');
	let results = $state<Match[]>([]);
	let searched = $state(false);
	let chosen = $state<Match | null>(null);
	let relation = $state<'spouse' | 'child' | 'parent' | 'other'>('other');
	let leavesEmpty = $state(false);
	let emptyChoice = $state<'keep' | 'archive'>('keep');
	let error = $state('');
	let busy = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;

	$effect(() => {
		if (!open) return;
		mode = 'existing';
		query = '';
		results = [];
		searched = false;
		chosen = null;
		relation = 'other';
		error = '';
	});

	const first = (m: Match) => m.preferredName ?? m.firstName;
	function search() {
		clearTimeout(timer);
		const qv = query.trim();
		if (qv.length < 2) {
			results = [];
			searched = false;
			return;
		}
		timer = setTimeout(async () => {
			const rows = await call<Match[]>('GET', `/api/v1/people?q=${encodeURIComponent(qv)}&limit=20`);
			results = rows.filter((r) => r.householdId !== householdId);
			searched = true;
		}, 200);
	}
	async function choose(m: Match) {
		chosen = m;
		leavesEmpty = false;
		emptyChoice = 'keep';
		if (m.householdId) {
			const h = await call<{ members: { id: string }[] }>('GET', `/api/v1/households/${m.householdId}`);
			leavesEmpty = h.members.filter((x) => x.id !== m.id).length === 0;
		}
	}
	async function move() {
		if (!chosen) return;
		busy = true;
		error = '';
		try {
			await call('POST', `/api/v1/people/${chosen.id}/move`, { householdId, relationshipToHead: relation, emptyHousehold: leavesEmpty ? emptyChoice : undefined });
			open = false;
			onmoved?.();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			busy = false;
		}
	}
</script>

<Modal bind:open title="Add a person" subtitle="To the {householdName}" icon="userPlus" tint="nv">
	{#if error}<p class="alert error" role="alert">{error}</p>{/if}
	<fieldset>
		<legend>Who</legend>
		<div class="choicegrid">
			<label class="choice"><input type="radio" name="ath-mode" checked={mode === 'existing'} onchange={() => (mode = 'existing')} /> Someone already in MannaScript</label>
			<label class="choice"><input type="radio" name="ath-mode" checked={mode === 'new'} onchange={() => (mode = 'new')} /> Someone new</label>
		</div>
	</fieldset>

	{#if mode === 'new'}
		<p class="muted">Opens the add-person form with this household filled in.</p>
		<div class="row foot"><button class="btn" type="button" data-close onclick={() => (open = false)}>Cancel</button><button class="btn primary" type="button" onclick={() => goto(`/members/new?household=${householdId}`)}>Add someone new</button></div>
	{:else if !chosen}
		<div class="field wide">
			<label for="ath-q">Name</label>
			<input id="ath-q" type="search" bind:value={query} oninput={search} autocomplete="off" placeholder="Type a first or last name" aria-describedby="ath-h" />
			<span class="hint" id="ath-h">At least two letters</span>
		</div>
		<ul class="results" aria-label="People">
			{#each results as m (m.id)}
				<li>
					<button type="button" class="opt" onclick={() => choose(m)}>
						<span class="nm">{first(m)} {m.lastName}</span>
						<span class="small muted">{m.householdName ?? 'No household'}</span>
						<StatusChip status={m.status} />
					</button>
				</li>
			{/each}
			{#if searched && !results.length}<li class="muted small">No one matches. Choose "Someone new" to add them.</li>{/if}
		</ul>
	{:else}
		<div class="picked"><strong>{first(chosen)} {chosen.lastName}</strong><button class="linkbtn small" type="button" onclick={() => (chosen = null)}>Change</button></div>
		<div class="field">
			<label for="ath-rel">Relationship to the head of household</label>
			<select id="ath-rel" bind:value={relation}>
				<option value="spouse">Spouse</option>
				<option value="child">Child</option>
				<option value="parent">Parent</option>
				<option value="other">Other</option>
			</select>
		</div>
		{#if chosen.householdName}
			<p class="alert info" data-testid="moves-from">Moves {first(chosen)} from the {chosen.householdName}. That household keeps its history.</p>
		{/if}
		{#if leavesEmpty}
			<fieldset>
				<legend>No one else lives in the {chosen.householdName}</legend>
				<div class="choicegrid">
					<label class="choice"><input type="radio" name="ath-empty" checked={emptyChoice === 'keep'} onchange={() => (emptyChoice = 'keep')} /> Keep it</label>
					<label class="choice"><input type="radio" name="ath-empty" checked={emptyChoice === 'archive'} onchange={() => (emptyChoice = 'archive')} /> Archive it (its history is kept)</label>
				</div>
			</fieldset>
		{/if}
		<div class="row foot"><button class="btn" type="button" data-close onclick={() => (open = false)}>Cancel</button><button class="btn primary" type="button" disabled={busy} onclick={move}>Move into this household</button></div>
	{/if}
</Modal>

<style>
	.choicegrid { display: grid; grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr)); gap: .5rem; }
	.results { list-style: none; margin: 0 0 .75rem; padding: 0; display: grid; gap: .375rem; }
	.opt { display: grid; grid-template-columns: 1fr auto; gap: .125rem .75rem; align-items: center; width: 100%; text-align: left; padding: .5rem .75rem; border: 1px solid var(--ln); border-radius: .5rem; background: var(--sf); color: inherit; cursor: pointer; font: inherit; }
	.opt :global(.chip) { grid-row: 1 / span 2; grid-column: 2; }
	.opt:hover, .opt:focus-visible { border-color: var(--nv); }
	.nm { font-weight: 600; }
	.picked { display: flex; justify-content: space-between; align-items: center; gap: .75rem; padding: .5rem .75rem; border: 1px solid var(--ln); border-radius: .5rem; margin-bottom: .75rem; }
</style>
