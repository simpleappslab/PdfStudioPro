import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultFields, clampField, removeSignerFields, swapSignerFields, missingSignatures, signerProblem,
  envelopeSummary, initialsOf, inkBounds,
} from '../ui/request-core.mjs';
import {validateRequest} from '../backend/supabase/functions/_shared/core.mjs';

const A4 = {x: 0, y: 0, width: 595.28, height: 841.89};

test('defaultFields gives every signer a signature and date the server accepts', () => {
  for (const count of [1, 3, 10]) {
    const fields = defaultFields(count, 1, A4);
    assert.equal(fields.length, count * 2);
    const signers = Array.from({length: count}, (_, index) => ({name: 'P' + index, email: 'p' + index + '@example.com'}));
    const clean = validateRequest({title: 'x', signers, fields}, [A4, A4]);
    assert.deepEqual(clean.fields.map(field => [field.x, field.y]), fields.map(field => [field.x, field.y]), 'nothing was clamped');
    for (const a of fields) for (const b of fields) {
      if (a === b) continue;
      const overlap = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
      assert.equal(overlap, false, 'fields do not overlap');
    }
  }
});

test('defaultFields respects a media box that does not start at zero', () => {
  const box = {x: 20, y: 30, width: 400, height: 300};
  for (const field of defaultFields(4, 0, box)) {
    assert.ok(field.x >= box.x && field.x + field.width <= box.x + box.width);
    assert.ok(field.y >= box.y && field.y + field.height <= box.y + box.height);
  }
});

test('clampField keeps fields on the page', () => {
  assert.deepEqual(clampField({x: -10, y: 900, width: 100, height: 20}, A4), {x: 0, y: 841.89 - 20, width: 100, height: 20});
});

test('signer edits keep fields with the right person', () => {
  const fields = [{signer: 0, kind: 'signature'}, {signer: 1, kind: 'signature'}, {signer: 2, kind: 'date'}];
  assert.deepEqual(removeSignerFields(fields, 1).map(field => field.signer), [0, 1]);
  assert.deepEqual(swapSignerFields(fields, 0, 1).map(field => field.signer), [1, 0, 2]);
  assert.deepEqual(missingSignatures([{name: 'A'}, {name: 'B'}, {name: 'C'}], fields), [{name: 'C'}]);
});

test('signerProblem explains the first mistake', () => {
  assert.equal(signerProblem([]), 'Add at least one person to sign.');
  assert.equal(signerProblem([{name: ' ', email: 'a@b.co'}]), 'Signer 1 needs a name.');
  assert.equal(signerProblem([{name: 'Sam', email: 'sam@'}]), 'Check the email address for Sam.');
  assert.equal(signerProblem([{name: 'A', email: 'a@b.co'}, {name: 'B', email: 'A@B.co '}]), 'a@b.co is listed twice.');
  assert.equal(signerProblem([{name: 'A', email: 'a@b.co'}]), null);
});

test('envelopeSummary describes each state', () => {
  const people = [{name: 'Sam Lee', status: 'signed'}, {name: 'Jo Park', status: 'viewed'}];
  assert.deepEqual(envelopeSummary({status: 'sent', recipients: people}), {tone: 'waiting', label: '1 of 2 signed', detail: 'Waiting on Jo (opened)'});
  assert.equal(envelopeSummary({status: 'completed', recipients: people}).label, 'Completed');
  assert.equal(envelopeSummary({status: 'declined', recipients: [{name: 'Jo', status: 'declined'}]}).detail, 'Jo declined');
});

test('initialsOf and inkBounds', () => {
  assert.equal(initialsOf('  sam  de la cruz '), 'SDL');
  const width = 10, height = 6;
  const pixels = new Uint8ClampedArray(width * height * 4);
  assert.equal(inkBounds(pixels, width, height), null);
  pixels[(2 * width + 3) * 4 + 3] = 255;
  pixels[(4 * width + 7) * 4 + 3] = 255;
  assert.deepEqual(inkBounds(pixels, width, height, 1), {x: 2, y: 1, width: 7, height: 5});
});
