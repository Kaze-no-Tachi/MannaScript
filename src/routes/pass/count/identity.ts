import type { Pass } from '#lib/server/pass';
import type { PassIdentity } from '#lib/server/services/attendance';

/** The pass as the attendance service's "who is entering this". */
export function passIdentity(pass: Pass, ip: string | null): PassIdentity {
	return { kind: 'pass', personId: pass.person.id, passDeviceId: pass.device.id, name: pass.person.name, device: pass.device.label, ip };
}
