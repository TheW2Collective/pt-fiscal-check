/* pt-fiscal-check: Portuguese NIF/NIPC, ATCUD and invoice QR code checks. ES module, no dependencies.
 * MIT licence, (c) 2027 The W2 Collective. https://github.com/TheW2Collective/pt-fiscal-check
 *
 * The same engine as pt_fiscal_check.py, line for line; both pass tests/cases.json. Nothing is sent anywhere.
 * Amounts are handled as whole cents in BigInt, so no floating-point rounding enters a check.
 * Sources: see the header of pt_fiscal_check.py and README.md.
 */

export const VERSION = '1.1.0';
export const CHECKED = '2027-01-01';

// ---------------------------------------------------------------------------------------------------------------
// NIF / NIPC (Decreto-Lei 14/2013; check digit: weights 9 to 2, modulo 11)
// ---------------------------------------------------------------------------------------------------------------

export function nifCheckDigit(first8) {
  let s = 0;
  for (let i = 0; i < 8; i++) s += (first8.charCodeAt(i) - 48) * (9 - i);
  const r = s % 11;
  return r < 2 ? 0 : 11 - r;
}

function nifKind(n) {
  if (n.slice(0, 2) === '45') return 'nonresident';   // DL 14/2013 art. 4.º n.º 3
  const d = n.charAt(0);
  if (d >= '1' && d <= '4') return 'person';          // art. 4.º n.º 2
  if (d === '7') return 'entity-at';                  // art. 6.º n.º 3
  if (d >= '5') return 'company';                     // NIPC
  return null;                                        // no NIF starts with 0
}

/** [ok, code, kind]. code: ok | nif-format | nif-first | nif-check */
export function checkNif(n) {
  if (!/^[0-9]{9}$/.test(n == null ? '' : String(n))) return [false, 'nif-format', null];
  const kind = nifKind(n);
  if (!kind) return [false, 'nif-first', null];
  if (nifCheckDigit(n.slice(0, 8)) !== n.charCodeAt(8) - 48) return [false, 'nif-check', kind];
  return [true, 'ok', kind];
}

const CONSUMIDOR_FINAL = '999999990';   // AT QR spec, field B

const KIND = {
  person: ['Pessoa singular', 'Individual'],
  nonresident: ['Não residente (retenção definitiva)', 'Non-resident (final withholding)'],
  'entity-at': ['Entidade atribuída pela AT', 'Entity number given by the AT'],
  company: ['Pessoa coletiva (NIPC)', 'Company or other entity (NIPC)'],
};

/** checkNif with words. Spaces, dots and hyphens are ignored; a leading "PT" (VAT form) is allowed. */
export function describeNif(value) {
  let v = String(value == null ? '' : value).replace(/[\s.\-]/g, '').toUpperCase();
  const vatForm = v.startsWith('PT');
  if (vatForm) v = v.slice(2);
  const [ok, code, kind] = checkNif(v);
  const r = { ok, code, kind, value: v, vat_form: vatForm, expected: null };
  if (code === 'nif-check') r.expected = nifCheckDigit(v.slice(0, 8));
  if (ok) {
    [r.pt, r.en] = KIND[kind];
  } else {
    const txt = {
      'nif-format': ['não tem 9 algarismos', 'does not have 9 digits'],
      'nif-first': ['nenhum NIF começa por 0', 'no NIF starts with 0'],
      'nif-check': [`o último algarismo devia ser ${r.expected}`, `the last digit should be ${r.expected}`],
    }[code];
    r.pt = `Com erro: ${txt[0]}.`;
    r.en = `Has an error: ${txt[1]}.`;
  }
  return r;
}

// ---------------------------------------------------------------------------------------------------------------
// QR fields (AT spec v1.1 section 4): [code, max size, required, pt, en]
// ---------------------------------------------------------------------------------------------------------------

const REGION_BLOCK = [
  ['1', 5, 'Espaço fiscal', 'Tax country region'],
  ['2', 16, 'Base isenta de IVA', 'VAT-exempt base'],
  ['3', 16, 'Base à taxa reduzida', 'Base at the reduced rate'],
  ['4', 16, 'IVA à taxa reduzida', 'VAT at the reduced rate'],
  ['5', 16, 'Base à taxa intermédia', 'Base at the intermediate rate'],
  ['6', 16, 'IVA à taxa intermédia', 'VAT at the intermediate rate'],
  ['7', 16, 'Base à taxa normal', 'Base at the standard rate'],
  ['8', 16, 'IVA à taxa normal', 'VAT at the standard rate'],
];

export const FIELDS = [
  ['A', 9, true, 'NIF do emitente', 'Issuer NIF'],
  ['B', 30, true, 'NIF do adquirente', 'Buyer tax number'],
  ['C', 12, true, 'País do adquirente', 'Buyer country'],
  ['D', 2, true, 'Tipo de documento', 'Document type'],
  ['E', 1, true, 'Estado do documento', 'Document status'],
  ['F', 8, true, 'Data do documento', 'Document date'],
  ['G', 60, true, 'Identificação única do documento', 'Document number'],
  ['H', 70, true, 'ATCUD', 'ATCUD'],
  ...['I', 'J', 'K'].flatMap((blk) => REGION_BLOCK.map(([n, size, pt, en]) => [blk + n, size, blk === 'I' && n === '1', pt, en])),
  ['L', 16, false, 'Não sujeito / não tributável em IVA / outras situações', 'Not subject to VAT / other'],
  ['M', 16, false, 'Imposto do Selo', 'Stamp duty'],
  ['N', 16, true, 'Total de impostos', 'Total taxes'],
  ['O', 16, true, 'Total do documento com impostos', 'Document total with taxes'],
  ['P', 16, false, 'Retenção na fonte', 'Withholding tax'],
  ['Q', 4, true, '4 carateres do hash', '4 characters of the hash'],
  ['R', 4, true, 'N.º do certificado do programa', 'Software certificate number'],
  ['S', 65, false, 'Outras informações', 'Other information'],
];
const ORDER = FIELDS.map((f) => f[0]);
const FIELD = Object.fromEntries(FIELDS.map((f) => [f[0], f]));
const MONEY = new Set([...ORDER.filter((c) => 'IJK'.includes(c[0]) && c[1] !== '1'), 'L', 'M', 'N', 'O', 'P']);

// SAF-T (PT) 1.04_01 enumerations
export const DOC_TYPES = {
  FT: ['Fatura', 'Invoice', 'invoice'], FS: ['Fatura simplificada', 'Simplified invoice', 'invoice'],
  FR: ['Fatura-recibo', 'Invoice-receipt', 'invoice'], ND: ['Nota de débito', 'Debit note', 'invoice'],
  NC: ['Nota de crédito', 'Credit note', 'invoice'],
  VD: ['Venda a dinheiro (até 2012)', 'Cash sale (to 2012)', 'invoice'],
  TV: ['Talão de venda (até 2012)', 'Sales slip (to 2012)', 'invoice'],
  TD: ['Talão de devolução (até 2012)', 'Return slip (to 2012)', 'invoice'],
  AA: ['Alienação de ativos (até 2012)', 'Asset sale (to 2012)', 'invoice'],
  DA: ['Devolução de ativos (até 2012)', 'Asset return (to 2012)', 'invoice'],
  GR: ['Guia de remessa', 'Delivery note', 'movement'], GT: ['Guia de transporte', 'Transport document', 'movement'],
  GA: ['Guia de movimentação de ativos próprios', 'Own fixed assets movement note', 'movement'],
  GC: ['Guia de consignação', 'Consignment note', 'movement'],
  GD: ['Guia ou nota de devolução', 'Return note', 'movement'],
  CM: ['Consulta de mesa', 'Table check', 'work'], CC: ['Crédito de consignação', 'Consignment credit', 'work'],
  FC: ['Fatura de consignação', 'Consignment invoice', 'work'], FO: ['Folha de obra', 'Work sheet', 'work'],
  NE: ['Nota de encomenda', 'Purchase order', 'work'], OU: ['Outros documentos de conferência', 'Other checking document', 'work'],
  OR: ['Orçamento', 'Quote', 'work'], PF: ['Fatura pró-forma', 'Pro forma invoice', 'work'],
  DC: ['Documento de conferência (até jun. 2017)', 'Checking document (to Jun 2017)', 'work'],
  RP: ['Prémio ou recibo de prémio (seguros)', 'Premium or premium receipt (insurance)', 'insurance'],
  RE: ['Estorno ou recibo de estorno (seguros)', 'Refund or refund receipt (insurance)', 'insurance'],
  CS: ['Imputação a cosseguradoras', 'Co-insurer allocation', 'insurance'],
  LD: ['Imputação a cosseguradora líder', 'Lead co-insurer allocation', 'insurance'],
  RA: ['Resseguro aceite', 'Accepted reinsurance', 'insurance'],
  RC: ['Recibo (IVA de caixa)', 'Receipt (cash VAT scheme)', 'payment'], RG: ['Outro recibo', 'Other receipt', 'payment'],
};
const OLD_TYPES = new Set(['VD', 'TV', 'TD', 'AA', 'DA', 'DC']);
const STATUSES = {
  invoice: { N: ['Normal', 'Normal'], S: ['Autofaturação', 'Self-billing'], A: ['Anulado', 'Cancelled'],
    R: ['Documento de resumo', 'Summary document'], F: ['Faturado', 'Invoiced'] },
  movement: { N: ['Normal', 'Normal'], T: ['Por conta de terceiros', 'On behalf of third parties'],
    A: ['Anulado', 'Cancelled'], F: ['Faturado', 'Invoiced'], R: ['Documento de resumo', 'Summary document'] },
  work: { N: ['Normal', 'Normal'], A: ['Anulado', 'Cancelled'], F: ['Faturado', 'Invoiced'] },
  payment: { N: ['Normal', 'Normal'], A: ['Anulado', 'Cancelled'] },
};
STATUSES.insurance = { ...STATUSES.invoice, ...STATUSES.work };

const COUNTRIES = new Set(('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY ' +
  'BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK ' +
  'FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR ' +
  'IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ' +
  'ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM ' +
  'PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF ' +
  'TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW').split(' '));
const REGIONS = new Set([...COUNTRIES, 'PT-AC', 'PT-MA']);
const REGION_NAMES = { PT: ['Continente', 'Mainland Portugal'], 'PT-AC': ['Açores', 'Azores'], 'PT-MA': ['Madeira', 'Madeira'] };
const REGION_IN = { PT: 'no Continente', 'PT-AC': 'nos Açores', 'PT-MA': 'na Madeira' };

// VAT rates by region and period: [from, to, reduced, intermediate, standard, source]. Used for warnings only.
export const RATES = {
  PT: [['2012-01-01', null, 6, 13, 23, 'CIVA art. 18.º n.º 1; AT, Taxas 2026']],
  'PT-MA': [['2012-04-01', '2024-09-30', 5, 12, 22, 'Lei 14-A/2012; Ofício Circulado 25045/2024'],
    ['2024-10-01', null, 4, 12, 22, 'DLR 6/2024/M art. 21.º; Ofício Circulado 25045/2024; AT, Taxas 2026']],
  'PT-AC': [['2019-01-01', '2021-06-30', 4, 9, 18, 'AT QR spec v1.1, examples 1 and 7 (2019)'],
    ['2021-07-01', null, 4, 9, 16, 'DLR 15-A/2021/A; Ofício Circulado 25045/2024; AT, Taxas 2026']],
};
const TIERS = [['3', '4', 0, ['reduzida', 'reduced']], ['5', '6', 1, ['intermédia', 'intermediate']],
  ['7', '8', 2, ['normal', 'standard']]];

const QR_START = '2021-01-01';
const ATCUD_START = '2023-01-01';
const SIMPLIFIED_RETAIL_MAX = 100000n;   // cents; CIVA art. 40.º n.º 1 a)
const SIMPLIFIED_OTHER_MAX = 10000n;     // art. 40.º n.º 1 b)
const ART53_FS_START = '2025-03-25';     // day after DL 35/2025 (24 Mar 2025) was published

// ---------------------------------------------------------------------------------------------------------------
// Helpers. Dates are ISO strings "YYYY-MM-DD" (they compare as text). Money is BigInt cents.
// ---------------------------------------------------------------------------------------------------------------

function issue(out, level, field, code, pt, en) {
  out.push({ level, field, code, pt, en });
}

function money(s) {
  return s != null && /^[0-9]+\.[0-9]{2}$/.test(s) ? BigInt(s.replace('.', '')) : null;
}

function eur(c) {
  const neg = c < 0n;
  const a = neg ? -c : c;
  const s = a.toString().padStart(3, '0');
  return (neg ? '-' : '') + s.slice(0, -2) + '.' + s.slice(-2);
}

const abs = (x) => (x < 0n ? -x : x);
const len = (s) => [...s].length;

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function asIso(d) {
  if (d == null) return null;
  if (d instanceof Date) return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const s = String(d).trim();
  if (/^[0-9]{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}`;
  return s;
}

function realDate(y, m, d) {
  if (m < 1 || m > 12 || d < 1 || y < 1) return false;
  const dim = [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  return d <= dim;
}

export function ratesFor(region, iso) {
  for (const [f, t, r, i, n, src] of RATES[region] || []) {
    if (f <= iso && (t === null || iso <= t)) return [r, i, n, src];
  }
  return null;
}

/** Split the QR text into [[code, value]]. Lenient: trims the ends and drops line breaks (a reader app may wrap). */
export function parse(text) {
  const issues = [];
  const raw = String(text == null ? '' : text).replace(/\r/g, '').replace(/\n/g, '').trim();
  if (!raw) {
    issue(issues, 'error', null, 'empty', 'Cole o texto do código QR.', 'Paste the text of the QR code.');
    return [[], issues];
  }
  const pairs = [];
  for (const part of raw.split('*')) {
    if (part.trim() === '') {
      issue(issues, 'error', null, 'empty-field', 'Há dois asteriscos seguidos ou um asterisco no fim.',
        'There are two asterisks in a row or one at the end.');
      continue;
    }
    const k = part.indexOf(':');
    if (k < 0) {
      const p20 = [...part].slice(0, 20).join('');
      issue(issues, 'error', null, 'no-colon', `"${p20}" não tem o formato código:valor.`, `"${p20}" is not in the code:value form.`);
      continue;
    }
    const code = part.slice(0, k).trim();
    let value = part.slice(k + 1);
    if (value !== value.trim()) {
      issue(issues, 'warning', code, 'spaces', `${code}: espaços a mais à volta do valor (a especificação não os admite).`,
        `${code}: extra spaces around the value (the specification allows none).`);
      value = value.trim();
    }
    pairs.push([code, value]);
  }
  return [pairs, issues];
}

function nifIssue(issues, field, v, why) {
  const txt = {
    'nif-format': ['não tem 9 algarismos', 'does not have 9 digits'],
    'nif-first': ['nenhum NIF começa por 0', 'no NIF starts with 0'],
    'nif-check': ['o último algarismo (dígito de controlo) não confere', 'the last digit (check digit) does not match'],
  }[why];
  issue(issues, 'error', field, why, `${field}: "${v}" não é um NIF válido: ${txt[0]}.`, `${field}: "${v}" is not a valid NIF: ${txt[1]}.`);
}

function atcudIssues(issues, h, seq, docDate, field = 'H') {
  const p = field ? `${field}: ` : '';
  if (h === '0') {
    if (docDate && docDate >= ATCUD_START) {
      issue(issues, 'error', field, 'atcud-zero', `${p}ATCUD "0" só era aceite antes de 2023; desde 1 de janeiro de 2023 é obrigatório.`,
        `${p}an ATCUD of "0" was only accepted before 2023; it has been compulsory since 1 January 2023.`);
    } else {
      issue(issues, 'info', field, 'atcud-zero-ok', `${p}ATCUD "0", aceite antes de 2023.`, `${p}ATCUD "0", accepted before 2023.`);
    }
    return null;
  }
  const m = /^([^\s-]+)-([0-9]+)$/.exec(h);
  if (h.toUpperCase().startsWith('ATCUD:')) {
    issue(issues, 'error', field, 'atcud-label', `${p}no código QR vai só o código, sem "ATCUD:".`,
      `${p}the QR carries only the code, without "ATCUD:".`);
    return null;
  }
  if (!m) {
    issue(issues, 'error', field, 'atcud-format', `${p}o ATCUD tem a forma CÓDIGO-NÚMERO (código de validação da série, hífen, número sequencial).`,
      `${p}the ATCUD looks like CODE-NUMBER (the series validation code, a hyphen, the sequential number).`);
    return null;
  }
  const vc = m[1], n = m[2];
  if (len(vc) < 8) {
    issue(issues, 'error', field, 'atcud-short', `${p}o código de validação tem ${len(vc)} carateres; tem no mínimo 8.`,
      `${p}the validation code has ${len(vc)} characters; it has at least 8.`);
  }
  if (seq != null && n !== seq) {
    const lvl = BigInt(n) === BigInt(seq) ? 'warning' : 'error';
    issue(issues, lvl, field, 'atcud-seq', `${p}o número no ATCUD (${n}) não é o número do documento (${seq}).`,
      `${p}the number in the ATCUD (${n}) is not the document number (${seq}).`);
  }
  return [`Código da série ${vc}, documento ${n}`, `Series code ${vc}, document ${n}`];
}

/** Check an ATCUD on its own, as printed on an invoice ("ATCUD:" in front is allowed here, unlike in the QR).
 *  options.docNumber: "FT A2026/12" or "12"; options.docDate: Date, "YYYY-MM-DD" or "YYYYMMDD" (default today). */
export function checkAtcud(value, options = {}) {
  const issues = [];
  let v = String(value == null ? '' : value).trim();
  if (v.toUpperCase().startsWith('ATCUD:')) v = v.slice(6).trim();
  if (!v) {
    issue(issues, 'error', null, 'empty', 'Escreva o ATCUD.', 'Type the ATCUD.');
    return { ok: false, code: null, number: null, meaning: null, issues };
  }
  let seq = null;
  if (options.docNumber != null) {
    const mg = /^(?:[^ ]+ [^/ ]+\/)?([0-9]+)$/.exec(String(options.docNumber).trim());
    if (!mg) {
      issue(issues, 'error', null, 'docno', 'O número do documento deve ter a forma "TIPO SÉRIE/NÚMERO" ou ser só o número.',
        'The document number must look like "TYPE SERIES/NUMBER" or be the number alone.');
    } else seq = mg[1];
  }
  const dd = asIso(options.docDate) || todayIso();
  const meaning = atcudIssues(issues, v, seq, dd, null);
  const m = /^([^\s-]+)-([0-9]+)$/.exec(v);
  return { ok: !issues.some((i) => i.level === 'error'), code: m ? m[1] : null, number: m ? m[2] : null, meaning, issues };
}

/** Parse and validate the text of an invoice QR code. options.today: Date or "YYYY-MM-DD" (default: today).
 *  Returns {ok, fields, named: [[code, pt, en, value, meaningPt, meaningEn]], issues, totals (strings), date}. */
export function checkQr(text, options = {}) {
  const today = asIso(options.today) || todayIso();
  const [pairs, issues] = parse(text);
  if (!pairs.length) return { ok: false, fields: {}, named: [], issues, totals: {}, date: null };
  const fields = {};
  const pos = [];
  for (const [code, value] of pairs) {
    if (!(code in FIELD)) {
      issue(issues, 'error', code, 'unknown', `"${code}" não é um código da especificação da AT.`, `"${code}" is not a code in the AT specification.`);
      continue;
    }
    if (code in fields) {
      issue(issues, 'error', code, 'duplicate', `${code} aparece duas vezes.`, `${code} appears twice.`);
      continue;
    }
    fields[code] = value;
    pos.push(ORDER.indexOf(code));
  }
  if (pos.some((p, i) => i > 0 && p < pos[i - 1])) {
    issue(issues, 'error', null, 'order', 'Os campos não estão pela ordem da tabela da AT (A, B, C ... S).',
      'The fields are not in the AT table order (A, B, C ... S).');
  }
  for (const [code, size, req, pt, en] of FIELDS) {
    const v = fields[code];
    if (v === undefined) {
      if (req) issue(issues, 'error', code, 'missing', `Falta o campo obrigatório ${code} (${pt}).`, `The required field ${code} (${en}) is missing.`);
      continue;
    }
    if (len(v) > size) {
      issue(issues, 'error', code, 'too-long', `${code} tem ${len(v)} carateres; o máximo é ${size}.`, `${code} has ${len(v)} characters; the maximum is ${size}.`);
    }
    if (v === '' && code !== 'S') {
      issue(issues, 'error', code, 'blank', `${code} está vazio; sem informação, o campo não deve existir.`,
        `${code} is empty; with no information the field should not be there.`);
    }
  }
  const meaning = {};

  // A: issuer NIF
  const a = fields.A;
  if (a !== undefined) {
    const [ok, why, kind] = checkNif(a);
    if (!ok) nifIssue(issues, 'A', a, why);
    else meaning.A = KIND[kind];
  }
  // C: buyer country
  const c = fields.C;
  if (c !== undefined && !COUNTRIES.has(c) && c !== 'Desconhecido') {
    issue(issues, 'error', 'C', 'country', `C: "${c}" não é um código de país ISO de 2 letras (ou "Desconhecido").`,
      `C: "${c}" is not a 2-letter ISO country code (or "Desconhecido").`);
  }
  // B: buyer tax number
  const b = fields.B;
  if (b !== undefined) {
    if (b === CONSUMIDOR_FINAL) {
      meaning.B = ['Consumidor final (sem NIF)', 'Final consumer (no tax number)'];
    } else if (c === 'PT' || (c === undefined && /^[0-9]{9}$/.test(b))) {
      const [ok, why, kind] = checkNif(b);
      if (!ok) nifIssue(issues, 'B', b, why);
      else meaning.B = KIND[kind];
    } else if (c && c !== 'Desconhecido' && b.toUpperCase().startsWith(c) && !/^\p{Nd}{2}/u.test(b)) {
      issue(issues, 'warning', 'B', 'prefix', `B: o número começa por "${c}"; a AT pede-o sem o prefixo do país.`,
        `B: the number starts with "${c}"; the AT asks for it without the country prefix.`);
    }
    if (b.toUpperCase().startsWith('PT') && c === 'PT') {
      issue(issues, 'error', 'B', 'prefix', 'B: o NIF não leva o prefixo "PT".', 'B: the NIF takes no "PT" prefix.');
    }
  }
  // D/E: type and status
  const d = fields.D;
  let group = null;
  if (d !== undefined) {
    if (!Object.prototype.hasOwnProperty.call(DOC_TYPES, d)) {
      issue(issues, 'error', 'D', 'doctype', `D: "${d}" não é um tipo de documento do SAF-T (PT).`, `D: "${d}" is not a SAF-T (PT) document type.`);
    } else {
      group = DOC_TYPES[d][2];
      meaning.D = DOC_TYPES[d].slice(0, 2);
    }
  }
  const e = fields.E;
  if (e !== undefined && group) {
    if (!Object.prototype.hasOwnProperty.call(STATUSES[group], e)) {
      issue(issues, 'error', 'E', 'status', `E: "${e}" não é um estado válido para ${DOC_TYPES[d][0].toLowerCase()}.`,
        `E: "${e}" is not a valid status for a ${DOC_TYPES[d][1].toLowerCase()}.`);
    } else {
      meaning.E = STATUSES[group][e];
      if (e === 'A') issue(issues, 'info', 'E', 'cancelled', 'Este documento foi anulado pelo emitente.', 'The issuer has cancelled this document.');
    }
  }
  // F: date
  const f = fields.F;
  let docDate = null;
  if (f !== undefined) {
    if (/^[0-9]{8}$/.test(f) && realDate(+f.slice(0, 4), +f.slice(4, 6), +f.slice(6))) {
      docDate = `${f.slice(0, 4)}-${f.slice(4, 6)}-${f.slice(6)}`;
      const shown = `${f.slice(6)}/${f.slice(4, 6)}/${f.slice(0, 4)}`;
      meaning.F = [shown, shown];
    } else {
      issue(issues, 'error', 'F', 'date', `F: "${f}" não é uma data AAAAMMDD válida.`, `F: "${f}" is not a valid YYYYMMDD date.`);
    }
    if (docDate && docDate > today) issue(issues, 'warning', 'F', 'future', 'F: a data do documento é futura.', 'F: the document date is in the future.');
    if (docDate && docDate < QR_START) {
      issue(issues, 'info', 'F', 'pre-qr', 'F: documento anterior a 2021, quando o código QR passou a ser obrigatório.',
        'F: the document is from before 2021, when the QR code became compulsory.');
    }
  }
  if (OLD_TYPES.has(d) && docDate && docDate >= '2018-01-01') {
    issue(issues, 'warning', 'D', 'old-type', `D: o tipo ${d} só se usa em dados antigos (até 2012 ou junho de 2017).`,
      `D: type ${d} is only for old data (to 2012 or June 2017).`);
  }
  // G: document number
  const g = fields.G;
  let seq = null;
  if (g !== undefined) {
    const m = /^[^ ]+ [^/ ]+\/([0-9]+)$/.exec(g);
    if (!m) {
      issue(issues, 'error', 'G', 'docno', 'G: o número deve ter a forma "TIPO SÉRIE/NÚMERO", por exemplo "FT A2026/12".',
        'G: the number must look like "TYPE SERIES/NUMBER", for example "FT A2026/12".');
    } else {
      seq = m[1];
      meaning.G = [`Número sequencial ${seq}`, `Sequential number ${seq}`];
    }
  }
  // H: ATCUD
  const h = fields.H;
  if (h !== undefined) {
    const mh = atcudIssues(issues, h, seq, docDate);
    if (mh) meaning.H = mh;
  }
  // money fields
  const amounts = {};
  for (const code of ORDER) {
    if (MONEY.has(code) && code in fields) {
      const v = money(fields[code]);
      if (v === null) {
        const s = fields[code];
        issue(issues, 'error', code, 'money', `${code}: "${s}" não é um montante válido. Use ponto decimal, duas casas e sem separador de milhares.`,
          `${code}: "${s}" is not a valid amount. Use a decimal point, two decimals and no thousands separator.`);
      } else amounts[code] = v;
    }
  }
  // region blocks
  const regions = [];
  for (const blk of ['I', 'J', 'K']) {
    const hasAny = [...'2345678'].some((n) => blk + n in fields);
    const r = fields[blk + '1'];
    if (r === undefined) {
      if (hasAny) {
        issue(issues, 'error', blk + '1', 'region-missing', `Há valores ${blk}2-${blk}8 mas falta ${blk}1 (espaço fiscal).`,
          `There are ${blk}2-${blk}8 amounts but ${blk}1 (tax region) is missing.`);
      }
      continue;
    }
    if (r === '0') {
      if (blk !== 'I') issue(issues, 'error', blk + '1', 'region', `${blk}1: "0" só é admitido em I1.`, `${blk}1: "0" is only allowed in I1.`);
      else if (hasAny || 'J1' in fields || 'K1' in fields) {
        issue(issues, 'error', 'I1', 'region-zero', 'I1:0 indica documento sem IVA discriminado; não pode haver bases nem IVA.',
          'I1:0 means a document with no VAT shown; there can be no bases or VAT.');
      }
      continue;
    }
    if (!REGIONS.has(r)) {
      issue(issues, 'error', blk + '1', 'region', `${blk}1: "${r}" não é um espaço fiscal (por exemplo PT, PT-AC, PT-MA).`,
        `${blk}1: "${r}" is not a tax region (for example PT, PT-AC, PT-MA).`);
      continue;
    }
    if (regions.some(([x]) => x === r)) {
      issue(issues, 'error', blk + '1', 'region-dup', `${blk}1: o espaço fiscal ${r} já aparece noutro bloco.`,
        `${blk}1: the tax region ${r} already appears in another block.`);
    }
    regions.push([r, blk]);
    meaning[blk + '1'] = REGION_NAMES[r] || [r, r];
  }
  if ('K1' in fields && !('J1' in fields)) {
    issue(issues, 'warning', 'K1', 'region-gap', 'Há bloco K sem bloco J; use os blocos pela ordem I, J, K.',
      'There is a K block with no J block; use the blocks in the order I, J, K.');
  }
  // per-rate checks
  for (const [r, blk] of regions) {
    const rt = docDate ? ratesFor(r, docDate) : null;
    for (const [bc, vc, idx, [npt, nen]] of TIERS) {
      const base = amounts[blk + bc], vat = amounts[blk + vc];
      if (base !== undefined && base > 0n && !(blk + vc in fields)) {
        issue(issues, 'warning', blk + vc, 'vat-missing', `Há base à taxa ${npt} (${blk}${bc}) sem o IVA (${blk}${vc}).`,
          `There is a base at the ${nen} rate (${blk}${bc}) with no VAT (${blk}${vc}).`);
      }
      if (vat !== undefined && vat > 0n && !(blk + bc in fields) && d !== 'ND') {
        issue(issues, 'warning', blk + bc, 'base-missing', `Há IVA à taxa ${npt} (${blk}${vc}) sem a base (${blk}${bc}); só é normal numa nota de débito que corrige o imposto.`,
          `There is VAT at the ${nen} rate (${blk}${vc}) with no base (${blk}${bc}); that is only normal on a debit note correcting the tax.`);
      }
      if (base && vat !== undefined && rt) {
        const rate = BigInt(rt[idx]);
        const want = (base * rate + 50n) / 100n;                 // half up, amounts are never negative
        const tol0 = (base + 500n) / 1000n;
        const tol = tol0 > 5n ? tol0 : 5n;                        // max(0.05 €, 0.1 % of the base)
        if (abs(want - vat) > tol) {
          const t = (vat * 1000n * 2n + base) / (2n * base);      // implied rate in tenths of a per cent, half up
          const implied = `${t / 10n}.${t % 10n}`;
          const rn = REGION_NAMES[r];
          issue(issues, 'warning', blk + vc, 'rate',
            `${blk}${vc}: ${eur(vat)} € de IVA sobre ${eur(base)} € dá ${implied} %; a taxa ${npt} ${REGION_IN[r]} nessa data era ${rt[idx]} % (${eur(want)} €).`,
            `${blk}${vc}: ${eur(vat)} € of VAT on ${eur(base)} € is ${implied} %; the ${nen} rate in ${rn[1]} on that date was ${rt[idx]} % (${eur(want)} €).`);
        }
      }
    }
  }
  // totals
  let vatSum = 0n, baseSum = 0n;
  for (const k of Object.keys(amounts)) {
    if ('IJK'.includes(k[0]) && '468'.includes(k[1])) vatSum += amounts[k];
    if ('IJK'.includes(k[0]) && '2357'.includes(k[1])) baseSum += amounts[k];
  }
  const stamp = amounts.M !== undefined ? amounts.M : 0n;
  const other = amounts.L !== undefined ? amounts.L : 0n;
  const totals = { vat: eur(vatSum), bases: eur(baseSum), stamp: eur(stamp), other: eur(other) };
  if (amounts.N !== undefined) {
    const wantN = vatSum + stamp;
    totals.n_expected = eur(wantN);
    const diffN = abs(amounts.N - wantN);
    if (diffN) {
      issue(issues, diffN <= 2n ? 'warning' : 'error', 'N', 'n-sum',
        `N: o total de impostos é ${eur(amounts.N)} €, mas o IVA (${eur(vatSum)} €) mais o selo (${eur(stamp)} €) dá ${eur(wantN)} €.`,
        `N: total taxes are ${eur(amounts.N)} €, but the VAT (${eur(vatSum)} €) plus stamp duty (${eur(stamp)} €) is ${eur(wantN)} €.`);
    }
  }
  if (amounts.O !== undefined && amounts.N !== undefined) {
    const wantO = baseSum + other + amounts.N;
    totals.o_expected = eur(wantO);
    const diff = abs(amounts.O - wantO);
    if (diff) {
      issue(issues, diff <= 2n ? 'warning' : 'error', 'O', 'o-sum',
        `O: o total é ${eur(amounts.O)} €, mas bases (${eur(baseSum)} €) + não sujeito (${eur(other)} €) + impostos (${eur(amounts.N)} €) dá ${eur(wantO)} €.`,
        `O: the total is ${eur(amounts.O)} €, but bases (${eur(baseSum)} €) + not subject (${eur(other)} €) + taxes (${eur(amounts.N)} €) is ${eur(wantO)} €.`);
    }
  }
  if (amounts.P !== undefined && amounts.O !== undefined && amounts.P > amounts.O) {
    issue(issues, 'warning', 'P', 'withholding', 'P: a retenção na fonte é maior do que o total do documento.', 'P: the withholding tax is larger than the document total.');
  }
  // simplified invoice ceiling (CIVA art. 40.º n.º 1)
  if (d === 'FS' && amounts.O !== undefined) {
    const buyerCompany = b !== undefined && b !== CONSUMIDOR_FINAL && c === 'PT' && checkNif(b)[2] === 'company';
    if (amounts.O > SIMPLIFIED_RETAIL_MAX) {
      if (docDate && docDate < ART53_FS_START) {
        issue(issues, 'warning', 'O', 'fs-limit', 'Fatura simplificada acima de 1000 €: antes do DL 35/2025 não era admitida (art. 40.º n.º 1).',
          'Simplified invoice over 1000 €: not allowed before DL 35/2025 (art. 40(1)).');
      } else {
        issue(issues, 'warning', 'O', 'fs-limit', 'Fatura simplificada acima de 1000 €: só é admitida a quem está isento pelo art. 53.º do CIVA (art. 40.º n.º 1 c), redação do DL 35/2025).',
          'Simplified invoice over 1000 €: only allowed for a seller exempt under VAT Code art. 53 (art. 40(1)(c), as worded by DL 35/2025).');
      }
    } else if (amounts.O > SIMPLIFIED_OTHER_MAX && buyerCompany) {
      issue(issues, 'warning', 'O', 'fs-business', 'Fatura simplificada acima de 100 € a uma empresa: o limite de 1000 € é só para vendas a retalho a particulares (art. 40.º n.º 1 a)).',
        'Simplified invoice over 100 € to a company: the 1000 € limit is only for retail sales to consumers (art. 40(1)(a)).');
    } else if (amounts.O > SIMPLIFIED_OTHER_MAX) {
      issue(issues, 'info', 'O', 'fs-retail', 'Fatura simplificada entre 100 € e 1000 €: só para vendas de bens a retalho a particulares, ou por isentos do art. 53.º (art. 40.º n.º 1).',
        'Simplified invoice between 100 € and 1000 €: only for retail sales of goods to consumers, or by art. 53 exempt sellers (art. 40(1)).');
    }
  }
  // Q: hash characters; R: certificate; S: payment details
  const q = fields.Q;
  if (q !== undefined && !/^[A-Za-z0-9+/=]{4}$/.test(q)) {
    issue(issues, 'error', 'Q', 'hash', 'Q: são 4 carateres do hash (letras, algarismos, "+", "/" ou "=").',
      'Q: it is 4 characters of the hash (letters, digits, "+", "/" or "=").');
  }
  const rr = fields.R;
  if (rr !== undefined && !/^[0-9]{1,4}$/.test(rr)) {
    issue(issues, 'error', 'R', 'cert', 'R: o número do certificado tem até 4 algarismos.', 'R: the certificate number has up to 4 digits.');
  }
  const s = fields.S;
  if (s) {
    const kind = s.split(';')[0];
    meaning.S = { TB: ['Transferência bancária', 'Bank transfer'], MB: ['Referência Multibanco', 'Multibanco reference'],
      NU: ['Numerário', 'Cash'] }[kind] || ['Texto livre', 'Free text'];
  }
  const named = ORDER.filter((code) => code in fields).map((code) => [code, FIELD[code][3], FIELD[code][4], fields[code], ...(meaning[code] || ['', ''])]);
  return { ok: !issues.some((i) => i.level === 'error'), fields, named, issues, totals, date: docDate };
}

/** Join a {code: value} object into QR text in the AT order. */
export function buildQr(fields) {
  return ORDER.filter((c) => c in fields).map((c) => `${c}:${fields[c]}`).join('*');
}

/** One line: "Sem erros" / "2 erros, 1 aviso" (pt) or "No errors" / "2 errors, 1 warning" (en). */
export function summary(issues, lang = 'en') {
  const e = issues.filter((i) => i.level === 'error').length;
  const w = issues.filter((i) => i.level === 'warning').length;
  const parts = lang === 'pt'
    ? [e ? `${e} erro${e !== 1 ? 's' : ''}` : 'Sem erros', ...(w ? [`${w} aviso${w !== 1 ? 's' : ''}`] : [])]
    : [e ? `${e} error${e !== 1 ? 's' : ''}` : 'No errors', ...(w ? [`${w} warning${w !== 1 ? 's' : ''}`] : [])];
  return parts.join(', ');
}

// ---------------------------------------------------------------------------------------------------------------
// Checklist mode: what the VAT Code asks an invoice to show. [[pt, en], article, condition or null]
// ---------------------------------------------------------------------------------------------------------------

const ART365 = 'CIVA art. 36.º n.º 5';
export const ITEMS = {
  date: [['Data', 'Date'], ART365, null],
  number: [['Numeração sequencial', 'Sequential number'], ART365, null],
  seller_name: [['Nome ou firma e sede ou domicílio do fornecedor', 'Seller name and registered address'], ART365 + ' a)', null],
  seller_nif: [['NIF do fornecedor', 'Seller NIF'], ART365 + ' a)', null],
  buyer_name: [['Nome e sede ou domicílio do cliente', 'Buyer name and address'], ART365 + ' a)', 'buyer_business'],
  buyer_nif: [['NIF do cliente', 'Buyer NIF'], ART365 + ' a)', 'buyer_business'],
  buyer_nif_asked: [['NIF do cliente (pedido pelo cliente)', 'Buyer NIF (the buyer asked for it)'], 'CIVA art. 36.º n.º 16', 'buyer_asked_nif'],
  goods: [['Quantidade e denominação usual dos bens ou serviços', 'Quantity and usual description of the goods or services'], ART365 + ' b)', null],
  net_price: [['Preço sem IVA e outros elementos do valor tributável', 'Price before VAT and other parts of the taxable amount'], ART365 + ' c)', null],
  vat_rates: [['Taxas aplicáveis e montante do IVA', 'VAT rates and VAT amount'], ART365 + ' d)', 'vat_charged'],
  exempt_reason: [['Motivo da não aplicação do IVA', 'Reason no VAT is charged'], ART365 + ' e)', 'no_vat'],
  supply_date: [['Data da entrega ou do serviço, se diferente da data da fatura', 'Date of supply, if not the invoice date'], ART365 + ' f)', 'supply_date_differs'],
  per_rate: [['Bens, preços e IVA separados por taxa', 'Goods, prices and VAT split by rate'], ART365 + ' (parágrafo final)', 'several_rates'],
  reverse_charge: [['Menção "IVA - autoliquidação"', 'The words "IVA - autoliquidação"'], 'CIVA art. 36.º n.º 13', 'reverse_charge'],
  self_billing: [['Menção "autofaturação"', 'The word "autofaturação"'], 'CIVA art. 36.º n.º 11 c)', 'self_billing'],
  representative: [['Nome, morada e NIF do representante fiscal', 'Name, address and NIF of the tax representative'], 'CIVA art. 36.º n.º 9', 'tax_representative'],
  atcud: [['ATCUD (código único do documento)', 'ATCUD (unique document code)'], 'Portaria 195/2020 art. 4.º n.º 1; obrigatório desde 1/1/2023', null],
  qr: [['Código QR', 'QR code'], 'Portaria 195/2020 art. 6.º n.º 1 (programas certificados)', 'certified_software'],
  invoice_ref: [['Referência à fatura que corrige', 'Reference to the invoice it corrects'], 'CIVA art. 36.º n.º 6', null],
  changes: [['O que muda em relação à fatura', 'What changes from the invoice'], 'CIVA art. 36.º n.º 6', null],
};
export const KINDS = {
  invoice: ['date', 'number', 'seller_name', 'seller_nif', 'buyer_name', 'buyer_nif', 'buyer_nif_asked', 'goods', 'net_price',
    'vat_rates', 'exempt_reason', 'supply_date', 'per_rate', 'reverse_charge', 'self_billing', 'representative', 'atcud', 'qr'],
  simplified: ['date', 'number', 'seller_name', 'seller_nif', 'goods', 'net_price', 'vat_rates', 'buyer_nif', 'buyer_nif_asked',
    'exempt_reason', 'atcud', 'qr'],
  correction: ['date', 'number', 'seller_name', 'seller_nif', 'buyer_name', 'buyer_nif', 'invoice_ref', 'changes', 'atcud', 'qr'],
};
const SIMPLIFIED_ART = {
  seller_name: ['Nome ou denominação social do fornecedor', 'Seller name', 'CIVA art. 40.º n.º 2 a)'],
  seller_nif: [null, null, 'CIVA art. 40.º n.º 2 a)'],
  goods: [null, null, 'CIVA art. 40.º n.º 2 b)'],
  net_price: ['Preço (com ou sem IVA)', 'Price (with or without VAT)', 'CIVA art. 40.º n.º 2 c)'],
  vat_rates: ['Taxa ou taxas de IVA (e o IVA, se o preço for sem IVA)', 'VAT rate or rates (and the VAT, if the price is before VAT)', 'CIVA art. 40.º n.º 2 c)'],
  buyer_nif: ['NIF do cliente, se for sujeito passivo', 'Buyer NIF, if the buyer is a business', 'CIVA art. 40.º n.º 2 d)'],
  buyer_nif_asked: [null, null, 'CIVA art. 40.º n.º 3'],
  exempt_reason: [null, null, 'CIVA art. 40.º n.º 2 e)'],
};
const CORRECTION_ART = new Set(['date', 'number', 'seller_name', 'seller_nif', 'buyer_name', 'buyer_nif']);
export const CONTEXT = ['buyer_business', 'buyer_asked_nif', 'vat_charged', 'no_vat', 'supply_date_differs', 'several_rates', 'reverse_charge',
  'self_billing', 'tax_representative', 'certified_software'];

/** kind: invoice | simplified | correction. ticks: item keys the document shows. context: CONTEXT flags
 *  (missing = false, except vat_charged = !no_vat and certified_software = true). */
export function checklist(kind, ticks, context = {}) {
  const ctx = { ...context };
  if (!('certified_software' in ctx)) ctx.certified_software = true;
  if (!('vat_charged' in ctx)) ctx.vat_charged = !ctx.no_vat;
  const have = new Set(ticks);
  const required = [], missing = [];
  for (const key of KINDS[kind]) {
    let [[pt, en], art, cond] = ITEMS[key];
    if (kind === 'simplified' && key in SIMPLIFIED_ART) {
      const [p2, e2, a2] = SIMPLIFIED_ART[key];
      pt = p2 || pt; en = e2 || en; art = a2;
    }
    if (kind === 'correction' && CORRECTION_ART.has(key)) art = 'CIVA art. 36.º n.º 6';
    if (cond && !ctx[cond]) continue;
    if (kind === 'simplified' && key === 'buyer_name') continue;
    if (key === 'buyer_nif_asked' && ctx.buyer_business) continue;
    required.push(key);
    if (!have.has(key) && !(key === 'buyer_nif_asked' && have.has('buyer_nif'))) missing.push({ key, pt, en, article: art });
  }
  return { required, missing, ok: !missing.length };
}

/** CIVA art. 40.º n.º 1: may this sale use a simplified invoice? total in euros (number or "123.45").
 *  Returns [allowed, reasonPt, reasonEn]. */
export function simplifiedAllowed(total, options = {}) {
  const cents = Math.round(Number(total) * 100);
  if (options.art53Exempt) {
    return [true, 'Isento pelo art. 53.º: fatura simplificada em qualquer montante (art. 40.º n.º 1 c)).',
      'Exempt under art. 53: a simplified invoice for any amount (art. 40(1)(c)).'];
  }
  if (options.retailToConsumer && cents <= 100000) {
    return [true, 'Venda de bens a retalho a particular até 1000 € (art. 40.º n.º 1 a)).', 'Retail sale of goods to a consumer up to 1000 € (art. 40(1)(a)).'];
  }
  if (cents <= 10000) return [true, 'Até 100 € (art. 40.º n.º 1 b)).', 'Up to 100 € (art. 40(1)(b)).'];
  return [false, 'Acima do limite: tem de emitir fatura (art. 36.º).', 'Over the limit: a full invoice is needed (art. 36).'];
}

export default { VERSION, CHECKED, nifCheckDigit, checkNif, describeNif, checkAtcud, checkQr, parse, buildQr, summary, checklist, simplifiedAllowed, ratesFor, FIELDS, DOC_TYPES, RATES, ITEMS, KINDS, CONTEXT };
