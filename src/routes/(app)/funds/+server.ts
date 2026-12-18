import { redirect } from '@sveltejs/kit';

/** Old address: funds now live under Giving. */
export const GET = () => redirect(301, '/giving/funds');
