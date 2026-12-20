import { describe, it, expect } from 'vitest';
import { addDays, average, byMonth, changeText, fmtTime, lastSunday, nearestService, sameWeekLastYear, serviceStats, shortServiceName, weekStart, weekdayOf } from '../../src/lib/attendance';

const svc = (id: string, weekday: number, time: string, active = true) => ({ id, name: id, weekday, time, active });
const SERVICES = [svc('ss', 0, '09:45'), svc('am', 0, '10:45'), svc('pm', 0, '18:00'), svc('wed', 3, '19:00')];

describe('calendar arithmetic', () => {
	it('knows the weekday and the Sunday that starts the week', () => {
		expect(weekdayOf('2026-12-20')).toBe(0);
		expect(weekdayOf('2026-12-23')).toBe(3);
		expect(weekStart('2026-12-23')).toBe('2026-12-20');
		expect(weekStart('2026-12-20')).toBe('2026-12-20');
		expect(lastSunday('2026-12-26')).toBe('2026-12-20');
		expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
		expect(addDays('2024-03-01', -1)).toBe('2024-02-29');
	});

	it('matches the same week last year on the same weekday, 52 weeks back', () => {
		expect(sameWeekLastYear('2026-12-13')).toBe('2025-12-14');
		expect(weekdayOf(sameWeekLastYear('2026-12-13'))).toBe(0);
		expect(sameWeekLastYear('2026-12-16')).toBe('2025-12-17');
		// Across a leap day the weekday still holds.
		expect(sameWeekLastYear('2024-03-03')).toBe('2023-03-05');
		expect(weekdayOf('2023-03-05')).toBe(0);
	});

	it('formats times the way a bulletin does', () => {
		expect(fmtTime('10:45')).toBe('10:45 am');
		expect(fmtTime('18:00')).toBe('6:00 pm');
		expect(fmtTime('12:00')).toBe('12:00 pm');
		expect(fmtTime('00:30')).toBe('12:30 am');
	});
});

describe('the service nearest now', () => {
	it('picks the service closest to the time, this week or the next', () => {
		expect(nearestService(SERVICES, { date: '2026-12-20', time: '09:30' })!.id).toBe('ss');
		expect(nearestService(SERVICES, { date: '2026-12-20', time: '11:40' })!.id).toBe('am');
		expect(nearestService(SERVICES, { date: '2026-12-20', time: '19:05' })!.id).toBe('pm');
		expect(nearestService(SERVICES, { date: '2026-12-23', time: '20:15' })!.id).toBe('wed');
		// Saturday night: tomorrow's Sunday school is nearest.
		expect(nearestService(SERVICES, { date: '2026-12-26', time: '22:00' })!.id).toBe('ss');
	});

	it('skips services that are turned off, and is null with none', () => {
		expect(nearestService([svc('am', 0, '10:45', false), svc('wed', 3, '19:00')], { date: '2026-12-20', time: '10:50' })!.id).toBe('wed');
		expect(nearestService([], { date: '2026-12-20', time: '10:50' })).toBeNull();
	});
});

describe('averages and the report numbers', () => {
	const pts = [
		{ date: '2025-12-14', total: 130 },
		{ date: '2026-11-15', total: 140 },
		{ date: '2026-11-22', total: 120 },
		{ date: '2026-11-29', total: 150 },
		{ date: '2026-12-06', total: 145 },
		{ date: '2026-12-13', total: 141 },
		{ date: '2026-12-20', total: 999 }
	];

	it('rounds averages to a whole person and has none for no numbers', () => {
		expect(average([140, 141])).toBe(141);
		expect(average([1, 2, 2])).toBe(2);
		expect(average([])).toBeNull();
	});

	it('takes the last four counts up to the date, the year, the high and the low', () => {
		const s = serviceStats(pts, '2026-12-13');
		expect(s.last).toEqual({ date: '2026-12-13', total: 141 });
		expect(s.previous).toEqual({ date: '2026-12-06', total: 145 });
		expect(s.avg4).toBe(139); // 120, 150, 145, 141
		expect(s.avgYear).toBe(139); // 140, 120, 150, 145, 141 (the 2025 count is last year)
		expect(s.high).toEqual({ date: '2026-11-29', total: 150 });
		expect(s.low).toEqual({ date: '2026-11-22', total: 120 });
		expect(s.lastYear).toEqual({ date: '2025-12-14', total: 130 });
		expect(s.countsThisYear).toBe(5);
	});

	it('works with fewer than four counts, and with no count last year', () => {
		const s = serviceStats([{ date: '2026-01-04', total: 50 }, { date: '2026-01-11', total: 61 }], '2026-01-31');
		expect(s.avg4).toBe(56);
		expect(s.lastYear).toBeNull();
		expect(serviceStats([], '2026-01-31')).toMatchObject({ last: null, avg4: null, avgYear: null, high: null, low: null, lastYear: null });
	});

	it('totals and averages each month of one year', () => {
		expect(byMonth(pts, 2026)).toEqual([
			{ month: 11, total: 410, average: 137, counts: 3 },
			{ month: 12, total: 1285, average: 428, counts: 3 }
		]);
		expect(byMonth(pts, 2024)).toEqual([]);
	});
});

describe('the dashboard line', () => {
	it('says how each Sunday service changed', () => {
		expect(changeText(142, 136)).toBe('up 6');
		expect(changeText(87, 90)).toBe('down 3');
		expect(changeText(87, 87)).toBe('the same');
		expect(changeText(87, null)).toBe('');
	});

	it('shortens "Sunday morning" to "morning" and leaves other names alone', () => {
		expect(shortServiceName('Sunday morning')).toBe('morning');
		expect(shortServiceName('Sunday evening')).toBe('evening');
		expect(shortServiceName('Sunday school')).toBe('Sunday school');
		expect(shortServiceName('Wednesday evening')).toBe('Wednesday evening');
	});
});
