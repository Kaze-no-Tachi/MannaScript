import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

/** Any address no page answers: a friendly 404 inside the normal layout (see ../+error.svelte). */
export const load: PageServerLoad = async () => {
	error(404, "That page doesn't exist.");
};
