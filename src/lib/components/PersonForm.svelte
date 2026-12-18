<script lang="ts">
	import { fmtDate } from '$lib/format';
	type CustomField = { key: string; label: string; type: string; choices: string[] };
	let {
		person = {},
		customFields = [],
		idPrefix = 'p'
	}: { person?: Record<string, any>; customFields?: CustomField[]; idPrefix?: string } = $props();
	const v = (k: string) => (person[k] ?? '') as string;
	const cv = (k: string) => (person.custom?.[k] ?? '') as string | boolean;
	const id = (k: string) => `${idPrefix}-${k}`;
	void fmtDate;
</script>

<fieldset>
	<legend>Name</legend>
	<div class="form-grid">
		<div class="field"><label for={id('first')}>First name</label><input id={id('first')} name="firstName" required value={v('firstName')} autocomplete="off" /></div>
		<div class="field"><label for={id('middle')}>Middle name</label><input id={id('middle')} name="middleName" value={v('middleName')} /></div>
		<div class="field"><label for={id('last')}>Last name</label><input id={id('last')} name="lastName" required value={v('lastName')} autocomplete="off" /></div>
		<div class="field"><label for={id('suffix')}>Suffix</label><input id={id('suffix')} name="suffix" value={v('suffix')} placeholder="Jr." /></div>
		<div class="field"><label for={id('pref')}>Goes by</label><input id={id('pref')} name="preferredName" value={v('preferredName')} /></div>
	</div>
</fieldset>

<fieldset>
	<legend>Contact and personal</legend>
	<div class="form-grid">
		<div class="field"><label for={id('mobile')}>Mobile phone</label><input id={id('mobile')} name="mobilePhone" type="tel" value={v('mobilePhone')} /></div>
		<div class="field"><label for={id('email')}>Email</label><input id={id('email')} name="email" type="email" value={v('email')} /></div>
		<div class="field"><label for={id('birth')}>Birth date</label><input id={id('birth')} name="birthDate" type="date" value={v('birthDate')} /></div>
		<div class="field">
			<label for={id('gender')}>Gender</label>
			<select id={id('gender')} name="gender" value={v('gender')}><option value="">Not recorded</option><option value="male">Male</option><option value="female">Female</option></select>
		</div>
		<div class="field"><label for={id('wed')}>Wedding date</label><input id={id('wed')} name="weddingDate" type="date" value={v('weddingDate')} /></div>
		<div class="field"><label for={id('visit')}>First visit</label><input id={id('visit')} name="firstVisitDate" type="date" value={v('firstVisitDate')} /></div>
	</div>
</fieldset>

<fieldset>
	<legend>Status</legend>
	<div class="form-grid">
		<div class="field">
			<label for={id('nms')}>If not on the roll</label>
			<select id={id('nms')} name="nonMemberStatus" value={v('nonMemberStatus') || 'attender'}>
				<option value="attender">Attender</option><option value="visitor">Visitor</option><option value="prospect">Prospect</option>
			</select>
			<span class="hint">Members come from the church book: record how they were received on their page.</span>
		</div>
		<label class="checkbox"><input type="checkbox" name="nonResident" checked={Boolean(person.nonResident)} /> Non-resident member</label>
		<div class="field"><label for={id('dec')}>Date of death</label><input id={id('dec')} name="deceasedDate" type="date" value={v('deceasedDate')} /></div>
	</div>
</fieldset>

<fieldset>
	<legend>Address (only if different from the household)</legend>
	<div class="form-grid">
		<div class="field"><label for={id('a1')}>Street</label><input id={id('a1')} name="address1" value={v('address1')} /></div>
		<div class="field"><label for={id('a2')}>Apartment, unit</label><input id={id('a2')} name="address2" value={v('address2')} /></div>
		<div class="field"><label for={id('city')}>City</label><input id={id('city')} name="city" value={v('city')} /></div>
		<div class="field"><label for={id('state')}>State</label><input id={id('state')} name="state" value={v('state')} /></div>
		<div class="field"><label for={id('zip')}>ZIP</label><input id={id('zip')} name="postalCode" value={v('postalCode')} /></div>
	</div>
</fieldset>

{#if customFields.length}
	<fieldset>
		<legend>More</legend>
		<div class="form-grid">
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
	</fieldset>
{/if}
