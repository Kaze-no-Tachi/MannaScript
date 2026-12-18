import { describe, it, expect } from 'vitest';
import { cleanTagName, tagKey, splitTagSearch, parseTagParam } from '../../src/lib/tags';

describe('tag names', () => {
	it('match without regard to case or extra spaces, and keep the name as typed', () => {
		expect(tagKey('Shut-In ')).toBe('shut-in');
		expect(tagKey('  shut-in')).toBe(tagKey('SHUT-IN'));
		expect(tagKey('needs   a  ride')).toBe('needs a ride');
		expect(cleanTagName('  Needs   a Ride ')).toBe('Needs a Ride');
		expect(cleanTagName('#piano')).toBe('piano');
	});

	it('treats a merged spelling as a different key until merged', () => {
		expect(tagKey('shutin')).not.toBe(tagKey('shut-in'));
	});

	it('splits a search box into text and #tags', () => {
		expect(splitTagSearch('#piano smith')).toEqual({ text: 'smith', tags: ['piano'] });
		expect(splitTagSearch('#bus_route_2 #VBS')).toEqual({ text: '', tags: ['bus route 2', 'VBS'] });
		expect(splitTagSearch('no tags here')).toEqual({ text: 'no tags here', tags: [] });
		expect(splitTagSearch(undefined)).toEqual({ text: '', tags: [] });
	});

	it('reads the tag list from the URL', () => {
		expect(parseTagParam('piano, shut-in ,,')).toEqual(['piano', 'shut-in']);
		expect(parseTagParam(null)).toEqual([]);
	});
});
