import { describe, it, expect } from 'vitest';
import { MATRIX, BUILTIN_ROLE_KEYS, builtinPermissions, hasGivingPermission, defaultIdleMinutes } from '../../src/lib/permissions';

describe('PRD access matrix', () => {
	it('has every built-in role from the PRD', () => {
		expect(BUILTIN_ROLE_KEYS).toEqual(['administrator', 'pastor', 'clerk', 'treasurer', 'counter', 'superintendent', 'teacher', 'deacon', 'visitation', 'usher']);
	});

	it('gives the Usher the count form and nothing else', () => {
		expect(builtinPermissions('usher')).toEqual(['attendance.record']);
		for (const k of ['administrator', 'pastor', 'clerk'] as const) expect(builtinPermissions(k)).toEqual(expect.arrayContaining(['attendance.record', 'attendance.view']));
		for (const k of ['treasurer', 'counter', 'superintendent', 'teacher', 'deacon', 'visitation'] as const) expect(builtinPermissions(k).filter((p) => p.startsWith('attendance.'))).toEqual([]);
	});

	it('gives the Administrator no giving and no pastoral notes by default', () => {
		const p = builtinPermissions('administrator');
		expect(hasGivingPermission(p)).toBe(false);
		expect(p).not.toContain('pastoral.view');
		expect(p).toContain('admin.users');
	});

	it('gives the Clerk no giving permission at all', () => {
		expect(hasGivingPermission(builtinPermissions('clerk'))).toBe(false);
	});

	it('gives the Counter name-and-envelope lookup but no giving history', () => {
		const p = builtinPermissions('counter');
		expect(p).toContain('people.names');
		expect(p).not.toContain('people.view');
		expect(p).not.toContain('giving.view');
	});

	it('limits the Teacher to their own class', () => {
		expect(builtinPermissions('teacher')).toEqual(['people.class', 'ss.class']);
	});

	it('requires the 30-minute idle timeout exactly for roles that touch giving', () => {
		for (const k of BUILTIN_ROLE_KEYS) {
			const giving = MATRIX[k].givingEntry !== 'none' || MATRIX[k].givingHistory !== 'none';
			expect(hasGivingPermission(builtinPermissions(k))).toBe(giving);
			expect(defaultIdleMinutes(builtinPermissions(k))).toBe(giving ? 30 : 120);
		}
	});
});
