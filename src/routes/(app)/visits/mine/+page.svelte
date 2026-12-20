<script lang="ts">
	/**
	 * My visits, for a phone: my stops and my teams' stops, grouped by overdue, tonight, this week and
	 * later. Each stop has Directions, a tap-to-call number, why we are going, the last visit, and Record
	 * visit. Never pastoral notes or giving; salvation and baptism only with spiritual.view (the server
	 * leaves them out otherwise).
	 */
	import { onMount } from 'svelte';
	import { fmtDate } from '#lib/format';
	import Icon from '#lib/components/Icon.svelte';
	import PrintVisitSheets from '#lib/components/PrintVisitSheets.svelte';

	let { data } = $props();
	const ORDER = ['scanned', 'overdue', 'tonight', 'week', 'later'] as const;
	let groups = $derived(ORDER.map((b) => ({ b, label: data.labels[b], stops: data.stops.filter((s) => s.bucket === b) })).filter((g) => g.stops.length));

	/** Directions open the phone's own maps: a geo: link on Android, Apple Maps on iPhone and iPad, Google Maps elsewhere. */
	let platform = $state<'android' | 'ios' | 'other'>('other');
	onMount(() => {
		const ua = navigator.userAgent;
		platform = /Android/i.test(ua) ? 'android' : /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'ios' : 'other';
	});
	function directions(address: string[]) {
		const q = encodeURIComponent(address.join(', '));
		if (platform === 'android') return `geo:0,0?q=${q}`;
		if (platform === 'ios') return `https://maps.apple.com/?q=${q}`;
		return `https://www.google.com/maps/search/?api=1&query=${q}`;
	}
	const telOf = (phone: string) => 'tel:' + phone.replace(/^(Mobile|Home)\s+/, '').replace(/[^0-9+]/g, '');
	const phoneText = (phone: string) => phone.replace(/^(Mobile|Home)\s+/, '');
</script>

<svelte:head><title>My visits · MannaScript</title></svelte:head>
<div class="spread page-head">
	<div><h1>My visits</h1><p>Stops assigned to you and your team.</p></div>
	{#if data.canPrint && data.stops.length}<PrintVisitSheets people={data.stops.flatMap((s) => s.people.map((p) => p.personId))} />{/if}
</div>

{#if !data.stops.length}
	<p class="empty">Nothing is assigned to you right now.</p>
{/if}

{#each groups as g (g.b)}
	<h2 class="bucket" class:late={g.b === 'overdue'}>{g.label} <span class="n">{g.stops.length}</span></h2>
	<ul class="stops">
		{#each g.stops as s (s.key)}
			{@const first = s.people[0]}
			<li class="stop" data-testid="stop" id="stop-{first.personId}">
				<div class="top">
					<div>
						<h3>{s.names}</h3>
						{#if first.household.length > s.people.length}<p class="small muted">Household: {first.household.map((h) => h.name.split(' ')[0] + (h.age !== null && h.age < 18 ? ` (${h.age})` : '')).join(', ')}</p>{/if}
					</div>
					{#if s.due}<span class="due" class:late={s.bucket === 'overdue'}>{s.bucket === 'overdue' ? 'Due ' : ''}{fmtDate(s.due)}</span>{/if}
				</div>
				<p class="why"><strong>{first.reason}</strong>{#if first.assignment}{': '}{first.assignment}{/if}{#if s.assignedToTeam}<span class="small muted"> · {s.assignedToTeam}</span>{/if}</p>
				{#if first.address.length}<p class="addr">{first.address.join(', ')}</p>{/if}
				<div class="acts">
					{#if first.address.length}<a class="btn big" href={directions(first.address)} target="_blank" rel="noopener noreferrer"><Icon name="pin" size={20} />Directions</a>{/if}
					{#each first.phones as ph (ph)}<a class="btn big" href={telOf(ph)}>Call {phoneText(ph)}</a>{/each}
				</div>
				{#if first.lastVisit}
					<p class="small">Last visit {fmtDate(first.lastVisit.date)}{first.lastVisit.workers ? ` by ${first.lastVisit.workers}` : ''}: {first.lastVisit.outcomes}</p>
					{#if first.lastVisit.note}<p class="small note">{first.lastVisit.note}</p>{/if}
				{:else}<p class="small muted">Not visited yet{first.firstVisit ? `; first came ${fmtDate(first.firstVisit)}` : ''}.</p>{/if}
				{#if first.notes}<p class="small note">{first.notes}</p>{/if}
				{#each s.people as p (p.personId)}{#if p.spiritual}<p class="small muted" data-testid="spiritual">{s.people.length > 1 ? `${p.name.split(' ')[0]}: ` : ''}{p.spiritual}</p>{/if}{/each}
				<div class="acts">
					{#each s.people as p (p.personId)}<a class="btn primary big" href="/visits/new?person={p.personId}&back=/visits/mine">Record visit{s.people.length > 1 ? `: ${p.name.split(' ')[0]}` : ''}</a>{/each}
				</div>
			</li>
		{/each}
	</ul>
{/each}

<style>
	.empty { font-size: 1.125rem; padding: 1.5rem 0; }
	.bucket { font-size: 1.125rem; margin: 1.5rem 0 .5rem; display: flex; align-items: center; gap: .5rem; }
	.bucket.late { color: var(--rk); }
	.bucket .n { font-size: .875rem; font-weight: 700; background: var(--nvb); color: var(--nv); border-radius: 999px; padding: 0 .5rem; }
	.stops { list-style: none; margin: 0; padding: 0; display: grid; gap: .875rem; }
	.stop { background: var(--sf); border: 1px solid var(--ln); border-radius: var(--r-card, 1rem); padding: 1rem; display: grid; gap: .5rem; }
	.top { display: flex; justify-content: space-between; gap: .75rem; align-items: flex-start; }
	h3 { margin: 0; font-size: 1.25rem; }
	.due { font-size: .9375rem; font-weight: 700; white-space: nowrap; }
	.due.late { color: var(--rk); }
	.why, .addr { margin: 0; font-size: 1.0625rem; }
	.addr { font-weight: 600; }
	.note { white-space: pre-wrap; border-left: 3px solid var(--ln); padding-left: .625rem; margin: 0; }
	.acts { display: flex; flex-wrap: wrap; gap: .5rem; }
	.btn.big { min-height: 48px; font-size: 1rem; flex: 1 1 10rem; justify-content: center; }
	p { margin: 0; }
</style>
