import { redirect } from '@sveltejs/kit';

/** Old address: offerings now live under Giving. */
export const GET = ({ params }: { params: { id: string } }) => redirect(301, `/giving/offerings/${encodeURIComponent(params.id)}`);
