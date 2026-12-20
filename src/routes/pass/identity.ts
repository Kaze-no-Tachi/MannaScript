import type { Pass } from '#lib/server/pass';

/**
 * The pass as "who is doing this" for the attendance and Sunday school services: the person and device,
 * recorded on the row and in the audit log (source pass). The caller has already checked the job and the
 * service-hours window with requirePassJob.
 */
export function passIdentity(pass: Pass, ip: string | null) {
	return { kind: 'pass' as const, personId: pass.person.id, passDeviceId: pass.device.id, name: pass.person.name, device: pass.device.label, ip };
}
