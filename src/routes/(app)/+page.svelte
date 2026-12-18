<script lang="ts">
	import { page } from '$app/state';
	import { fmtDateTime, fmtMoney, monthName } from '$lib/format';
	import StartBatch from '$lib/components/StartBatch.svelte';
	let recording = $state(false);
	let { data } = $props();
	const has = (p: string) => (data.me.perms as string[]).includes(p);
	const ENTITY: Record<string, string> = { person: 'person', household: 'household', membership_event: 'church book entry' };
</script>

<svelte:head><title>Dashboard · MannaScript</title></svelte:head>
<div class="page-head">
	<h1>Welcome, {data.me.name.split(' ')[0]}</h1>
	<p>{data.church.name}</p>
</div>
{#if page.url.searchParams.get('2fa') === 'on'}<p class="alert ok" role="status">Two-factor sign-in is on. You will be asked for a code from your app each time you sign in.</p>{/if}

<div class="grid2">
	{#if data.roll !== null}<a class="stat link" href="/roll"><div class="lbl">On the roll today</div><div class="v">{data.roll}</div></a>{/if}
	{#if data.bulletin}<a class="stat link" href="/reports#bulletin"><div class="lbl">Birthdays in {monthName(data.month)}</div><div class="v">{data.bulletin.birthdays.length}</div></a>{/if}
	{#if data.needsBaptism !== null}<a class="stat link" href="/spiritual"><div class="lbl">No baptism recorded here</div><div class="v">{data.needsBaptism}</div></a>{/if}
	{#if data.giving}<a class="stat link" href="/giving"><div class="lbl">Given this year ({data.giving.units} giving units)</div><div class="v">{fmtMoney(data.giving.totalCents)}</div></a>{/if}
</div>

<div class="row">
	{#if has('giving.batch') || has('giving.entry')}<button class="btn primary" type="button" onclick={() => (recording = true)}>Record an offering</button>{/if}
	{#if has('people.edit')}<a class="btn primary" href="/members/new">Add member</a>{/if}
	{#if has('people.view') || has('people.class') || has('people.names')}<a class="btn" href="/members">Members</a>{/if}
	{#if has('people.view')}<a class="btn" href="/directory">Directory</a>{/if}
	{#if has('giving.view')}<a class="btn" href="/giving">Giving units</a>{/if}
	{#if has('people.edit') || has('giving.edit')}<a class="btn" href="/import">Import</a>{/if}
</div>

{#if data.recent.length}
	<section class="card">
		<h2>Recent changes</h2>
		<ul class="plain">
			{#each data.recent as r}
				<li><span class="muted small">{fmtDateTime(r.at)}</span> {r.userName ?? 'System'} {r.action === 'move' ? 'moved' : r.action + 'd'} a {ENTITY[r.entity] ?? r.entity}{#if r.entity === 'person' && r.action !== 'delete'} (<a href="/members/{r.entityId}">open</a>){/if}</li>
			{/each}
		</ul>
	</section>
{/if}

<StartBatch bind:open={recording} />

<style>
	.link { text-decoration: none; color: inherit; }
	.link:hover { border-color: var(--ms-ink-blue); }
	.plain { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 6px; }
</style>
