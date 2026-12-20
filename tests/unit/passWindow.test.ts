import { describe, it, expect } from 'vitest';
import { clockTime, deviceLabel, passWindow, type WindowService } from '../../src/lib/server/pass/pure';

const SERVICES: WindowService[] = [
	{ name: 'Sunday school', weekday: 0, time: '09:45', active: true },
	{ name: 'Sunday morning', weekday: 0, time: '10:45', active: true },
	{ name: 'Sunday evening', weekday: 0, time: '18:00', active: true },
	{ name: 'Wednesday evening', weekday: 3, time: '19:00', active: true }
];
// 2026-12-20 is a Sunday; months are 0-based in Date.
const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m);

describe('the pass service-hours window', () => {
	it('opens 90 minutes before a service and closes 3 hours after, by default', () => {
		expect(passWindow(at(20, 8, 14), SERVICES).open).toBe(false);
		const w = passWindow(at(20, 8, 15), SERVICES);
		expect(w.open).toBe(true);
		// Sunday morning keeps it open until 1:45 pm.
		const late = passWindow(at(20, 13, 45), SERVICES);
		expect(late.open && late.until.getHours()).toBe(13);
		expect(passWindow(at(20, 13, 46), SERVICES).open).toBe(false);
	});

	it('says when it opens next, today or on another day', () => {
		const afternoon = passWindow(at(20, 14, 0), SERVICES);
		expect(afternoon).toMatchObject({ open: false, message: 'This opens today at 4:30 pm.' });
		const monday = passWindow(at(21, 9, 0), SERVICES);
		expect(monday).toMatchObject({ open: false, message: 'This opens on Wednesday at 5:30 pm.' });
		const thursday = passWindow(at(24, 9, 0), SERVICES);
		expect(thursday).toMatchObject({ open: false, message: 'This opens on Sunday at 8:15 am.' });
	});

	it('follows the church setting and skips inactive services', () => {
		const narrow = { minutesBefore: 15, minutesAfter: 30 };
		expect(passWindow(at(20, 9, 0), SERVICES, narrow).open).toBe(false);
		expect(passWindow(at(20, 9, 30), SERVICES, narrow).open).toBe(true);
		const onlyWednesday = SERVICES.map((s) => ({ ...s, active: s.weekday === 3 }));
		expect(passWindow(at(20, 10, 45), onlyWednesday).open).toBe(false);
		expect(passWindow(at(20, 10, 45), [])).toMatchObject({ open: false, opensAt: null });
	});

	it('stays open past midnight after a late service', () => {
		const late = [{ name: 'Watch night', weekday: 4, time: '23:00', active: true }];
		// Thursday 2026-12-31 at 11 pm; open at 1 am Friday.
		expect(passWindow(new Date(2027, 0, 1, 1, 0), late).open).toBe(true);
	});
});

describe('pass helpers', () => {
	it('writes clock times the church way', () => {
		expect(clockTime(at(20, 0, 5))).toBe('12:05 am');
		expect(clockTime(at(20, 12, 0))).toBe('12:00 pm');
		expect(clockTime(at(20, 18, 30))).toBe('6:30 pm');
	});

	it('names devices from the browser', () => {
		expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1')).toBe('iPhone, Safari');
		expect(deviceLabel('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36')).toBe('Android phone, Chrome');
		expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36 Edg/120.0')).toBe('Windows computer, Edge');
		expect(deviceLabel(null)).toBe('Unknown device');
	});
});
