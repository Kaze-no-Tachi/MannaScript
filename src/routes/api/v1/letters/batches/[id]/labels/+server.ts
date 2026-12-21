import { api } from '#lib/server/http';
import { pdfResponse } from '#lib/server/pdfResponse';
import { batchLabels } from '#lib/server/services/letters';

/** Avery 5160 labels for the batch, in the same order as the letters. */
export const GET = api(async ({ locals, params }) => pdfResponse(await batchLabels(locals.actor, params.id!), 'letter-labels.pdf'));
