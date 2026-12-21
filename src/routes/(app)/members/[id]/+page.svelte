<script lang="ts">
	import PrintVisitSheets from '#lib/components/PrintVisitSheets.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import Avatar from '#lib/components/Avatar.svelte';
	import StatusChip from '#lib/components/StatusChip.svelte';
	import Modal from '#lib/components/Modal.svelte';
	import PhotoCrop from '#lib/components/PhotoCrop.svelte';
	import { EVENT_LABEL, ROLE_LABEL, STATUS_LABEL } from '#lib/churchbook';
	import { fmtDate, fmtDateTime } from '#lib/format';
	import { call } from '#lib/api';
	import { OUTCOME_LABEL, SOURCE_LABEL } from '#lib/visitation';
	import GivingPanel from '#lib/components/GivingPanel.svelte';
	import Section from '#lib/components/Section.svelte';
	import RecordEvent from '#lib/components/RecordEvent.svelte';
	import DeleteSpiritual from '#lib/components/DeleteSpiritual.svelte';
	import HouseholdPicker, { type HouseholdChoice } from '#lib/components/HouseholdPicker.svelte';
	import TagEditor from '#lib/components/TagEditor.svelte';
	import SundaySchoolLine from '#lib/components/SundaySchoolLine.svelte';
	import WriteLetter from '#lib/components/WriteLetter.svelte';
	import Documents from '#lib/components/Documents.svelte';

	let { data } = $props();
	let p = $derived(data.person);
	let name = $derived(`${p.preferredName ?? p.firstName} ${p.lastName}`);
	let open = $state<'' | 'event' | 'link' | 'move' | 'photo' | 'note'>('');
	let error = $state('');
	let busy = $state(false);
	/** What Record an event opens with: nothing, a spiritual record, or Dismissed by letter. */
	let preselect = $state<'' | 'spiritual' | 'churchbook' | 'dismissed_letter'>('');
	let canRecord = $derived(data.can.edit || data.can.spiritualEdit);
	function recordEvent(pre: typeof preselect = '') {
		preselect = pre;
		editRecord = null;
		show('event');
	}
	/** The Visitation worker switch in the Visits card: saves at once (people.edit). Members and attenders only. */
	let canBeWorker = $derived(['member', 'non_resident_member', 'attender'].includes(data.status));
	let workerSaved = $state(false);
	async function setWorker(on: boolean) {
		workerSaved = false;
		try {
			await call('PATCH', `/api/v1/people/${p.id}`, { visitationWorker: on });
			workerSaved = true;
			await invalidateAll();
		} catch (e) {
			error = (e as Error).message;
		}
	}
	/** The Usher switch (admin.users): an usher can be given a pass for the head count. */
	let usherSaved = $state(false);
	async function setUsher(on: boolean) {
		usherSaved = false;
		try {
			await call('PUT', `/api/v1/people/${p.id}/usher`, { usher: on });
			usherSaved = true;
			await invalidateAll();
		} catch (e) {
			error = (e as Error).message;
		}
	}
	/** "Set up a phone in person": a one-time QR code, shown once. */
	let passQr = $state<{ url: string; qr: string; expiresAt: string } | null>(null);
	async function setUpPhone() {
		error = '';
		try {
			passQr = await call('POST', `/api/v1/people/${p.id}/pass-link`);
		} catch (e) {
			error = (e as Error).message;
		}
	}
	function revokeDevice(id: string, label: string) {
		if (confirm(`Stop the pass on ${label}? It stops working at once.`)) act(() => call('DELETE', `/api/v1/passes/${id}`));
	}
	/** Edit and Delete on a salvation or baptism row (spiritual.edit). */
	type SpiritualRow = NonNullable<typeof data.spiritual>[number];
	let editRecord = $state<SpiritualRow | null>(null);
	let deleteId = $state<string | null>(null);
	function editSpiritual(r: SpiritualRow) {
		editRecord = r;
		show('event');
	}
	/** Move to another household: the target, and what happens to a household left with no one in it. */
	let moveTo = $state<HouseholdChoice>(null);
	let emptyChoice = $state<'keep' | 'archive'>('keep');
	let leavesEmpty = $derived(Boolean(data.household) && data.householdMembers.length === 0);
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

	function removeEvent(id: string) {
		if (confirm('Remove this entry from the church book? The change is kept in the history.')) act(() => call('DELETE', `/api/v1/membership-events/${id}`));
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
		if (!moveTo) {
			error = 'Choose a household, or start a new one.';
			return;
		}
		const target = 'id' in moveTo ? { householdId: moveTo.id } : { newHousehold: { name: moveTo.newName } };
		act(() => call('POST', `/api/v1/people/${p.id}/move`, { ...target, householdRole: val(fd, 'role'), date: val(fd, 'date') || undefined, emptyHousehold: leavesEmpty ? emptyChoice : undefined }));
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
		{#if data.can.edit}<a class="btn" href="/members/{p.id}/edit"><Icon name="pencil" size={18} />Edit</a>{/if}
		{#if letterEvent}<a class="btn" href="/api/v1/pdf/letter-of-transfer/{letterEvent.id}" target="_blank" rel="noopener">Letter of transfer</a>{/if}
		{#if data.givingUnit && !data.giving}<a class="btn" href="/giving/{data.givingUnit.id}">Giving unit{data.givingUnit.envelopeNumber ? ` #${data.givingUnit.envelopeNumber}` : ''}</a>{/if}
		{#if data.can.edit && ['attender', 'visitor', 'prospect'].includes(data.status)}<a class="btn" href="/members/{p.id}/join">Receive as member</a>{/if}
		{#if data.can.letters}<WriteLetter personId={p.id} {name} onsent={() => invalidateAll()} />{/if}
		{#if canRecord}<button class="btn primary" type="button" onclick={() => recordEvent()}>Record an event</button>{/if}
	</div>
</div>

<div class="cols">
	<div class="side">
		<Section title="Contact" icon="mail" tint="nv">
			{#snippet actions()}{#if data.can.edit}<a class="btn small" href="/members/{p.id}/edit#contact"><Icon name="pencil" size={18} />Edit contact</a>{/if}{/snippet}
			{#if p.mobilePhone || data.can.edit}<div class="kv"><div class="k">Mobile</div><div class="v">{#if p.mobilePhone}{p.mobilePhone}{:else}<a class="linkbtn quiet" href="/members/{p.id}/edit?focus=mobilePhone#contact">Add a mobile phone</a>{/if}</div></div>{/if}
			{#if data.household?.homePhone}<div class="kv"><div class="k">Home</div><div class="v">{data.household.homePhone}</div></div>{/if}
			{#if p.email || data.can.edit}<div class="kv"><div class="k">Email</div><div class="v">{#if p.email}<a href="mailto:{p.email}">{p.email}</a>{:else}<a class="linkbtn quiet" href="/members/{p.id}/edit?focus=email#contact">Add an email</a>{/if}</div></div>{/if}
			{#if address || data.can.edit}
				<div class="kv">
					<div class="k">Address</div>
					<div class="v">{#if address}{address.lines.filter(Boolean).join(', ')}{#if address.from}<div class="small muted">From the household</div>{/if}{:else if data.household}<a class="linkbtn quiet" href="/households/{data.household.id}">Add the household's address</a>{:else}<a class="linkbtn quiet" href="/members/{p.id}/edit?focus=address1#address">Add an address</a>{/if}</div>
				</div>
			{/if}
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
				<details class="mo" style="margin-top: 1rem"><summary><span class="cv" aria-hidden="true"><Icon name="chevron" size={14} /></span>Links within the household</summary>
					<div class="mo-body">
						{#each data.relationships.filter((r) => r.sameHousehold) as r}
							<div class="row" style="justify-content: space-between; margin-top: 6px"><span>{r.name}: {r.label}</span><button class="linkbtn small" type="button" onclick={() => removeLink(r.id)}>Remove</button></div>
						{/each}
					</div>
				</details>
			{/if}
			{#if data.history.length > 1}
				<details class="mo" style="margin-top: 1rem"><summary><span class="cv" aria-hidden="true"><Icon name="chevron" size={14} /></span>Earlier households</summary>
					<div class="mo-body">{#each data.history.filter((h) => h.endDate) as h}<div>{h.name}: {fmtDate(h.startDate)} to {fmtDate(h.endDate)}</div>{/each}</div>
				</details>
			{/if}
			{#if data.can.edit}
				<div class="row" style="margin-top: 1.125rem">
					<button class="btn small" type="button" onclick={() => show('link')}>Add family link</button>
					<button class="btn small" type="button" onclick={() => { moveTo = null; emptyChoice = 'keep'; show('move'); }}>Move to another household</button>
				</div>
			{/if}
		</Section>

		{#if data.tags}<TagEditor kind="person" id={p.id} tags={data.tags} canEdit={data.can.edit} />{/if}

		<Section title="Groups" subtitle={data.groups.length ? `${data.groups.length} now` : undefined} icon="usersRound" tint="nv">
			{#each data.groups as gr (gr.id)}
				<a class="rowcard" href="/groups/{gr.id}" style="margin-bottom: .5rem"><span class="nm">{gr.name}</span><span class="small muted">{gr.role === 'member' ? '' : gr.role === 'leader' ? 'Leader' : 'Assistant'}</span></a>
			{:else}<p class="muted">Not in any group.</p>{/each}
		</Section>
		{#if data.sundaySchool}<SundaySchoolLine personId={p.id} ss={data.sundaySchool} />{/if}

		{#if data.giving}<GivingPanel panel={data.giving} />{/if}
	</div>

	<div class="main">
		<Section title="Church book" subtitle="Membership events, newest first" icon="book" tint="gn" id="church-book">
			{#snippet actions()}{#if data.can.edit}<button class="btn small" type="button" aria-label="Add a church book entry" onclick={() => recordEvent('churchbook')}><Icon name="book" size={18} />Add</button>{/if}{/snippet}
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
						{#if ev.type === 'received_experience_baptism' && data.spiritual && baptisms.some((b) => !b.elsewhere)}<div class="small muted">Baptism recorded</div>{/if}
						{#if ev.type === 'dismissed_letter'}<a class="small" href="/api/v1/pdf/letter-of-transfer/{ev.id}" target="_blank" rel="noopener">Letter of transfer (PDF)</a>{/if}
					</div>
				</div>
			{:else}
				<p class="muted">Nothing recorded yet.{#if data.can.edit}{' '}Use “Record an event” when they are received.{/if}</p>
			{/each}
		</Section>

		{#if data.spiritual}
			<Section title="Spiritual records" subtitle="Salvation and baptism" icon="water" tint="gd" id="spiritual">
				{#snippet actions()}{#if data.can.spiritualEdit}<button class="btn small" type="button" aria-label="Add salvation or baptism" onclick={() => recordEvent('spiritual')}><Icon name="water" size={18} />Add</button>{/if}{/snippet}
				<div class="grid2">
					<div class="rec">
						<p class="lbl">Salvation</p>
						{#each salvation as s}
							<div class="big">{fmtDate(s.eventDate, 'Date not known')}</div>
							{#if s.place}<div>{s.place}</div>{/if}
							{#if s.byWhom}<div class="small muted">Led to the Lord by {s.byWhom}</div>{/if}
							{#if data.can.spiritualEdit}<div class="recact"><button class="linkbtn small" type="button" onclick={() => editSpiritual(s)} aria-label="Edit salvation">Edit</button><button class="linkbtn small" type="button" onclick={() => (deleteId = s.id)} aria-label="Delete salvation">Delete</button></div>{/if}
						{:else}<div class="muted">Not recorded</div>{/each}
					</div>
					<div class="rec">
						<p class="lbl">Baptism</p>
						{#each baptisms as b}
							<div class="big">{fmtDate(b.eventDate, 'Date not known')}</div>
							{#if b.place}<div>{b.place}</div>{/if}
							{#if b.byWhom}<div class="small muted">Baptized by {b.byWhom}</div>{/if}
							{#if data.can.spiritualEdit}<div class="recact"><button class="linkbtn small" type="button" onclick={() => editSpiritual(b)} aria-label="Edit baptism">Edit</button><button class="linkbtn small" type="button" onclick={() => (deleteId = b.id)} aria-label="Delete baptism">Delete</button></div>{/if}
							{#if b.elsewhere}
								<div class="small muted">At another church</div>
							{/if}
						{:else}<div class="muted">Not recorded</div>{/each}
					</div>
				</div>
			</Section>
		{/if}

		<Section title="Visits" subtitle={p.followUpStep ? `Next step: ${p.followUpStep}${p.followUpDue ? `, due ${fmtDate(p.followUpDue)}` : ''}` : 'Newest first'} icon="walk" tint="nv">
			{#snippet actions()}
				{#if data.can.edit && canBeWorker}
					<label class="switch" title="Shown first when visits are assigned"><input type="checkbox" role="switch" checked={Boolean(p.visitationWorker)} onchange={(e) => setWorker((e.currentTarget as HTMLInputElement).checked)} /> Visitation worker{#if workerSaved}<span class="small ok" role="status"> Saved</span>{/if}</label>
				{/if}
				{#if data.passes && canBeWorker}
					<label class="switch" title="An usher can record service head counts from a pass on their phone"><input type="checkbox" role="switch" checked={Boolean(p.usher)} onchange={(e) => setUsher((e.currentTarget as HTMLInputElement).checked)} /> Usher{#if usherSaved}<span class="small ok" role="status"> Saved</span>{/if}</label>
				{/if}
				{#if data.can.cards}<PrintVisitSheets small people={[p.id]} label="Visit sheet" />{/if}{#if data.can.visit}<a class="btn small" href="/visits/new?person={p.id}">Record a visit</a>{/if}
			{/snippet}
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

		{#if data.letters}
			<Section title="Letters" subtitle={data.letters.length ? `${data.letters.length} sent, newest first` : undefined} icon="mail" tint="nv" id="letters" open={data.letters.length > 0}>
				{#snippet actions()}{#if data.can.letters}<WriteLetter small personId={p.id} {name} label="Write" onsent={() => invalidateAll()} />{/if}{/snippet}
				{#each data.letters as l (l.id)}
					<div class="letter" data-testid="letter-row">
						<div><strong>{l.template}</strong> <span class="chip neutral">{l.method === 'emailed' ? 'Emailed' : 'Printed'}</span>{#if l.household}{' '}<span class="chip neutral">To the household</span>{/if}{#if l.edited}{' '}<span class="chip neutral">Wording changed</span>{/if}</div>
						<div class="small muted">{fmtDateTime(l.at)}{l.by ? ` by ${l.by}` : ''}{#if l.documentId}{' · '}<a href="/api/v1/documents/{l.documentId}/file" target="_blank" rel="noopener">Open the letter</a>{:else if data.can.letters}{' · '}<a href="/api/v1/letters/log/{l.id}/pdf" target="_blank" rel="noopener">Print again</a>{/if}</div>
					</div>
				{:else}
					<p class="muted">No letters yet.</p>
				{/each}
			</Section>
		{/if}

		{#if data.documents}
			<Documents documents={data.documents.list} personId={p.id} canEdit={data.can.edit} categories={data.documents.categories} visibilities={data.documents.visibilities} onchange={() => invalidateAll()} />
		{/if}

		{#if data.passes && (data.passes.eligible || data.passes.devices.length)}
			{@const jobs = [...(data.passes.jobs.usher ? ['Usher'] : []), ...data.passes.jobs.classes.map((c) => `Teaches ${c.name}`)]}
			<Section title="Pass" subtitle={jobs.length ? jobs.join(', ') : 'No usher or teaching job'} icon="key" tint="gy" open={data.passes.devices.length > 0}>
				{#snippet actions()}{#if jobs.length}<button class="btn small" type="button" onclick={setUpPhone}>Set up a phone in person</button>{/if}{/snippet}
				{#if !jobs.length}<p class="muted">Make them an usher, or a teacher or helper of a class, to give them a pass.</p>
				{:else if !data.passes.hasEmail}<p class="muted">No email on file, so they can't ask for a link themselves. Set up their phone in person.</p>
				{:else}<p class="muted">They can set up their own phone at /pass with the email on file.</p>{/if}
				{#each data.passes.devices as d (d.id)}
					<div class="row" style="gap: .5rem; justify-content: space-between" data-testid="person-pass-device">
						<div><strong>{d.label}</strong><div class="small muted">Set up {fmtDateTime(d.createdAt)}{#if d.lastUsedAt}, last used {fmtDateTime(d.lastUsedAt)}{/if}</div></div>
						<button class="btn small" type="button" onclick={() => revokeDevice(d.id, d.label)}>Revoke</button>
					</div>
				{/each}
			</Section>
		{/if}

		<!-- Pastoral notes only for those who may read them: no locked card for anyone else. -->
		{#if data.pastoral}
			<Section title="Pastoral notes" subtitle="Only the pastoral note roles can read these" icon="lock" tint="rk">
				{#snippet actions()}{#if data.can.pastoralEdit}<button class="btn small" type="button" onclick={() => show('note')}>Add a note</button>{/if}{/snippet}
				<div class="stack" style="gap: .625rem">
					{#each data.pastoral as n}<div class="note"><div class="small muted">{fmtDateTime(n.createdAt)}</div><div style="white-space: pre-wrap">{n.body}</div></div>{:else}<p class="muted">No notes.</p>{/each}
				</div>
			</Section>
		{/if}

		{#if data.lastChanged}
			<Section title="History" subtitle="Last changed {fmtDate(new Date(data.lastChanged.at).toISOString().slice(0, 10))} by {data.lastChanged.userName ?? 'the system'}" icon="clock" tint="gy" open={false}>
				{#if data.can.history}<a class="btn small" href="/members/{p.id}/history">View history</a>{:else}<p class="muted">Ask the clerk for the change history.</p>{/if}
			</Section>
		{/if}
	</div>
</div>

<RecordEvent bind:open={() => open === 'event', (v) => (open = v ? 'event' : '')} personId={p.id} personName={name} {preselect} edit={editRecord} onsaved={() => invalidateAll()} />
<DeleteSpiritual bind:id={deleteId} ondeleted={() => invalidateAll()} />

<Modal icon="key" tint="gy" open={passQr !== null} onclose={() => (passQr = null)} title="Set up {name}'s phone">
	{#if passQr}
		<p>Have {name} scan this with the phone they will use at church, then tap Use this phone. It works once, until {new Date(passQr.expiresAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}.</p>
		<div class="passqr" aria-label="QR code to set up the phone" data-testid="pass-qr">{@html passQr.qr}</div>
		<div class="row foot"><button class="btn" type="button" data-close onclick={() => (passQr = null)}>Done</button></div>
	{/if}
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
		<p class="muted">For a marriage or leaving home. Where they lived before is kept.</p>
		<HouseholdPicker bind:value={moveTo} exclude={data.household?.id ?? null} suggestedName="{p.lastName} household" id="mv-h" />
		{#if leavesEmpty && data.household}
			<fieldset>
				<legend>No one else lives in the {data.household.name}</legend>
				<div class="choicegrid">
					<label class="choice"><input type="radio" name="empty" checked={emptyChoice === 'keep'} onchange={() => (emptyChoice = 'keep')} /> Keep it</label>
					<label class="choice"><input type="radio" name="empty" checked={emptyChoice === 'archive'} onchange={() => (emptyChoice = 'archive')} /> Archive it (its history is kept)</label>
				</div>
			</fieldset>
		{/if}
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
	.switch { display: inline-flex; align-items: center; gap: .375rem; font-weight: 600; font-size: .9375rem; margin-right: .5rem; }
	.switch .ok { color: var(--ok, var(--gn)); }
	.recact { display: flex; gap: .75rem; margin: 4px 0 10px; }
	.choicegrid { display: grid; grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr)); gap: .5rem; }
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
	.letter { border-top: 1px solid var(--ln); padding: .625rem 0; }
	.letter:first-of-type { border-top: 0; padding-top: 0; }
	.note { background: var(--sf2); border-radius: .875rem; padding: .75rem .875rem; }
	.passqr { width: 240px; height: 240px; background: #fff; padding: 8px; border-radius: .5rem; margin: .75rem 0; }
	.passqr :global(svg) { width: 100%; height: 100%; }
</style>
