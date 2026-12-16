const test = require('node:test');
const assert = require('node:assert/strict');
const { normalize, change, partition } = require('../profiles');
test('existing four profiles retain their original Chromium partitions', () => {
  const p = normalize();
  assert.deepEqual(p.map(x => partition(x.id)), ['0','1','2','3'].map(i => 'persist:sightline-profile-' + i));
});
test('rename and recolor retain stable storage ID; new sessions get unique partitions', () => {
  const initial = normalize();
  const renamed = change(initial, '1', 'Project', '#3366ff');
  assert.equal(renamed.profile.id, '1');
  assert.equal(partition(renamed.profile.id), partition(initial[1].id));
  const one = change(renamed.list, null, 'Project', '#abcdef');
  const two = change(one.list, null, 'Project', '#abcdef');
  assert.notEqual(partition(one.profile.id), partition(two.profile.id));
  assert.equal(normalize(two.list).length, 6);
});
test('reject invalid names, colors and IDs', () => {
  const list = normalize();
  assert.throws(() => change(list, null, ' ', '#abcdef'));
  assert.throws(() => change(list, 'bogus', 'A', '#abcdef'));
  assert.throws(() => change(list, '0', 'A', 'url(a)'));
  assert.throws(() => partition('../shared'));
});
