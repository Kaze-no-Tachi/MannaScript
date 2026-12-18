/** Fields a CSV column can be mapped to, per import target. Shared by the importer and the column mapper page. */
export type ImportTarget = 'people' | 'giving';

export interface FieldDef {
	key: string;
	label: string;
	group: string;
	/** Needs a giving permission to import. */
	giving?: boolean;
}

export const PEOPLE_FIELDS: FieldDef[] = [
	{ key: 'person.externalRef', label: 'Person ID in the old system', group: 'Person' },
	{ key: 'person.firstName', label: 'First name', group: 'Person' },
	{ key: 'person.lastName', label: 'Last name', group: 'Person' },
	{ key: 'person.middleName', label: 'Middle name', group: 'Person' },
	{ key: 'person.suffix', label: 'Suffix', group: 'Person' },
	{ key: 'person.preferredName', label: 'Preferred name', group: 'Person' },
	{ key: 'person.birthDate', label: 'Birth date', group: 'Person' },
	{ key: 'person.gender', label: 'Gender', group: 'Person' },
	{ key: 'person.mobilePhone', label: 'Mobile phone', group: 'Person' },
	{ key: 'person.email', label: 'Email', group: 'Person' },
	{ key: 'person.weddingDate', label: 'Wedding date', group: 'Person' },
	{ key: 'person.firstVisitDate', label: 'First visit date', group: 'Person' },
	{ key: 'person.deceasedDate', label: 'Date of death', group: 'Person' },
	{ key: 'person.nonMemberStatus', label: 'Status if not a member (attender, visitor, prospect)', group: 'Person' },
	{ key: 'person.nonResident', label: 'Non-resident member (yes/no)', group: 'Person' },
	{ key: 'person.householdRole', label: 'Role in household (head, spouse, child, other)', group: 'Person' },
	{ key: 'household.externalRef', label: 'Household / family ID in the old system', group: 'Household' },
	{ key: 'household.name', label: 'Household name', group: 'Household' },
	{ key: 'household.address1', label: 'Address line 1', group: 'Household' },
	{ key: 'household.address2', label: 'Address line 2', group: 'Household' },
	{ key: 'household.city', label: 'City', group: 'Household' },
	{ key: 'household.state', label: 'State', group: 'Household' },
	{ key: 'household.postalCode', label: 'ZIP code', group: 'Household' },
	{ key: 'household.homePhone', label: 'Home phone', group: 'Household' },
	{ key: 'received.date', label: 'Date received into membership', group: 'Church book' },
	{ key: 'received.method', label: 'How received (experience and baptism, letter, statement, restored)', group: 'Church book' },
	{ key: 'received.church', label: 'Received from church (letter)', group: 'Church book' },
	{ key: 'dismissed.date', label: 'Date dismissed', group: 'Church book' },
	{ key: 'dismissed.method', label: 'How dismissed (letter, death, exclusion, own request)', group: 'Church book' },
	{ key: 'dismissed.church', label: 'Dismissed to church (letter)', group: 'Church book' },
	{ key: 'salvation.date', label: 'Salvation date', group: 'Spiritual records' },
	{ key: 'baptism.date', label: 'Baptism date', group: 'Spiritual records' },
	{ key: 'baptism.church', label: 'Baptized at (church)', group: 'Spiritual records' },
	{ key: 'baptism.elsewhere', label: 'Baptized at another church (yes/no)', group: 'Spiritual records' },
	{ key: 'givingUnit.envelopeNumber', label: 'Envelope number (household)', group: 'Giving', giving: true }
];

export const GIVING_FIELDS: FieldDef[] = [
	{ key: 'unit.externalRef', label: 'Household or person ID in the old system', group: 'Giver' },
	{ key: 'unit.envelopeNumber', label: 'Envelope number', group: 'Giver' },
	{ key: 'unit.name', label: 'Giver name', group: 'Giver' },
	{ key: 'gift.date', label: 'Gift date', group: 'Gift' },
	{ key: 'gift.fund', label: 'Fund', group: 'Gift' },
	{ key: 'gift.amount', label: 'Amount', group: 'Gift' },
	{ key: 'gift.method', label: 'Method (cash, check, other, noncash)', group: 'Gift' },
	{ key: 'gift.checkNumber', label: 'Check number', group: 'Gift' },
	{ key: 'gift.batchRef', label: 'Batch', group: 'Gift' },
	{ key: 'gift.noncashDescription', label: 'Noncash gift description', group: 'Gift' },
	{ key: 'gift.memo', label: 'Memo', group: 'Gift' }
];

export function fieldsFor(target: ImportTarget) {
	return target === 'people' ? PEOPLE_FIELDS : GIVING_FIELDS;
}

export function isKnownField(target: ImportTarget, key: string) {
	return fieldsFor(target).some((f) => f.key === key) || (target === 'people' && /^custom\.[a-z0-9_]+$/.test(key));
}
