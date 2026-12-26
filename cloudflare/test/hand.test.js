import assert from 'node:assert/strict';
import {test} from 'node:test';

import {arrange, moveCard} from '../public/hand.js';

const ORDER = ['9c', 'ah', 'jd', 'ks'];

test('the order stays as cards are played', () => {
  assert.deepEqual(arrange(['ah', 'jd', 'ks', '9c'], ORDER, false), ORDER);
  assert.deepEqual(arrange(['ks', 'jd', '9c'], ORDER, false), ['9c', 'jd', 'ks']);
  assert.deepEqual(arrange([], ORDER, false), []);
});

test('a card from an exchange takes the place of the one given away', () => {
  assert.deepEqual(arrange(['jh', '9c', 'jd', 'ks'], ORDER, false), ['9c', 'jh', 'jd', 'ks']);
});

test('a new round starts from the usual order', () => {
  assert.equal(arrange(['9c', 'ah'], null, false), null);
  assert.equal(arrange(['9c', 'ah', 'jd', 'qs'], ORDER, true), null);
  assert.equal(arrange(['9c', 'ah', 'qd', 'qs'], ORDER, false), null);
  assert.equal(arrange(['9c', 'ah'], [], false), null);
});

test('moving a card', () => {
  assert.deepEqual(moveCard(ORDER, 0, 2), ['ah', 'jd', '9c', 'ks']);
  assert.deepEqual(moveCard(ORDER, 3, 0), ['ks', '9c', 'ah', 'jd']);
  assert.deepEqual(ORDER, ['9c', 'ah', 'jd', 'ks']);
});
