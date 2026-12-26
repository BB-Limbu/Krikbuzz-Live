import test from 'node:test';
import assert from 'node:assert/strict';

test('prediction bucket boundaries', () => {
  const bucket = n => n <= 5 ? '0-5' : n <= 10 ? '6-10' : '11+';
  assert.equal(bucket(0), '0-5');
  assert.equal(bucket(5), '0-5');
  assert.equal(bucket(6), '6-10');
  assert.equal(bucket(10), '6-10');
  assert.equal(bucket(11), '11+');
});
