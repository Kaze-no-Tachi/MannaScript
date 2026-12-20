<script lang="ts">
	import Section from '#lib/components/Section.svelte';
	import { goto } from '$app/navigation';
	import PhotoCrop from '#lib/components/PhotoCrop.svelte';
	import { call, fieldError } from '#lib/api';

	let { data } = $props();
	const todayIso = (() => {
		const d = new Date();
		return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
	})();

	let mode = $derived<'existing' | 'new' | 'none'>(data.householdId ? 'existing' : 'new');
	let householdId = $derived(data.householdId);
	let lastName = $derived(data.last);
	let joining = $derived(['visitor', 'attender', 'prospect', 'received_experience_baptism', 'received_letter', 'received_statement'].includes(data.joining) ? data.joining : '');
	let receivedDate = $state(todayIso);
	let baptismDate = $state('');
	let otherAddress = $state(false);
	let photo: Blob | null = $state(null);
	let photoUrl = $state('');
	let saving = $state(false);
	let error = $state('');
	let err: unknown = $state(null);
	let received = $derived(joining.startsWith('received_'));

	function keepPhoto(b: Blob) {
		photo = b;
		photoUrl = URL.createObjectURL(b);
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		err = null;
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		const s = (k: string) => String(fd.get(k) ?? '').trim();
		if (!joining) {
			error = 'Choose how they are joining.';
			return;
		}
		const household =
			mode === 'none'
				? { mode: 'none' }
				: mode === 'existing'
					? { mode: 'existing', id: householdId, role: s('householdRole') || 'child' }
					: { mode: 'new', role: s('householdRole') || 'head', name: s('hName'), address1: s('hAddress1'), address2: s('hAddress2'), city: s('hCity'), state: s('hState'), postalCode: s('hZip'), homePhone: s('hPhone') };
		if (mode === 'existing' && !householdId) {
			error = 'Pick the household, or choose "Start a new household".';
			return;
		}
		const body = {
			firstName: s('firstName'),
			lastName: s('lastName'),
			preferredName: s('preferredName'),
			mobilePhone: s('mobilePhone'),
			email: s('email'),
			birthDate: s('birthDate'),
			...(otherAddress ? { address1: s('address1'), address2: s('address2'), city: s('city'), state: s('state'), postalCode: s('postalCode') } : {}),
			household,
			joining,
			firstVisitDate: s('firstVisitDate'),
			receivedDate: received ? receivedDate : '',
			businessMeetingDate: s('businessMeetingDate'),
			church: s('church'),
			baptismDate: joining === 'received_experience_baptism' ? baptismDate || receivedDate : '',
			baptizedBy: s('baptizedBy')
		};
		const up = new FormData();
		up.set('data', JSON.stringify(body));
		if (photo) up.set('photo', photo, 'photo.jpg');
		saving = true;
		try {
			const r = await call('POST', '/api/v1/people/add', up);
			await goto(`/members/${r.person.id}?added=1`);
		} catch (e2) {
			err = e2;
			error = (e2 as Error).message;
			saving = false;
		}
	}
</script>

<svelte:head><title>Add a person · MannaScript</title></svelte:head>

<a class="back" href={joining && !joining.startsWith('received_') ? '/visitors' : '/members'}>Back</a>
<div class="page-head">
	<h1>Add a person</h1>
	<p>Members, attenders and visitors all start here. Birth dates, wedding dates and other details can be added later on their page.</p>
</div>
{#if error}<p class="alert error" role="alert">{error}</p>{/if}

<form class="stack" onsubmit={submit} novalidate data-guard>
	<Section title="Name and contact" icon="person" tint="nv">
		<div class="form-stack">
			<div class="form-grid">
				<div class="field"><label for="first">First name</label><input id="first" name="firstName" required autocomplete="off" value={data.first} aria-describedby="first-err" aria-invalid={fieldError(err, 'firstName') ? 'true' : undefined} /><span class="err" id="first-err">{fieldError(err, 'firstName')}</span></div>
				<div class="field"><label for="last">Last name</label><input id="last" name="lastName" required autocomplete="off" bind:value={lastName} aria-describedby="last-err" aria-invalid={fieldError(err, 'lastName') ? 'true' : undefined} /><span class="err" id="last-err">{fieldError(err, 'lastName')}</span></div>
			</div>
			<div class="field"><label for="pref">Goes by</label><input id="pref" name="preferredName" /></div>
			<div class="field mid"><label for="mobile">Mobile phone</label><input id="mobile" name="mobilePhone" type="tel" /></div>
			<div class="field wide"><label for="email">Email</label><input id="email" name="email" type="email" aria-describedby="email-err" /><span class="err" id="email-err">{fieldError(err, 'email')}</span></div>
			<div class="field mid"><label for="birth">Birth date</label><input id="birth" name="birthDate" type="date" /></div>
		</div>
	</Section>

	<Section title="How are they joining?" icon="book" tint="gn">
		<div class="field" style="max-width: 26rem">
			<label for="joining">Choose one</label>
			<select id="joining" bind:value={joining} required>
				<option value="" disabled>Choose…</option>
				<optgroup label="Not a member">
					<option value="visitor">Visitor</option>
					<option value="attender">Attender</option>
					<option value="prospect">Prospect</option>
				</optgroup>
				<optgroup label="Received into membership">
					<option value="received_experience_baptism">Received by experience and baptism</option>
					<option value="received_letter">Received by letter</option>
					<option value="received_statement">Received by statement</option>
				</optgroup>
			</select>
			<span class="err" id="joining-err">{fieldError(err, 'joining')}</span>
		</div>
		{#if joining === 'visitor'}
			<div class="form-stack" style="margin-top: 1.125rem">
				<div class="field mid"><label for="visit">First visit</label><input id="visit" name="firstVisitDate" type="date" value={todayIso} /></div>
			</div>
		{/if}
		{#if received}
			<div class="form-stack" style="margin-top: 1.125rem">
				<div class="form-grid">
					<div class="field mid"><label for="recv">Date received</label><input id="recv" type="date" bind:value={receivedDate} required aria-describedby="recv-err" /><span class="err" id="recv-err">{fieldError(err, 'receivedDate')}</span></div>
					<div class="field mid"><label for="meeting">Business meeting</label><input id="meeting" name="businessMeetingDate" type="date" aria-describedby="meeting-h" /><span class="hint" id="meeting-h">Optional</span></div>
				</div>
				{#if joining === 'received_letter'}
					<div class="field wide"><label for="church">From which church</label><input id="church" name="church" placeholder="for example Calvary Baptist Church, Henderson, KY" /></div>
				{/if}
				{#if joining === 'received_experience_baptism'}
					<div class="form-grid">
						<div class="field mid"><label for="bdate">Baptism date</label><input id="bdate" type="date" bind:value={baptismDate} aria-describedby="bdate-h" /><span class="hint" id="bdate-h">Blank if baptized the day they were received</span></div>
						<div class="field"><label for="bby">Baptized by</label><input id="bby" name="baptizedBy" /></div>
					</div>
				{/if}
			</div>
		{/if}
	</Section>

	<Section title="Household" icon="home" tint="nv">
		<div role="radiogroup" aria-label="Household" class="choices" style="margin-bottom: 1.125rem">
			<label class="choice"><input type="radio" name="hmode" value="new" checked={mode === 'new'} onchange={() => (mode = 'new')} /> Start a new household</label>
			<label class="choice"><input type="radio" name="hmode" value="existing" checked={mode === 'existing'} onchange={() => (mode = 'existing')} /> Add to an existing household</label>
			<label class="choice"><input type="radio" name="hmode" value="none" checked={mode === 'none'} onchange={() => (mode = 'none')} /> No household</label>
		</div>
		{#if mode === 'existing'}
			<div class="field">
				<label for="household">Household</label>
				<select id="household" bind:value={householdId}>
					<option value="">Choose…</option>
					{#each data.households as h}<option value={h.id}>{h.name}{h.people ? ` (${h.people})` : ''}</option>{/each}
				</select>
			</div>
		{:else if mode === 'new'}
			<div class="form-stack">
				<div class="field"><label for="hName">Household name</label><input id="hName" name="hName" value={lastName ? `${lastName} household` : ''} aria-describedby="hName-h" /><span class="hint" id="hName-h">Uses the last name if left blank</span></div>
				<div class="field wide"><label for="hAddress1">Street</label><input id="hAddress1" name="hAddress1" /></div>
				<div class="field wide"><label for="hAddress2">Apartment, unit</label><input id="hAddress2" name="hAddress2" /></div>
				<div class="form-grid">
					<div class="field"><label for="hCity">City</label><input id="hCity" name="hCity" /></div>
					<div class="field narrow"><label for="hState">State</label><input id="hState" name="hState" maxlength="2" /></div>
					<div class="field narrow"><label for="hZip">ZIP</label><input id="hZip" name="hZip" inputmode="numeric" /></div>
				</div>
				<div class="field mid"><label for="hPhone">Home phone</label><input id="hPhone" name="hPhone" type="tel" /></div>
			</div>
		{/if}
		{#if mode !== 'none'}
			<div class="field mid" style="margin-top: 1.125rem">
				<label for="role">Role in the household</label>
				<select id="role" name="householdRole" value={mode === 'new' ? 'head' : 'child'}>
					<option value="head">Head</option><option value="spouse">Spouse</option><option value="child">Child</option><option value="other">Other</option>
				</select>
			</div>
		{/if}
		{#if otherAddress}
			<div class="form-stack" style="margin-top: 1.125rem">
				<div class="field wide"><label for="a1">Their own street</label><input id="a1" name="address1" /></div>
				<div class="field wide"><label for="a2">Apartment, unit</label><input id="a2" name="address2" /></div>
				<div class="form-grid">
					<div class="field"><label for="city">City</label><input id="city" name="city" /></div>
					<div class="field narrow"><label for="state">State</label><input id="state" name="state" maxlength="2" /></div>
					<div class="field narrow"><label for="zip">ZIP</label><input id="zip" name="postalCode" inputmode="numeric" /></div>
				</div>
			</div>
		{:else}
			<button class="linkbtn small" type="button" style="margin-top: 12px" onclick={() => (otherAddress = true)}>Lives at a different address</button>
		{/if}
	</Section>

	<Section title="Photo" subtitle="Optional" icon="person" tint="nv">
		{#if photoUrl}
			<div class="row"><img src={photoUrl} alt="Cropped preview" width="96" height="96" style="border-radius: 50%" /><button class="btn small" type="button" onclick={() => { photo = null; photoUrl = ''; }}>Remove</button></div>
		{:else}
			<PhotoCrop onsave={keepPhoto} />
		{/if}
	</Section>

	<div class="form-foot">
		<a class="btn" href="/members">Cancel</a>
		<button class="btn primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Add person'}</button>
	</div>
</form>

<style>
	.err { min-height: 1em; }
	.choices { display: flex; flex-wrap: wrap; gap: .5rem; }
</style>
