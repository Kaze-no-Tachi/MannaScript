import { redirect } from '@sveltejs/kit';

/** Old address: offerings now live under Giving. */
export const GET = () => redirect(301, '/giving/offerings');
