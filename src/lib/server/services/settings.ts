import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../db';
import { audit } from '../audit';
import { requireAny, type Actor } from '../actor';
import { config } from '../config';

export const churchSettingsSchema = z.object({
	name: z.string().trim().min(1).max(120),
	address: z.string().trim().max(200).default(''),
	city: z.string().trim().max(120).default(''),
	phone: z.string().trim().max(40).default(''),
	pastorName: z.string().trim().max(120).default(''),
	clerkName: z.string().trim().max(120).default('')
});
export type ChurchSettings = z.infer<typeof churchSettingsSchema>;

export async function getChurch(): Promise<ChurchSettings> {
	const [row] = await db.select().from(schema.setting).where(eq(schema.setting.key, 'church'));
	return churchSettingsSchema.parse(row?.value ?? { name: config.churchName });
}

export async function ensureSettings() {
	await db
		.insert(schema.setting)
		.values({ key: 'church', value: churchSettingsSchema.parse({ name: config.churchName }) })
		.onConflictDoNothing();
}

export async function updateChurch(actor: Actor | null, input: Partial<ChurchSettings>) {
	const a = requireAny(actor, 'admin.settings');
	const before = await getChurch();
	const after = churchSettingsSchema.parse({ ...before, ...input });
	await db.transaction(async (tx) => {
		await tx
			.insert(schema.setting)
			.values({ key: 'church', value: after })
			.onConflictDoUpdate({ target: schema.setting.key, set: { value: after, updatedAt: sql`now()` } });
		await audit(tx, a, { action: 'update', entity: 'setting', entityId: 'church', before, after });
	});
	return after;
}
