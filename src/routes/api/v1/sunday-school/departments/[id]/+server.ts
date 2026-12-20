import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { updateDepartment } from '#lib/server/services/sundaySchool';

/** Change a department (name, order, audience, age or grade range); active: false removes it from the page. */
export const PATCH = api(async ({ locals, params, request }) => json(await updateDepartment(locals.actor, params.id!, await request.json())));
