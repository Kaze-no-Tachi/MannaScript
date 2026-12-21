import { api } from '#lib/server/http';
import { documentResponse, openDocument } from '#lib/server/services/documents';

/** The file itself, streamed after the permission check; ?download=1 saves it instead of opening it. Audited. */
export const GET = api(async ({ locals, params, url }) => {
	const download = url.searchParams.get('download') === '1';
	return documentResponse(await openDocument(locals.actor, params.id!, download), download);
});
