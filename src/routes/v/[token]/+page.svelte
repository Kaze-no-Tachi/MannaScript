<script lang="ts">
	/**
	 * A visitation worker's stops for tonight, from a visit link. Only name, address and directions, phone,
	 * why, and the household's first names. A report sent from here waits for a leader to approve it.
	 */
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { OUTCOMES, OUTCOME_LABEL } from '#lib/visitation';

	let { data, form } = $props();
	let open = $state<string | null>(null);
	let sent = $state<string[]>([]);
	$effect.pre(() => {
		sent = [...(data.view?.reported ?? [])];
	});
	$effect(() => {
		if (form && 'sent' in form && form.sent && !sent.includes(form.sent)) {
			sent = [...sent, form.sent];
			open = null;
		}
	});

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
	const todayIso = (() => {
		const d = new Date();
		return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
	})();
	let saved = $state<Record<string, boolean>>({});
</script>

<svelte:head>
	<title>Your visits</title>
	<meta name="robots" content="noindex, nofollow" />
	<meta name="referrer" content="no-referrer" />
</svelte:head>

<main class="link">
	{#if data.view}
		{#if data.myVisits}<p class="small"><a href={data.myVisits}>Open in My visits</a></p>{/if}
		<h1>Your visits</h1>
		<p class="muted">{#if data.view.worker}For {data.view.worker}. {/if}This link works until {new Date(data.view.expiresAt).toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit' })}.</p>
		<ul class="stops">
			{#each data.view.stops as s (s.personId)}
				<li class="stop" data-testid="link-stop">
					<h2>{s.name}</h2>
					{#if s.householdFirstNames.length > 1}<p class="small muted">Household: {s.householdFirstNames.join(', ')}</p>{/if}
					<p><strong>{s.why}</strong></p>
					{#if s.address.length}<p class="addr">{s.address.join(', ')}</p>{/if}
					<div class="acts">
						{#if s.address.length}<a class="btn big" href={directions(s.address)} target="_blank" rel="noopener noreferrer">Directions</a>{/if}
						{#if s.phone}<a class="btn big" href="tel:{s.phone.replace(/[^0-9+]/g, '')}">Call {s.phone}</a>{/if}
					</div>
					{#if sent.includes(s.personId)}
						<p class="alert ok" role="status" data-testid="report-sent">Report sent. Your visitation leader will look it over.</p>
					{:else if open === s.personId}
						<form method="POST" action="?/report" use:enhance class="report">
							{#if form && 'error' in form && form.personId === s.personId}<p class="alert error" role="alert">{form.error}</p>{/if}
							<input type="hidden" name="personId" value={s.personId} />
							{#if !data.view.worker}<div class="field"><label for="who-{s.personId}">Your name</label><input id="who-{s.personId}" name="reporterName" required autocomplete="name" /></div>{/if}
							<fieldset>
								<legend>What happened?</legend>
								<div class="ticks">
									{#each OUTCOMES as o (o)}<label class="tick"><input type="checkbox" name="outcomes" value={o} onchange={(e) => o === 'saved' && (saved[s.personId] = (e.currentTarget as HTMLInputElement).checked)} /> {OUTCOME_LABEL[o]}</label>{/each}
								</div>
							</fieldset>
							{#if saved[s.personId]}<div class="field"><label for="led-{s.personId}">Led to the Lord by</label><input id="led-{s.personId}" name="ledBy" value={data.view.worker ?? ''} /></div>{/if}
							<div class="field"><label for="date-{s.personId}">Date</label><input id="date-{s.personId}" name="visitDate" type="date" value={todayIso} /></div>
							<div class="field"><label for="others-{s.personId}">Who else went</label><input id="others-{s.personId}" name="others" autocomplete="off" /></div>
							<div class="field"><label for="note-{s.personId}">Note</label><textarea id="note-{s.personId}" name="note" rows="3"></textarea></div>
							<div class="field"><label for="next-{s.personId}">Next step</label><input id="next-{s.personId}" name="nextStep" placeholder="for example Call before Sunday" /></div>
							<div class="field"><label for="due-{s.personId}">By</label><input id="due-{s.personId}" name="nextStepDue" type="date" /></div>
							<div class="acts"><button class="btn" type="button" data-close onclick={() => (open = null)}>Cancel</button><button class="btn primary big" type="submit">Send report</button></div>
						</form>
					{:else}
						<div class="acts"><button class="btn primary big" type="button" onclick={() => (open = s.personId)}>Report this visit</button></div>
					{/if}
				</li>
			{:else}
				<li class="muted">No stops on this link.</li>
			{/each}
		</ul>
	{/if}
</main>

<style>
	.link { max-width: 40rem; margin: 0 auto; padding: 1.25rem 1rem 3rem; }
	h1 { font-size: 1.5rem; margin: 0 0 .25rem; }
	.stops { list-style: none; margin: 1rem 0 0; padding: 0; display: grid; gap: .875rem; }
	.stop { background: var(--sf); border: 1px solid var(--ln); border-radius: 1rem; padding: 1rem; display: grid; gap: .5rem; }
	.stop h2 { font-size: 1.25rem; margin: 0; }
	.stop p { margin: 0; }
	.addr { font-weight: 600; font-size: 1.0625rem; }
	.acts { display: flex; flex-wrap: wrap; gap: .5rem; }
	.btn.big { min-height: 48px; font-size: 1rem; flex: 1 1 10rem; justify-content: center; }
	.report { display: grid; gap: .75rem; border-top: 1px solid var(--ln); padding-top: .75rem; }
	.ticks { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; }
	.tick { display: flex; align-items: center; gap: 10px; min-height: 48px; padding: 0 12px; border: 1.5px solid var(--fb); border-radius: var(--r-ctl); background: var(--sf); font-size: 1rem; }
	.tick input { width: 22px; height: 22px; }
	.field { max-width: none; }
	.field input, .field textarea { min-height: 48px; font-size: 1rem; }
</style>
