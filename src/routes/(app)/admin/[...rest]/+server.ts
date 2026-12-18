import { redirect } from '@sveltejs/kit';

/** Old addresses: Administration moved into Settings. Bookmarks keep working. */
const MOVED: Record<string, string> = { '': '/settings', church: '/settings/church', users: '/settings/users', roles: '/settings/roles', fields: '/settings/fields', backups: '/settings/backups', audit: '/settings/audit' };

export const GET = ({ params, url }: { params: { rest: string }; url: URL }) => {
	const to = MOVED[params.rest.replace(/\/$/, '')] ?? '/settings';
	redirect(301, to + url.search);
};
