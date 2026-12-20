/** Reads PersonForm fields into the shape the people API takes. */
export function readPersonForm(form: HTMLFormElement, customFields: { key: string; type: string }[]) {
	const fd = new FormData(form);
	const s = (k: string) => String(fd.get(k) ?? '');
	const custom: Record<string, string | boolean | null> = {};
	for (const f of customFields) {
		const raw = fd.get(`custom.${f.key}`);
		custom[f.key] = f.type === 'boolean' ? raw === 'on' : raw ? String(raw) : null;
	}
	return {
		firstName: s('firstName'),
		middleName: s('middleName'),
		lastName: s('lastName'),
		suffix: s('suffix'),
		preferredName: s('preferredName'),
		mobilePhone: s('mobilePhone'),
		email: s('email'),
		birthDate: s('birthDate'),
		gender: s('gender') || null,
		weddingDate: s('weddingDate'),
		firstVisitDate: s('firstVisitDate'),
		nonMemberStatus: s('nonMemberStatus') || 'attender',
		nonResident: fd.get('nonResident') === 'on',
		visitationWorker: fd.get('visitationWorker') === 'on',
		workerPhone: s('workerPhone'),
		workerEmail: s('workerEmail'),
		deceasedDate: s('deceasedDate'),
		address1: s('address1'),
		address2: s('address2'),
		city: s('city'),
		state: s('state'),
		postalCode: s('postalCode'),
		...(customFields.length ? { custom } : {})
	};
}
