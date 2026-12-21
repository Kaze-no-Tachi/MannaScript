<script lang="ts">
	import TwoFactorRisk from '#lib/components/TwoFactorRisk.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Section from '#lib/components/Section.svelte';
	import { page } from '$app/state';
	import { fmtDate, fmtDateTime, fmtMoney, monthName } from '#lib/format';
	import StartBatch from '#lib/components/StartBatch.svelte';
	import RecordGift from '#lib/components/RecordGift.svelte';
	import { changeText, shortServiceName } from '#lib/attendance';
	let recording = $state(false);
	let gift = $state(false);
	let { data } = $props();
	const has = (p: string) => (data.me.perms as string[]).includes(p);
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
	{#if data.attendance}
		{@const at = data.attendance}
		<a class="stat link" href="/attendance/report" data-testid="last-sunday">
			<div class="lbl">Last Sunday, {fmtDate(at.date)}</div>
			<div class="att">Last Sunday: {at.items.map((i) => `${i.total} ${shortServiceName(i.name)}`).join(', ')}</div>
			{#if at.items.some((i) => i.previous !== null)}<div class="small muted">From the week before: {at.items.filter((i) => i.previous !== null).map((i) => `${shortServiceName(i.name)} ${changeText(i.total, i.previous)}`).join(', ')}</div>{/if}
		</a>
	{/if}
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

{#snippet countCard(key: string, label: string, href: string, count: number, people: { id: string; name: string }[], zero: string, note = '')}
	<!-- Every count card: up to five names, each a link, then See all; a zero says what it means. -->
	<div class="stat" data-count={count} data-card={key}>
		<div class="lbl"><a href={href}>{label}</a></div>
		<div class="v">{count}</div>
		{#if note}<div class="small" style="color: var(--rk)">{note}</div>{/if}
		{#if count}
			<ul class="plain small">{#each people as p (p.id)}<li><a href="/members/{p.id}">{p.name}</a></li>{/each}</ul>
			<a class="small" href={href}>See all {count}</a>
		{:else}<p class="small muted">{zero}</p>{/if}
	</div>
{/snippet}

{#if data.followUp}
	{@const f = data.followUp}
	<section aria-labelledby="fu-h">
		<h2 id="fu-h" class="sr-only">Follow-up</h2>
		<div class="grid2">
			{@render countCard('stale', `Visitors not contacted in ${f.staleDays} days`, '/visitors?filter=stale&status=new', f.stale, f.stalePeople, 'Everyone has been contacted.')}
			{@render countCard('saved', 'Saved but not yet baptized', '/visitors?filter=saved', f.saved.count, f.saved.people, 'No one is waiting for baptism.')}
			{#if f.mine}{@render countCard('mine', 'My follow-ups', '/visits/mine', f.mine.count, f.mine.people, 'Nothing assigned to you.', f.mine.overdue ? `${f.mine.overdue} overdue` : '')}{/if}
		</div>
	</section>
{/if}

{#if data.recent.length}
	<Section title="Recent changes" icon="clock" tint="gy">
		<ul class="plain">
			{#each data.recent as r}
				<li data-testid="recent"><span class="muted small">{fmtDateTime(r.at)}</span> {r.userName ?? 'System'} {r.verb} {#if r.href}<a href={r.href}>{r.name}</a>{:else}{r.name}{/if}</li>
			{/each}
		</ul>
	</Section>
{/if}

<StartBatch bind:open={recording} />
{#if has('giving.entry')}<RecordGift bind:open={gift} />{/if}

<style>
	.link { text-decoration: none; color: inherit; }
	.link:hover { border-color: var(--pr); }
	.att { font-size: 1.25rem; font-weight: 800; margin-top: .25rem; font-variant-numeric: tabular-nums; }
	.plain { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 6px; }
</style>
