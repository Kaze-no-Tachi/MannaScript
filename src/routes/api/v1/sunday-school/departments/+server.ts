import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { createDepartment, listDepartments } from '#lib/server/services/sundaySchool';

export const GET = api(async ({ locals }) => json(await listDepartments(locals.actor)));
export const POST = api(async ({ locals, request }) => json(await createDepartment(locals.actor, await request.json()), { status: 201 }));
