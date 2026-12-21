/** The church's branding for email: name, address, colors and a small copy of the logo, from Settings. */
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { getChurch } from '../services/settings';
import { logoFiles } from '../services/branding';
import { DEFAULT_BRAND_ACCENT, DEFAULT_BRAND_PRIMARY, type Brand } from './layout';

export interface LoadedBrand {
	brand: Brand;
	/** A 112px PNG, attached inline as cid:logo. */
	logo: Buffer | null;
	replyTo: string | null;
}

export async function loadBrand(): Promise<LoadedBrand> {
	const c = await getChurch();
	let logo: Buffer | null = null;
	const files = await logoFiles(c.logoKey);
	if (files) {
		try {
			logo = await sharp(await readFile(files.web)).resize(112, 112, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
		} catch {
			logo = null;
		}
	}
	const cityLine = [c.city, [c.state, c.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
	return {
		brand: {
			name: c.name,
			address: [c.address, cityLine].filter(Boolean).join(', '),
			phone: c.phone,
			website: c.website,
			primary: c.primaryColor || DEFAULT_BRAND_PRIMARY,
			accent: c.accentColor || DEFAULT_BRAND_ACCENT,
			hasLogo: Boolean(logo)
		},
		logo,
		replyTo: c.replyToEmail || null
	};
}

export const logoDataUrlFor = (logo: Buffer | null) => (logo ? `data:image/png;base64,${logo.toString('base64')}` : undefined);
