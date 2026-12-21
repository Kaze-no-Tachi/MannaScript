import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { removeUserPasskey } from '#lib/server/userAdmin';

/** Remove one passkey: admin.users, or the user themselves. Audited. */
export const DELETE = api(async ({ locals, params }) => json(await removeUserPasskey(locals.actor, params.id!, params.pid!)));
