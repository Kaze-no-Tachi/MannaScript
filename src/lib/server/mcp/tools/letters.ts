/**
 * MCP tools for letters (letters.md): list_letter_templates, and prepare_letters, which gets letters
 * ready and returns a link to the PDF for the signed-in user to open in MannaScript. It never emails and
 * never logs anything by itself: the letters are logged (and count as contacts) when the user opens the
 * link, exactly as when they press Print in the app.
 */
import { error } from '@sveltejs/kit';
import { z } from 'zod';
import { defineTool, type ToolDef } from '../define';
import { origin } from '../tokens';
import { createBatch, listTemplates } from '../../services/letters';
import { fieldsIn } from '#lib/letters';

const id = z.string().uuid();

const listLetterTemplates = defineTool({
	name: 'list_letter_templates',
	title: 'List letter templates',
	description:
		'The church\'s letter templates (First-time visitor, We missed you, You\'re invited, Plain letter and the church\'s own), with the merge fields each uses and whether it asks for event details. Pass an id to prepare_letters.',
	scope: 'mannascript:read',
	requires: ['letters.send'],
	input: {},
	run: async ({ actor }) => {
		const ts = await listTemplates(actor);
		return {
			summary: `${ts.length} letter ${ts.length === 1 ? 'template' : 'templates'}.`,
			data: ts.map((t) => ({ id: t.id, name: t.name, fields: fieldsIn(t.body), asksForEvent: t.usesEvent, canBeEmailed: t.allowEmail })),
			ids: ts.map((t) => t.id)
		};
	}
});

const prepareLetters = defineTool({
	name: 'prepare_letters',
	title: 'Prepare letters',
	description:
		'Get letters ready to print from a template (list_letter_templates) for some people (personIds from search_people or list_visitors) or a saved list (listId): one letter per household by default, with an optional personal note, P.S. and event details. Returns a link to the PDF and to matching mailing labels for the user to open in MannaScript while signed in; opening the PDF logs the letters on each person\'s page. People with no address are listed and left out. This never sends email.',
	scope: 'mannascript:read',
	requires: ['letters.send'],
	input: {
		templateId: id.describe('A template id from list_letter_templates.'),
		personIds: z.array(id).max(2000).optional().describe('The people to write to.'),
		listId: id.optional().describe('Or a saved list (its people, as on the Members page).'),
		per: z.enum(['household', 'person']).default('household').describe('One letter per household (default) or one per person.'),
		note: z.string().max(4000).optional().describe('A personal note, printed in every letter where the template has {note}.'),
		ps: z.string().max(500).optional().describe('A P.S. line under the signature.'),
		event: z
			.object({ name: z.string().max(200).optional(), date: z.string().max(200).optional(), time: z.string().max(200).optional(), place: z.string().max(200).optional() })
			.optional()
			.describe("For templates that ask for an event: its name, date, time and place, as they should read (for example \"Sunday, March 7\").")
	},
	run: async ({ actor }, a) => {
		if (!a.personIds?.length && !a.listId) error(400, 'Give personIds or a listId.');
		const r = await createBatch(actor, { templateId: a.templateId, personIds: a.personIds?.length ? a.personIds : undefined, listId: a.personIds?.length ? undefined : a.listId, per: a.per, note: a.note, ps: a.ps, event: a.event ?? {}, source: 'mcp' });
		return {
			summary: `${r.letters} ${r.letters === 1 ? 'letter' : 'letters'} from "${r.template}" ready to print${r.skipped.length ? `; ${r.skipped.length} left out (${r.skipped.map((s) => `${s.name}: ${s.reason.toLowerCase()}`).join(', ')})` : ''}. Open the link in MannaScript to print; that logs the letters.`,
			data: { letters: r.letters, pdf: `${origin()}${r.pdfUrl}`, labels: `${origin()}${r.labelsUrl}`, skipped: r.skipped },
			ids: [r.id],
			links: [`${origin()}${r.pdfUrl}`]
		};
	}
});

export const LETTER_TOOLS: ToolDef[] = [listLetterTemplates, prepareLetters];
