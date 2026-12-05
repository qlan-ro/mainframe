import assert from 'node:assert/strict';
import test from 'node:test';
import { compareBoard } from './drift.mjs';

const board = (body, state = 'ready') =>
  '<div class="dcb-crop" data-state="' + state + '"><div class="dcb-frame">' + body + '</div></div>';

test('identical captured state passes', () => {
  assert.deepEqual(compareBoard(board('<p>Hello</p>'), board('<p>Hello</p>')), []);
});
test('text drift identifies the state and new text', () => {
  assert.match(compareBoard(board('<p>Hello</p>'), board('<p>Bye</p>')).join(), /ready.*text.*Bye/);
});
test('structure drift can leave text unchanged', () => {
  assert.match(compareBoard(board('<p>Hello</p>'), board('<h1>Hello</h1>')).join(), /ready.*structure/);
});
test('missing state is drift', () => {
  assert.match(compareBoard(board('<p>Hello</p>'), board('<p>Hello</p>', 'other')).join(), /ready.*missing/);
});

test('moving text between buttons is drift', () => {
  const before = board('<button>ab</button><button>c</button>');
  const after = board('<button>a</button><button>bc</button>');
  assert.match(compareBoard(before, after).join(), /ready.*text/);
});

test('displayed control values can change without changing text nodes', () => {
  assert.match(compareBoard(board('<input value="old">'), board('<input value="new">')).join(), /ready.*controls/);
});

test('empty baseline and capture both appear in the coverage failures', () => {
  assert.deepEqual(compareBoard('<p>Before</p>', '<p>After</p>'), [
    'committed board has no capture states',
    'fresh board has no capture states',
  ]);
});
