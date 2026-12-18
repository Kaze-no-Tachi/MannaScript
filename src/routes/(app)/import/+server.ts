import { redirect } from '@sveltejs/kit';

/** Old address: Import moved into Settings. */
export const GET = ({ url }: { url: URL }) => redirect(301, '/settings/import' + url.search);
