const test = require('node:test');
const assert = require('node:assert/strict');
const { isDoubleRightClick } = require('../context-click');

test('recognizes two right clicks near each other within the double-click window', () => {
  assert.equal(isDoubleRightClick({ time: 1000, x: 120, y: 80 }, { x: 132, y: 90 }, 1450), true);
});

test('ignores a single click, distant clicks and clicks outside the time window', () => {
  assert.equal(isDoubleRightClick(null, { x: 10, y: 10 }, 1000), false);
  assert.equal(isDoubleRightClick({ time: 1000, x: 10, y: 10 }, { x: 80, y: 80 }, 1100), false);
  assert.equal(isDoubleRightClick({ time: 1000, x: 10, y: 10 }, { x: 10, y: 10 }, 1600), false);
  assert.equal(isDoubleRightClick({ time: 1000, x: 10, y: 10 }, { x: 10, y: 10 }, 900), false);
});
