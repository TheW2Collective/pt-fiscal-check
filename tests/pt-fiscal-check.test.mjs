// JavaScript test suite: node --test   (or npm test)
// Runs every case in tests/cases.json; tests/test_pt_fiscal_check.py runs the same file against the Python engine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as E from '../src/pt-fiscal-check.mjs';

const CASES = JSON.parse(readFileSync(new URL('./cases.json', import.meta.url), 'utf8'));

function levels(issues) {
  const got = [...new Set(issues.filter((i) => i.level !== 'info').map((i) => `${i.level}\u0000${i.code}`))].sort().map((k) => k.split('\u0000'));
  const infos = [...new Set(issues.filter((i) => i.level === 'info').map((i) => i.code))];
  return [got, infos];
}

for (const c of CASES.nif) test(`NIF ${c.name}`, () => assert.deepEqual(E.checkNif(c.value), [c.ok, c.code, c.kind]));

for (const c of CASES.describe) {
  test(`describeNif ${c.name}`, () => {
    const r = E.describeNif(c.value);
    for (const k of ['ok', 'code', 'vat_form', 'expected', 'en']) assert.equal(r[k], c[k], k);
  });
}

for (const c of CASES.qr) {
  test(`QR ${c.name}`, () => {
    const r = E.checkQr(c.text, { today: c.today });
    const [got, infos] = levels(r.issues);
    assert.equal(r.ok, c.ok);
    assert.deepEqual(got, c.codes);
    for (const i of c.infos) assert.ok(infos.includes(i), `info ${i} in ${infos}`);
    for (const i of r.issues) assert.ok(i.pt && i.en && (i.pt !== i.en || i.code === 'spaces'));
  });
}

for (const c of CASES.totals) {
  test(`totals ${c.name}`, () => {
    const r = E.checkQr(c.text, { today: c.today });
    for (const [k, v] of Object.entries(c.totals)) assert.equal(r.totals[k], v, k);
  });
}

for (const c of CASES.named) {
  test(`named ${c.name}`, () => {
    const named = Object.fromEntries(E.checkQr(c.text, { today: c.today }).named.map((x) => [x[0], x[5]]));
    for (const [k, v] of Object.entries(c.expect)) assert.equal(named[k], v, k);
  });
}

for (const c of CASES.atcud) {
  test(`ATCUD ${c.name}`, () => {
    const r = E.checkAtcud(c.value, { docNumber: c.doc_number, docDate: c.doc_date });
    const [got, infos] = levels(r.issues);
    assert.equal(r.ok, c.ok);
    assert.deepEqual(got, c.codes);
    for (const i of c.infos) assert.ok(infos.includes(i));
    assert.deepEqual([r.code, r.number], [c.code, c.number]);
  });
}

for (const c of CASES.checklist) {
  test(`checklist ${c.name}`, () => {
    const r = E.checklist(c.kind, c.ticks, c.context);
    assert.deepEqual(r.missing.map((m) => m.key), c.missing);
    assert.equal(r.ok, c.missing.length === 0);
    if (c.articles !== null) assert.deepEqual(r.missing.map((m) => m.article), c.articles);
    for (const k of c.required_has) assert.ok(r.required.includes(k));
    for (const k of c.required_lacks) assert.ok(!r.required.includes(k));
  });
}

for (const c of CASES.simplified) {
  test(`simplified ${c.name}`, () => {
    assert.equal(E.simplifiedAllowed(c.total, { retailToConsumer: c.retail_to_consumer, art53Exempt: c.art53_exempt })[0], c.allowed);
  });
}

test('messages match the Python engine word for word', () => {
  const golden = JSON.parse(readFileSync(new URL('./messages.json', import.meta.url), 'utf8'));
  for (const g of golden) {
    const r = E.checkQr(g.text, { today: g.today });
    assert.deepEqual(r.issues.map((i) => [i.level, i.field, i.code, i.pt, i.en]), g.issues, g.name);
    assert.deepEqual(r.named, g.named, g.name);
  }
});

test('buildQr joins in the AT order', () => {
  assert.equal(E.buildQr({ B: '999999990', A: '123456789' }), 'A:123456789*B:999999990');
});
