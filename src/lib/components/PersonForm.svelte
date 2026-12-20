<script lang="ts">
	/**
	 * The person form, in named sections with stacked fields. Church status is shown, not chosen, for
	 * anyone on the roll (members come from the church book); only people not on the roll pick
	 * attender, visitor or prospect.
	 */
	import Section from './Section.svelte';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { fmtDate } from '#lib/format';
	import { STATUS_LABEL } from '#lib/churchbook';
	type CustomField = { key: string; label: string; type: string; choices: string[] };
	let {
		person = {},
		customFields = [],
		idPrefix = 'p',
		status = null,
		received = null
	}: {
		person?: Record<string, any>;
		customFields?: CustomField[];
		idPrefix?: string;
		/** The derived status from the church book (getPerson's status), not the stored non-member status. */
		status?: string | null;
		received?: { date: string; label: string } | null;
	} = $props();
	const v = (k: string) => (person[k] ?? '') as string;
	const cv = (k: string) => (person.custom?.[k] ?? '') as string | boolean;
	const id = (k: string) => `${idPrefix}-${k}`;
	let onRoll = $derived(status === 'member' || status === 'non_resident_member');
	let hasOwnAddress = $derived(Boolean(person.address1 || person.city));
	/** ?focus=<field> (from an "Add an email" link on the person's page): open its section and put the cursor there. */
	let focusAddress = $derived(page.url.searchParams.get('focus') === 'address1');
	onMount(() => {
		const f = page.url.searchParams.get('focus');
		if (f && /^[a-zA-Z0-9]+$/.test(f)) setTimeout(() => document.querySelector<HTMLElement>(`[name="${f}"]`)?.focus(), 0);
	});
</script>

<Section title="Name" icon="person" tint="nv">
	<div class="form-stack">
		<div class="form-grid">
			<div class="field"><label for={id('first')}>First name</label><input id={id('first')} name="firstName" required value={v('firstName')} autocomplete="off" /></div>
			<div class="field"><label for={id('last')}>Last name</label><input id={id('last')} name="lastName" required value={v('lastName')} autocomplete="off" /></div>
		</div>
		<div class="form-grid">
			<div class="field"><label for={id('middle')}>Middle name</label><input id={id('middle')} name="middleName" value={v('middleName')} /></div>
			<div class="field"><label for={id('pref')}>Goes by</label><input id={id('pref')} name="preferredName" value={v('preferredName')} aria-describedby={id('pref-h')} /><span class="hint" id={id('pref-h')}>The name used on lists and the directory, if different</span></div>
			<div class="field mid"><label for={id('suffix')}>Suffix</label><input id={id('suffix')} name="suffix" value={v('suffix')} placeholder="for example Jr." /></div>
		</div>
	</div>
</Section>

<Section title="Contact" icon="mail" tint="nv" id="contact">
	<div class="form-stack">
		<div class="field mid"><label for={id('mobile')}>Mobile phone</label><input id={id('mobile')} name="mobilePhone" type="tel" value={v('mobilePhone')} /></div>
		<div class="field wide"><label for={id('email')}>Email</label><input id={id('email')} name="email" type="email" value={v('email')} /></div>
	</div>
</Section>

<Section title="Personal" icon="calendar" tint="nv">
	<div class="form-stack">
		<div class="form-grid">
			<div class="field mid"><label for={id('birth')}>Birth date</label><input id={id('birth')} name="birthDate" type="date" value={v('birthDate')} /></div>
			<div class="field mid">
				<label for={id('gender')}>Gender</label>
				<select id={id('gender')} name="gender" value={v('gender')}><option value="">Not recorded</option><option value="male">Male</option><option value="female">Female</option></select>
			</div>
		</div>
		<div class="form-grid">
			<div class="field mid"><label for={id('wed')}>Wedding date</label><input id={id('wed')} name="weddingDate" type="date" value={v('weddingDate')} /></div>
			<div class="field mid"><label for={id('visit')}>First visit</label><input id={id('visit')} name="firstVisitDate" type="date" value={v('firstVisitDate')} /></div>
		</div>
	</div>
</Section>

<Section title="Church status" subtitle={onRoll ? 'Members come from the church book, so this is shown, not chosen' : ''} icon="book" tint="gn">
	<div class="form-stack">
		{#if onRoll}
			<input type="hidden" name="nonMemberStatus" value={v('nonMemberStatus') || 'attender'} />
			<div class="onroll" data-status={status}>
				<div style="flex: 1 1 16rem">
					<div class="big">{STATUS_LABEL[status ?? 'member']}{received ? `, on the roll since ${fmtDate(received.date)}` : ''}</div>
					{#if received}<div class="small" style="color: var(--t2)">{received.label}</div>{/if}
				</div>
				{#if person.id}<a class="btn small" href="/members/{person.id}#church-book">Record an event</a>{/if}
			</div>
		{:else}
			{#if status && status !== 'attender' && status !== 'visitor' && status !== 'prospect'}
				<p class="chip neutral" style="align-self: flex-start" data-status={status}>{STATUS_LABEL[status]}</p>
			{/if}
			<div class="field mid">
				<label for={id('nms')}>If not on the roll</label>
				<select id={id('nms')} name="nonMemberStatus" value={v('nonMemberStatus') || 'attender'} aria-describedby={id('nms-h')}>
					<option value="attender">Attender</option><option value="visitor">Visitor</option><option value="prospect">Prospect</option>
				</select>
				<span class="hint" id={id('nms-h')}>Members come from the church book: record how they were received on their page.</span>
			</div>
		{/if}
		<label class="checkbox"><input type="checkbox" name="nonResident" checked={Boolean(person.nonResident)} /> Non-resident member</label>
		<div class="field mid"><label for={id('dec')}>Date of death</label><input id={id('dec')} name="deceasedDate" type="date" value={v('deceasedDate')} /></div>
	</div>
</Section>

<Section title="Lives at a different address" subtitle="Only if different from the household" icon="pin" tint="nv" open={hasOwnAddress || focusAddress} id="address">
	<div class="form-stack">
		<div class="field wide"><label for={id('a1')}>Street</label><input id={id('a1')} name="address1" value={v('address1')} /></div>
		<div class="field wide"><label for={id('a2')}>Apartment, unit</label><input id={id('a2')} name="address2" value={v('address2')} /></div>
		<div class="form-grid">
			<div class="field"><label for={id('city')}>City</label><input id={id('city')} name="city" value={v('city')} /></div>
			<div class="field narrow"><label for={id('state')}>State</label><input id={id('state')} name="state" value={v('state')} maxlength="2" /></div>
			<div class="field narrow"><label for={id('zip')}>ZIP</label><input id={id('zip')} name="postalCode" value={v('postalCode')} inputmode="numeric" /></div>
		</div>
	</div>
</Section>

<Section title="Visitation" subtitle="Can be assigned visits; no access to MannaScript by itself" icon="walk" tint="nv" open={Boolean(person.visitationWorker)}>
	<div class="form-stack">
		<label class="checkbox"><input type="checkbox" name="visitationWorker" checked={Boolean(person.visitationWorker)} /> Visitation worker</label>
		<div class="form-grid">
			<div class="field"><label for={id('wph')}>Phone for visitation</label><input id={id('wph')} name="workerPhone" type="tel" value={v('workerPhone')} aria-describedby={id('wph-h')} /><span class="hint" id={id('wph-h')}>Blank uses their own</span></div>
			<div class="field"><label for={id('wem')}>Email for visitation</label><input id={id('wem')} name="workerEmail" type="email" value={v('workerEmail')} aria-describedby={id('wem-h')} /><span class="hint" id={id('wem-h')}>Blank uses their own</span></div>
		</div>
	</div>
</Section>

{#if customFields.length}
	<Section title="More" icon="list" tint="gy">
		<div class="form-stack">
			{#each customFields as f}
				{#if f.type === 'boolean'}
					<label class="checkbox"><input type="checkbox" name="custom.{f.key}" checked={cv(f.key) === true} /> {f.label}</label>
				{:else if f.type === 'choice'}
					<div class="field"><label for={id('c-' + f.key)}>{f.label}</label><select id={id('c-' + f.key)} name="custom.{f.key}" value={cv(f.key)}><option value="">None</option>{#each f.choices as c}<option value={c}>{c}</option>{/each}</select></div>
				{:else}
					<div class="field"><label for={id('c-' + f.key)}>{f.label}</label><input id={id('c-' + f.key)} name="custom.{f.key}" type={f.type === 'date' ? 'date' : 'text'} value={cv(f.key)} /></div>
				{/if}
			{/each}
		</div>
	</Section>
{/if}

<style>
	.onroll { display: flex; flex-wrap: wrap; align-items: center; gap: .875rem; background: var(--okb); border-radius: .875rem; padding: .875rem 1rem; }
	.onroll .big { font-weight: 800; color: var(--ok); }
</style>
