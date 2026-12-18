<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import Avatar from '$lib/components/Avatar.svelte';
	import StatusChip from '$lib/components/StatusChip.svelte';
	import Modal from '$lib/components/Modal.svelte';
	import PhotoCrop from '$lib/components/PhotoCrop.svelte';
	import { EVENT_LABEL, RECEIVED_TYPES, DISMISSED_TYPES, ROLE_LABEL, STATUS_LABEL } from '$lib/churchbook';
	import { fmtDate, fmtDateTime } from '$lib/format';
	import { call } from '$lib/api';
	import { OUTCOME_LABEL, SOURCE_LABEL } from '$lib/visitation';
	import GivingPanel from '$lib/components/GivingPanel.svelte';
	import Section from '$lib/components/Section.svelte';

	let { data } = $props();
	let p = $derived(data.person);
	let name = $derived(`${p.preferredName ?? p.firstName} ${p.lastName}`);
	let open = $state<'' | 'event' | 'spiritual' | 'link' | 'move' | 'photo' | 'note'>('');
	let error = $state('');
	let busy = $state(false);
	let eventType = $state('received_experience_baptism');
	let spiritualType = $state<'salvation' | 'baptism'>('salvation');
	let elsewhere = $state(false);
	let receivedByLetter = $derived(data.events.some((e) => e.type === 'received_letter'));
	let linkQuery = $state('');
	let linkResults = $state<{ id: string; firstName: string; lastName: string }[]>([]);
	let linkTarget = $state('');

	let rollEvents = $derived(data.events);
	let memberSince = $derived(data.status === 'member' || data.status === 'non_resident_member' ? data.events.find((e) => e.type.startsWith('received_'))?.eventDate : null);
	let letterEvent = $derived(data.events.find((e) => e.type === 'dismissed_letter'));
	let salvation = $derived(data.spiritual?.filter((s) => s.type === 'salvation') ?? []);
	let baptisms = $derived(data.spiritual?.filter((s) => s.type === 'baptism') ?? []);
	let address = $derived(
		p.address1
			? { lines: [p.address1, p.address2, [p.city, [p.state, p.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ')], from: false }
			: data.household?.address1
				? { lines: [data.household.address1, data.household.address2, [data.household.city, [data.household.state, data.household.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ')], from: true }
				: null
	);
	let otherFamily = $derived(data.relationships.filter((r) => !r.sameHousehold));

	function show(which: typeof open) {
		error = '';
		open = which;
	}
	async function act(fn: () => Promise<unknown>) {
		error = '';
		busy = true;
		try {
			await fn();
			open = '';
			await invalidateAll();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			busy = false;
		}
	}
	const val = (fd: FormData, k: string) => String(fd.get(k) ?? '');
	function addEvent(e: SubmitEvent) {
		e.preventDefault();
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		act(() => call('POST', `/api/v1/people/${p.id}/membership-events`, { type: eventType, eventDate: val(fd, 'eventDate'), church: val(fd, 'church'), businessMeetingDate: val(fd, 'meeting'), notes: val(fd, 'notes') }));
	}
	function removeEvent(id: string) {
		if (confirm('Remove this entry from the church book? The change is kept in the history.')) act(() => call('DELETE', `/api/v1/membership-events/${id}`));
	}
	function addSpiritual(e: SubmitEvent) {
		e.preventDefault();
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		act(() => call('POST', `/api/v1/people/${p.id}/spiritual-records`, { type: spiritualType, eventDate: val(fd, 'date'), place: val(fd, 'place'), byWhom: val(fd, 'byWhom'), elsewhere: fd.get('elsewhere') === 'on', accepted: fd.get('elsewhere') === 'on' ? fd.get('accepted') === 'yes' : null, notes: val(fd, 'notes') }));
	}
	async function findPeople() {
		if (linkQuery.trim().length < 2) return;
		const all = await call<{ id: string; firstName: string; lastName: string }[]>('GET', `/api/v1/people?q=${encodeURIComponent(linkQuery)}&limit=20`);
		linkResults = all.filter((x) => x.id !== p.id);
	}
	function addLink(e: SubmitEvent) {
		e.preventDefault();
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		// "They are my <kind>" is stored as "they are <kind> of me".
		act(() => call('POST', '/api/v1/relationships', { personId: linkTarget, relatedPersonId: p.id, kind: val(fd, 'kind') }));
	}
	function removeLink(id: string) {
		if (confirm('Remove this family link?')) act(() => call('DELETE', `/api/v1/relationships/${id}`));
	}
	function move(e: SubmitEvent) {
		e.preventDefault();
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		act(() => call('POST', `/api/v1/people/${p.id}/move`, { householdId: val(fd, 'householdId'), householdRole: val(fd, 'role'), date: val(fd, 'date') || undefined }));
	}
	function savePhoto(blob: Blob) {
		const fd = new FormData();
		fd.set('photo', blob, 'photo.jpg');
		return act(() => call('POST', `/api/v1/people/${p.id}/photo`, fd));
	}
	function addNote(e: SubmitEvent) {
		e.preventDefault();
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		act(() => call('POST', `/api/v1/people/${p.id}/pastoral-notes`, { body: val(fd, 'body') }));
	}
</script>

<svelte:head><title>{name} · MannaScript</title></svelte:head>

<a class="back" href="/members">Back to Members</a>
{#if page.url.searchParams.has('added')}<p class="alert ok" role="status">{name} was added.{#if data.can.edit} Record how they were received with “Record an event”.{/if}</p>{/if}

<div class="head-card">
	{#if data.can.edit}
		<button class="photo-btn" type="button" onclick={() => show('photo')} aria-label="Change photo"><Avatar photoKey={p.photoKey} first={p.preferredName ?? p.firstName} last={p.lastName} size="lg" alt={name} /></button>
	{:else}
		<Avatar photoKey={p.photoKey} first={p.preferredName ?? p.firstName} last={p.lastName} size="lg" alt={name} />
	{/if}
	<div class="who">
		<h1>{name}</h1>
		<div class="pills">
			<StatusChip status={data.status} />
			{#if memberSince}<span class="chip good">Member since {fmtDate(memberSince)}</span>{/if}
			{#if data.household}<span class="chip neutral">{data.household.name}</span>{/if}
			{#if p.birthDate}<span class="chip neutral">Born {fmtDate(p.birthDate)}</span>{/if}
		</div>
	</div>
	<div class="acts">
		{#if data.can.edit}<a class="btn" href="/members/{p.id}/edit">Edit</a>{/if}
		{#if letterEvent}
			<a class="btn" href="/api/v1/pdf/letter-of-transfer/{letterEvent.id}" target="_blank" rel="noopener">Letter of transfer</a>
		{:else if data.can.edit}
			<button class="btn" type="button" aria-disabled="true" title="Record a dismissal by letter first" onclick={() => { eventType = 'dismissed_letter'; show('event'); }}>Letter of transfer</button>
		{/if}
		{#if data.givingUnit && !data.giving}<a class="btn" href="/giving/{data.givingUnit.id}">Giving unit{data.givingUnit.envelopeNumber ? ` #${data.givingUnit.envelopeNumber}` : ''}</a>{/if}
		{#if data.can.edit && ['attender', 'visitor', 'prospect'].includes(data.status)}<a class="btn" href="/members/{p.id}/join">Join</a>{/if}
		{#if data.can.edit}<button class="btn primary" type="button" onclick={() => show('event')}>Record an event</button>{/if}
	</div>
</div>

<div class="cols">
	<div class="side">
		<Section title="Contact" icon="mail" tint="nv">
			{#snippet actions()}{#if data.can.edit}<a class="btn small" href="/members/{p.id}/edit">Edit</a>{/if}{/snippet}
			<div class="kv"><div class="k">Mobile</div><div class="v">{p.mobilePhone || 'None'}</div></div>
			{#if data.household?.homePhone}<div class="kv"><div class="k">Home</div><div class="v">{data.household.homePhone}</div></div>{/if}
			<div class="kv"><div class="k">Email</div><div class="v">{#if p.email}<a href="mailto:{p.email}">{p.email}</a>{:else}None{/if}</div></div>
			<div class="kv">
				<div class="k">Address</div>
				<div class="v">{#if address}{address.lines.filter(Boolean).join(', ')}{#if address.from}<div class="small muted">From the household</div>{/if}{:else}None{/if}</div>
			</div>
			{#if p.birthDate}<div class="kv"><div class="k">Birthday</div><div class="v">{fmtDate(p.birthDate)}</div></div>{/if}
			{#each data.customFields as f}
				{#if (p.custom as Record<string, unknown>)?.[f.key] !== undefined && (p.custom as Record<string, unknown>)[f.key] !== null}
					{@const v = (p.custom as Record<string, unknown>)[f.key]}
					<div class="kv"><div class="k">{f.label}</div><div class="v">{f.type === 'boolean' ? (v ? 'Yes' : 'No') : f.type === 'date' ? fmtDate(String(v)) : String(v)}</div></div>
				{/if}
			{/each}
		</Section>

		<Section title="Family" subtitle={data.household ? `${data.household.name}, ${ROLE_LABEL[p.householdRole].toLowerCase()}` : 'No household'} icon="people" tint="gn" id="family">
			{#snippet actions()}{#if data.household}<a class="btn small" href="/households/{data.household.id}">Household</a>{/if}{/snippet}
			<div class="stack" style="gap: .625rem">
				{#each data.householdMembers as m}
					<a class="rowcard" href="/members/{m.id}">
						<Avatar photoKey={m.photoKey} first={m.name} last={m.lastName} />
						<div><div class="nm">{m.name}</div><div class="small muted">{[m.relation ?? ROLE_LABEL[m.householdRole], m.householdRole === 'head' ? 'Head of household' : STATUS_LABEL[m.status]].filter(Boolean).join(' · ')}</div></div>
					</a>
				{/each}
			</div>
			{#if otherFamily.length}
				<p class="lbl" style="margin-top: 1.125rem">Other households</p>
				<div class="stack" style="gap: .625rem; margin-top: .5rem">
					{#each otherFamily as r}
						<div class="rowcard">
							<Avatar photoKey={r.photoKey} first={r.name} last={r.name.split(' ').at(-1)} />
							<div style="flex: 1"><a class="nm" href="/members/{r.personId}" style="text-decoration: none">{r.name}</a><div class="small muted">{r.label}{r.householdName ? ` · ${r.householdName}` : ''}</div></div>
							{#if data.can.edit}<button class="linkbtn small" type="button" onclick={() => removeLink(r.id)} aria-label="Remove link to {r.name}">Remove</button>{/if}
						</div>
					{/each}
				</div>
			{/if}
			{#if data.relationships.some((r) => r.sameHousehold) && data.can.edit}
				<details class="mo" style="margin-top: 1rem"><summary><span class="cv" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M9 6l6 6-6 6" /></svg></span>Links within the household</summary>
					<div class="mo-body">
						{#each data.relationships.filter((r) => r.sameHousehold) as r}
							<div class="row" style="justify-content: space-between; margin-top: 6px"><span>{r.name}: {r.label}</span><button class="linkbtn small" type="button" onclick={() => removeLink(r.id)}>Remove</button></div>
						{/each}
					</div>
				</details>
			{/if}
			{#if data.history.length > 1}
				<details class="mo" style="margin-top: 1rem"><summary><span class="cv" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M9 6l6 6-6 6" /></svg></span>Earlier households</summary>
					<div class="mo-body">{#each data.history.filter((h) => h.endDate) as h}<div>{h.name}: {fmtDate(h.startDate)} to {fmtDate(h.endDate)}</div>{/each}</div>
				</details>
			{/if}
			{#if data.can.edit}
				<div class="row" style="margin-top: 1.125rem">
					<button class="btn small" type="button" onclick={() => show('link')}>Add family link</button>
					<button class="btn small" type="button" onclick={() => show('move')}>Move to another household</button>
				</div>
			{/if}
		</Section>

		{#if data.giving}<GivingPanel panel={data.giving} />{/if}
	</div>

	<div class="main">
		<Section title="Church book" subtitle="Membership events, newest first" icon="book" tint="gn" id="church-book">
			{#snippet actions()}{#if data.can.edit}<button class="btn small" type="button" onclick={() => show('event')}>Record an event</button>{/if}{/snippet}
			{#each rollEvents as ev, i}
				<div class="ev">
					<div class="rail"><div class="dot" class:good={ev.type.startsWith('received_')} class:off={!ev.type.startsWith('received_')}></div>{#if i < rollEvents.length - 1}<div class="line"></div>{/if}</div>
					<div class="body">
						<div class="row" style="justify-content: space-between">
							<div class="evt">{EVENT_LABEL[ev.type]}</div>
							{#if data.can.edit}<button class="linkbtn small" type="button" onclick={() => removeEvent(ev.id)} aria-label="Remove {EVENT_LABEL[ev.type]}">Remove</button>{/if}
						</div>
						<div class="evd">{fmtDate(ev.eventDate)}{#if ev.church}{' · '}{ev.type.startsWith('received') ? 'From' : ev.type === 'letter_requested' ? 'From' : 'To'} {ev.church}{/if}{#if ev.notes}{' · '}{ev.notes}{/if}</div>
						{#if ev.businessMeetingDate}<div class="small muted">Voted at the business meeting of {fmtDate(ev.businessMeetingDate)}</div>{/if}
						{#if ev.type === 'dismissed_letter'}<a class="small" href="/api/v1/pdf/letter-of-transfer/{ev.id}" target="_blank" rel="noopener">Letter of transfer (PDF)</a>{/if}
					</div>
				</div>
			{:else}
				<p class="muted">Nothing recorded yet.{#if data.can.edit}{' '}Use “Record an event” when they are received.{/if}</p>
			{/each}
		</Section>

		{#if data.spiritual}
			<Section title="Spiritual records" subtitle="Salvation and baptism" icon="water" tint="gd">
				{#snippet actions()}{#if data.can.spiritualEdit}<button class="btn small" type="button" onclick={() => show('spiritual')}>Add</button>{/if}{/snippet}
				<div class="grid2">
					<div class="rec">
						<p class="lbl">Salvation</p>
						{#each salvation as s}
							<div class="big">{fmtDate(s.eventDate, 'Date not known')}</div>
							{#if s.place}<div>{s.place}</div>{/if}
							{#if s.byWhom}<div class="small muted">Led to the Lord by {s.byWhom}</div>{/if}
						{:else}<div class="muted">Not recorded</div>{/each}
					</div>
					<div class="rec">
						<p class="lbl">Baptism</p>
						{#each baptisms as b}
							<div class="big">{fmtDate(b.eventDate, 'Date not known')}{#if b.elsewhere && !b.accepted}{' '}<span class="chip warn">Needs baptism here</span>{/if}</div>
							{#if b.place}<div>{b.place}</div>{/if}
							{#if b.byWhom}<div class="small muted">Baptized by {b.byWhom}</div>{/if}
							{#if b.elsewhere}
								<div class="small muted">At another church{b.accepted ? ', accepted' : ', not accepted'}{#if data.can.spiritualEdit}{' · '}<button class="linkbtn small" type="button" onclick={() => act(() => call('PATCH', `/api/v1/spiritual-records/${b.id}`, { accepted: !b.accepted }))}>{b.accepted ? 'Needs baptism here' : 'Accept this baptism'}</button>{/if}</div>
							{/if}
						{:else}<div class="muted">Not recorded</div>{/each}
					</div>
				</div>
			</Section>
		{/if}

		<Section title="Visits" subtitle={p.followUpStep ? `Next step: ${p.followUpStep}${p.followUpDue ? `, due ${fmtDate(p.followUpDue)}` : ''}` : 'Newest first'} icon="walk" tint="nv">
			{#snippet actions()}{#if data.can.visit}<a class="btn small" href="/visits/new?person={p.id}">Record a visit</a>{/if}{/snippet}
			{#each data.visits as v (v.id)}
				<div class="visit">
					<div class="row" style="gap: 6px">
						<strong>{fmtDate(v.visitDate)}</strong>
						{#each v.outcomes as o}<span class="chip {o === 'saved' ? 'good' : 'neutral'}">{OUTCOME_LABEL[o as keyof typeof OUTCOME_LABEL] ?? o}</span>{/each}
						{#if v.assurance}<span class="chip neutral">Profession of assurance</span>{/if}
					</div>
					<div class="small muted">{SOURCE_LABEL[v.source as keyof typeof SOURCE_LABEL] ?? v.source}{#if (v.workers as { name: string }[]).length}{' · '}{(v.workers as { name: string }[]).map((w) => w.name).join(', ')}{/if}{#if v.householdVisit}{' · '}household visit{/if}</div>
					{#if v.note}<div style="white-space: pre-wrap; margin-top: 4px">{v.note}</div>{/if}
					{#if v.nextStep}<div class="small" style="margin-top: 4px">Next step: {v.nextStep}{#if v.nextStepDue}, due {fmtDate(v.nextStepDue)}{/if}{#if v.assignedToName}{' · '}{v.assignedToName}{/if}</div>{/if}
				</div>
			{:else}
				<p class="muted">No visits recorded.</p>
			{/each}
		</Section>

		<Section title="Pastoral notes" subtitle={data.pastoral ? 'Only the pastoral note roles can read these' : 'Locked'} icon="lock" tint="rk">
			{#snippet actions()}{#if data.pastoral && data.can.pastoralEdit}<button class="btn small" type="button" onclick={() => show('note')}>Add a note</button>{/if}{/snippet}
			{#if data.pastoral}
				<div class="stack" style="gap: .625rem">
					{#each data.pastoral as n}<div class="note"><div class="small muted">{fmtDateTime(n.createdAt)}</div><div style="white-space: pre-wrap">{n.body}</div></div>{:else}<p class="muted">No notes.</p>{/each}
				</div>
			{:else}
				<p class="muted">Only the Pastor role can see these notes.</p>
			{/if}
		</Section>

		{#if data.lastChanged}
			<Section title="History" subtitle="Last changed {fmtDate(new Date(data.lastChanged.at).toISOString().slice(0, 10))} by {data.lastChanged.userName ?? 'the system'}" icon="clock" tint="gy" open={false}>
				{#if data.can.history}<a class="btn small" href="/members/{p.id}/history">View history</a>{:else}<p class="muted">Ask the clerk for the change history.</p>{/if}
			</Section>
		{/if}
	</div>
</div>

<Modal icon="book" tint="gn" open={open === 'event'} onclose={() => (open = '')} title="Record an event" subtitle="Adds a dated entry to {name}'s church book.">
	<form onsubmit={addEvent}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<fieldset>
			<legend>What happened</legend>
			<div class="choicegrid">
				{#each [...RECEIVED_TYPES, ...DISMISSED_TYPES, 'letter_requested'] as t}
					<label class="choice"><input type="radio" name="evtype" value={t} bind:group={eventType} /> {EVENT_LABEL[t]}</label>
				{/each}
			</div>
		</fieldset>
		<div class="form-grid">
			<div class="field mid"><label for="ev-date">Date</label><input id="ev-date" name="eventDate" type="date" required /></div>
			<div class="field mid"><label for="ev-meeting">Business meeting</label><input id="ev-meeting" name="meeting" type="date" aria-describedby="ev-meeting-h" /><span class="hint" id="ev-meeting-h">Optional</span></div>
		</div>
		{#if eventType === 'received_letter' || eventType === 'dismissed_letter' || eventType === 'letter_requested'}
			<div class="field wide"><label for="ev-church">{eventType === 'dismissed_letter' ? 'To which church' : 'From which church'}</label><input id="ev-church" name="church" placeholder="for example Calvary Baptist Church, Henderson, KY" /></div>
		{/if}
		<div class="field wide"><label for="ev-notes">Note for the church book</label><input id="ev-notes" name="notes" aria-describedby="ev-notes-h" /><span class="hint" id="ev-notes-h">Optional</span></div>
		<div class="row foot"><button class="btn" type="button" onclick={() => (open = '')}>Cancel</button><button class="btn primary" type="submit" disabled={busy}>Save to the church book</button></div>
	</form>
</Modal>

<Modal icon="water" tint="gd" open={open === 'spiritual'} onclose={() => (open = '')} title="Add a spiritual record">
	<form onsubmit={addSpiritual}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<div class="field"><label for="sp-type">Record</label><select id="sp-type" bind:value={spiritualType}><option value="salvation">Salvation</option><option value="baptism">Baptism</option></select></div>
		<div class="form-grid">
			<div class="field"><label for="sp-date">Date</label><input id="sp-date" name="date" type="date" /></div>
			<div class="field"><label for="sp-place">{spiritualType === 'baptism' ? 'Church' : 'Place (service, visitation, home)'}</label><input id="sp-place" name="place" /></div>
			<div class="field"><label for="sp-by">{spiritualType === 'baptism' ? 'Baptized by' : 'Led to the Lord by'}</label><input id="sp-by" name="byWhom" /></div>
		</div>
		{#if spiritualType === 'baptism'}
			<label class="checkbox"><input type="checkbox" name="elsewhere" bind:checked={elsewhere} /> Baptized at another church</label>
			{#if elsewhere}
				<div role="radiogroup" aria-label="Is this baptism accepted?" class="stack" style="gap: 6px">
					<label class="checkbox"><input type="radio" name="accepted" value="yes" checked={receivedByLetter} /> Accepted (a church of like faith)</label>
					<label class="checkbox"><input type="radio" name="accepted" value="no" checked={!receivedByLetter} /> Needs baptism here</label>
				</div>
			{/if}
		{/if}
		<div class="field"><label for="sp-notes">Notes (optional)</label><textarea id="sp-notes" name="notes"></textarea></div>
		<button class="btn primary" type="submit" disabled={busy}>Save</button>
	</form>
</Modal>

<Modal icon="people" tint="nv" open={open === 'link'} onclose={() => (open = '')} title="Add a family link">
	<form onsubmit={addLink}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<div class="field"><label for="ln-q">Find the person</label><input id="ln-q" bind:value={linkQuery} oninput={findPeople} placeholder="Type a name" autocomplete="off" /></div>
		<div class="field">
			<label for="ln-who">Person</label>
			<select id="ln-who" bind:value={linkTarget} required><option value="">Choose…</option>{#each linkResults as r}<option value={r.id}>{r.firstName} {r.lastName}</option>{/each}</select>
		</div>
		<div class="field">
			<label for="ln-kind">They are {name}'s</label>
			<select id="ln-kind" name="kind"><option value="spouse">Spouse</option><option value="parent">Parent</option><option value="child">Child</option><option value="sibling">Brother or sister</option><option value="grandparent">Grandparent</option><option value="grandchild">Grandchild</option><option value="guardian">Guardian</option><option value="ward">Ward</option></select>
		</div>
		<button class="btn primary" type="submit" disabled={busy || !linkTarget}>Add link</button>
	</form>
</Modal>

<Modal icon="home" tint="nv" open={open === 'move'} onclose={() => (open = '')} title="Move to another household">
	<form onsubmit={move}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<p class="muted">For a marriage or leaving home. Where they lived before is kept. To start a new household, <a href="/households?new=1">add the household</a> first.</p>
		<div class="field"><label for="mv-h">New household</label><select id="mv-h" name="householdId" required><option value="">Choose…</option>{#each data.households.filter((h) => h.id !== data.household?.id) as h}<option value={h.id}>{h.name}</option>{/each}</select></div>
		<div class="form-grid">
			<div class="field"><label for="mv-role">Role there</label><select id="mv-role" name="role"><option value="head">Head</option><option value="spouse">Spouse</option><option value="child">Child</option><option value="other">Other</option></select></div>
			<div class="field"><label for="mv-date">Moved on</label><input id="mv-date" name="date" type="date" /></div>
		</div>
		<button class="btn primary" type="submit" disabled={busy}>Move</button>
	</form>
</Modal>

<Modal icon="person" tint="nv" open={open === 'photo'} onclose={() => (open = '')} title="Photo">
	{#if error}<p class="alert error" role="alert">{error}</p>{/if}
	<PhotoCrop onsave={savePhoto} saving={busy} />
	{#if p.photoKey}<button class="btn danger" type="button" style="margin-top: 12px" onclick={() => act(() => call('DELETE', `/api/v1/people/${p.id}/photo`))}>Remove photo</button>{/if}
</Modal>

<Modal icon="lock" tint="rk" open={open === 'note'} onclose={() => (open = '')} title="Pastoral note">
	<form onsubmit={addNote}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<div class="field"><label for="note-body">Note</label><textarea id="note-body" name="body" required rows="6"></textarea></div>
		<p class="small muted">Only roles with pastoral note access can read this. It never appears in exports.</p>
		<button class="btn primary" type="submit" disabled={busy}>Save note</button>
	</form>
</Modal>

<style>
	.photo-btn { border: 0; padding: 0; background: none; cursor: pointer; border-radius: 1.5rem; }
	.divider { border-top: 1px solid var(--ln); margin: 16px 0 12px; }
	.ev { display: flex; gap: 14px; }
	.rail { display: flex; flex-direction: column; align-items: center; }
	.dot { width: 12px; height: 12px; border-radius: 50%; margin-top: 4px; background: var(--mu); }
	.dot.good { background: var(--ok); }
	.line { flex: 1; width: 2px; background: var(--ln); margin: 4px 0; }
	.body { padding-bottom: 20px; flex: 1; }
	.evt { font-size: 1.0625rem; font-weight: 700; }
	.evd { font-size: 1rem; color: var(--t2); margin-top: 2px; }
	.rec { background: var(--sf2); border-radius: .875rem; padding: 1rem; }
	.big { font-size: 1.0625rem; font-weight: 700; }
	.visit { border-top: 1px solid var(--ln); padding: .75rem 0; }
	.visit:first-of-type { border-top: 0; padding-top: 0; }
	.choicegrid { display: grid; grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr)); gap: .5rem; }
	.note { background: var(--sf2); border-radius: .875rem; padding: .75rem .875rem; }
</style>
