import test from 'node:test';
import assert from 'node:assert/strict';
import { formatVisaTerms, seedData } from '../src/domain';

test('visa term display uses the full recorded validity without rounding partial years', () => {
  const visa = {
    ...seedData('2026-10-03').visas[0],
    entries: 'multiple' as const,
    startsOn: '2016-10-01',
    expiresOn: '2026-10-01',
  };
  assert.equal(formatVisaTerms(visa), '10年多次');
  assert.equal(formatVisaTerms({ ...visa, expiresOn: '2026-09-30' }), '10年多次');
  assert.equal(
    formatVisaTerms({
      ...visa,
      startsOn: '2026-01-01',
      expiresOn: '2026-07-01',
      entries: 'single',
    }),
    '6个月单次',
  );
  assert.equal(
    formatVisaTerms({ ...visa, startsOn: '2026-01-01', expiresOn: '2026-12-15' }),
    '2026.12.15到期 · 多次',
  );
  assert.equal(formatVisaTerms({ ...visa, startsOn: '' }), '2026.10.01到期 · 多次');
});
