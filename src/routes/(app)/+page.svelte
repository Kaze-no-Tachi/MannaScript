<script lang="ts">
	import TwoFactorRisk from '$lib/components/TwoFactorRisk.svelte';
	import Icon from '$lib/components/Icon.svelte';
	import Section from '$lib/components/Section.svelte';
	import { page } from '$app/state';
	import { fmtDateTime, fmtMoney, monthName } from '$lib/format';
	import StartBatch from '$lib/components/StartBatch.svelte';
	import RecordGift from '$lib/components/RecordGift.svelte';
	let recording = $state(false);
	let gift = $state(false);
	let { data } = $props();
	const has = (p: string) => (data.me.perms as string[]).includes(p);
	const ENTITY: Record<string, string> = { person: 'person', household: 'household', membership_event: 'church book entry' };
</script>

<svelte:head><title>Dashboard · MannaScript</title></svelte:head>
{#if data.twoFactorRisk}<TwoFactorRisk />{/if}
<div class="page-head">
	<h1>Welcome, {data.me.name.split(' ')[0]}</h1>
	<p>{data.church.name}</p>
</div>
{#if page.url.searchParams.get('2fa') === 'on'}<p class="alert ok" role="status">Two-factor sign-in is on. You will be asked for a code from your app each time you sign in.</p>{/if}

<div class="grid2">
	{#if data.roll !== null}<a class="stat link" href="/roll"><div class="lbl">On the roll today</div><div class="v">{data.roll}</div></a>{/if}
	{#if data.bulletin}<a class="stat link" href="/reports#bulletin"><div class="lbl">Birthdays in {monthName(data.month)}</div><div class="v">{data.bulletin.birthdays.length}</div></a>{/if}
	{#if data.needsBaptism !== null}<a class="stat link" href="/spiritual"><div class="lbl">Needs baptism here</div><div class="v">{data.needsBaptism}</div></a>{/if}
	{#if data.giving}<a class="stat link" href="/giving"><div class="lbl">Given this year ({data.giving.units} giving units)</div><div class="v">{fmtMoney(data.giving.totalCents)}</div></a>{/if}
</div>

{#if has('giving.batch') || has('giving.entry')}
	<div class="row">
		<button class="btn primary" type="button" onclick={() => (recording = true)}>Record an offering</button>
		{#if has('giving.entry')}<button class="btn" type="button" onclick={() => (gift = true)}><Icon name="plus" size={18} />Record a gift</button>{/if}
	</div>
{:else if has('people.edit')}
	<div><a class="btn primary" href="/members/new">Add a person</a></div>
{/if}

{#if data.followUp}
	{@const f = data.followUp}
	<section aria-labelledby="fu-h">
		<h2 id="fu-h" class="sr-only">Follow-up</h2>
		<div class="grid2">
			<a class="stat link" href="/visitors?filter=stale" data-count={f.stale} data-card="stale"><div class="lbl">Visitors not contacted in {f.staleDays} days</div><div class="v">{f.stale}</div></a>
			<div class="stat" data-count={f.saved.count} data-card="saved">
				<div class="lbl"><a href="/visitors?filter=saved">Saved but not yet baptized</a></div>
				<div class="v">{f.saved.count}</div>
				{#if f.saved.people.length}<ul class="plain small">{#each f.saved.people as p}<li><a href="/members/{p.id}">{p.name}</a></li>{/each}</ul>{/if}
			</div>
			{#if f.mine}<a class="stat link" href="/visitors?filter=mine" data-count={f.mine.count} data-card="mine"><div class="lbl">My follow-ups</div><div class="v">{f.mine.count}</div>{#if f.mine.overdue}<div class="small" style="color: var(--rk)">{f.mine.overdue} overdue</div>{/if}</a>{/if}
		</div>
	</section>
{/if}

{#if data.recent.length}
	<Section title="Recent changes" icon="clock" tint="gy">
		<ul class="plain">
			{#each data.recent as r}
				<li><span class="muted small">{fmtDateTime(r.at)}</span> {r.userName ?? 'System'} {r.action === 'move' ? 'moved' : r.action + 'd'} a {ENTITY[r.entity] ?? r.entity}{#if r.entity === 'person' && r.action !== 'delete'} (<a href="/members/{r.entityId}">open</a>){/if}</li>
			{/each}
		</ul>
	</Section>
{/if}

<StartBatch bind:open={recording} />
{#if has('giving.entry')}<RecordGift bind:open={gift} />{/if}

<style>
	.link { text-decoration: none; color: inherit; }
	.link:hover { border-color: var(--pr); }
	.plain { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 6px; }
</style>
