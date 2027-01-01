// SAF-T (PT) structural checker: node --test
// The files in tests/saft/ are synthetic, made by tests/saft/make_saft.py; cases.json lists what each broken file
// must produce. tests/saft/xsd-check.sh checks the same files against the AT's XSD with xmllint.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkSaft, createSaftChecker, saftSummary, sniffEncoding, SAFT_CHECKS, DISCLAIMER } from '../src/saft-check.mjs';
import { MODEL } from '../src/saft-model.mjs';

const DIR = new URL('./saft/', import.meta.url);
const CASES = JSON.parse(readFileSync(new URL('cases.json', DIR), 'utf8'));
const read = (f) => readFileSync(new URL(f, DIR));
const codes = (r) => [...new Set(r.findings.filter((f) => f.level !== 'info').map((f) => f.code))].sort();

test('model comes from the official 1.04_01 XSD', () => {
  assert.equal(MODEL.version, '1.04_01');
  assert.equal(MODEL.ns, 'urn:OECD:StandardAuditFile-Tax:PT_1.04_01');
  assert.equal(MODEL.sha256, '292c0ab4611e3f5a0cdf2abb4e62d9bd41254dc2e76a1fae4d35a8b132d79350');
  assert.equal(MODEL.asserts, 19);
});

for (const f of CASES.valid) {
  test(`valid ${f}`, async () => {
    const r = await checkSaft(read(f));
    assert.deepEqual(r.findings, []);
    assert.equal(r.ok, true);
    assert.equal(r.complete, true);
    assert.equal(r.summary.version, '1.04_01');
    assert.equal(r.summary.nif, '512345678');
  });
}

test('at least 20 broken files, one fault each', () => assert.ok(CASES.broken.length >= 20));

for (const c of CASES.broken) {
  test(`broken ${c.file}: ${c.codes.join(', ')}`, async () => {
    const r = await checkSaft(read(c.file));
    assert.deepEqual(codes(r), [...c.codes].sort());
    assert.equal(r.ok, r.complete && !r.findings.some((f) => f.level === 'error'));
    for (const f of r.findings) {
      assert.ok(f.pt && f.en, 'message in pt-PT and English');
      assert.ok(f.path === null || f.path.startsWith('/AuditFile'), `path ${f.path}`);
      assert.ok(Number.isInteger(f.line) && f.line > 0, 'line number');
    }
  });
}

test('every code used is in SAFT_CHECKS, with pt and en', async () => {
  const known = new Set(SAFT_CHECKS.map((c) => c[0]));
  for (const [code, level, pt, en] of SAFT_CHECKS) {
    assert.ok(['error', 'warning', 'info'].includes(level), code);
    assert.ok(pt && en, code);
  }
  for (const c of CASES.broken) for (const code of c.codes) assert.ok(known.has(code), code);
});

test('chunk boundaries do not change the result', async () => {
  const text = read('valid-all.xml').toString('utf8');
  const broken = read('broken/series-gap.xml').toString('utf8');
  for (const src of [text, broken]) {
    const whole = await checkSaft(src);
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) % 13) + 1;
    const c = createSaftChecker();
    for (let i = 0; i < src.length;) { const n = rnd(); c.write(src.slice(i, i + n)); i += n; }
    const parts = c.end();
    assert.deepEqual(parts.findings, whole.findings);
    assert.deepEqual(parts.counts, whole.counts);
  }
});

test('Windows-1252 file (as the XSD itself is) is read with its declared encoding', async () => {
  const text = read('valid-sales.xml').toString('utf8').replace('encoding="UTF-8"', 'encoding="Windows-1252"');
  const bytes = Uint8Array.from([...text].map((ch) => {
    const c = ch.codePointAt(0);
    if (c < 0x80 || (c >= 0xa0 && c <= 0xff)) return c;
    throw new Error('not latin-1: ' + ch);
  }));
  assert.equal(sniffEncoding(bytes), 'windows-1252');
  const r = await checkSaft(bytes, { chunkSize: 1000 });
  assert.deepEqual(r.findings, []);
  const utf8 = await checkSaft(Buffer.from(text, 'latin1'));    // the same bytes
  assert.deepEqual(utf8.findings, []);
});

test('a Blob and an async iterable give the same result', async () => {
  const buf = read('broken/tax-rate.xml');
  const a = await checkSaft(new Blob([buf]));
  async function* gen() { for (let i = 0; i < buf.length; i += 4096) yield buf.subarray(i, i + 4096); }
  const b = await checkSaft(gen());
  assert.deepEqual(a.findings, b.findings);
  assert.deepEqual(codes(a), ['tax-rate']);
  assert.match(a.findings[0].pt, /taxa normal na Madeira em 2026-11-10 era 22 %/);
  assert.match(a.findings[0].en, /standard rate in Madeira on 2026-11-10 was 22 %/);
  assert.equal(a.findings[0].doc, 'FT A/2');
});

test('not XML, not SAF-T', async () => {
  assert.deepEqual(codes(await checkSaft('hello')), ['xml-malformed']);
  assert.deepEqual(codes(await checkSaft('<?xml version="1.0"?><Invoice/>')), ['root']);
  assert.deepEqual(codes(await checkSaft('<AuditFile xmlns="urn:x"><Header>')), ['namespace', 'xml-malformed']);
});

test('summary line and disclaimer', async () => {
  const r = await checkSaft(read('broken/tax-ise-rate.xml'));
  assert.equal(saftSummary(r, 'pt'), '2 erros');
  assert.equal(saftSummary(r, 'en'), '2 errors');
  assert.equal(saftSummary(await checkSaft(read('valid-all.xml')), 'en'), 'No errors or warnings');
  assert.match(DISCLAIMER.en, /^Structural check, not AT validation/);
  assert.match(DISCLAIMER.pt, /não é a validação da AT/);
});

test('findings are capped, counts are not', async () => {
  const text = read('valid-all.xml').toString('utf8').replaceAll('<UnitOfMeasure>UN</UnitOfMeasure>', '<UnitOfMeasure></UnitOfMeasure>');
  const r = await checkSaft(text, { maxPerCode: 3 });
  assert.equal(r.findings.length, 3);
  assert.ok(r.byCode['value-empty'] > 3);
  assert.equal(r.dropped, r.byCode['value-empty'] - 3);
});

// Cases from the review of 1 January 2027
test('a file on one line is read in linear time', async () => {
  const one = read('valid-all.xml').toString('utf8').replace(/\n\s*/g, '');
  const big = one.replace(/(<SalesInvoices>[\s\S]*?)(<Invoice>[\s\S]*<\/Invoice>)/, (m, a, b) => a + b.repeat(40));
  const t = Date.now();
  const r = await checkSaft(big);
  assert.ok(Date.now() - t < 5000, `took ${Date.now() - t} ms`);
  assert.ok(r.complete);
  assert.ok(!codes(r).includes('xml-malformed'));
});

test('a long ShipFrom with a misplaced element does not hang', async () => {
  const pairs = '<WarehouseID>W</WarehouseID><LocationID>L</LocationID>'.repeat(40);
  const text = read('valid-movement.xml').toString('utf8').replace('<MovementStartTime>', `<ShipFrom>${pairs}<DeliveryID>X</DeliveryID></ShipFrom>\n      <MovementStartTime>`);
  const t = Date.now();
  const r = await checkSaft(text);
  assert.ok(Date.now() - t < 3000, `took ${Date.now() - t} ms`);
  assert.ok(codes(r).includes('order') || codes(r).includes('missing-element'));
});

test('CRLF inside a value counts as one character', async () => {
  const comment = ('x'.repeat(49) + '\r\n').repeat(5) + 'y'.repeat(5);      // 255 characters once normalised
  const text = read('valid-sales.xml').toString('utf8').replace(/<HeaderComment>[^<]*<\/HeaderComment>/, `<HeaderComment>${comment}</HeaderComment>`);
  assert.deepEqual((await checkSaft(text)).findings, []);
});

test('Hash "0" is accepted on an integrated document (SourceBilling I)', async () => {
  const src = read('broken/hash-zero.xml').toString('utf8');
  const i = src.indexOf('<Hash>0</Hash>');
  const before = src.slice(0, i), k = before.lastIndexOf('<SourceBilling>P</SourceBilling>');
  const text = before.slice(0, k) + '<SourceBilling>I</SourceBilling>' + before.slice(k + 32) + src.slice(i);
  assert.deepEqual(codes(await checkSaft(text)), []);
});

test('an out-of-range character reference is a finding, not a crash', async () => {
  const text = read('valid-sales.xml').toString('utf8').replace('Oficina Exemplo, Lda</CompanyName>', 'Oficina &#x110000;</CompanyName>');
  assert.deepEqual(codes(await checkSaft(text)), ['xml-malformed']);
});

test('the encoding is read even when the first chunk is tiny', async () => {
  const text = read('valid-sales.xml').toString('utf8').replace('encoding="UTF-8"', 'encoding="Windows-1252"');
  const r = await checkSaft(Buffer.from(text, 'latin1'), { chunkSize: 7 });
  assert.deepEqual(r.findings, []);
  assert.equal(r.summary.company, 'Oficina Exemplo, Lda');
});

test('date ranges from the XSD are checked', async () => {
  const text = read('valid-sales.xml').toString('utf8').replace('<StartDate>2026-11-01</StartDate>', '<StartDate>1999-11-01</StartDate>');
  assert.ok(codes(await checkSaft(text)).includes('value-range'));
});

test('credit notes are not rate-checked (they carry the rate of the invoice)', async () => {
  const text = read('valid-sales.xml').toString('utf8');
  const s = text.indexOf('<InvoiceNo>NC B/1</InvoiceNo>');
  const out = text.slice(0, s) + text.slice(s).replace('<TaxPercentage>23</TaxPercentage>', '<TaxPercentage>22</TaxPercentage>');
  assert.ok(!codes(await checkSaft(out)).includes('tax-rate'));
});
