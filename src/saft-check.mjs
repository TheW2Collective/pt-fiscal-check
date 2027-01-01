// pt-fiscal-check / saft-check: structural check of a SAF-T (PT) 1.04_01 file, in the browser or in Node >= 18.
// No dependencies. The file is read as a stream in chunks; no DOM is built, so a 50 MB file stays small in memory.
// This is a structural check, not AT validation: passing it does not mean the AT (or its validator) accepts the file.
// Sources, dates and hashes: docs/saft-sources.md. MIT licence, The W2 Collective.

import { MODEL } from './saft-model.mjs';
import { checkNif, describeNif, checkAtcud, ratesFor } from './pt-fiscal-check.mjs';

export const SAFT_VERSION = '1.04_01';
export const SAFT_NS = 'urn:OECD:StandardAuditFile-Tax:PT_1.04_01';
export const DISCLAIMER = {
  pt: 'Verificação da estrutura, não é a validação da AT. Um ficheiro sem erros aqui pode ainda ser recusado pela AT.',
  en: 'Structural check, not AT validation. A file with no errors here can still be refused by the AT.',
};

// ---------------------------------------------------------------------------------------------------------------
// The checks, one line each: [code, level, pt, en]. Every finding carries one of these codes.
// ---------------------------------------------------------------------------------------------------------------
export const SAFT_CHECKS = [
  // XML
  ['xml-malformed', 'error', 'XML mal formado (etiquetas, aspas, entidades)', 'Malformed XML (tags, quotes, entities)'],
  ['xml-encoding', 'warning', 'Codificação declarada desconhecida ou bytes inválidos', 'Unknown declared encoding or invalid bytes'],
  ['xml-doctype', 'error', 'DOCTYPE não é permitido num SAF-T', 'A DOCTYPE is not allowed in a SAF-T file'],
  ['root', 'error', 'O elemento raiz é AuditFile', 'The root element is AuditFile'],
  ['namespace', 'error', 'Namespace urn:OECD:StandardAuditFile-Tax:PT_1.04_01', 'Namespace urn:OECD:StandardAuditFile-Tax:PT_1.04_01'],
  // XSD structure
  ['unexpected-element', 'error', 'Elemento que o XSD não permite nesse sítio', 'Element the XSD does not allow there'],
  ['missing-element', 'error', 'Elemento obrigatório em falta', 'Required element missing'],
  ['too-many', 'error', 'Elemento repetido que só pode aparecer uma vez', 'Element repeated that may appear only once'],
  ['order', 'error', 'Elementos fora da ordem do XSD', 'Elements out of the XSD order'],
  ['unexpected-text', 'error', 'Texto dentro de um elemento que só tem elementos', 'Text inside an element that holds only elements'],
  ['value-empty', 'error', 'Campo vazio (não pode haver campos vazios)', 'Empty field (empty fields are not allowed)'],
  ['value-length', 'error', 'Comprimento fora do limite do XSD', 'Length outside the XSD limit'],
  ['value-pattern', 'error', 'Valor fora do formato (padrão) do XSD', 'Value does not match the XSD pattern'],
  ['value-enum', 'error', 'Valor que não está na lista do XSD', 'Value not in the XSD list'],
  ['value-integer', 'error', 'Não é um número inteiro', 'Not a whole number'],
  ['value-decimal', 'error', 'Não é um número decimal', 'Not a decimal number'],
  ['value-range', 'error', 'Número fora do intervalo do XSD (p. ex. negativo)', 'Number outside the XSD range (e.g. negative)'],
  ['value-date', 'error', 'Data inválida (AAAA-MM-DD)', 'Invalid date (YYYY-MM-DD)'],
  ['value-datetime', 'error', 'Data e hora inválidas (AAAA-MM-DDThh:mm:ss)', 'Invalid date and time (YYYY-MM-DDThh:mm:ss)'],
  ['duplicate-key', 'error', 'Identificador repetido (cliente, produto, documento...)', 'Identifier repeated (customer, product, document...)'],
  ['missing-reference', 'error', 'Referência a um cliente, fornecedor, produto ou conta que não existe', 'Reference to a customer, supplier, product or account that does not exist'],
  // XSD 1.1 assertions, checked here because most tools only speak XSD 1.0
  ['assert-exemption-rate', 'error', 'Taxa 0 exige motivo de isenção; taxa diferente de 0 não o admite', 'A 0 rate needs an exemption reason; a non-zero rate must not have one'],
  ['assert-exemption-amount', 'error', 'Imposto 0 exige motivo de isenção; imposto diferente de 0 não o admite', 'A 0 tax amount needs an exemption reason; a non-zero amount must not have one'],
  ['assert-exemption-pair', 'error', 'Motivo e código de isenção vão sempre juntos', 'Exemption reason and code always go together'],
  ['assert-taxbase', 'error', 'Com TaxBase, UnitPrice e os valores a débito/crédito são 0', 'With TaxBase, UnitPrice and the debit/credit amounts are 0'],
  ['assert-rc-tax', 'error', 'Recibo RC (regime de IVA de caixa) exige imposto nas linhas', 'An RC receipt (cash VAT scheme) needs tax on its lines'],
  ['assert-taxonomy', 'error', 'TaxonomyCode e GroupingCode conforme a GroupingCategory', 'TaxonomyCode and GroupingCode as the GroupingCategory requires'],
  // Header
  ['header-nif', 'error', 'NIF da empresa (TaxRegistrationNumber) inválido', 'Company NIF (TaxRegistrationNumber) invalid'],
  ['header-companyid', 'warning', 'CompanyID com NIF inválido ou diferente do TaxRegistrationNumber', 'CompanyID with an invalid NIF or one that differs from TaxRegistrationNumber'],
  ['header-period', 'error', 'StartDate depois de EndDate', 'StartDate after EndDate'],
  ['header-fiscal-year', 'warning', 'FiscalYear não é o ano de StartDate nem de EndDate', 'FiscalYear is not the year of StartDate or EndDate'],
  ['header-not-certified', 'info', 'SoftwareCertificateNumber 0: programa não certificado', 'SoftwareCertificateNumber 0: uncertified program'],
  // Master files
  ['customer-nif', 'error', 'NIF português de cliente inválido', 'Invalid Portuguese customer NIF'],
  ['supplier-nif', 'error', 'NIF português de fornecedor inválido', 'Invalid Portuguese supplier NIF'],
  // Documents
  ['date-outside-period', 'warning', 'Data do documento fora de StartDate a EndDate', 'Document date outside StartDate to EndDate'],
  ['atcud-zero', 'error', 'ATCUD "0" num documento de 2023 ou depois', 'ATCUD "0" on a document from 2023 or later'],
  ['atcud-format', 'error', 'ATCUD sem a forma CÓDIGO-NÚMERO', 'ATCUD not in the form CODE-NUMBER'],
  ['atcud-short', 'error', 'Código de validação do ATCUD com menos de 8 carateres', 'ATCUD validation code shorter than 8 characters'],
  ['atcud-seq', 'error', 'Número no ATCUD diferente do número do documento', 'Number in the ATCUD differs from the document number'],
  ['atcud-series-code', 'warning', 'A mesma série com mais de um código de validação', 'The same series with more than one validation code'],
  ['hash-zero', 'error', 'Hash "0" num ficheiro de programa certificado', 'Hash "0" in a file from a certified program'],
  ['hash-length', 'error', 'Hash sem 172 carateres', 'Hash without 172 characters'],
  ['hash-format', 'error', 'Hash com carateres que não são Base64', 'Hash with characters that are not Base64'],
  ['tax-rate', 'warning', 'Taxa de IVA diferente da tabela da região nessa data', 'VAT rate differs from the region\'s table on that date'],
  ['tax-ise-rate', 'error', 'TaxCode ISE com taxa diferente de 0', 'TaxCode ISE with a rate other than 0'],
  ['tax-not-in-table', 'warning', 'Imposto da linha que não está na TaxTable', 'Line tax not in the TaxTable'],
  ['totals-gross', 'error', 'GrossTotal diferente de NetTotal + TaxPayable', 'GrossTotal differs from NetTotal + TaxPayable'],
  ['series-gap', 'warning', 'Números em falta numa série', 'Numbers missing in a series'],
  ['series-date-order', 'warning', 'Número maior com data anterior na mesma série', 'Higher number with an earlier date in the same series'],
  // Section control totals
  ['section-entries', 'error', 'NumberOfEntries diferente do número de documentos', 'NumberOfEntries differs from the number of documents'],
  ['section-debit', 'error', 'TotalDebit diferente da soma das linhas a débito', 'TotalDebit differs from the sum of the debit lines'],
  ['section-credit', 'error', 'TotalCredit diferente da soma das linhas a crédito', 'TotalCredit differs from the sum of the credit lines'],
  ['section-lines', 'error', 'NumberOfMovementLines diferente do número de linhas', 'NumberOfMovementLines differs from the number of lines'],
  ['section-quantity', 'error', 'TotalQuantityIssued diferente da soma das quantidades', 'TotalQuantityIssued differs from the sum of the quantities'],
];
const CHECK = Object.fromEntries(SAFT_CHECKS.map((c) => [c[0], c]));

// ---------------------------------------------------------------------------------------------------------------
// Content model, compiled once from the generated MODEL
// ---------------------------------------------------------------------------------------------------------------

const TOKEN = new Map(), NAME = new Map();
function tok(name) {
  let t = TOKEN.get(name);
  if (!t) { t = String.fromCharCode(0x4e00 + TOKEN.size); TOKEN.set(name, t); NAME.set(t, name); }
  return t;
}
const q = (mn, mx) => (mn === 1 && mx === 1 ? '' : mn === 0 && mx === 1 ? '?' : mn === 0 && mx === -1 ? '*' : mn === 1 && mx === -1 ? '+' : `{${mn},${mx < 0 ? '' : mx}}`);

function rx(p) {
  if (p[0] === 'e') return tok(p[1]) + q(p[2], p[3]);
  // (a? b?)* is the same language as (a|b)*, and the second form cannot backtrack badly (ShipTo/ShipFrom)
  if (p[0] !== 'a' && p[2] === -1 && p[3].every((x) => x[0] === 'e' && x[2] === 0)) return `(?:${p[3].map((x) => tok(x[1])).join('|')})*`;
  const items = p[3].map(rx);
  if (p[0] === 's') return `(?:${items.join('')})${q(p[1], p[2])}`;
  if (p[0] === 'c') return `(?:${items.join('|')})${q(p[1], p[2])}`;
  // xs:all (XSD 1.1, every member unbounded here): any order, each member with minOccurs >= 1 present
  const need = p[3].filter((e) => e[2] >= 1).map((e) => `(?=[^]*${tok(e[1])})`).join('');
  return `${need}(?:${p[3].map((e) => tok(e[1])).join('|')})*`;
}

const COMPLEX = new Map();
function complexInfo(tid) {
  let c = COMPLEX.get(tid);
  if (c) return c;
  const p = MODEL.types[tid][1];
  const kids = new Map(), order = [], required = [], groups = [], once = new Set();
  (function walk(x, req, single) {
    if (x[0] === 'e') {
      if (!kids.has(x[1])) { kids.set(x[1], x[4]); order.push(x[1]); }
      if (req && x[2] >= 1) required.push(x[1]);
      if (single && x[3] === 1) once.add(x[1]);
      return;
    }
    const r = req && x[1] >= 1, s = single && x[2] === 1;
    if (x[0] === 'c') {
      const names = [];
      (function all(y) { if (y[0] === 'e') names.push(y[1]); else y[3].forEach(all); })(x);
      if (r) groups.push(names);
      x[3].forEach((y) => walk(y, false, s));
    } else x[3].forEach((y) => walk(y, x[0] === 'a' ? req : r, x[0] === 'a' ? false : s));
  })(p, true, true);
  c = { kids, order, required, groups, once, re: new RegExp(`^${rx(p)}$`) };
  COMPLEX.set(tid, c);
  return c;
}

const SIMPLE = new Map();
function simpleSpec(tid) {
  let s = SIMPLE.get(tid);
  if (s) return s;
  const spec = MODEL.types[tid][1];
  s = { ...spec, pats: (spec.p || []).map((step) => step.map((alt) => new RegExp(`^(?:${alt})$`))) };
  SIMPLE.set(tid, s);
  return s;
}

// ---------------------------------------------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------------------------------------------

const SCALE = 100000000n;        // amounts as BigInt in units of 1e-8
const CENT = 1000000n;
function dec(s) {
  if (s == null) return null;
  const m = /^\s*([+-]?)([0-9]*)(?:\.([0-9]*))?\s*$/.exec(s);
  if (!m || (m[2] === '' && !m[3])) return null;
  const v = BigInt(m[2] || '0') * SCALE + BigInt(((m[3] || '') + '00000000').slice(0, 8));
  return m[1] === '-' ? -v : v;
}
function show(v) {
  const neg = v < 0n, a = neg ? -v : v;
  const cents = (a + CENT / 2n) / CENT;
  const s = cents.toString().padStart(3, '0');
  return (neg ? '-' : '') + s.slice(0, -2) + '.' + s.slice(-2);
}
const off = (a, b) => (a - b < 0n ? b - a : a - b) >= CENT;           // differ by at least one cent
const clen = (s) => { let n = 0; for (const _ of s) n++; return n; };
function realDate(y, m, d) {
  if (m < 1 || m > 12 || d < 1) return false;
  return d <= [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
}
const DATE_RE = /^(-?[0-9]{4,})-([0-9]{2})-([0-9]{2})(Z|[+-][0-9]{2}:[0-9]{2})?$/;
const DT_RE = /^(-?[0-9]{4,})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})(\.[0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2})?$/;
const cut = (s, n = 60) => (s.length > n ? s.slice(0, n) + '…' : s);

// Mini tree of one record (a document, a customer, the header): {n, k: [children], t, l: line, p: path}
function kid(node, name) {
  if (!node) return null;
  for (const c of node.k) if (c.n === name) return c;
  return null;
}
function at(node, path) {
  for (const part of path.split('/')) { node = kid(node, part); if (!node) return null; }
  return node;
}
const txt = (node, path) => { const n = at(node, path); return n ? n.t : null; };
const kids = (node, name) => (node ? node.k.filter((c) => c.n === name) : []);

// Source document sections: record element, number field, status field, date field, statuses left out of totals
const SECTIONS = {
  SalesInvoices: { rec: 'Invoice', no: 'InvoiceNo', st: 'InvoiceStatus', date: 'InvoiceDate', skip: ['A', 'F'] },
  MovementOfGoods: { rec: 'StockMovement', no: 'DocumentNumber', st: 'MovementStatus', date: 'MovementDate', skip: ['A'] },
  WorkingDocuments: { rec: 'WorkDocument', no: 'DocumentNumber', st: 'WorkStatus', date: 'WorkDate', skip: ['A'] },
  Payments: { rec: 'Payment', no: 'PaymentRefNo', st: 'PaymentStatus', date: 'TransactionDate', skip: ['A'] },
};
const SD = 'AuditFile/SourceDocuments/';
const RECORDS = new Map([
  ['AuditFile/Header', 'header'],
  ['AuditFile/MasterFiles/Customer', 'customer'],
  ['AuditFile/MasterFiles/Supplier', 'supplier'],
  ['AuditFile/MasterFiles/GeneralLedgerAccounts/Account', 'account'],
  ['AuditFile/MasterFiles/TaxTable/TaxTableEntry', 'taxentry'],
  ...Object.entries(SECTIONS).map(([s, d]) => [SD + s + '/' + d.rec, s]),
]);
const TAX_TIER = { RED: 0, INT: 1, NOR: 2 };
const TIER_WORD = { RED: ['reduzida', 'reduced'], INT: ['intermédia', 'intermediate'], NOR: ['normal', 'standard'] };
const REGION_WORD = { PT: ['no Continente', 'in mainland Portugal'], 'PT-AC': ['nos Açores', 'in the Azores'], 'PT-MA': ['na Madeira', 'in Madeira'] };

// ---------------------------------------------------------------------------------------------------------------
// The checker: write() text chunks, then end()
// ---------------------------------------------------------------------------------------------------------------

/** Make a streaming checker. options.maxFindings (default 1000) and options.maxPerCode (default 100) cap the stored
 *  findings; the counts always cover every finding. Feed decoded text with write(), then call end() for the result. */
export function createSaftChecker(options = {}) {
  const maxFindings = options.maxFindings ?? 1000;
  const maxPerCode = options.maxPerCode ?? 100;
  const findings = [];
  const counts = { error: 0, warning: 0, info: 0 };
  const byCode = {};
  let dropped = 0;

  function add(code, path, line, pt, en, extra) {
    const level = (extra && extra.level) || CHECK[code][1];
    counts[level]++;
    byCode[code] = (byCode[code] || 0) + 1;
    if (findings.length < maxFindings && byCode[code] <= maxPerCode) {
      const f = { level, code, path, line, pt, en };
      if (extra && extra.doc) f.doc = extra.doc;
      findings.push(f);
    } else dropped++;
  }

  // ---------- parser state ----------
  let buf = '';
  let line = 1;
  let fatal = false;
  let rootSeen = false, rootDone = false;
  const stack = [];
  let elements = 0, chars = 0;
  let rec = null, recKind = null, recStack = [];     // record capture
  let sawFFFD = false;

  // ---------- business state ----------
  const head = {};
  const summary = { version: null, namespace: null, company: null, nif: null, fiscalYear: null, startDate: null, endDate: null,
    productId: null, certificate: null, sections: {} };
  const sect = {};                   // per section: {declared: {NumberOfEntries...}, docs, debit, credit, lines, qty, path}
  const uniq = new Map();            // constraint name -> Map(value -> first path)
  const refs = new Map();            // constraint name -> Map(value -> [path, line])
  const keyed = new Map();           // selector/field path -> [constraints]
  for (const c of MODEL.constraints) {
    const k = c[2] + '/' + c[3];
    if (!keyed.has(k)) keyed.set(k, []);
    keyed.get(k).push(c);
    if (c[0] === 'keyref') refs.set(c[1], new Map()); else uniq.set(c[1], new Map());
  }
  const taxTable = new Set();
  let taxTableSeen = false;
  const series = new Map();          // section + series -> {docs: [[num, date, path, line]], codes: Map(code -> first doc)}

  // ---------- structure ----------
  function open(name, attrs, selfClose, ln) {
    elements++;
    const parent = stack[stack.length - 1];
    if (!parent) {
      if (rootSeen) { add('xml-malformed', '/' + name, ln, 'Há conteúdo depois do elemento raiz.', 'There is content after the root element.'); fatal = true; return; }
      rootSeen = true;
      const local = name.includes(':') ? name.split(':')[1] : name;
      const prefix = name.includes(':') ? name.split(':')[0] : null;
      const ns = attrs[prefix ? 'xmlns:' + prefix : 'xmlns'] || null;
      summary.namespace = ns;
      if (local !== 'AuditFile') {
        add('root', '/' + local, ln, `O elemento raiz é "${local}"; num SAF-T (PT) é AuditFile.`, `The root element is "${local}"; in a SAF-T (PT) file it is AuditFile.`);
      } else if (ns !== SAFT_NS) {
        add('namespace', '/AuditFile', ln, `O namespace é "${ns || '(nenhum)'}"; para a versão 1.04_01 é ${SAFT_NS}.`,
          `The namespace is "${ns || '(none)'}"; for version 1.04_01 it is ${SAFT_NS}.`);
      }
      const frame = { name: local, np: local, path: '/' + local, tid: local === 'AuditFile' ? MODEL.root[4] : null, seen: '', n: new Map(), text: '', line: ln };
      stack.push(frame);
      if (selfClose) close(name, ln);
      return;
    }
    const local = name.includes(':') ? name.slice(name.indexOf(':') + 1) : name;
    const idx = (parent.n.get(local) || 0) + 1;
    parent.n.set(local, idx);
    const path = parent.path + '/' + local + (idx > 1 ? `[${idx}]` : '');
    const np = parent.np + '/' + local;
    let tid = null;
    if (parent.tid && MODEL.types[parent.tid][0] === 'c') {
      const info = complexInfo(parent.tid);
      if (info.kids.has(local)) {
        tid = info.kids.get(local);
        const last = parent.seen.slice(-2);
        const t = tok(local);
        if (!(last.length === 2 && last[0] === t && last[1] === t)) parent.seen += t;   // runs capped at 2: same verdict
      } else {
        add('unexpected-element', path, ln, `O elemento ${local} não é permitido dentro de ${parent.name}.`,
          `The element ${local} is not allowed inside ${parent.name}.`);
        parent.bad = true;
      }
    } else if (parent.tid) {
      add('unexpected-element', path, ln, `${parent.name} só leva um valor, não o elemento ${local}.`, `${parent.name} takes a value, not the element ${local}.`);
    }
    const frame = { name: local, np, path, tid, seen: '', n: new Map(), text: '', line: ln };
    stack.push(frame);
    if (rec) {
      const node = { n: local, k: [], t: null, l: ln, p: path };
      recStack[recStack.length - 1].k.push(node);
      recStack.push(node);
    } else if (RECORDS.has(np)) {
      rec = { n: local, k: [], t: null, l: ln, p: path };
      recKind = RECORDS.get(np);
      recStack = [rec];
    }
    if (selfClose) close(name, ln);
  }

  function close(name, ln) {
    const frame = stack.pop();
    if (!frame) { add('xml-malformed', null, ln, `Etiqueta de fecho </${name}> sem abertura.`, `Closing tag </${name}> with no opening tag.`); fatal = true; return; }
    const local = name.includes(':') ? name.slice(name.indexOf(':') + 1) : name;
    if (local !== frame.name) {
      add('xml-malformed', frame.path, ln, `Esperava </${frame.name}> e encontrou </${local}>.`, `Expected </${frame.name}> and found </${local}>.`);
      fatal = true;
      return;
    }
    const type = frame.tid ? MODEL.types[frame.tid] : null;
    let value = null;
    if (type && type[0] === 'c') {
      if (frame.text.trim()) add('unexpected-text', frame.path, frame.line, `${frame.name} só leva elementos, mas tem texto ("${cut(frame.text.trim(), 30)}").`,
        `${frame.name} holds only elements, but it has text ("${cut(frame.text.trim(), 30)}").`);
      if (!frame.bad) contentCheck(frame, complexInfo(frame.tid));
    } else if (type) {
      value = frame.text;
      valueCheck(frame, simpleSpec(frame.tid), value);
    }
    if (type && type[0] === 's') leaf(frame, value);
    if (rec) {
      const node = recStack.pop();
      if (value !== null) node.t = value;
      if (!recStack.length) {
        const r = rec, kind = recKind;
        rec = null; recKind = null;
        record(kind, r);
      }
    }
    if (!stack.length) rootDone = true;
    if ((frame.np.startsWith(SD) && frame.np.split('/').length === 3) || frame.np === 'AuditFile/GeneralLedgerEntries') sectionEnd(frame);
  }

  function contentCheck(frame, info) {
    const s = frame.seen;
    if (info.re.test(s)) return;
    const present = new Set([...s].map((c) => NAME.get(c)));
    const missing = info.required.filter((n) => !present.has(n));
    const groupMissing = info.groups.filter((g) => !g.some((n) => present.has(n)));
    let said = false;
    if (missing.length || groupMissing.length) {
      const list = [...missing, ...groupMissing.map((g) => g.join(' | '))];
      add('missing-element', frame.path, frame.line, `Falta em ${frame.name}: ${list.join(', ')}.`, `Missing in ${frame.name}: ${list.join(', ')}.`);
      said = true;
    }
    for (const n of info.once) {
      const t = tok(n);
      if (s.indexOf(t) !== s.lastIndexOf(t)) {
        add('too-many', frame.path + '/' + n, frame.line, `${n} aparece mais de uma vez em ${frame.name}; só pode aparecer uma.`,
          `${n} appears more than once in ${frame.name}; it may appear only once.`);
        said = true;
      }
    }
    if (said) return;
    let max = -1, prev = null;
    for (const c of s) {
      const n = NAME.get(c);
      const i = info.order.indexOf(n);
      if (i < max) {
        add('order', frame.path + '/' + n, frame.line, `Em ${frame.name}, ${n} vem depois de ${prev}; no XSD vem antes. Ordem: ${info.order.join(', ')}.`,
          `In ${frame.name}, ${n} comes after ${prev}; in the XSD it comes first. Order: ${info.order.join(', ')}.`);
        return;
      }
      if (i > max) { max = i; prev = n; }
    }
    add('order', frame.path, frame.line, `Em ${frame.name}, os elementos não seguem o XSD. Ordem: ${info.order.join(', ')}.`,
      `In ${frame.name}, the elements do not follow the XSD. Order: ${info.order.join(', ')}.`);
  }

  function valueCheck(frame, sp, raw) {
    const p = frame.path, ln = frame.line, n = frame.name;
    if (raw.trim() === '') {
      add('value-empty', p, ln, `${n} está vazio; no SAF-T (PT) não pode haver campos vazios.`, `${n} is empty; a SAF-T (PT) file may not have empty fields.`);
      return;
    }
    const b = sp.b;
    const v = b === 'string' ? raw : raw.trim();
    if (b === 'integer' || b === 'nonNegativeInteger' || b === 'positiveInteger') {
      if (!/^[+-]?[0-9]+$/.test(v)) { add('value-integer', p, ln, `${n} = "${cut(v)}" não é um número inteiro.`, `${n} = "${cut(v)}" is not a whole number.`); return; }
      if (b !== 'integer' && (v.startsWith('-') && /[1-9]/.test(v) || (b === 'positiveInteger' && !/[1-9]/.test(v)))) {
        add('value-range', p, ln, `${n} = ${v} não pode ser negativo.`, `${n} = ${v} cannot be negative.`); return;
      }
    } else if (b === 'decimal') {
      if (!/^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$/.test(v)) { add('value-decimal', p, ln, `${n} = "${cut(v)}" não é um número (use ponto decimal, p. ex. 12.50).`, `${n} = "${cut(v)}" is not a number (use a decimal point, e.g. 12.50).`); return; }
    } else if (b === 'date') {
      const m = DATE_RE.exec(v);
      if (!m || !realDate(+m[1], +m[2], +m[3])) { add('value-date', p, ln, `${n} = "${cut(v)}" não é uma data AAAA-MM-DD válida.`, `${n} = "${cut(v)}" is not a valid YYYY-MM-DD date.`); return; }
    } else if (b === 'dateTime') {
      const m = DT_RE.exec(v);
      if (!m || !realDate(+m[1], +m[2], +m[3]) || +m[4] > 23 || +m[5] > 59 || +m[6] > 59) {
        add('value-datetime', p, ln, `${n} = "${cut(v)}" não é uma data e hora AAAA-MM-DDThh:mm:ss válida.`, `${n} = "${cut(v)}" is not a valid YYYY-MM-DDThh:mm:ss date and time.`); return;
      }
    } else if (b === 'gYear') {
      if (!/^-?[0-9]{4,}$/.test(v)) { add('value-integer', p, ln, `${n} = "${cut(v)}" não é um ano.`, `${n} = "${cut(v)}" is not a year.`); return; }
    }
    if (sp.mni != null || sp.mxi != null) {
      const isDate = b === 'date';
      const x = isDate ? v.slice(0, 10) : dec(v);
      const lo = sp.mni == null ? null : isDate ? sp.mni : dec(sp.mni), hi = sp.mxi == null ? null : isDate ? sp.mxi : dec(sp.mxi);
      if (x !== null && ((lo !== null && x < lo) || (hi !== null && x > hi))) {
        const lim = [sp.mni != null ? `≥ ${sp.mni}` : null, sp.mxi != null ? `≤ ${sp.mxi}` : null].filter(Boolean).join(', ');
        add('value-range', p, ln, `${n} = ${v} está fora do intervalo do XSD (${lim}).`, `${n} = ${v} is outside the XSD range (${lim}).`);
        return;
      }
    }
    if (sp.e && !sp.e.includes(v)) {
      add('value-enum', p, ln, `${n} = "${cut(v)}" não é um valor aceite (${sp.e.join(', ')}).`, `${n} = "${cut(v)}" is not an accepted value (${sp.e.join(', ')}).`);
      return;
    }
    if (sp.len != null || sp.mnl != null || sp.mxl != null) {
      const L = clen(v);
      if ((sp.len != null && L !== sp.len) || (sp.mnl != null && L < sp.mnl) || (sp.mxl != null && L > sp.mxl)) {
        const lim = sp.len != null ? `${sp.len}` : sp.mxl != null && L > sp.mxl ? `no máximo ${sp.mxl}` : `no mínimo ${sp.mnl}`;
        const limEn = sp.len != null ? `${sp.len}` : sp.mxl != null && L > sp.mxl ? `at most ${sp.mxl}` : `at least ${sp.mnl}`;
        add('value-length', p, ln, `${n} tem ${L} carateres; o XSD pede ${lim}.`, `${n} has ${L} characters; the XSD asks for ${limEn}.`);
        return;
      }
    }
    for (const step of sp.pats) {
      if (!step.some((r) => r.test(v))) {
        add('value-pattern', p, ln, `${n} = "${cut(v)}" não tem o formato do XSD (${cut(sp.p[sp.pats.indexOf(step)].join(' | '), 80)}).`,
          `${n} = "${cut(v)}" does not match the XSD format (${cut(sp.p[sp.pats.indexOf(step)].join(' | '), 80)}).`);
        return;
      }
    }
  }

  // A simple element closed: header fields, uniqueness and references, section control totals
  function leaf(frame, value) {
    const v = value == null ? '' : value.trim();
    const cs = keyed.get(frame.np);
    if (cs && v) {
      const parentPath = frame.path.slice(0, frame.path.lastIndexOf('/'));
      for (const c of cs) {
        if (c[0] === 'keyref') {
          const m = refs.get(c[1]);
          if (!m.has(v) && m.size < 100000) m.set(v, [frame.path, frame.line, c[4]]);
        } else {
          const m = uniq.get(c[1]);
          if (m.has(v)) {
            add('duplicate-key', frame.path, frame.line, `${frame.name} "${cut(v)}" repete-se; já aparece em ${m.get(v)}.`,
              `${frame.name} "${cut(v)}" is repeated; it already appears at ${m.get(v)}.`);
          } else m.set(v, parentPath);
        }
      }
    }
    const parts = frame.np.split('/');
    if (parts.length === 4 && parts[1] === 'SourceDocuments') {
      const s = section(parts[2]);
      s.declared[parts[3]] = [v, frame.path, frame.line];
    } else if (parts.length === 3 && parts[1] === 'GeneralLedgerEntries') {
      const s = section('GeneralLedgerEntries');
      s.declared[parts[2]] = [v, frame.path, frame.line];
    } else if (frame.np.startsWith('AuditFile/GeneralLedgerEntries/Journal/Transaction/Lines/')) {
      const s = section('GeneralLedgerEntries');
      if (parts[6] === 'DebitAmount') s.debit += dec(v) ?? 0n;
      if (parts[6] === 'CreditAmount') s.credit += dec(v) ?? 0n;
    } else if (frame.np === 'AuditFile/GeneralLedgerEntries/Journal/Transaction/TransactionID') {
      section('GeneralLedgerEntries').docs++;
    }
  }

  function section(name) {
    if (!sect[name]) sect[name] = { declared: {}, docs: 0, debit: 0n, credit: 0n, lines: 0, qty: 0n, counted: 0 };
    return sect[name];
  }

  function sectionEnd(frame) {
    const s = sect[frame.name];
    if (!s) return;
    const d = s.declared;
    summary.sections[frame.name] = { documents: s.docs, lines: s.lines };
    const num = (k) => (d[k] && /^[0-9]+$/.test(d[k][0]) ? BigInt(d[k][0]) : null);
    if (d.NumberOfEntries && num('NumberOfEntries') !== null && num('NumberOfEntries') !== BigInt(s.docs)) {
      add('section-entries', d.NumberOfEntries[1], d.NumberOfEntries[2], `NumberOfEntries diz ${d.NumberOfEntries[0]}; há ${s.docs} documentos em ${frame.name} (contam também os anulados).`,
        `NumberOfEntries says ${d.NumberOfEntries[0]}; there are ${s.docs} documents in ${frame.name} (cancelled ones count too).`);
    }
    const excl = frame.name === 'SalesInvoices' ? ['documentos anulados (A) e faturados (F)', 'cancelled (A) and invoiced (F) documents']
      : frame.name === 'GeneralLedgerEntries' ? ['nada', 'nothing'] : ['documentos anulados (A)', 'cancelled (A) documents'];
    for (const [k, sum, code, pt, en] of [['TotalDebit', s.debit, 'section-debit', 'a débito', 'debit'], ['TotalCredit', s.credit, 'section-credit', 'a crédito', 'credit']]) {
      const x = d[k] ? dec(d[k][0]) : null;
      if (x !== null && off(x, sum)) {
        add(code, d[k][1], d[k][2], `${k} diz ${d[k][0]}; a soma das linhas ${pt} é ${show(sum)} (sem ${excl[0]}).`,
          `${k} says ${d[k][0]}; the ${en} lines add up to ${show(sum)} (leaving out ${excl[1]}).`);
      }
    }
    if (frame.name === 'MovementOfGoods') {
      if (d.NumberOfMovementLines && num('NumberOfMovementLines') !== null && num('NumberOfMovementLines') !== BigInt(s.counted)) {
        add('section-lines', d.NumberOfMovementLines[1], d.NumberOfMovementLines[2], `NumberOfMovementLines diz ${d.NumberOfMovementLines[0]}; há ${s.counted} linhas (sem documentos anulados).`,
          `NumberOfMovementLines says ${d.NumberOfMovementLines[0]}; there are ${s.counted} lines (leaving out cancelled documents).`);
      }
      const x = d.TotalQuantityIssued ? dec(d.TotalQuantityIssued[0]) : null;
      if (x !== null && off(x, s.qty)) {
        add('section-quantity', d.TotalQuantityIssued[1], d.TotalQuantityIssued[2], `TotalQuantityIssued diz ${d.TotalQuantityIssued[0]}; as quantidades somam ${show(s.qty)} (sem documentos anulados).`,
          `TotalQuantityIssued says ${d.TotalQuantityIssued[0]}; the quantities add up to ${show(s.qty)} (leaving out cancelled documents).`);
      }
    }
  }

  // ---------- records ----------
  function record(kind, r) {
    if (kind === 'header') return checkHeader(r);
    if (kind === 'customer' || kind === 'supplier') return checkParty(kind, r);
    if (kind === 'account') return checkAccount(r);
    if (kind === 'taxentry') {
      taxTableSeen = true;
      taxTable.add([txt(r, 'TaxType'), txt(r, 'TaxCountryRegion'), txt(r, 'TaxCode')].join('|'));
      return;
    }
    return checkDocument(kind, r);
  }

  function checkHeader(h) {
    const get = (k) => { const v = txt(h, k); return v == null ? null : v.trim(); };
    Object.assign(summary, { version: get('AuditFileVersion'), company: get('CompanyName'), nif: get('TaxRegistrationNumber'), fiscalYear: get('FiscalYear'),
      startDate: get('StartDate'), endDate: get('EndDate'), productId: get('ProductID'), certificate: get('SoftwareCertificateNumber') });
    head.start = summary.startDate; head.end = summary.endDate; head.cert = summary.certificate;
    const trn = summary.nif, trnNode = kid(h, 'TaxRegistrationNumber');
    if (trn && /^[0-9]+$/.test(trn)) {
      const d = describeNif(trn);
      if (!d.ok) add('header-nif', trnNode.p, trnNode.l, `NIF da empresa ${trn}: ${lower(d.pt)}`, `Company NIF ${trn}: ${lower(d.en)}`);
    }
    const cid = get('CompanyID'), cidNode = kid(h, 'CompanyID');
    if (cid && /^[0-9]{9}$/.test(cid)) {
      const [ok] = checkNif(cid);
      if (!ok) add('header-companyid', cidNode.p, cidNode.l, `CompanyID ${cid} não é um NIF válido.`, `CompanyID ${cid} is not a valid NIF.`);
      else if (trn && cid !== trn) add('header-companyid', cidNode.p, cidNode.l, `CompanyID ${cid} é diferente do TaxRegistrationNumber ${trn}.`, `CompanyID ${cid} differs from TaxRegistrationNumber ${trn}.`);
    }
    const okDate = (s) => s && DATE_RE.test(s);
    if (okDate(head.start) && okDate(head.end) && head.start > head.end) {
      const n = kid(h, 'StartDate');
      add('header-period', n.p, n.l, `StartDate ${head.start} é depois de EndDate ${head.end}.`, `StartDate ${head.start} is after EndDate ${head.end}.`);
    }
    const fy = summary.fiscalYear;
    if (fy && /^[0-9]{4}$/.test(fy) && okDate(head.start) && okDate(head.end) && fy !== head.start.slice(0, 4) && fy !== head.end.slice(0, 4)) {
      const n = kid(h, 'FiscalYear');
      add('header-fiscal-year', n.p, n.l, `FiscalYear ${fy} não é o ano de StartDate (${head.start}) nem de EndDate (${head.end}).`,
        `FiscalYear ${fy} is not the year of StartDate (${head.start}) or EndDate (${head.end}).`);
    }
    if (head.cert === '0') {
      const n = kid(h, 'SoftwareCertificateNumber');
      add('header-not-certified', n.p, n.l, 'SoftwareCertificateNumber é 0: o ficheiro diz que o programa não é certificado pela AT.',
        'SoftwareCertificateNumber is 0: the file says the program is not certified by the AT.');
    }
  }

  function checkParty(kind, r) {
    const idName = kind === 'customer' ? 'CustomerTaxID' : 'SupplierTaxID';
    const node = kid(r, idName);
    const country = (txt(r, 'BillingAddress/Country') || '').trim();
    if (!node || node.t == null || country !== 'PT') return;
    const v = node.t.trim();
    if (!v || v === '999999990') return;
    const d = describeNif(v);
    if (!d.ok) {
      const who = kind === 'customer' ? ['cliente', 'customer'] : ['fornecedor', 'supplier'];
      add(kind + '-nif', node.p, node.l, `NIF do ${who[0]} ${cut(v, 20)} (país PT): ${lower(d.pt)}`, `${who[1][0].toUpperCase() + who[1].slice(1)} NIF ${cut(v, 20)} (country PT): ${lower(d.en)}`);
    }
  }

  function checkAccount(r) {
    const cat = (txt(r, 'GroupingCategory') || '').trim();
    const hasTax = !!kid(r, 'TaxonomyCode'), hasGroup = !!kid(r, 'GroupingCode');
    if ((cat === 'GM') !== hasTax) {
      add('assert-taxonomy', r.p, r.l, cat === 'GM' ? 'Conta com GroupingCategory GM sem TaxonomyCode.' : `Conta com GroupingCategory ${cat} não leva TaxonomyCode (só GM).`,
        cat === 'GM' ? 'Account with GroupingCategory GM has no TaxonomyCode.' : `Account with GroupingCategory ${cat} takes no TaxonomyCode (only GM does).`);
    }
    const needGroup = ['GA', 'AA', 'GM', 'AM'].includes(cat), noGroup = ['GR', 'AR'].includes(cat);
    if ((needGroup && !hasGroup) || (noGroup && hasGroup)) {
      add('assert-taxonomy', r.p, r.l, needGroup ? `Conta com GroupingCategory ${cat} sem GroupingCode.` : `Conta com GroupingCategory ${cat} não leva GroupingCode.`,
        needGroup ? `Account with GroupingCategory ${cat} has no GroupingCode.` : `Account with GroupingCategory ${cat} takes no GroupingCode.`);
    }
  }

  function checkDocument(secName, r) {
    const d = SECTIONS[secName];
    const s = section(secName);
    s.docs++;
    const no = (txt(r, d.no) || '').trim();
    const docDate = (txt(r, d.date) || '').trim();
    const status = (txt(r, 'DocumentStatus/' + d.st) || '').trim();
    const counted = !d.skip.includes(status);
    const x = { doc: no || undefined };
    const dateOk = DATE_RE.test(docDate) && realDate(+docDate.slice(0, 4), +docDate.slice(5, 7), +docDate.slice(8, 10));

    if (dateOk && head.start && head.end && head.start <= head.end && (docDate < head.start || docDate > head.end) && DATE_RE.test(head.start) && DATE_RE.test(head.end)) {
      const n = kid(r, d.date);
      add('date-outside-period', n.p, n.l, `${no}: a data ${docDate} está fora do período do ficheiro (${head.start} a ${head.end}).`,
        `${no}: the date ${docDate} is outside the file's period (${head.start} to ${head.end}).`, x);
    }

    // ATCUD
    const atNode = kid(r, 'ATCUD');
    if (atNode && atNode.t != null && atNode.t.trim()) {
      const res = checkAtcud(atNode.t.trim(), { docNumber: /^[^ ]+ [^/^ ]+\/[0-9]+$/.test(no) ? no : undefined, docDate: dateOk ? docDate : '2000-01-01' });
      for (const i of res.issues) {
        if (i.level === 'info') continue;
        add(CHECK[i.code] ? i.code : 'atcud-format', atNode.p, atNode.l, `${no}: ${i.pt}`, `${no}: ${i.en}`, { ...x, level: i.level });
      }
    }

    // Hash (not in Payments)
    const hNode = kid(r, 'Hash');
    if (hNode && hNode.t != null && hNode.t.trim()) {
      const h = hNode.t.trim();
      const src = (txt(r, 'DocumentStatus/SourceBilling') || txt(r, 'DocumentStatus/SourcePayment') || '').trim();
      const hc = (txt(r, 'HashControl') || '').trim();
      if (h === '0') {
        // "0" is right for a document integrated from another program (SourceBilling I) or from an uncertified one (HashControl 0)
        if (head.cert && head.cert !== '0' && src !== 'I' && hc !== '0') add('hash-zero', hNode.p, hNode.l, `${no}: Hash "0", mas o cabeçalho indica o programa certificado n.º ${head.cert}.`,
          `${no}: Hash "0", but the header names certified program no. ${head.cert}.`, x);
      } else if (clen(h) !== 172) {
        add('hash-length', hNode.p, hNode.l, `${no}: o Hash tem ${clen(h)} carateres; a assinatura tem 172 (ou "0" sem certificação).`,
          `${no}: the Hash has ${clen(h)} characters; the signature has 172 (or "0" without certification).`, x);
      } else if (!/^[A-Za-z0-9+/]+={0,2}$/.test(h)) {
        add('hash-format', hNode.p, hNode.l, `${no}: o Hash só tem letras, algarismos, "+", "/" e "=" (Base64).`,
          `${no}: the Hash has only letters, digits, "+", "/" and "=" (Base64).`, x);
      }
    }

    // Lines
    const paymentType = (txt(r, 'PaymentType') || '').trim();
    let rcTaxMissing = false;
    for (const ln of kids(r, 'Line')) {
      s.lines++;
      const deb = dec(txt(ln, 'DebitAmount')), cred = dec(txt(ln, 'CreditAmount'));
      if (counted) {
        if (deb !== null) s.debit += deb;
        if (cred !== null) s.credit += cred;
        if (secName === 'MovementOfGoods') { s.counted++; s.qty += dec(txt(ln, 'Quantity')) ?? 0n; }
      }
      lineTax(secName, r, ln, no, dateOk ? docDate : null, x);
      if (secName === 'Payments' && paymentType === 'RC' && !kid(ln, 'Tax')) rcTaxMissing = true;
    }
    if (rcTaxMissing) add('assert-rc-tax', r.p, r.l, `${no}: recibo RC (IVA de caixa) com linhas sem imposto (Tax).`, `${no}: RC receipt (cash VAT scheme) with lines that have no Tax.`, x);

    // Document totals
    const tot = kid(r, 'DocumentTotals');
    if (tot) {
      const net = dec(txt(tot, 'NetTotal')), tax = dec(txt(tot, 'TaxPayable')), gross = dec(txt(tot, 'GrossTotal'));
      if (net !== null && tax !== null && gross !== null && (net + tax - gross > CENT || gross - net - tax > CENT)) {   // 1 cent of rounding allowed
        const g = kid(tot, 'GrossTotal');
        add('totals-gross', g.p, g.l, `${no}: GrossTotal ${txt(tot, 'GrossTotal').trim()} não é NetTotal + TaxPayable (${show(net)} + ${show(tax)} = ${show(net + tax)}).`,
          `${no}: GrossTotal ${txt(tot, 'GrossTotal').trim()} is not NetTotal + TaxPayable (${show(net)} + ${show(tax)} = ${show(net + tax)}).`, x);
      }
    }

    // Series: numbering and dates
    const m = /^([^ ]+ [^/^ ]+)\/([0-9]+)$/.exec(no);
    if (m) {
      const key = secName + '|' + m[1];
      let ser = series.get(key);
      if (!ser) { ser = { sec: secName, name: m[1], docs: [], codes: new Map() }; series.set(key, ser); }
      if (ser.docs.length < 2000000) ser.docs.push([Number(m[2]), dateOk ? docDate : null, r.p, r.l]);
      if (atNode && atNode.t) {
        const am = /^([^\s-]+)-([0-9]+)$/.exec(atNode.t.trim());
        if (am && !ser.codes.has(am[1])) ser.codes.set(am[1], [no, atNode.p, atNode.l]);
      }
    }
  }

  function lineTax(secName, doc, ln, no, docDate, x) {
    const tax = kid(ln, 'Tax');
    const reason = kid(ln, 'TaxExemptionReason'), code = kid(ln, 'TaxExemptionCode');
    const lnPath = ln.p;
    if (!!reason !== !!code) {
      add('assert-exemption-pair', lnPath, ln.l, `${no}: a linha tem ${reason ? 'TaxExemptionReason sem TaxExemptionCode' : 'TaxExemptionCode sem TaxExemptionReason'}; vão sempre juntos.`,
        `${no}: the line has ${reason ? 'TaxExemptionReason without TaxExemptionCode' : 'TaxExemptionCode without TaxExemptionReason'}; they always go together.`, x);
    }
    if (kid(ln, 'TaxBase') && secName !== 'Payments') {
      const zero = (k) => { const v = dec(txt(ln, k)); return v === null || v === 0n; };
      if (!zero('UnitPrice') || (secName !== 'MovementOfGoods' && (!zero('DebitAmount') || !zero('CreditAmount')))) {
        add('assert-taxbase', lnPath, ln.l, `${no}: linha com TaxBase, mas UnitPrice ou o valor a débito/crédito não é 0.`,
          `${no}: line with TaxBase, but UnitPrice or the debit/credit amount is not 0.`, x);
      }
    }
    if (!tax) return;
    const type = (txt(tax, 'TaxType') || '').trim(), region = (txt(tax, 'TaxCountryRegion') || '').trim(), tcode = (txt(tax, 'TaxCode') || '').trim();
    const pctNode = kid(tax, 'TaxPercentage'), amtNode = kid(tax, 'TaxAmount');
    const pct = pctNode ? dec(pctNode.t) : null, amt = amtNode ? dec(amtNode.t) : null;
    if (pct !== null && (pct === 0n) !== !!reason) {
      add('assert-exemption-rate', pctNode.p, pctNode.l, pct === 0n ? `${no}: taxa 0 sem motivo de isenção (TaxExemptionReason).` : `${no}: taxa ${pctNode.t.trim()} % com motivo de isenção; só a taxa 0 o leva.`,
        pct === 0n ? `${no}: a 0 rate with no exemption reason (TaxExemptionReason).` : `${no}: a ${pctNode.t.trim()} % rate with an exemption reason; only a 0 rate takes one.`, x);
    }
    if (amt !== null && secName !== 'MovementOfGoods' && (amt === 0n) !== !!reason) {
      add('assert-exemption-amount', amtNode.p, amtNode.l, amt === 0n ? `${no}: imposto 0 sem motivo de isenção.` : `${no}: imposto ${amtNode.t.trim()} com motivo de isenção.`,
        amt === 0n ? `${no}: a 0 tax amount with no exemption reason.` : `${no}: a tax amount of ${amtNode.t.trim()} with an exemption reason.`, x);
    }
    if (type === 'IVA' && tcode === 'ISE' && pct !== null && pct !== 0n) {
      add('tax-ise-rate', pctNode.p, pctNode.l, `${no}: TaxCode ISE (isento) com taxa ${pctNode.t.trim()} %; isento é 0.`, `${no}: TaxCode ISE (exempt) with a ${pctNode.t.trim()} % rate; exempt is 0.`, x);
    }
    const noteType = (txt(doc, 'InvoiceType') || '').trim();   // credit/debit notes carry the rate of the invoice they correct
    if (type === 'IVA' && tcode in TAX_TIER && pct !== null && region in REGION_WORD && secName !== 'Payments' && noteType !== 'NC' && noteType !== 'ND') {
      const dates = [docDate, (txt(ln, 'TaxPointDate') || '').trim()].filter((d) => d && DATE_RE.test(d));
      const wanted = dates.map((d) => ratesFor(region, d)).filter(Boolean).map((rt) => rt[TAX_TIER[tcode]]);
      if (wanted.length && !wanted.some((w) => dec(String(w)) === pct)) {
        const [pt, en] = TIER_WORD[tcode], [rpt, ren] = REGION_WORD[region];
        add('tax-rate', pctNode.p, pctNode.l, `${no}: ${tcode} ${region} a ${pctNode.t.trim()} %; a taxa ${pt} ${rpt} em ${dates[0]} era ${wanted[0]} %.`,
          `${no}: ${tcode} ${region} at ${pctNode.t.trim()} %; the ${en} rate ${ren} on ${dates[0]} was ${wanted[0]} %.`, x);
      }
    }
    if (taxTableSeen && type === 'IVA' && secName !== 'Payments' && !taxTable.has([type, region, tcode].join('|'))) {
      const n = kid(tax, 'TaxCode') || tax;
      add('tax-not-in-table', n.p, n.l, `${no}: ${type} ${region} ${tcode} não está na TaxTable do ficheiro.`, `${no}: ${type} ${region} ${tcode} is not in the file's TaxTable.`, x);
    }
  }

  function seriesChecks() {
    for (const ser of series.values()) {
      if (ser.codes.size > 1) {
        const list = [...ser.codes.entries()].slice(0, 3);
        const [, p, l] = list[1][1];
        add('atcud-series-code', p, l, `Série ${ser.name}: ${ser.codes.size} códigos de validação no ATCUD (${list.map((e) => e[0]).join(', ')}); uma série tem um só.`,
          `Series ${ser.name}: ${ser.codes.size} validation codes in the ATCUD (${list.map((e) => e[0]).join(', ')}); a series has only one.`);
      }
      const docs = ser.docs.sort((a, b) => a[0] - b[0]);
      const missing = [];
      let gaps = 0;
      for (let i = 1; i < docs.length; i++) {
        const step = docs[i][0] - docs[i - 1][0];
        if (step > 1) { gaps += step - 1; for (let k = docs[i - 1][0] + 1; k < docs[i][0] && missing.length < 5; k++) missing.push(k); }
      }
      if (gaps) {
        const more = gaps > missing.length ? ` (${gaps} no total)` : '', moreEn = gaps > missing.length ? ` (${gaps} in all)` : '';
        add('series-gap', docs[0][2], docs[0][3], `Série ${ser.name}: faltam os números ${missing.join(', ')}${more} entre ${docs[0][0]} e ${docs[docs.length - 1][0]}.`,
          `Series ${ser.name}: numbers ${missing.join(', ')}${moreEn} are missing between ${docs[0][0]} and ${docs[docs.length - 1][0]}.`);
      }
      for (let i = 1; i < docs.length; i++) {
        if (docs[i][1] && docs[i - 1][1] && docs[i][1] < docs[i - 1][1]) {
          add('series-date-order', docs[i][2], docs[i][3], `Série ${ser.name}: o n.º ${docs[i][0]} tem data ${docs[i][1]}, anterior à do n.º ${docs[i - 1][0]} (${docs[i - 1][1]}).`,
            `Series ${ser.name}: no. ${docs[i][0]} is dated ${docs[i][1]}, before no. ${docs[i - 1][0]} (${docs[i - 1][1]}).`);
          break;
        }
      }
    }
  }

  function refChecks() {
    for (const c of MODEL.constraints) {
      if (c[0] !== 'keyref') continue;
      const target = [...MODEL.constraints].find((k) => k[1] === c[4]);
      const keys = uniq.get(c[4]);
      let n = 0;
      for (const [v, [p, l]] of refs.get(c[1])) {
        if (keys.has(v)) continue;
        const what = target ? target[3] : c[3];
        add('missing-reference', p, l, `${c[3]} "${cut(v)}" não existe em MasterFiles (${what}).`, `${c[3]} "${cut(v)}" does not exist in MasterFiles (${what}).`);
        if (++n >= maxPerCode) break;
      }
    }
  }

  // ---------- tokenizer ----------
  const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
  function unescape(s, ln) {
    if (s.indexOf('&') < 0) return s;
    return s.replace(/&([^;&\s]{0,12});|&/g, (m, e) => {
      if (e !== undefined) {
        if (e in ENT) return ENT[e];
        const cp = /^#[0-9]{1,8}$/.test(e) ? +e.slice(1) : /^#x[0-9a-fA-F]{1,6}$/.test(e) ? parseInt(e.slice(2), 16) : -1;
        if (cp === 9 || cp === 10 || cp === 13 || (cp >= 0x20 && cp <= 0xd7ff) || (cp >= 0xe000 && cp <= 0xfffd) || (cp >= 0x10000 && cp <= 0x10ffff)) return String.fromCodePoint(cp);
      }
      if (!fatal) { add('xml-malformed', stack.length ? stack[stack.length - 1].path : null, ln, `Entidade XML inválida "${cut(m, 15)}" (use &amp; para "&").`, `Invalid XML entity "${cut(m, 15)}" (write &amp; for "&").`); fatal = true; }
      return m;
    });
  }
  const countNl = (s, a, b) => { let n = 0; for (let k = a; k < b; k++) if (s.charCodeAt(k) === 10) n++; return n; };

  function parseAttrs(s, ln) {
    const out = {};
    const re = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
    let m, used = 0;
    while ((m = re.exec(s))) { out[m[1]] = unescape(m[3] ?? m[4], ln); used = re.lastIndex; }
    if (s.slice(used).trim()) { add('xml-malformed', null, ln, 'Atributo mal escrito numa etiqueta.', 'Badly written attribute in a tag.'); fatal = true; }
    return out;
  }

  function pump(final) {
    let i = 0;
    const n = buf.length;
    while (i < n && !fatal) {
      const lt = buf.indexOf('<', i);
      if (lt < 0) {
        if (!final) break;
        text(buf.slice(i), line); line += countNl(buf, i, n); i = n; break;
      }
      if (lt > i) { text(buf.slice(i, lt), line); line += countNl(buf, i, lt); i = lt; }
      // markup at i
      let end;
      const c1 = buf[i + 1];
      if (c1 === '!' && buf.startsWith('<!--', i)) {
        end = buf.indexOf('-->', i + 4); if (end < 0) break; end += 3;
      } else if (c1 === '!' && buf.startsWith('<![CDATA[', i)) {
        end = buf.indexOf(']]>', i + 9); if (end < 0) break;
        rawText(buf.slice(i + 9, end)); end += 3;
      } else if (c1 === '!') {
        if (i + 9 > n && !final) break;
        if (buf.startsWith('<!DOCTYPE', i)) {
          add('xml-doctype', null, line, 'O ficheiro tem uma declaração DOCTYPE; um SAF-T (PT) não a tem.', 'The file has a DOCTYPE declaration; a SAF-T (PT) file has none.');
        } else add('xml-malformed', null, line, 'Marcação "<!" desconhecida.', 'Unknown "<!" markup.');
        fatal = true; break;
      } else if (c1 === '?') {
        end = buf.indexOf('?>', i + 2); if (end < 0) break; end += 2;
      } else {
        // tag: find the closing '>' outside quotes
        let j = i + 1, qch = null;
        for (; j < n; j++) {
          const ch = buf[j];
          if (qch) { if (ch === qch) qch = null; } else if (ch === '"' || ch === "'") qch = ch; else if (ch === '>') break; else if (ch === '<') { j = -2; break; }
        }
        if (j === -2) { add('xml-malformed', stack.length ? stack[stack.length - 1].path : null, line, 'Um "<" dentro de uma etiqueta (falta um ">"?).', 'A "<" inside a tag (a missing ">"?).'); fatal = true; break; }
        if (j >= n) break;
        end = j + 1;
        const body = buf.slice(i + 1, j);
        if (body[0] === '/') {
          close(body.slice(1).trim(), line);
        } else {
          const self = body.endsWith('/');
          const inner = self ? body.slice(0, -1) : body;
          const m = /^([^\s/>]+)([\s\S]*)$/.exec(inner);
          if (!m) { add('xml-malformed', null, line, 'Etiqueta sem nome.', 'A tag with no name.'); fatal = true; break; }
          if (rootDone) { add('xml-malformed', null, line, 'Há conteúdo depois do elemento raiz.', 'There is content after the root element.'); fatal = true; break; }
          open(m[1], m[2].trim() ? parseAttrs(m[2], line) : {}, self, line);
        }
      }
      line += countNl(buf, i, end);
      i = end;
    }
    buf = buf.slice(i);
  }

  function text(s, ln) {
    if (!s) return;
    const top = stack[stack.length - 1];
    if (!top) {
      if (s.trim()) { add('xml-malformed', null, ln, 'Texto fora do elemento raiz.', 'Text outside the root element.'); fatal = true; }
      return;
    }
    top.text += unescape(s.indexOf('\r') >= 0 ? s.replace(/\r\n?/g, '\n') : s, ln);   // XML line-end normalisation
  }
  function rawText(s) { const top = stack[stack.length - 1]; if (top) top.text += s.replace(/\r\n?/g, '\n'); }

  return {
    /** Feed the next piece of decoded text. */
    write(chunk) {
      if (fatal) return;
      chars += chunk.length;
      if (!sawFFFD && chunk.indexOf('\uFFFD') >= 0) {
        sawFFFD = true;
        add('xml-encoding', null, line, 'O ficheiro tem bytes que não são válidos na codificação declarada (carateres trocados por "\uFFFD").',
          'The file has bytes that are not valid in its declared encoding (characters replaced by "\uFFFD").');
      }
      buf += chunk;
      pump(false);
    },
    /** Finish and return the result. */
    end() {
      if (!fatal) pump(true);
      if (!fatal && buf.trim()) { add('xml-malformed', null, line, 'O ficheiro acaba a meio de uma etiqueta.', 'The file ends in the middle of a tag.'); fatal = true; }
      if (!fatal && !rootSeen) add('xml-malformed', null, line, 'O ficheiro não tem elementos XML.', 'The file has no XML elements.');
      else if (!fatal && stack.length) add('xml-malformed', stack[stack.length - 1].path, line, `O ficheiro acaba sem fechar ${stack.map((f) => f.name).join(' > ')}.`,
        `The file ends without closing ${stack.map((f) => f.name).join(' > ')}.`);
      if (!fatal) { refChecks(); seriesChecks(); }
      findings.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
      return {
        ok: counts.error === 0 && !fatal,
        complete: !fatal,
        counts, byCode, findings, dropped,
        summary: { ...summary, elements, lines: line, characters: chars },
        disclaimer: DISCLAIMER,
      };
    },
  };
}

const lower = (s) => s.replace(/^Com erro: /, '').replace(/^Has an error: /, '');

// ---------------------------------------------------------------------------------------------------------------
// Bytes in: encoding from the BOM or the XML declaration (SAF-T files are often Windows-1252)
// ---------------------------------------------------------------------------------------------------------------

export function sniffEncoding(bytes) {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'utf-8';
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
  let head = '';
  for (let i = 0; i < Math.min(bytes.length, 300); i++) head += String.fromCharCode(bytes[i]);
  const m = /^<\?xml[^>]*encoding\s*=\s*["']([A-Za-z0-9._-]+)["']/.exec(head);
  return m ? m[1].toLowerCase() : 'utf-8';
}

/** Check a SAF-T (PT) file. input: string, Uint8Array, ArrayBuffer, Blob/File, ReadableStream or (async) iterable of
 *  Uint8Array/string. options: maxFindings, maxPerCode, onProgress(bytesOrChars), chunkSize (for strings/buffers).
 *  Resolves to {ok, complete, counts, byCode, findings: [{level, code, path, line, doc?, pt, en}], summary, ms}. */
export async function checkSaft(input, options = {}) {
  const t0 = Date.now();
  const checker = createSaftChecker(options);
  const chunkSize = options.chunkSize || 1 << 20;
  let decoder = null, done = 0;
  let pending = null;          // the first bytes are held until there are enough to read the XML declaration
  const feed = (part, last) => {
    if (typeof part === 'string') { checker.write(part); done += part.length; }
    else {
      let bytes = part instanceof Uint8Array ? part : new Uint8Array(part);
      if (!decoder) {
        if (pending) { const b = new Uint8Array(pending.length + bytes.length); b.set(pending); b.set(bytes, pending.length); bytes = b; }
        if (bytes.length < 300 && !last) { pending = bytes; return; }
        pending = null;
        const label = sniffEncoding(bytes);
        try { decoder = new TextDecoder(label); } catch {
          decoder = new TextDecoder('utf-8');
          unknownEncoding = label;
        }
      }
      checker.write(decoder.decode(bytes, { stream: true }));
      done += bytes.length;
    }
    if (options.onProgress) options.onProgress(done);
  };
  let unknownEncoding = null;
  if (typeof input === 'string') {
    for (let i = 0; i < input.length; i += chunkSize) feed(input.slice(i, i + chunkSize));
  } else if (input instanceof ArrayBuffer || ArrayBuffer.isView(input)) {
    const b = input instanceof ArrayBuffer ? new Uint8Array(input) : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    for (let i = 0; i < b.length; i += chunkSize) feed(b.subarray(i, i + chunkSize));
  } else if (typeof Blob !== 'undefined' && input instanceof Blob) {
    const reader = input.stream().getReader();
    for (;;) { const { value, done: end } = await reader.read(); if (end) break; feed(value); }
  } else if (input && typeof input.getReader === 'function') {
    const reader = input.getReader();
    for (;;) { const { value, done: end } = await reader.read(); if (end) break; feed(value); }
  } else if (input && (Symbol.asyncIterator in input || Symbol.iterator in input)) {
    for await (const part of input) feed(part);
  } else throw new TypeError('checkSaft: give a string, bytes, a Blob/File, a ReadableStream or an iterable of chunks');
  if (pending) feed(new Uint8Array(0), true);
  if (decoder) { const rest = decoder.decode(); if (rest) checker.write(rest); }
  const result = checker.end();
  if (unknownEncoding) {
    result.findings.unshift({ level: 'warning', code: 'xml-encoding', path: null, line: 1,
      pt: `Codificação "${unknownEncoding}" desconhecida; o ficheiro foi lido como UTF-8.`, en: `Unknown encoding "${unknownEncoding}"; the file was read as UTF-8.` });
    result.counts.warning++; result.byCode['xml-encoding'] = (result.byCode['xml-encoding'] || 0) + 1;
  }
  result.ms = Date.now() - t0;
  result.summary.bytes = done;
  return result;
}

/** One line: "2 erros, 1 aviso" / "2 errors, 1 warning" (or "Sem erros" / "No errors"). */
export function saftSummary(result, lang = 'en') {
  const { error, warning } = result.counts;
  if (lang === 'pt') {
    if (!error && !warning) return result.complete ? 'Sem erros nem avisos' : 'Leitura interrompida';
    return [error ? `${error} ${error === 1 ? 'erro' : 'erros'}` : null, warning ? `${warning} ${warning === 1 ? 'aviso' : 'avisos'}` : null].filter(Boolean).join(', ');
  }
  if (!error && !warning) return result.complete ? 'No errors or warnings' : 'Reading stopped';
  return [error ? `${error} ${error === 1 ? 'error' : 'errors'}` : null, warning ? `${warning} ${warning === 1 ? 'warning' : 'warnings'}` : null].filter(Boolean).join(', ');
}

export default { SAFT_VERSION, SAFT_NS, SAFT_CHECKS, DISCLAIMER, createSaftChecker, checkSaft, saftSummary, sniffEncoding };
