import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paginate } from '../src/core/pagination.js';

const items = Array.from({ length: 250 }, (_, i) => i);

test('paginate slices the requested page', () => {
  const out = paginate(items, { page: 1, pageSize: 100 });
  assert.equal(out.page, 1);
  assert.equal(out.pageCount, 3);
  assert.equal(out.start, 100);
  assert.equal(out.end, 200);
  assert.deepEqual(out.items[0], 100);
  assert.equal(out.items.length, 100);
});

test('paginate returns a short final page', () => {
  const out = paginate(items, { page: 2, pageSize: 100 });
  assert.equal(out.start, 200);
  assert.equal(out.end, 250);
  assert.equal(out.items.length, 50);
});

test('paginate clamps out-of-range pages instead of returning nothing', () => {
  assert.equal(paginate(items, { page: 99, pageSize: 100 }).page, 2);
  assert.equal(paginate(items, { page: -5, pageSize: 100 }).page, 0);
});

test('paginate handles an empty list without dividing by zero', () => {
  const out = paginate([], { page: 3, pageSize: 100 });
  assert.deepEqual(out.items, []);
  assert.equal(out.pageCount, 1);
  assert.equal(out.page, 0);
  assert.equal(out.start, 0);
  assert.equal(out.end, 0);
});

test('paginate refuses a zero or negative page size', () => {
  assert.equal(paginate(items, { page: 0, pageSize: 0 }).pageSize, 1);
});
