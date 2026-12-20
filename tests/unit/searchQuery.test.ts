import { describe, it, expect } from 'vitest';
import { fold, parseQuery } from '../../src/lib/searchQuery';

describe('global search query parsing', () => {
	it('compares phones by digits only, whatever the punctuation', () => {
		expect(parseQuery('812-555-6113').digits).toBe('8125556113');
		expect(parseQuery('(812) 555 6113').digits).toBe('8125556113');
		expect(parseQuery('555 6113').digits).toBe('5556113');
		expect(parseQuery('Caleb').digits).toBe('');
		expect(parseQuery('12').digits).toBe('');
	});

	it('reads "last, first" and "first last"', () => {
		expect(parseQuery('Demoford, Caleb')).toMatchObject({ first: 'caleb', last: 'demoford' });
		expect(parseQuery('Caleb Demoford')).toMatchObject({ first: 'caleb', last: 'demoford' });
		expect(parseQuery('Mary Ann Smith')).toMatchObject({ first: 'mary', last: 'ann smith' });
		expect(parseQuery('Demoford')).toMatchObject({ first: null, last: null });
	});

	it('ignores case and accents', () => {
		expect(fold('Émile Zoë')).toBe('emile zoe');
		expect(parseQuery('  ÉMILE   Ñuñez ').text).toBe('emile nunez');
	});

	it('takes "231" and "#231" as an envelope number', () => {
		expect(parseQuery('231').envelope).toBe('231');
		expect(parseQuery('#231').envelope).toBe('231');
		expect(parseQuery('# 231').envelope).toBe('231');
		expect(parseQuery('231 Main').envelope).toBeNull();
	});
});
