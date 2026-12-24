import test from 'node:test';
import assert from 'node:assert/strict';
import { findVisaType } from '../src/visaTypes';
import { suggestedVisaExpiry } from '../src/visaValidity';

test('known single-entry validity uses calendar months and leaves other types unguessed', () => {
  const japan = findVisaType('JP:短期滞在-观光');
  assert.equal(suggestedVisaExpiry(japan, '2026-10-03', 'single'), '2027-01-03');
  assert.equal(suggestedVisaExpiry(japan, '2026-01-31', 'single'), '2026-04-30');
  assert.equal(suggestedVisaExpiry(japan, '2026-10-03', 'multiple'), null);
  assert.equal(suggestedVisaExpiry(japan, '', 'single'), null);
  assert.equal(
    suggestedVisaExpiry(findVisaType('JP:留学:residence'), '2026-10-03', 'single'),
    null,
  );
  assert.equal(suggestedVisaExpiry(findVisaType('US:B1/B2'), '2026-10-03', 'single'), null);
});
