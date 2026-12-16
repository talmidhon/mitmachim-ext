const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../extension/model.js');
test('calendar month clamps at end of month', () => {
  const expiry = new Date(MTModel.expiry('month', new Date(2026, 0, 31, 12)));
  assert.equal(expiry.getMonth(), 1); assert.equal(expiry.getDate(), 28); assert.equal(expiry.getHours(), 12);
});
test('half year and expiry boundaries', () => {
  const start = new Date(2026, 7, 31, 12);
  const expiry = MTModel.expiry('six', start);
  assert.equal(new Date(expiry).getDate(), 28);
  assert.equal(new Date(expiry).getFullYear(), 2027);
  assert.equal(MTModel.active({until: expiry}, expiry - 1), true);
  assert.equal(MTModel.active({until: expiry}, expiry), false);
  assert.equal(MTModel.active({until: 'forever'}), false);
  assert.notEqual(MTModel.key(1), MTModel.key(2));
});
test('week and invalid period', () => {
  const start = new Date(2026, 10, 21, 12);
  assert.equal(new Date(MTModel.expiry('week', start)).getDate(), 28);
  assert.throws(() => MTModel.expiry('wrong', start));
});
