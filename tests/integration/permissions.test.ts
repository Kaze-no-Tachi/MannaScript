/**
 * The permission matrix: every API route and every page, for every built-in role.
 *
 * One table (ROUTES and PAGES below) says which permissions open each route. Which permissions each
 * role holds comes from the PRD access table in src/lib/permissions.ts. The test checks both
 * directions: roles that should get in are not refused, and roles that should not get in are refused.
 * A last test fails if any route or page file is missing from the table.
 *
 * Allowed requests use bodies or ids that cannot change data (invalid fields, unknown ids), so the
 * matrix can run against shared test data.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { as, ROLES, type RoleKey } from '../helpers/session';
import { one, q } from '../helpers/db';
import { makeHousehold, makePerson, addEvent } from '../helpers/fixtures';
import { builtinPermissions, type Permission } from '../../src/lib/permissions';
import type { Client } from '../helpers/client';

const NONE = '00000000-0000-4000-8000-000000000000';
type Access = Permission[] | 'signedIn';
interface Entry {
	method: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT';
	/** Route file pattern, e.g. /api/v1/people/[id] */
	route: string;
	/** Concrete path, with ids filled in from fixtures. */
	path: (f: Fx) => string;
	any: Access;
	body?: unknown;
	multipart?: boolean;
	/** Roles that hold a permission but only for their own class: this record is outside it, so they are refused. */
	scoped?: boolean;
}
interface Fx {
	person: string;
	household: string;
	event: string;
	spiritual: string;
	note: string;
	unit: string;
	envelope: string;
	contribution: string;
	list: string;
	photo: string;
	batch: string;
	run: string;
	group: string;
	/** A Sunday school class nobody in the test roles teaches. */
	cls: string;
	deposit: string;
	visitor: string;
	/** A user none of the test roles is. */
	user: string;
}

const peopleView: Permission[] = ['people.view'];
const peopleEdit: Permission[] = ['people.edit'];
const givingView: Permission[] = ['giving.view'];
const givingEdit: Permission[] = ['giving.edit'];
const admin: Permission[] = ['admin.users'];
const settings: Permission[] = ['admin.settings'];
/** Custom reports: anyone who can see people, giving or attendance. */
const builder: Permission[] = ['people.view', 'giving.view', 'attendance.view'];
const letters: Permission[] = ['letters.send'];
const lettersManage: Permission[] = ['letters.manage', 'admin.settings'];

const ROUTES: Entry[] = [
	{ method: 'GET', route: '/api/v1/me', path: () => '/api/v1/me', any: 'signedIn' },
	{ method: 'PATCH', route: '/api/v1/me/preferences', path: () => '/api/v1/me/preferences', any: 'signedIn', body: {} },
	{ method: 'GET', route: '/api/v1/settings/church', path: () => '/api/v1/settings/church', any: 'signedIn' },
	{ method: 'PATCH', route: '/api/v1/settings/church', path: () => '/api/v1/settings/church', any: settings, body: { name: '' } },
	{ method: 'POST', route: '/api/v1/settings/branding/logo', path: () => '/api/v1/settings/branding/logo', any: settings, multipart: true },
	{ method: 'DELETE', route: '/api/v1/settings/branding/logo', path: () => '/api/v1/settings/branding/logo', any: settings },
	{ method: 'GET', route: '/api/v1/settings/branding/sample', path: () => '/api/v1/settings/branding/sample', any: settings },
	{ method: 'POST', route: '/api/v1/visit-sheets', path: () => '/api/v1/visit-sheets', any: ['visitation.log'], body: {} },
	{ method: 'GET', route: '/api/v1/me/passkeys', path: () => '/api/v1/me/passkeys', any: 'signedIn' },
	{ method: 'GET', route: '/api/v1/apps', path: () => '/api/v1/apps', any: 'signedIn' },
	{ method: 'POST', route: '/api/v1/apps', path: () => '/api/v1/apps', any: 'signedIn', body: {} },
	{ method: 'DELETE', route: '/api/v1/apps/[id]', path: () => '/api/v1/apps/00000000-0000-4000-8000-000000000000', any: 'signedIn' },
	{ method: 'POST', route: '/api/v1/me/passkeys', path: () => '/api/v1/me/passkeys', any: 'signedIn', body: {} },
	{ method: 'POST', route: '/api/v1/me/passkeys/options', path: () => '/api/v1/me/passkeys/options', any: 'signedIn', body: {} },
	{ method: 'PATCH', route: '/api/v1/me/passkeys/[id]', path: () => `/api/v1/me/passkeys/${NONE}`, any: 'signedIn', body: { name: 'x' } },
	{ method: 'DELETE', route: '/api/v1/me/passkeys/[id]', path: () => `/api/v1/me/passkeys/${NONE}`, any: 'signedIn' },
	{ method: 'DELETE', route: '/api/v1/me/google', path: () => '/api/v1/me/google', any: 'signedIn' },
	{ method: 'DELETE', route: '/api/v1/users/[id]/google', path: () => `/api/v1/users/${NONE}/google`, any: ['admin.users'] },
	{ method: 'GET', route: '/api/v1/users/[id]/passkeys', path: () => `/api/v1/users/${NONE}/passkeys`, any: ['admin.users'] },
	{ method: 'DELETE', route: '/api/v1/users/[id]/passkeys', path: () => `/api/v1/users/${NONE}/passkeys`, any: ['admin.users'] },
	// Someone else's passkeys and sessions: admin.users (a user's own are covered in users-page.test.ts).
	{ method: 'DELETE', route: '/api/v1/users/[id]/passkeys/[pid]', path: () => `/api/v1/users/${NONE}/passkeys/${NONE}`, any: ['admin.users'] },
	{ method: 'DELETE', route: '/api/v1/users/[id]/sessions', path: () => `/api/v1/users/${NONE}/sessions`, any: ['admin.users'] },
	{ method: 'DELETE', route: '/api/v1/users/[id]/sessions/[sid]', path: () => `/api/v1/users/${NONE}/sessions/none`, any: ['admin.users'] },
	{ method: 'DELETE', route: '/api/v1/users/[id]/two-factor', path: () => `/api/v1/users/${NONE}/two-factor`, any: ['admin.users'] },
	{ method: 'GET', route: '/api/v1/branding/logo/[key]', path: () => `/api/v1/branding/logo/${NONE}`, any: 'signedIn' },
	{ method: 'GET', route: '/api/v1/settings/security', path: () => '/api/v1/settings/security', any: ['admin.settings', 'admin.users'] },
	{ method: 'PATCH', route: '/api/v1/settings/security', path: () => '/api/v1/settings/security', any: settings, body: {} },
	{ method: 'GET', route: '/api/v1/settings/email', path: () => '/api/v1/settings/email', any: settings },
	{ method: 'PATCH', route: '/api/v1/settings/email', path: () => '/api/v1/settings/email', any: settings, body: { port: 'not-a-port' } },
	{ method: 'POST', route: '/api/v1/settings/email/test', path: () => '/api/v1/settings/email/test', any: settings, body: {} },
	{ method: 'GET', route: '/api/v1/settings/email/templates', path: () => '/api/v1/settings/email/templates', any: settings },
	{ method: 'PATCH', route: '/api/v1/settings/email/templates/[key]', path: () => '/api/v1/settings/email/templates/follow_ups_due', any: settings, body: { subject: '{nope}' } },
	{ method: 'GET', route: '/api/v1/settings/email/templates/[key]/preview', path: () => '/api/v1/settings/email/templates/invite/preview', any: settings },
	{ method: 'GET', route: '/api/v1/settings/email/sent', path: () => '/api/v1/settings/email/sent', any: settings },
	{ method: 'POST', route: '/api/v1/settings/email/deliverability', path: () => '/api/v1/settings/email/deliverability', any: settings, body: {} },
	{ method: 'PUT', route: '/api/v1/settings/email/weekly-summary', path: () => '/api/v1/settings/email/weekly-summary', any: settings, body: {} },
	{ method: 'GET', route: '/api/v1/settings/storage', path: () => '/api/v1/settings/storage', any: settings },
	{ method: 'POST', route: '/api/v1/settings/storage', path: () => '/api/v1/settings/storage', any: settings, body: {} },
	{ method: 'GET', route: '/api/v1/me/digests', path: () => '/api/v1/me/digests', any: 'signedIn' },
	{ method: 'PUT', route: '/api/v1/me/digests', path: () => '/api/v1/me/digests', any: 'signedIn', body: {} },
	{ method: 'GET', route: '/api/v1/audit', path: () => '/api/v1/audit', any: ['audit.view'] },

	// Letters: templates for letters.manage or admin.settings; making letters for letters.send (with people.view).
	{ method: 'GET', route: '/api/v1/letters/templates', path: () => '/api/v1/letters/templates', any: [...letters, ...lettersManage] },
	{ method: 'POST', route: '/api/v1/letters/templates', path: () => '/api/v1/letters/templates', any: lettersManage, body: { name: '' } },
	{ method: 'GET', route: '/api/v1/letters/templates/[id]', path: () => `/api/v1/letters/templates/${NONE}`, any: [...letters, ...lettersManage] },
	{ method: 'PATCH', route: '/api/v1/letters/templates/[id]', path: () => `/api/v1/letters/templates/${NONE}`, any: lettersManage, body: { name: '' } },
	{ method: 'DELETE', route: '/api/v1/letters/templates/[id]', path: () => `/api/v1/letters/templates/${NONE}`, any: lettersManage },
	{ method: 'GET', route: '/api/v1/letters/templates/[id]/history', path: () => `/api/v1/letters/templates/${NONE}/history`, any: lettersManage },
	{ method: 'POST', route: '/api/v1/letters/templates/[id]/signature', path: () => `/api/v1/letters/templates/${NONE}/signature`, any: lettersManage, multipart: true },
	{ method: 'DELETE', route: '/api/v1/letters/templates/[id]/signature', path: () => `/api/v1/letters/templates/${NONE}/signature`, any: lettersManage },
	{ method: 'GET', route: '/api/v1/letters/settings', path: () => '/api/v1/letters/settings', any: lettersManage },
	{ method: 'PUT', route: '/api/v1/letters/settings', path: () => '/api/v1/letters/settings', any: lettersManage, body: { windowEnvelope: 'x' } },
	{ method: 'POST', route: '/api/v1/letters/preview', path: () => '/api/v1/letters/preview', any: letters, body: {} },
	{ method: 'POST', route: '/api/v1/letters/draft', path: () => '/api/v1/letters/draft', any: letters, body: {} },
	{ method: 'GET', route: '/api/v1/letters/choices/[personId]', path: () => `/api/v1/letters/choices/${NONE}`, any: letters },
	{ method: 'POST', route: '/api/v1/letters/batches', path: () => '/api/v1/letters/batches', any: letters, body: {} },
	{ method: 'GET', route: '/api/v1/letters/batches/[id]', path: () => `/api/v1/letters/batches/${NONE}`, any: letters },
	{ method: 'GET', route: '/api/v1/letters/batches/[id]/pdf', path: () => `/api/v1/letters/batches/${NONE}/pdf`, any: letters },
	{ method: 'GET', route: '/api/v1/letters/batches/[id]/labels', path: () => `/api/v1/letters/batches/${NONE}/labels`, any: letters },
	{ method: 'POST', route: '/api/v1/letters/email', path: () => '/api/v1/letters/email', any: letters, body: {} },
	{ method: 'GET', route: '/api/v1/letters/log/[id]/pdf', path: () => `/api/v1/letters/log/${NONE}/pdf`, any: letters },

	{ method: 'GET', route: '/api/v1/people', path: () => '/api/v1/people', any: ['people.view', 'people.class', 'people.names'] },
	{ method: 'GET', route: '/api/v1/search', path: () => '/api/v1/search?q=zz', any: ['people.view'] },
	{ method: 'POST', route: '/api/v1/people', path: () => '/api/v1/people', any: peopleEdit, body: {} },
	{ method: 'POST', route: '/api/v1/people/add', path: () => '/api/v1/people/add', any: peopleEdit, body: {} },
	{ method: 'GET', route: '/api/v1/people/[id]', path: (f) => `/api/v1/people/${f.person}`, any: ['people.view', 'people.class'], scoped: true },
	{ method: 'PATCH', route: '/api/v1/people/[id]', path: (f) => `/api/v1/people/${f.person}`, any: peopleEdit, body: { firstName: '' } },
	{ method: 'DELETE', route: '/api/v1/people/[id]', path: () => `/api/v1/people/${NONE}`, any: peopleEdit },
	{ method: 'POST', route: '/api/v1/people/[id]/join', path: (f) => `/api/v1/people/${f.visitor}/join`, any: peopleEdit, body: {} },
	{ method: 'POST', route: '/api/v1/people/[id]/move', path: (f) => `/api/v1/people/${f.person}/move`, any: peopleEdit, body: {} },
	{ method: 'GET', route: '/api/v1/people/[id]/membership-events', path: (f) => `/api/v1/people/${f.person}/membership-events`, any: ['people.view', 'people.class'], scoped: true },
	{ method: 'POST', route: '/api/v1/people/[id]/membership-events', path: (f) => `/api/v1/people/${f.person}/membership-events`, any: peopleEdit, body: {} },
	{ method: 'GET', route: '/api/v1/people/[id]/spiritual-records', path: (f) => `/api/v1/people/${f.person}/spiritual-records`, any: ['spiritual.view'] },
	{ method: 'POST', route: '/api/v1/people/[id]/spiritual-records', path: (f) => `/api/v1/people/${f.person}/spiritual-records`, any: ['spiritual.edit'], body: {} },
	{ method: 'GET', route: '/api/v1/people/[id]/pastoral-notes', path: (f) => `/api/v1/people/${f.person}/pastoral-notes`, any: ['pastoral.view'] },
	{ method: 'POST', route: '/api/v1/people/[id]/pastoral-notes', path: (f) => `/api/v1/people/${f.person}/pastoral-notes`, any: ['pastoral.edit'], body: {} },
	{ method: 'POST', route: '/api/v1/people/[id]/photo', path: (f) => `/api/v1/people/${f.person}/photo`, any: peopleEdit, multipart: true },
	{ method: 'DELETE', route: '/api/v1/people/[id]/photo', path: () => `/api/v1/people/${NONE}/photo`, any: peopleEdit },
	{ method: 'GET', route: '/api/v1/people/[id]/documents', path: (f) => `/api/v1/people/${f.person}/documents`, any: peopleView },
	{ method: 'POST', route: '/api/v1/people/[id]/documents', path: (f) => `/api/v1/people/${f.person}/documents`, any: peopleEdit, multipart: true },
	{ method: 'GET', route: '/api/v1/households/[id]/documents', path: (f) => `/api/v1/households/${f.household}/documents`, any: peopleView },
	{ method: 'POST', route: '/api/v1/households/[id]/documents', path: (f) => `/api/v1/households/${f.household}/documents`, any: peopleEdit, multipart: true },
	{ method: 'PATCH', route: '/api/v1/documents/[id]', path: () => `/api/v1/documents/${NONE}`, any: peopleEdit, body: { title: 'x' } },
	{ method: 'DELETE', route: '/api/v1/documents/[id]', path: () => `/api/v1/documents/${NONE}`, any: peopleEdit },
	{ method: 'GET', route: '/api/v1/documents/[id]/file', path: () => `/api/v1/documents/${NONE}/file`, any: peopleView },
	{ method: 'GET', route: '/api/v1/settings/documents', path: () => '/api/v1/settings/documents', any: settings },
	{ method: 'PUT', route: '/api/v1/settings/documents', path: () => '/api/v1/settings/documents', any: settings, body: { categories: 'x' } },
	{ method: 'PATCH', route: '/api/v1/membership-events/[id]', path: () => `/api/v1/membership-events/${NONE}`, any: peopleEdit, body: {} },
	{ method: 'DELETE', route: '/api/v1/membership-events/[id]', path: () => `/api/v1/membership-events/${NONE}`, any: peopleEdit },
	{ method: 'GET', route: '/api/v1/spiritual-records/[id]', path: () => `/api/v1/spiritual-records/${NONE}`, any: ['spiritual.view'] },
	{ method: 'PATCH', route: '/api/v1/spiritual-records/[id]', path: () => `/api/v1/spiritual-records/${NONE}`, any: ['spiritual.edit'], body: {} },
	{ method: 'DELETE', route: '/api/v1/spiritual-records/[id]', path: () => `/api/v1/spiritual-records/${NONE}`, any: ['spiritual.edit'] },
	{ method: 'DELETE', route: '/api/v1/pastoral-notes/[id]', path: () => `/api/v1/pastoral-notes/${NONE}`, any: ['pastoral.edit'] },
	{ method: 'POST', route: '/api/v1/relationships', path: () => '/api/v1/relationships', any: peopleEdit, body: {} },
	{ method: 'DELETE', route: '/api/v1/relationships/[id]', path: () => `/api/v1/relationships/${NONE}`, any: peopleEdit },

	{ method: 'POST', route: '/api/v1/visits', path: () => '/api/v1/visits', any: ['visitation.log'], body: {} },
	{ method: 'PATCH', route: '/api/v1/visits/[id]', path: () => `/api/v1/visits/${NONE}`, any: ['visitation.log'], body: {} },
	{ method: 'DELETE', route: '/api/v1/visits/[id]', path: () => `/api/v1/visits/${NONE}`, any: ['visitation.log'] },
	{ method: 'GET', route: '/api/v1/people/[id]/visits', path: (f) => `/api/v1/people/${f.person}/visits`, any: ['people.view', 'people.class'], scoped: true },
	{ method: 'PATCH', route: '/api/v1/people/[id]/follow-up', path: (f) => `/api/v1/people/${f.person}/follow-up`, any: ['visitation.log'], body: { nextStepDue: 'not a date' } },
	{ method: 'GET', route: '/api/v1/settings/visitation', path: () => '/api/v1/settings/visitation', any: ['people.view', 'admin.settings'] },
	{ method: 'PATCH', route: '/api/v1/settings/visitation', path: () => '/api/v1/settings/visitation', any: settings, body: {} },
	{ method: 'GET', route: '/api/v1/dashboard/follow-up', path: () => '/api/v1/dashboard/follow-up', any: peopleView },
	{ method: 'GET', route: '/api/v1/visitation/sheet', path: () => '/api/v1/visitation/sheet', any: ['visitation.log'] },
	{ method: 'GET', route: '/api/v1/pdf/visitation-sheet', path: () => '/api/v1/pdf/visitation-sheet?zip=00000', any: ['visitation.log'] },
	{ method: 'GET', route: '/api/v1/visitors', path: () => '/api/v1/visitors', any: ['people.view', 'people.class'] },
	{ method: 'GET', route: '/api/v1/visit-links', path: () => '/api/v1/visit-links', any: ['visitation.log'] },
	{ method: 'POST', route: '/api/v1/visit-links', path: () => '/api/v1/visit-links', any: ['visitation.log'], body: {} },
	{ method: 'DELETE', route: '/api/v1/visit-links/[id]', path: () => `/api/v1/visit-links/${NONE}`, any: ['visitation.log'] },
	{ method: 'PUT', route: '/api/v1/people/[id]/usher', path: (f) => `/api/v1/people/${f.person}/usher`, any: admin, body: { usher: 'x' } },
	{ method: 'POST', route: '/api/v1/people/[id]/pass-link', path: () => `/api/v1/people/${NONE}/pass-link`, any: admin, body: {} },
	{ method: 'GET', route: '/api/v1/passes', path: () => '/api/v1/passes', any: admin },
	{ method: 'DELETE', route: '/api/v1/passes/[id]', path: () => `/api/v1/passes/${NONE}`, any: admin },
	{ method: 'PATCH', route: '/api/v1/settings/passes', path: () => '/api/v1/settings/passes', any: settings, body: {} },
	{ method: 'POST', route: '/api/v1/visit-links/[id]/email', path: () => `/api/v1/visit-links/${NONE}/email`, any: ['visitation.log'], body: {} },
	{ method: 'GET', route: '/api/v1/visit-links/worker/[id]', path: () => `/api/v1/visit-links/worker/${NONE}`, any: ['visitation.log'] },
	{ method: 'GET', route: '/api/v1/visit-reports', path: () => '/api/v1/visit-reports', any: ['visitation.log'] },
	{ method: 'POST', route: '/api/v1/visit-reports/[id]/approve', path: () => `/api/v1/visit-reports/${NONE}/approve`, any: ['visitation.log'], body: {} },
	{ method: 'POST', route: '/api/v1/visit-reports/[id]/reject', path: () => `/api/v1/visit-reports/${NONE}/reject`, any: ['visitation.log'], body: {} },
	{ method: 'GET', route: '/api/v1/visitation/workers', path: () => '/api/v1/visitation/workers', any: ['visitation.log', 'people.view'] },
	{ method: 'GET', route: '/api/v1/visitation/assignable', path: () => '/api/v1/visitation/assignable?q=zz', any: ['visitation.log', 'people.view'] },

	{ method: 'GET', route: '/api/v1/households', path: () => '/api/v1/households', any: peopleView },
	{ method: 'POST', route: '/api/v1/households', path: () => '/api/v1/households', any: peopleEdit, body: {} },
	{ method: 'GET', route: '/api/v1/households/[id]', path: (f) => `/api/v1/households/${f.household}`, any: peopleView },
	{ method: 'PATCH', route: '/api/v1/households/[id]', path: (f) => `/api/v1/households/${f.household}`, any: peopleEdit, body: { name: '' } },
	{ method: 'DELETE', route: '/api/v1/households/[id]', path: () => `/api/v1/households/${NONE}`, any: peopleEdit },
	{ method: 'POST', route: '/api/v1/households/[id]/photo', path: (f) => `/api/v1/households/${f.household}/photo`, any: peopleEdit, multipart: true },
	{ method: 'DELETE', route: '/api/v1/households/[id]/photo', path: () => `/api/v1/households/${NONE}/photo`, any: peopleEdit },

	{ method: 'GET', route: '/api/v1/custom-fields', path: () => '/api/v1/custom-fields', any: ['people.view', 'people.class', 'admin.settings'] },
	{ method: 'POST', route: '/api/v1/custom-fields', path: () => '/api/v1/custom-fields', any: settings, body: {} },
	{ method: 'PATCH', route: '/api/v1/custom-fields/[id]', path: () => `/api/v1/custom-fields/${NONE}`, any: settings, body: {} },
	{ method: 'DELETE', route: '/api/v1/custom-fields/[id]', path: () => `/api/v1/custom-fields/${NONE}`, any: settings },

	{ method: 'GET', route: '/api/v1/roll', path: () => '/api/v1/roll', any: peopleView },
	{ method: 'GET', route: '/api/v1/directory', path: () => '/api/v1/directory', any: ['people.view', 'people.class'] },
	{ method: 'GET', route: '/api/v1/reports/clerk', path: () => '/api/v1/reports/clerk?year=2026', any: peopleView },
	{ method: 'GET', route: '/api/v1/reports/birthdays', path: () => '/api/v1/reports/birthdays?month=4', any: peopleView },
	{ method: 'GET', route: '/api/v1/reports/funds', path: () => '/api/v1/reports/funds?year=2026', any: givingView },
	// Standard reports: each report's own rule (tests/integration/standard-reports.test.ts covers them all).
	{ method: 'GET', route: '/api/v1/reports/standard/[id]', path: () => '/api/v1/reports/standard/roll', any: peopleView },
	{ method: 'GET', route: '/api/v1/reports/standard/[id]', path: () => '/api/v1/reports/standard/giving-by-fund?format=csv', any: givingView },
	{ method: 'GET', route: '/api/v1/reports/standard/[id]', path: () => '/api/v1/reports/standard/missing-lately', any: ['ss.view'] },
	{ method: 'GET', route: '/api/v1/reports/custom', path: () => '/api/v1/reports/custom', any: builder },
	{ method: 'POST', route: '/api/v1/reports/custom', path: () => '/api/v1/reports/custom', any: builder, body: {} },
	{ method: 'POST', route: '/api/v1/reports/custom/preview', path: () => '/api/v1/reports/custom/preview', any: builder, body: {} },
	{ method: 'GET', route: '/api/v1/reports/custom/[id]', path: () => `/api/v1/reports/custom/${NONE}`, any: builder },
	{ method: 'PATCH', route: '/api/v1/reports/custom/[id]', path: () => `/api/v1/reports/custom/${NONE}`, any: builder, body: {} },
	{ method: 'DELETE', route: '/api/v1/reports/custom/[id]', path: () => `/api/v1/reports/custom/${NONE}`, any: builder },
	{ method: 'GET', route: '/api/v1/reports/custom/[id]/run', path: () => `/api/v1/reports/custom/${NONE}/run`, any: builder },
	{ method: 'GET', route: '/api/v1/lists', path: () => '/api/v1/lists', any: peopleView },
	{ method: 'POST', route: '/api/v1/lists', path: () => '/api/v1/lists', any: peopleView, body: {} },
	{ method: 'GET', route: '/api/v1/lists/[id]', path: (f) => `/api/v1/lists/${f.list}`, any: peopleView },
	{ method: 'DELETE', route: '/api/v1/lists/[id]', path: () => `/api/v1/lists/${NONE}`, any: peopleView },
	{ method: 'GET', route: '/api/v1/pdf/directory', path: () => '/api/v1/pdf/directory', any: peopleView },
	{ method: 'GET', route: '/api/v1/pdf/clerk-report', path: () => '/api/v1/pdf/clerk-report?year=2026', any: peopleView },
	{ method: 'GET', route: '/api/v1/pdf/letter-of-transfer/[eventId]', path: (f) => `/api/v1/pdf/letter-of-transfer/${f.event}`, any: peopleView },
	{ method: 'GET', route: '/photos/[key]', path: (f) => `/photos/${f.photo}?size=thumb`, any: ['people.view', 'people.class'], scoped: true },

	{ method: 'GET', route: '/api/v1/giving-units', path: () => '/api/v1/giving-units', any: givingView },
	{ method: 'POST', route: '/api/v1/giving-units', path: () => '/api/v1/giving-units', any: givingEdit, body: {} },
	{ method: 'GET', route: '/api/v1/giving-units/[id]', path: (f) => `/api/v1/giving-units/${f.unit}`, any: givingView },
	{ method: 'PATCH', route: '/api/v1/giving-units/[id]', path: (f) => `/api/v1/giving-units/${f.unit}`, any: givingEdit, body: { name: '' } },
	{ method: 'DELETE', route: '/api/v1/giving-units/[id]', path: () => `/api/v1/giving-units/${NONE}`, any: givingEdit },
	{ method: 'POST', route: '/api/v1/people/[id]/events', path: (f) => `/api/v1/people/${f.person}/events`, any: ['people.edit', 'spiritual.edit'], body: {} },
	{ method: 'GET', route: '/api/v1/people/[id]/events/context', path: (f) => `/api/v1/people/${f.person}/events/context`, any: ['people.view', 'people.class'], scoped: true },
	{ method: 'GET', route: '/api/v1/groups', path: () => '/api/v1/groups', any: ['groups.view', 'groups.edit', 'ss.view', 'ss.edit', 'ss.class'] },
	{ method: 'POST', route: '/api/v1/groups', path: () => '/api/v1/groups', any: ['groups.edit', 'ss.edit'], body: {} },
	{ method: 'GET', route: '/api/v1/groups/[id]', path: (f) => `/api/v1/groups/${f.group}`, any: ['groups.view'], scoped: true },
	{ method: 'PATCH', route: '/api/v1/groups/[id]', path: (f) => `/api/v1/groups/${f.group}`, any: ['groups.edit'], scoped: true, body: { name: '' } },
	{ method: 'DELETE', route: '/api/v1/groups/[id]', path: () => `/api/v1/groups/${NONE}`, any: ['groups.view', 'groups.edit', 'ss.view', 'ss.edit', 'ss.class'], scoped: true },
	{ method: 'POST', route: '/api/v1/groups/[id]/members', path: (f) => `/api/v1/groups/${f.group}/members`, any: ['groups.edit'], scoped: true, body: {} },
	{ method: 'PATCH', route: '/api/v1/group-members/[id]', path: () => `/api/v1/group-members/${NONE}`, any: ['groups.view', 'groups.edit', 'ss.view', 'ss.edit', 'ss.class'], scoped: true, body: {} },
	{ method: 'GET', route: '/api/v1/groups/[id]/attendance', path: (f) => `/api/v1/groups/${f.group}/attendance?date=2026-12-13`, any: ['groups.edit'], scoped: true },
	{ method: 'PUT', route: '/api/v1/groups/[id]/attendance', path: (f) => `/api/v1/groups/${f.group}/attendance`, any: ['groups.edit'], scoped: true, body: {} },
	{ method: 'GET', route: '/api/v1/groups/[id]/roster', path: (f) => `/api/v1/groups/${f.group}/roster`, any: ['groups.view'], scoped: true },
	{ method: 'GET', route: '/api/v1/groups/[id]/export', path: (f) => `/api/v1/groups/${f.group}/export`, any: ['groups.view'], scoped: true },
	{ method: 'GET', route: '/api/v1/groups/[id]/emails', path: (f) => `/api/v1/groups/${f.group}/emails`, any: ['groups.view'], scoped: true },
	{ method: 'GET', route: '/api/v1/sunday-school/departments', path: () => '/api/v1/sunday-school/departments', any: ['ss.view', 'ss.edit', 'ss.class'] },
	{ method: 'POST', route: '/api/v1/sunday-school/departments', path: () => '/api/v1/sunday-school/departments', any: ['ss.edit'], body: {} },
	{ method: 'PATCH', route: '/api/v1/sunday-school/departments/[id]', path: () => `/api/v1/sunday-school/departments/${NONE}`, any: ['ss.edit'], body: {} },
	{ method: 'GET', route: '/api/v1/sunday-school/classes/[id]/roll', path: (f) => `/api/v1/sunday-school/classes/${f.cls}/roll`, any: ['ss.class', 'ss.edit'], scoped: true },
	{ method: 'PUT', route: '/api/v1/sunday-school/classes/[id]/report', path: (f) => `/api/v1/sunday-school/classes/${f.cls}/report`, any: ['ss.class', 'ss.edit'], scoped: true, body: {} },
	{ method: 'GET', route: '/api/v1/sunday-school/classes/[id]/visitors', path: (f) => `/api/v1/sunday-school/classes/${f.cls}/visitors?q=Zz`, any: ['ss.class', 'ss.edit'], scoped: true },
	{ method: 'POST', route: '/api/v1/sunday-school/classes/[id]/visitors', path: (f) => `/api/v1/sunday-school/classes/${f.cls}/visitors`, any: ['ss.class', 'ss.edit'], scoped: true, body: {} },
	{ method: 'POST', route: '/api/v1/sunday-school/classes/[id]/assign', path: (f) => `/api/v1/sunday-school/classes/${f.cls}/assign`, any: ['ss.class', 'ss.edit'], scoped: true, body: {} },
	{ method: 'GET', route: '/api/v1/sunday-school/report', path: () => '/api/v1/sunday-school/report', any: ['ss.view'] },
	{ method: 'GET', route: '/api/v1/sunday-school/not-in-class', path: () => '/api/v1/sunday-school/not-in-class?audience=adult', any: ['ss.view'] },
	{ method: 'GET', route: '/api/v1/sunday-school/promotion', path: () => '/api/v1/sunday-school/promotion', any: ['ss.edit'] },
	{ method: 'POST', route: '/api/v1/sunday-school/promotion', path: () => '/api/v1/sunday-school/promotion', any: ['ss.edit'], body: {} },
	{ method: 'PUT', route: '/api/v1/sunday-school/grades', path: () => '/api/v1/sunday-school/grades', any: ['ss.edit', 'people.edit'], body: {} },
	{ method: 'GET', route: '/api/v1/settings/sunday-school', path: () => '/api/v1/settings/sunday-school', any: ['ss.view', 'ss.edit', 'admin.settings'] },
	{ method: 'PATCH', route: '/api/v1/settings/sunday-school', path: () => '/api/v1/settings/sunday-school', any: ['admin.settings', 'ss.edit'], body: { absentWeeks: 0 } },
	{ method: 'GET', route: '/api/v1/pdf/sunday-school-report', path: () => '/api/v1/pdf/sunday-school-report', any: ['ss.view'] },
	{ method: 'GET', route: '/api/v1/people/[id]/groups', path: (f) => `/api/v1/people/${f.person}/groups`, any: ['people.view', 'people.class'], scoped: true },
	{ method: 'GET', route: '/api/v1/settings/groups', path: () => '/api/v1/settings/groups', any: ['groups.view', 'groups.edit', 'ss.view', 'ss.edit', 'ss.class'] },
	{ method: 'PATCH', route: '/api/v1/settings/groups', path: () => '/api/v1/settings/groups', any: ['groups.edit'], body: {} },
	{ method: 'GET', route: '/api/v1/tags', path: () => '/api/v1/tags', any: peopleView },
	{ method: 'PATCH', route: '/api/v1/tags/[id]', path: () => `/api/v1/tags/${NONE}`, any: settings, body: {} },
	{ method: 'POST', route: '/api/v1/tags/[id]/merge', path: () => `/api/v1/tags/${NONE}/merge`, any: settings, body: {} },
	{ method: 'POST', route: '/api/v1/tags/bulk', path: () => '/api/v1/tags/bulk', any: peopleEdit, body: {} },
	{ method: 'POST', route: '/api/v1/people/[id]/tags', path: (f) => `/api/v1/people/${f.person}/tags`, any: peopleEdit, body: {} },
	{ method: 'DELETE', route: '/api/v1/people/[id]/tags/[tagId]', path: (f) => `/api/v1/people/${f.person}/tags/${NONE}`, any: peopleEdit },
	{ method: 'POST', route: '/api/v1/households/[id]/tags', path: (f) => `/api/v1/households/${f.household}/tags`, any: peopleEdit, body: {} },
	{ method: 'DELETE', route: '/api/v1/households/[id]/tags/[tagId]', path: (f) => `/api/v1/households/${f.household}/tags/${NONE}`, any: peopleEdit },
	{ method: 'GET', route: '/api/v1/settings/tags', path: () => '/api/v1/settings/tags', any: peopleView },
	{ method: 'PATCH', route: '/api/v1/settings/tags', path: () => '/api/v1/settings/tags', any: settings, body: {} },
	{ method: 'GET', route: '/api/v1/deposits', path: () => '/api/v1/deposits', any: ['giving.batch', 'giving.entry', 'giving.view'] },
	{ method: 'POST', route: '/api/v1/deposits', path: () => '/api/v1/deposits', any: ['giving.batch', 'giving.entry', 'giving.edit'], body: {} },
	{ method: 'GET', route: '/api/v1/deposits/undeposited', path: () => '/api/v1/deposits/undeposited', any: ['giving.batch', 'giving.entry', 'giving.view'] },
	{ method: 'GET', route: '/api/v1/deposits/[id]', path: () => `/api/v1/deposits/${NONE}`, any: ['giving.batch', 'giving.entry', 'giving.view'] },
	{ method: 'DELETE', route: '/api/v1/deposits/[id]', path: () => `/api/v1/deposits/${NONE}`, any: ['giving.batch', 'giving.entry', 'giving.edit'] },
	{ method: 'PUT', route: '/api/v1/deposits/[id]/items', path: () => `/api/v1/deposits/${NONE}/items`, any: ['giving.batch', 'giving.entry', 'giving.edit'], body: {} },
	{ method: 'POST', route: '/api/v1/deposits/[id]/deposited', path: () => `/api/v1/deposits/${NONE}/deposited`, any: givingEdit, body: {} },
	{ method: 'PATCH', route: '/api/v1/deposits/[id]/note', path: () => `/api/v1/deposits/${NONE}/note`, any: givingEdit, body: {} },
	{ method: 'GET', route: '/api/v1/deposits/[id]/slip', path: () => `/api/v1/deposits/${NONE}/slip`, any: ['giving.batch', 'giving.entry', 'giving.view'] },
	{ method: 'GET', route: '/api/v1/settings/deposits', path: () => '/api/v1/settings/deposits', any: ['giving.batch', 'giving.entry', 'giving.view'] },
	{ method: 'PATCH', route: '/api/v1/settings/deposits', path: () => '/api/v1/settings/deposits', any: givingEdit, body: {} },
	{ method: 'GET', route: '/api/v1/gifts', path: () => '/api/v1/gifts?from=2026-01-01&to=2026-12-31', any: ['giving.view', 'giving.entry'] },
	{ method: 'POST', route: '/api/v1/gifts', path: () => '/api/v1/gifts', any: ['giving.entry'], body: {} },
	{ method: 'GET', route: '/api/v1/givers', path: () => '/api/v1/givers?q=zzzz', any: ['giving.entry', 'giving.view'] },
	{ method: 'GET', route: '/api/v1/people/[id]/giving', path: (f) => `/api/v1/people/${f.person}/giving`, any: givingView },
	{ method: 'GET', route: '/api/v1/households/[id]/giving', path: (f) => `/api/v1/households/${f.household}/giving`, any: givingView },
	{ method: 'GET', route: '/api/v1/giving-units/[id]/statement/check', path: (f) => `/api/v1/giving-units/${f.unit}/statement/check?year=1999`, any: givingView },
	{ method: 'POST', route: '/api/v1/giving-units/[id]/statements', path: (f) => `/api/v1/giving-units/${f.unit}/statements`, any: givingEdit, body: { year: 1 } },
	{ method: 'GET', route: '/api/v1/statements/[id]', path: () => `/api/v1/statements/${NONE}`, any: givingView },
	{ method: 'POST', route: '/api/v1/statements/[id]/email', path: () => `/api/v1/statements/${NONE}/email`, any: givingEdit },
	{ method: 'GET', route: '/api/v1/giving-units/[id]/faith-promise', path: (f) => `/api/v1/giving-units/${f.unit}/faith-promise?year=2026`, any: givingView },
	{ method: 'PUT', route: '/api/v1/giving-units/[id]/faith-promise', path: (f) => `/api/v1/giving-units/${f.unit}/faith-promise`, any: givingEdit, body: { year: 1 } },
	{ method: 'GET', route: '/api/v1/reports/faith-promise', path: () => '/api/v1/reports/faith-promise?year=2026', any: givingView },
	{ method: 'GET', route: '/api/v1/giving-units/[id]/statement', path: (f) => `/api/v1/giving-units/${f.unit}/statement?year=1999`, any: givingView },
	{ method: 'GET', route: '/api/v1/giving-units/[id]/statements', path: (f) => `/api/v1/giving-units/${f.unit}/statements`, any: givingView },
	{ method: 'GET', route: '/api/v1/settings/statements', path: () => '/api/v1/settings/statements', any: givingView },
	{ method: 'PATCH', route: '/api/v1/settings/statements', path: () => '/api/v1/settings/statements', any: givingEdit, body: { acknowledgment: 'x' } },
	{ method: 'GET', route: '/api/v1/statement-runs', path: () => '/api/v1/statement-runs', any: givingView },
	{ method: 'POST', route: '/api/v1/statement-runs', path: () => '/api/v1/statement-runs', any: givingEdit, body: { year: 1999 } },
	{ method: 'GET', route: '/api/v1/statement-runs/[id]', path: (f) => `/api/v1/statement-runs/${f.run}`, any: givingView },
	{ method: 'GET', route: '/api/v1/statement-runs/[id]/pdf', path: () => `/api/v1/statement-runs/${NONE}/pdf`, any: givingView },
	{ method: 'POST', route: '/api/v1/statement-runs/[id]/email', path: () => `/api/v1/statement-runs/${NONE}/email`, any: givingEdit },
	{ method: 'GET', route: '/api/v1/statements/[id]/pdf', path: () => `/api/v1/statements/${NONE}/pdf`, any: givingView },
	{ method: 'POST', route: '/api/v1/giving-units/[id]/noncash', path: (f) => `/api/v1/giving-units/${f.unit}/noncash`, any: givingEdit, body: {} },
	{ method: 'POST', route: '/api/v1/giving-units/[id]/envelopes', path: (f) => `/api/v1/giving-units/${f.unit}/envelopes`, any: givingEdit, body: {} },
	{ method: 'GET', route: '/api/v1/envelopes/[number]', path: (f) => `/api/v1/envelopes/${f.envelope}`, any: ['giving.batch', 'giving.entry', 'giving.view'] },
	{ method: 'GET', route: '/api/v1/funds', path: () => '/api/v1/funds', any: ['giving.view', 'giving.batch', 'giving.entry'] },
	{ method: 'POST', route: '/api/v1/funds', path: () => '/api/v1/funds', any: givingEdit, body: {} },
	{ method: 'PATCH', route: '/api/v1/funds/[id]', path: () => `/api/v1/funds/${NONE}`, any: givingEdit, body: {} },
	{ method: 'DELETE', route: '/api/v1/funds/[id]', path: () => `/api/v1/funds/${NONE}`, any: givingEdit },
	{ method: 'GET', route: '/api/v1/contributions/[id]', path: (f) => `/api/v1/contributions/${f.contribution}`, any: givingView },
	{ method: 'GET', route: '/api/v1/contributions/[id]/receipt', path: (f) => `/api/v1/contributions/${f.contribution}/receipt`, any: ['giving.batch', 'giving.entry', 'giving.view'], scoped: true },
	{ method: 'POST', route: '/api/v1/contributions/[id]/void', path: (f) => `/api/v1/contributions/${f.contribution}/void`, any: givingEdit, body: {} },

	{ method: 'GET', route: '/api/v1/batches', path: () => '/api/v1/batches', any: ['giving.batch', 'giving.entry', 'giving.view'] },
	{ method: 'POST', route: '/api/v1/batches', path: () => '/api/v1/batches', any: ['giving.batch', 'giving.entry'], body: {} },
	{ method: 'GET', route: '/api/v1/batches/[id]', path: (f) => `/api/v1/batches/${f.batch}`, any: ['giving.batch', 'giving.entry', 'giving.view'], scoped: true },
	{ method: 'PATCH', route: '/api/v1/batches/[id]', path: (f) => `/api/v1/batches/${f.batch}`, any: ['giving.batch', 'giving.entry'], scoped: true, body: { label: '' } },
	{ method: 'DELETE', route: '/api/v1/batches/[id]', path: () => `/api/v1/batches/${NONE}`, any: ['giving.batch', 'giving.entry'], scoped: true },
	{ method: 'POST', route: '/api/v1/batches/[id]/entries', path: (f) => `/api/v1/batches/${f.batch}/entries`, any: ['giving.batch', 'giving.entry'], scoped: true, body: {} },
	{ method: 'DELETE', route: '/api/v1/batches/[id]/entries/[entryId]', path: (f) => `/api/v1/batches/${f.batch}/entries/${NONE}`, any: ['giving.batch', 'giving.entry'], scoped: true },
	{ method: 'POST', route: '/api/v1/batches/[id]/sign-off', path: (f) => `/api/v1/batches/${f.batch}/sign-off`, any: ['giving.batch', 'giving.entry'], scoped: true, body: {} },
	{ method: 'POST', route: '/api/v1/batches/[id]/close', path: (f) => `/api/v1/batches/${f.batch}/close`, any: ['giving.batch', 'giving.entry'], scoped: true },
	{ method: 'POST', route: '/api/v1/batches/[id]/reopen', path: (f) => `/api/v1/batches/${f.batch}/reopen`, any: givingEdit, body: {} },
	{ method: 'GET', route: '/api/v1/batches/[id]/deposit', path: (f) => `/api/v1/batches/${f.batch}/deposit`, any: ['giving.batch', 'giving.entry', 'giving.view'], scoped: true },
	{ method: 'GET', route: '/api/v1/settings/giving', path: () => '/api/v1/settings/giving', any: ['giving.batch', 'giving.entry', 'giving.view'] },
	{ method: 'PATCH', route: '/api/v1/settings/giving', path: () => '/api/v1/settings/giving', any: givingEdit, body: {} },

	{ method: 'GET', route: '/api/v1/import/presets', path: () => '/api/v1/import/presets', any: ['people.edit', 'giving.edit'] },
	{ method: 'POST', route: '/api/v1/import/inspect', path: () => '/api/v1/import/inspect', any: ['people.edit', 'giving.edit'], multipart: true },
	{ method: 'POST', route: '/api/v1/import', path: () => '/api/v1/import', any: ['people.edit', 'giving.edit'], multipart: true },
	{ method: 'GET', route: '/api/v1/export', path: () => '/api/v1/export', any: ['people.view', 'giving.view', 'admin.settings'] },

	{ method: 'GET', route: '/api/v1/users', path: () => '/api/v1/users', any: admin },
	{ method: 'POST', route: '/api/v1/users', path: () => '/api/v1/users', any: admin, body: {} },
	{ method: 'PATCH', route: '/api/v1/users/[id]', path: () => `/api/v1/users/${NONE}`, any: admin, body: {} },
	{ method: 'DELETE', route: '/api/v1/users/[id]', path: () => `/api/v1/users/${NONE}`, any: admin },
	{ method: 'GET', route: '/api/v1/users/[id]/deletion', path: () => `/api/v1/users/${NONE}/deletion`, any: admin },
	{ method: 'POST', route: '/api/v1/users/[id]/disable', path: () => `/api/v1/users/${NONE}/disable`, any: admin },
	{ method: 'POST', route: '/api/v1/users/[id]/enable', path: () => `/api/v1/users/${NONE}/enable`, any: admin },
	{ method: 'POST', route: '/api/v1/users/[id]/reset-link', path: () => `/api/v1/users/${NONE}/reset-link`, any: admin },
	{ method: 'POST', route: '/api/v1/users/[id]/invite', path: () => `/api/v1/users/${NONE}/invite`, any: admin },
	{ method: 'POST', route: '/api/v1/users/[id]/link-person', path: () => `/api/v1/users/${NONE}/link-person`, any: admin, body: { personId: NONE } },
	{ method: 'GET', route: '/api/v1/users/invites', path: () => '/api/v1/users/invites', any: admin },
	{ method: 'GET', route: '/api/v1/roles', path: () => '/api/v1/roles', any: admin },
	{ method: 'POST', route: '/api/v1/roles', path: () => '/api/v1/roles', any: admin, body: {} },
	{ method: 'PATCH', route: '/api/v1/roles/[id]', path: () => `/api/v1/roles/${NONE}`, any: admin, body: {} },
	{ method: 'DELETE', route: '/api/v1/roles/[id]', path: () => `/api/v1/roles/${NONE}`, any: admin },
	{ method: 'GET', route: '/api/v1/backups', path: () => '/api/v1/backups', any: settings },
	{ method: 'POST', route: '/api/v1/backups', path: () => '/api/v1/backups', any: settings },
	{ method: 'GET', route: '/api/v1/attendance', path: () => '/api/v1/attendance?date=2026-12-13', any: ['attendance.record', 'attendance.view'] },
	{ method: 'POST', route: '/api/v1/attendance/counts', path: () => '/api/v1/attendance/counts', any: ['attendance.record'], body: {} },
	{ method: 'GET', route: '/api/v1/attendance/report', path: () => '/api/v1/attendance/report', any: ['attendance.view'] },
	{ method: 'GET', route: '/api/v1/services', path: () => '/api/v1/services', any: ['admin.settings', 'attendance.record', 'attendance.view'] },
	{ method: 'POST', route: '/api/v1/services', path: () => '/api/v1/services', any: settings, body: {} },
	{ method: 'PATCH', route: '/api/v1/services/[id]', path: () => `/api/v1/services/${NONE}`, any: settings, body: {} },
	{ method: 'POST', route: '/api/v1/backups/[name]/restore', path: () => '/api/v1/backups/mannascript-20000101-000000/restore', any: settings, body: { confirm: 'no' } },
	{ method: 'GET', route: '/api/v1/go-live', path: () => '/api/v1/go-live', any: settings },
	{ method: 'PUT', route: '/api/v1/go-live/choices', path: () => '/api/v1/go-live/choices', any: settings, body: { reset: true } },
	{ method: 'POST', route: '/api/v1/go-live/remove', path: () => '/api/v1/go-live/remove', any: settings, body: { confirm: 'no' } },
	{ method: 'PUT', route: '/api/v1/go-live/checks/[key]', path: () => '/api/v1/go-live/checks/https', any: settings, body: { dismissed: false } },
	{ method: 'PUT', route: '/api/v1/go-live/by-hand', path: () => '/api/v1/go-live/by-hand', any: settings, body: { byHand: false } }
];

interface Page {
	route: string;
	path: (f: Fx) => string;
	any: Access;
	scoped?: boolean;
	/** Statuses that count as refused for this page (default 403, plus 404 when scoped). */
	deniedAs?: number[];
	/** Statuses that count as opened (default 200). */
	okAs?: number[];
}
const PAGES: Page[] = [
	// The Visitation team alone lands on My visits (303 from the dashboard).
	{ route: '/', path: () => '/', any: 'signedIn', okAs: [200, 303] },
	{ route: '/settings', path: () => '/settings', any: 'signedIn' },
	{ route: '/settings/account', path: () => '/settings/account', any: 'signedIn' },
	{ route: '/people', path: () => '/people', any: ['people.view', 'people.class', 'people.names'], okAs: [303] },
	{ route: '/church-book', path: () => '/church-book', any: ['people.view', 'spiritual.view'] },
	// Planned features (Soon): a page the user could not see in the menu is the normal 404.
	{ route: '/services', path: () => '/services', any: ['attendance.record', 'attendance.view'], deniedAs: [404] },
	{ route: '/messages', path: () => '/messages', any: ['people.view'], deniedAs: [404] },
	{ route: '/soon/[slug]', path: () => '/soon/events', any: ['people.view'], deniedAs: [404] },
	// Service attendance (head counts).
	{ route: '/attendance', path: () => '/attendance', any: ['attendance.record'] },
	{ route: '/attendance/report', path: () => '/attendance/report', any: ['attendance.view'] },
	{ route: '/visitation', path: () => '/visitation', any: ['people.view', 'visitation.log'], okAs: [303] },
	{ route: '/visits', path: () => '/visits', any: ['people.view', 'visitation.log'], okAs: [303] },
	// Any address no page answers: a 404 inside the layout, for everyone signed in.
	{ route: '/[...rest]', path: () => '/no-such-page-here', any: 'signedIn', okAs: [404] },
	{ route: '/visitation/follow-up', path: () => '/visitation/follow-up', any: ['people.view'] },
	{ route: '/members', path: () => '/members', any: ['people.view', 'people.class', 'people.names'] },
	{ route: '/members/new', path: () => '/members/new', any: peopleEdit },
	{ route: '/members/[id]', path: (f) => `/members/${f.person}`, any: ['people.view', 'people.class'], scoped: true },
	{ route: '/members/[id]/edit', path: (f) => `/members/${f.person}/edit`, any: peopleEdit },
	{ route: '/members/[id]/join', path: (f) => `/members/${f.visitor}/join`, any: peopleEdit },
	{ route: '/visitors', path: () => '/visitors', any: ['people.view', 'people.class'] },
	{ route: '/visitors/sheet', path: () => '/visitors/sheet', any: ['visitation.log'] },
	{ route: '/visits/new', path: (f) => `/visits/new?person=${f.visitor}`, any: ['visitation.log'] },
	{ route: '/visits/mine', path: () => '/visits/mine', any: ['visitation.log'] },
	{ route: '/visitation/links', path: () => '/visitation/links', any: ['visitation.log'] },
	{ route: '/visitation/reports', path: () => '/visitation/reports', any: ['visitation.log'] },
	{ route: '/members/[id]/history', path: (f) => `/members/${f.person}/history`, any: peopleView, scoped: true },
	{ route: '/households', path: () => '/households', any: peopleView },
	{ route: '/households/[id]', path: (f) => `/households/${f.household}`, any: peopleView },
	{ route: '/roll', path: () => '/roll', any: peopleView },
	{ route: '/spiritual', path: () => '/spiritual', any: ['spiritual.view'] },
	{ route: '/directory', path: () => '/directory', any: ['people.view', 'people.class'] },
	{ route: '/reports', path: () => '/reports', any: ['people.view', 'giving.view', 'attendance.view', 'ss.view'] },
	{ route: '/reports/[id]', path: () => '/reports/missing-information', any: peopleView },
	{ route: '/reports/[id]', path: () => '/reports/givers-to-check-on', any: givingView },
	{ route: '/reports/visitor-funnel/[step]', path: () => '/reports/visitor-funnel/first_visit', any: peopleView },
	{ route: '/reports/custom', path: () => '/reports/custom', any: builder },
	{ route: '/reports/new', path: () => '/reports/new', any: builder },
	// No report has this id: 404 for those who may open custom reports, 403 for everyone else.
	{ route: '/reports/custom/[id]', path: () => `/reports/custom/${NONE}`, any: builder, okAs: [404] },
	{ route: '/reports/custom/[id]/edit', path: () => `/reports/custom/${NONE}/edit`, any: builder, okAs: [404] },
	// Counters have no giving history: /giving sends them to their offerings (303).
	{ route: '/giving', path: () => '/giving', any: givingView, deniedAs: [403, 303] },
	{ route: '/giving/[id]', path: (f) => `/giving/${f.unit}`, any: givingView },
	{ route: '/giving/funds', path: () => '/giving/funds', any: givingView },
	{ route: '/groups', path: () => '/groups', any: ['groups.view', 'groups.edit'] },
	{ route: '/sunday-school', path: () => '/sunday-school', any: ['ss.view'] },
	{ route: '/sunday-school/not-in-class', path: () => '/sunday-school/not-in-class?audience=children', any: ['ss.view'] },
	{ route: '/sunday-school/classes/[id]', path: (f) => `/sunday-school/classes/${f.cls}`, any: ['ss.view', 'groups.view'], scoped: true },
	{ route: '/sunday-school/my-class', path: () => '/sunday-school/my-class', any: ['ss.class', 'ss.edit'] },
	{ route: '/sunday-school/sunday', path: () => '/sunday-school/sunday', any: ['ss.edit'] },
	{ route: '/sunday-school/report', path: () => '/sunday-school/report', any: ['ss.view'] },
	{ route: '/sunday-school/promotion', path: () => '/sunday-school/promotion', any: ['ss.edit'] },
	{ route: '/groups/[id]', path: (f) => `/groups/${f.group}`, any: ['groups.view'], scoped: true },
	{ route: '/giving/deposits', path: () => '/giving/deposits', any: ['giving.batch', 'giving.entry', 'giving.view'] },
	{ route: '/giving/deposits/[id]', path: (f) => `/giving/deposits/${f.deposit}`, any: ['giving.batch', 'giving.entry', 'giving.view'] },
	{ route: '/giving/offerings/direct', path: () => '/giving/offerings/direct', any: ['giving.view', 'giving.entry'] },
	{ route: '/giving/faith-promise', path: () => '/giving/faith-promise', any: givingView },
	{ route: '/giving/statements', path: () => '/giving/statements', any: givingView },
	{ route: '/giving/statements/[id]', path: (f) => `/giving/statements/${f.run}`, any: givingView },
	{ route: '/giving/offerings', path: () => '/giving/offerings', any: ['giving.batch', 'giving.entry', 'giving.view'] },
	{ route: '/giving/offerings/[id]', path: (f) => `/giving/offerings/${f.batch}`, any: ['giving.batch', 'giving.entry', 'giving.view'], scoped: true },
	{ route: '/settings/tags', path: () => '/settings/tags', any: peopleView },
	{ route: '/settings/import', path: () => '/settings/import', any: ['people.edit', 'giving.edit'] },
	{ route: '/settings/users', path: () => '/settings/users', any: admin },
	// Someone else's page; a user's own page is covered in users-page.test.ts.
	{ route: '/settings/users/[id]', path: (f) => `/settings/users/${f.user}`, any: admin },
	{ route: '/settings/passes', path: () => '/settings/passes', any: admin },
	{ route: '/settings/roles', path: () => '/settings/roles', any: admin },
	{ route: '/settings/church', path: () => '/settings/church', any: ['admin.settings', 'giving.edit'] },
	{ route: '/settings/fields', path: () => '/settings/fields', any: settings },
	{ route: '/settings/backups', path: () => '/settings/backups', any: settings },
	{ route: '/settings/email', path: () => '/settings/email', any: settings },
	{ route: '/settings/letters', path: () => '/settings/letters', any: lettersManage },
	{ route: '/settings/email/sent', path: () => '/settings/email/sent', any: settings },
	{ route: '/settings/storage', path: () => '/settings/storage', any: settings },
	{ route: '/settings/go-live', path: () => '/settings/go-live', any: settings },
	{ route: '/settings/audit', path: () => '/settings/audit', any: ['audit.view'] }
];

function expected(role: RoleKey, e: { any: Access; scoped?: boolean }) {
	if (e.any === 'signedIn') return true;
	const perms = builtinPermissions(role);
	const hits = e.any.filter((p) => perms.includes(p));
	if (!hits.length) return false;
	// Scoped permissions reach only the holder's own records: a teacher's class, a counter's own open batch.
	// The fixtures are outside both.
	if (e.scoped && hits.every((p) => p === 'people.class' || p === 'giving.batch' || p === 'ss.class')) return false;
	return true;
}

let fx: Fx;
const clients = {} as Record<RoleKey, Client>;

beforeAll(async () => {
	for (const r of ROLES) clients[r] = await as(r, true);
	const h = await makeHousehold('Matrix');
	const p = await makePerson({ householdId: h.id, householdRole: 'head' });
	const ev = (await addEvent(p.id, 'received_statement', '2001-01-07')).body;
	const clerk = clients.clerk;
	const sp = (await clerk.post(`/api/v1/people/${p.id}/spiritual-records`, { type: 'salvation', eventDate: '1990-05-05' })).body;
	const note = (await clients.pastor.post(`/api/v1/people/${p.id}/pastoral-notes`, { body: 'matrix' })).body;
	const img = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#1F4E79' } }).jpeg().toBuffer();
	const photo = (await clerk.upload(`/api/v1/people/${p.id}/photo`, 'photo', new Blob([new Uint8Array(img)], { type: 'image/jpeg' }), 'p.jpg')).body.photoKey;
	const list = (await clerk.post('/api/v1/lists', { name: 'Matrix list', filters: { status: 'members' } })).body;
	const envelope = 'MX' + Date.now().toString().slice(-6);
	const unit = (await clients.treasurer.post('/api/v1/giving-units', { kind: 'household', householdId: h.id, name: 'Matrix family', envelopeNumber: envelope, startDate: '2026-01-01' })).body;
	const f = await one(`select id from fund where deleted_at is null limit 1`).catch(() => null);
	const fundId = f?.id ?? (await clients.treasurer.post('/api/v1/funds', { name: 'Matrix fund' })).body.id;
	const [c] = await q(`insert into contribution (giving_unit_id, fund_id, gift_date, amount_cents, method, source, envelope_number) values ($1, $2, '2026-02-01', 1000, 'cash', 'test', $3) returning id`, [unit.id, fundId, envelope]);
	const run = (await clients.treasurer.post('/api/v1/statement-runs', { year: 2026 })).body.id;
	const group = (await clients.clerk.post('/api/v1/groups', { name: 'Matrix ministry', kind: 'ministry' })).body.id;
	const cls = (await clients.clerk.post('/api/v1/groups', { name: 'Matrix class', kind: 'class' })).body.id;
	const deposit = (await clients.treasurer.post('/api/v1/deposits', { depositDate: '2026-12-13' })).body.id;
	const batch = (await clients.treasurer.post('/api/v1/batches', { batchDate: '2026-12-20', label: 'Matrix batch', expectedCashCents: 100, expectedCheckCents: 0 })).body.id;
	fx = { person: p.id, household: h.id, event: ev.id, spiritual: sp.id, note: note.id, unit: unit.id, envelope, contribution: c.id, list: list.id, photo, batch, run, group, cls, deposit, visitor: (await makePerson({ nonMemberStatus: 'visitor' })).id, user: (await clients.administrator.post('/api/v1/users', { name: 'Matrix User', email: `matrix-${Date.now()}@example.org`, roleKeys: ['deacon'] })).body.user.id };
	for (const k of Object.keys(fx) as (keyof Fx)[]) if (!fx[k]) throw new Error('fixture missing: ' + k);
});

async function request(c: Client, e: Entry, f: Fx) {
	if (e.multipart) {
		const res = await c.fetch(e.path(f), { method: e.method, body: new FormData(), headers: { accept: 'application/json' } });
		await res.arrayBuffer();
		return res.status;
	}
	if (e.method === 'GET') {
		const res = await c.fetch(e.path(f), { headers: { accept: 'application/json' } });
		await res.arrayBuffer();
		return res.status;
	}
	return (await c.api(e.method, e.path(f), e.body)).status;
}

describe('permission matrix: API routes', () => {
	for (const e of ROUTES) {
		it(`${e.method} ${e.route}`, async () => {
			for (const role of ROLES) {
				const status = await request(clients[role], e, fx);
				const allow = expected(role, e);
				if (allow) expect([401, 403], `${role} should be allowed ${e.method} ${e.route} (got ${status})`).not.toContain(status);
				else expect(e.scoped ? [403, 404] : [403], `${role} should be refused ${e.method} ${e.route} (got ${status})`).toContain(status);
				expect(status, `${role} ${e.method} ${e.route} server error`).toBeLessThan(500);
			}
		});
	}
});

describe('permission matrix: pages', () => {
	for (const p of PAGES) {
		it(`page ${p.route}`, async () => {
			for (const role of ROLES) {
				const res = await clients[role].fetch(p.path(fx), { headers: { accept: 'text/html' } });
				await res.arrayBuffer();
				const allow = expected(role, p);
				if (allow) expect(p.okAs ?? [200], `${role} should open ${p.route} (got ${res.status})`).toContain(res.status);
				else expect(p.deniedAs ?? (p.scoped ? [403, 404] : [403]), `${role} should be refused page ${p.route} (got ${res.status})`).toContain(res.status);
			}
		});
	}
});

describe('the Giving panel on member and household pages', () => {
	it('is there only for roles with giving.view', async () => {
		for (const role of ROLES) {
			const perms = builtinPermissions(role);
			for (const path of [`/members/${fx.person}`, `/households/${fx.household}`]) {
				const res = await clients[role].fetch(path, { headers: { accept: 'text/html' } });
				const html = await res.text();
				if (res.status !== 200) continue; // pages the role cannot open are covered above
				expect(html.includes('data-panel="giving"'), `${role} ${path}`).toBe(perms.includes('giving.view'));
				if (!perms.includes('giving.view')) expect(html, `${role} ${path}`).not.toContain('Matrix family');
			}
		}
	});
});

describe('old addresses', () => {
	it('redirect to the Giving section', async () => {
		const t = clients.treasurer;
		const moved: [string, string][] = [
			['/batches', '/giving/offerings'], [`/batches/${NONE}`, `/giving/offerings/${NONE}`], ['/funds', '/giving/funds'],
			['/admin', '/settings'], ['/admin/church', '/settings/church'], ['/admin/users', '/settings/users'], ['/admin/roles', '/settings/roles'],
			['/admin/fields', '/settings/fields'], ['/admin/backups', '/settings/backups'], ['/admin/audit', '/settings/audit'],
			['/admin/audit?entity=person', '/settings/audit?entity=person'], ['/import', '/settings/import'], ['/import?target=giving', '/settings/import?target=giving']
		];
		for (const [from, to] of moved) {
			const r = await t.fetch(from);
			expect(r.status, from).toBe(301);
			expect(r.headers.get('location')).toBe(to);
		}
	});
});

describe('permission matrix: coverage', () => {
	function walk(dir: string, out: string[] = []) {
		for (const name of readdirSync(dir)) {
			const p = path.join(dir, name);
			if (statSync(p).isDirectory()) walk(p, out);
			else out.push(p);
		}
		return out;
	}
	it('lists every API route and method', () => {
		const files = walk('src/routes').filter((f) => f.endsWith('+server.ts') && (f.includes(`${path.sep}api${path.sep}v1`) || f.includes(`${path.sep}photos${path.sep}`)));
		const found = new Set<string>();
		for (const f of files) {
			const route = '/' + path.dirname(path.relative('src/routes', f)).split(path.sep).join('/');
			for (const m of readFileSync(f, 'utf8').matchAll(/export const (GET|POST|PATCH|DELETE|PUT)\b/g)) found.add(`${m[1]} ${route}`);
		}
		const table = new Set(ROUTES.map((r) => `${r.method} ${r.route}`));
		expect([...found].filter((x) => !table.has(x)), 'routes missing from the matrix').toEqual([]);
		expect([...table].filter((x) => !found.has(x)), 'matrix rows with no route').toEqual([]);
	});

	it('lists every signed-in page', () => {
		const base = path.join('src', 'routes', '(app)');
		const pages = walk(base)
			.filter((f) => f.endsWith('+page.svelte'))
			.map((f) => '/' + path.dirname(path.relative(base, f)).split(path.sep).join('/'))
			.map((r) => (r === '/.' ? '/' : r));
		expect(pages.filter((p) => !PAGES.some((x) => x.route === p)), 'pages missing from the matrix').toEqual([]);
	});

	it('mirrors the PRD: the clerk and the administrator hold no giving permission; only the pastor has pastoral notes', () => {
		expect(builtinPermissions('clerk').some((p) => p.startsWith('giving.'))).toBe(false);
		expect(builtinPermissions('administrator').some((p) => p.startsWith('giving.') || p.startsWith('pastoral.'))).toBe(false);
		expect(ROLES.filter((r) => builtinPermissions(r).includes('pastoral.view'))).toEqual(['pastor']);
		expect(ROLES.filter((r) => builtinPermissions(r).includes('giving.view'))).toEqual(['pastor', 'treasurer']);
	});
});
