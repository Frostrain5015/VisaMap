import test from 'node:test';
import assert from 'node:assert/strict';
import { allDestinations, findDestination } from '../src/destinations';
import { credentialPolicyNotes } from '../src/credentialPresentation';

test('credential note ownership references existing reminders without duplicates', () => {
  for (const destination of allDestinations) {
    const notes = destination.policy?.tourismCredentialNotes ?? [];
    assert.equal(new Set(notes.map((note) => note.text)).size, notes.length);
    for (const note of notes) {
      assert.ok(destination.policy?.tourismReminders?.includes(note.text), destination.code);
      assert.ok(['passport', 'visa'].includes(note.target));
      assert.ok(['all', 'requirement'].includes(note.stage));
    }
  }
});

test('stay limits belong to passport while application instructions belong to visa requirements', () => {
  const brazil = findDestination('BR');
  const korea = findDestination('KR');
  assert.ok(brazil && korea);
  assert.match(credentialPolicyNotes(brazil, 'tourism').passport[0], /12个月累计/);
  assert.equal(credentialPolicyNotes(korea, 'tourism').visa.length, 0);
  assert.deepEqual(korea.policy?.tourismReminders, []);
  assert.equal(credentialPolicyNotes(korea, 'work').visa.length, 0);
  assert.ok(!credentialPolicyNotes(korea, 'tourism').visa.some((note) => /济州/.test(note.text)));
  const jeju = findDestination('KR-49');
  assert.ok(jeju);
  const notes = credentialPolicyNotes(jeju, 'tourism');
  assert.equal(notes.passport.length, 2);
  assert.ok(notes.passport.every((text) => /济州/.test(text)));
  assert.deepEqual(notes.visa, []);
});
