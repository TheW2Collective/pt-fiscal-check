#!/usr/bin/env python3
"""pt-fiscal-check: Portuguese NIF/NIPC, ATCUD and invoice QR code checks. One file, Python 3.9+, standard library only.
MIT licence, (c) 2027 The W2 Collective. https://github.com/TheW2Collective/pt-fiscal-check

  check_nif(n)                 -> (ok, code, kind)      NIF/NIPC check digit and the type its first digits give
  describe_nif(n)              -> dict                  the same, with words in pt-PT and English
  check_atcud(value, ...)      -> dict                  ATCUD form: series validation code, hyphen, sequential number
  check_qr(text, today=None)   -> dict                  the text inside an invoice QR code, field by field (A: to S:),
                                                        plus the totals and the VAT rate in force on the document date
  checklist(kind, ticks, ...)  -> dict                  what the VAT Code asks an invoice to show that is missing
  simplified_allowed(total, ...)                        may this sale use a simplified invoice (CIVA art. 40.º n.º 1)

Every message comes in pt-PT ("pt") and English ("en"). Nothing here talks to the network.
src/pt-fiscal-check.mjs is the same engine in JavaScript; both pass tests/cases.json.

Sources (links in README.md):
  QR:      AT, "Especificações técnicas do código QR" / "QR code technical specifications", v1.1 (30 Oct 2020),
           sections 3 and 4 and the seven worked examples
  ATCUD:   Portaria 195/2020 art. 3.º and 4.º; Decreto-Lei 28/2019 art. 7.º n.º 3 and 35.º; Despacho 351/2021-XXII e)
           (optional in 2022, so compulsory from 1 Jan 2023); AT notice of 29 Oct 2020 (ATCUD "0" until it ran)
  Codes:   SAF-T (PT) 1.04_01 XSD (document types, statuses, country and tax-region codes)
  Content: Código do IVA art. 36.º (n.º 5, 6, 9, 11, 13, 16) and art. 40.º (simplified invoices)
  Rates:   AT "Taxas aplicáveis 2026"; Ofício Circulado 25045/2024 (Madeira reduced 4 % from 1 Oct 2024; Azores
           4/9/16 from 1 Jul 2021); the AT spec's 2019 examples for the earlier Azores 18 % and Madeira 5 %
  NIF:     Decreto-Lei 14/2013 art. 4.º and 6.º for the first digits; weights 9 to 2, modulo 11 for the check digit
"""
import re
from datetime import date
from decimal import Decimal, ROUND_HALF_UP

__version__ = '1.0.0'
CHECKED = '2027-01-01'      # sources last read (the AT QR specification PDF: v1.1, unchanged since 24 Dec 2026)

# ---------------------------------------------------------------------------------------------------------------
# NIF / NIPC (Decreto-Lei 14/2013; check digit: weights 9 to 2, modulo 11)
# ---------------------------------------------------------------------------------------------------------------

def nif_check_digit(first8):
    s = sum(int(first8[i]) * (9 - i) for i in range(8))
    r = s % 11
    return 0 if r < 2 else 11 - r


def nif_kind(n):
    if n[:2] == '45':
        return 'nonresident'          # DL 14/2013 art. 4.º n.º 3
    d = n[0]
    if '1' <= d <= '4':
        return 'person'               # art. 4.º n.º 2
    if d == '7':
        return 'entity-at'            # art. 6.º n.º 3
    if d >= '5':
        return 'company'              # NIPC
    return None                       # no NIF starts with 0


def check_nif(n):
    """(ok, code, kind). code: ok | nif-format | nif-first | nif-check"""
    if not re.fullmatch(r'[0-9]{9}', n or ''):
        return False, 'nif-format', None
    kind = nif_kind(n)
    if not kind:
        return False, 'nif-first', None
    if nif_check_digit(n[:8]) != int(n[8]):
        return False, 'nif-check', kind
    return True, 'ok', kind


CONSUMIDOR_FINAL = '999999990'       # AT QR spec, field B

# ---------------------------------------------------------------------------------------------------------------
# QR fields (AT spec v1.1 section 4). (code, max size, required '+' or optional '++', pt, en)
# ---------------------------------------------------------------------------------------------------------------

_REGION_BLOCK = [('1', 5, 'Espaço fiscal', 'Tax country region'),
                 ('2', 16, 'Base isenta de IVA', 'VAT-exempt base'),
                 ('3', 16, 'Base à taxa reduzida', 'Base at the reduced rate'),
                 ('4', 16, 'IVA à taxa reduzida', 'VAT at the reduced rate'),
                 ('5', 16, 'Base à taxa intermédia', 'Base at the intermediate rate'),
                 ('6', 16, 'IVA à taxa intermédia', 'VAT at the intermediate rate'),
                 ('7', 16, 'Base à taxa normal', 'Base at the standard rate'),
                 ('8', 16, 'IVA à taxa normal', 'VAT at the standard rate')]

FIELDS = ([('A', 9, True, 'NIF do emitente', 'Issuer NIF'),
           ('B', 30, True, 'NIF do adquirente', 'Buyer tax number'),
           ('C', 12, True, 'País do adquirente', 'Buyer country'),
           ('D', 2, True, 'Tipo de documento', 'Document type'),
           ('E', 1, True, 'Estado do documento', 'Document status'),
           ('F', 8, True, 'Data do documento', 'Document date'),
           ('G', 60, True, 'Identificação única do documento', 'Document number'),
           ('H', 70, True, 'ATCUD', 'ATCUD')]
          + [(blk + n, size, blk == 'I' and n == '1', pt, en) for blk in 'IJK' for n, size, pt, en in _REGION_BLOCK]
          + [('L', 16, False, 'Não sujeito / não tributável em IVA / outras situações', 'Not subject to VAT / other'),
             ('M', 16, False, 'Imposto do Selo', 'Stamp duty'),
             ('N', 16, True, 'Total de impostos', 'Total taxes'),
             ('O', 16, True, 'Total do documento com impostos', 'Document total with taxes'),
             ('P', 16, False, 'Retenção na fonte', 'Withholding tax'),
             ('Q', 4, True, '4 carateres do hash', '4 characters of the hash'),
             ('R', 4, True, 'N.º do certificado do programa', 'Software certificate number'),
             ('S', 65, False, 'Outras informações', 'Other information')])
ORDER = [f[0] for f in FIELDS]
FIELD = {f[0]: f for f in FIELDS}
MONEY = {c for c in ORDER if c[0] in 'IJK' and c[1] != '1'} | set('LMNOP')

# SAF-T (PT) 1.04_01 enumerations (saft-pt-1.04-enums.txt)
DOC_TYPES = {
    'FT': ('Fatura', 'Invoice', 'invoice'), 'FS': ('Fatura simplificada', 'Simplified invoice', 'invoice'),
    'FR': ('Fatura-recibo', 'Invoice-receipt', 'invoice'), 'ND': ('Nota de débito', 'Debit note', 'invoice'),
    'NC': ('Nota de crédito', 'Credit note', 'invoice'),
    'VD': ('Venda a dinheiro (até 2012)', 'Cash sale (to 2012)', 'invoice'),
    'TV': ('Talão de venda (até 2012)', 'Sales slip (to 2012)', 'invoice'),
    'TD': ('Talão de devolução (até 2012)', 'Return slip (to 2012)', 'invoice'),
    'AA': ('Alienação de ativos (até 2012)', 'Asset sale (to 2012)', 'invoice'),
    'DA': ('Devolução de ativos (até 2012)', 'Asset return (to 2012)', 'invoice'),
    'GR': ('Guia de remessa', 'Delivery note', 'movement'), 'GT': ('Guia de transporte', 'Transport document', 'movement'),
    'GA': ('Guia de movimentação de ativos próprios', 'Own fixed assets movement note', 'movement'),
    'GC': ('Guia de consignação', 'Consignment note', 'movement'),
    'GD': ('Guia ou nota de devolução', 'Return note', 'movement'),
    'CM': ('Consulta de mesa', 'Table check', 'work'), 'CC': ('Crédito de consignação', 'Consignment credit', 'work'),
    'FC': ('Fatura de consignação', 'Consignment invoice', 'work'), 'FO': ('Folha de obra', 'Work sheet', 'work'),
    'NE': ('Nota de encomenda', 'Purchase order', 'work'), 'OU': ('Outros documentos de conferência', 'Other checking document', 'work'),
    'OR': ('Orçamento', 'Quote', 'work'), 'PF': ('Fatura pró-forma', 'Pro forma invoice', 'work'),
    'DC': ('Documento de conferência (até jun. 2017)', 'Checking document (to Jun 2017)', 'work'),
    'RP': ('Prémio ou recibo de prémio (seguros)', 'Premium or premium receipt (insurance)', 'insurance'),
    'RE': ('Estorno ou recibo de estorno (seguros)', 'Refund or refund receipt (insurance)', 'insurance'),
    'CS': ('Imputação a cosseguradoras', 'Co-insurer allocation', 'insurance'),
    'LD': ('Imputação a cosseguradora líder', 'Lead co-insurer allocation', 'insurance'),
    'RA': ('Resseguro aceite', 'Accepted reinsurance', 'insurance'),
    'RC': ('Recibo (IVA de caixa)', 'Receipt (cash VAT scheme)', 'payment'), 'RG': ('Outro recibo', 'Other receipt', 'payment'),
}
OLD_TYPES = {'VD', 'TV', 'TD', 'AA', 'DA', 'DC'}          # data up to 2012 / Jun 2017 only
STATUSES = {
    'invoice': {'N': ('Normal', 'Normal'), 'S': ('Autofaturação', 'Self-billing'), 'A': ('Anulado', 'Cancelled'),
                'R': ('Documento de resumo', 'Summary document'), 'F': ('Faturado', 'Invoiced')},
    'movement': {'N': ('Normal', 'Normal'), 'T': ('Por conta de terceiros', 'On behalf of third parties'),
                 'A': ('Anulado', 'Cancelled'), 'F': ('Faturado', 'Invoiced'), 'R': ('Documento de resumo', 'Summary document')},
    'work': {'N': ('Normal', 'Normal'), 'A': ('Anulado', 'Cancelled'), 'F': ('Faturado', 'Invoiced')},
    'payment': {'N': ('Normal', 'Normal'), 'A': ('Anulado', 'Cancelled')},
}
STATUSES['insurance'] = {**STATUSES['invoice'], **STATUSES['work']}   # RP..RA appear in both lists

COUNTRIES = set(('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY '
                 'BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK '
                 'FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR '
                 'IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK '
                 'ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM '
                 'PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF '
                 'TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW').split())
REGIONS = COUNTRIES | {'PT-AC', 'PT-MA'}
REGION_NAMES = {'PT': ('Continente', 'Mainland Portugal'), 'PT-AC': ('Açores', 'Azores'), 'PT-MA': ('Madeira', 'Madeira')}
REGION_IN = {'PT': 'no Continente', 'PT-AC': 'nos Açores', 'PT-MA': 'na Madeira'}

# VAT rates by region and period: (from, to, reduced, intermediate, standard, source). Used for warnings only.
RATES = {
    'PT': [('2012-01-01', None, 6, 13, 23, 'CIVA art. 18.º n.º 1; AT, Taxas 2026')],
    'PT-MA': [('2012-04-01', '2024-09-30', 5, 12, 22, 'Lei 14-A/2012; Ofício Circulado 25045/2024'),
              ('2024-10-01', None, 4, 12, 22, 'DLR 6/2024/M art. 21.º; Ofício Circulado 25045/2024; AT, Taxas 2026')],
    'PT-AC': [('2019-01-01', '2021-06-30', 4, 9, 18, 'AT QR spec v1.1, examples 1 and 7 (2019)'),
              ('2021-07-01', None, 4, 9, 16, 'DLR 15-A/2021/A; Ofício Circulado 25045/2024; AT, Taxas 2026')],
}
TIERS = [('3', '4', 0, ('reduzida', 'reduced')), ('5', '6', 1, ('intermédia', 'intermediate')),
         ('7', '8', 2, ('normal', 'standard'))]

QR_START = date(2021, 1, 1)        # QR on documents from certified programs (AT news, 29 Oct 2020)
ATCUD_START = date(2023, 1, 1)     # 2022 optional (Despacho 351/2021-XXII e)); until then "0" (AT news, 29 Oct 2020)
SIMPLIFIED_RETAIL_MAX = Decimal('1000')   # CIVA art. 40.º n.º 1 a)
SIMPLIFIED_OTHER_MAX = Decimal('100')     # art. 40.º n.º 1 b)
ART53_FS_START = date(2025, 3, 25)       # day after DL 35/2025 (24 Mar 2025) was published
C = Decimal('0.01')

# ---------------------------------------------------------------------------------------------------------------
# Messages. Each issue: level error | warning | info, field, code, pt, en.
# ---------------------------------------------------------------------------------------------------------------

def _issue(out, level, field, code, pt, en):
    out.append(dict(level=level, field=field, code=code, pt=pt, en=en))


def _money(s):
    return Decimal(s) if s is not None and re.fullmatch(r'[0-9]+\.[0-9]{2}', s) else None


def _eur(d):
    return f'{d:.2f}'


def rates_for(region, d):
    """(reduced, intermediate, standard, source) in force in region on date d, or None."""
    for f, t, r, i, n, src in RATES.get(region, []):
        if date.fromisoformat(f) <= d and (t is None or d <= date.fromisoformat(t)):
            return (r, i, n, src)
    return None


def parse(text):
    """Split the QR text into [(code, value)] in the order found. Lenient: trims the ends and turns line breaks into
    nothing (a reader app may wrap). Returns (pairs, issues)."""
    issues = []
    raw = (text or '').replace('\r', '').replace('\n', '').strip()
    if not raw:
        _issue(issues, 'error', None, 'empty', 'Cole o texto do código QR.', 'Paste the text of the QR code.')
        return [], issues
    pairs = []
    for part in raw.split('*'):
        if part.strip() == '':
            _issue(issues, 'error', None, 'empty-field', 'Há dois asteriscos seguidos ou um asterisco no fim.',
                   'There are two asterisks in a row or one at the end.')
            continue
        if ':' not in part:
            _issue(issues, 'error', None, 'no-colon', f'"{part[:20]}" não tem o formato código:valor.',
                   f'"{part[:20]}" is not in the code:value form.')
            continue
        code, value = part.split(':', 1)
        code = code.strip()
        if value != value.strip():
            _issue(issues, 'warning', code, 'spaces', f'{code}: espaços a mais à volta do valor (a especificação não os admite).',
                   f'{code}: extra spaces around the value (the specification allows none).')
            value = value.strip()
        pairs.append((code, value))
    return pairs, issues


def check_qr(text, today=None):
    """Parse and validate. Returns dict(ok, fields={code: value}, named=[(code, pt, en, value, meaning_pt, meaning_en)],
    issues=[...], totals={...})."""
    today = today or date.today()
    pairs, issues = parse(text)
    if not pairs:
        return dict(ok=False, fields={}, named=[], issues=issues, totals={}, date=None)
    fields = {}
    pos = []
    for code, value in pairs:
        if code not in FIELD:
            _issue(issues, 'error', code, 'unknown', f'"{code}" não é um código da especificação da AT.',
                   f'"{code}" is not a code in the AT specification.')
            continue
        if code in fields:
            _issue(issues, 'error', code, 'duplicate', f'{code} aparece duas vezes.', f'{code} appears twice.')
            continue
        fields[code] = value
        pos.append(ORDER.index(code))
    if pos != sorted(pos):
        _issue(issues, 'error', None, 'order', 'Os campos não estão pela ordem da tabela da AT (A, B, C ... S).',
               'The fields are not in the AT table order (A, B, C ... S).')
    for code, size, req, pt, en in FIELDS:
        v = fields.get(code)
        if v is None:
            if req:
                _issue(issues, 'error', code, 'missing', f'Falta o campo obrigatório {code} ({pt}).',
                       f'The required field {code} ({en}) is missing.')
            continue
        if len(v) > size:
            _issue(issues, 'error', code, 'too-long', f'{code} tem {len(v)} carateres; o máximo é {size}.',
                   f'{code} has {len(v)} characters; the maximum is {size}.')
        if v == '' and code != 'S':
            _issue(issues, 'error', code, 'blank', f'{code} está vazio; sem informação, o campo não deve existir.',
                   f'{code} is empty; with no information the field should not be there.')
    meaning = {}

    # A: issuer NIF
    a = fields.get('A')
    if a is not None:
        ok, why, kind = check_nif(a)
        if not ok:
            _nif_issue(issues, 'A', a, why, prefix_ok=False)
        else:
            meaning['A'] = _KIND[kind]
    # C: buyer country
    c = fields.get('C')
    if c is not None and c not in COUNTRIES and c != 'Desconhecido':
        _issue(issues, 'error', 'C', 'country', f'C: "{c}" não é um código de país ISO de 2 letras (ou "Desconhecido").',
               f'C: "{c}" is not a 2-letter ISO country code (or "Desconhecido").')
    # B: buyer tax number
    b = fields.get('B')
    if b is not None:
        if b == CONSUMIDOR_FINAL:
            meaning['B'] = ('Consumidor final (sem NIF)', 'Final consumer (no tax number)')
        elif c == 'PT' or (c is None and re.fullmatch(r'[0-9]{9}', b)):
            ok, why, kind = check_nif(b)
            if not ok:
                _nif_issue(issues, 'B', b, why, prefix_ok=False)
            else:
                meaning['B'] = _KIND[kind]
        elif c and c != 'Desconhecido' and b.upper().startswith(c) and not b[:2].isdigit():
            _issue(issues, 'warning', 'B', 'prefix', f'B: o número começa por "{c}"; a AT pede-o sem o prefixo do país.',
                   f'B: the number starts with "{c}"; the AT asks for it without the country prefix.')
        if b.upper().startswith('PT') and c == 'PT':
            _issue(issues, 'error', 'B', 'prefix', 'B: o NIF não leva o prefixo "PT".', 'B: the NIF takes no "PT" prefix.')
    # D/E: type and status
    d = fields.get('D')
    group = None
    if d is not None:
        if d not in DOC_TYPES:
            _issue(issues, 'error', 'D', 'doctype', f'D: "{d}" não é um tipo de documento do SAF-T (PT).',
                   f'D: "{d}" is not a SAF-T (PT) document type.')
        else:
            group = DOC_TYPES[d][2]
            meaning['D'] = DOC_TYPES[d][:2]
    e = fields.get('E')
    if e is not None and group:
        if e not in STATUSES[group]:
            _issue(issues, 'error', 'E', 'status', f'E: "{e}" não é um estado válido para {DOC_TYPES[d][0].lower()}.',
                   f'E: "{e}" is not a valid status for a {DOC_TYPES[d][1].lower()}.')
        else:
            meaning['E'] = STATUSES[group][e]
            if e == 'A':
                _issue(issues, 'info', 'E', 'cancelled', 'Este documento foi anulado pelo emitente.',
                       'The issuer has cancelled this document.')
    # F: date
    f = fields.get('F')
    doc_date = None
    if f is not None:
        try:
            if not re.fullmatch(r'[0-9]{8}', f):
                raise ValueError
            doc_date = date(int(f[:4]), int(f[4:6]), int(f[6:]))
            meaning['F'] = (doc_date.strftime('%d/%m/%Y'), doc_date.strftime('%d/%m/%Y'))
        except ValueError:
            _issue(issues, 'error', 'F', 'date', f'F: "{f}" não é uma data AAAAMMDD válida.', f'F: "{f}" is not a valid YYYYMMDD date.')
        if doc_date and doc_date > today:
            _issue(issues, 'warning', 'F', 'future', 'F: a data do documento é futura.', 'F: the document date is in the future.')
        if doc_date and doc_date < QR_START:
            _issue(issues, 'info', 'F', 'pre-qr', 'F: documento anterior a 2021, quando o código QR passou a ser obrigatório.',
                   'F: the document is from before 2021, when the QR code became compulsory.')
    if d in OLD_TYPES and doc_date and doc_date.year >= 2018:
        _issue(issues, 'warning', 'D', 'old-type', f'D: o tipo {d} só se usa em dados antigos (até 2012 ou junho de 2017).',
               f'D: type {d} is only for old data (to 2012 or June 2017).')
    # G: document number
    g = fields.get('G')
    seq = None
    if g is not None:
        m = re.fullmatch(r'[^ ]+ [^/ ]+/([0-9]+)', g)
        if not m:
            _issue(issues, 'error', 'G', 'docno', 'G: o número deve ter a forma "TIPO SÉRIE/NÚMERO", por exemplo "FT A2026/12".',
                   'G: the number must look like "TYPE SERIES/NUMBER", for example "FT A2026/12".')
        else:
            seq = m.group(1)
            meaning['G'] = (f'Número sequencial {seq}', f'Sequential number {seq}')
    # H: ATCUD
    h = fields.get('H')
    if h is not None:
        mh = _atcud_issues(issues, h, seq, doc_date)
        if mh:
            meaning['H'] = mh
    # money fields
    amounts = {}
    for code in ORDER:
        if code in MONEY and code in fields:
            v = _money(fields[code])
            if v is None:
                s = fields[code]
                hint_pt = ' Use ponto decimal, duas casas e sem separador de milhares.'
                hint_en = ' Use a decimal point, two decimals and no thousands separator.'
                _issue(issues, 'error', code, 'money', f'{code}: "{s}" não é um montante válido.{hint_pt}',
                       f'{code}: "{s}" is not a valid amount.{hint_en}')
            else:
                amounts[code] = v
    # region blocks
    regions = []
    for blk in 'IJK':
        has_any = any(blk + n in fields for n in '2345678')
        r = fields.get(blk + '1')
        if r is None:
            if has_any:
                _issue(issues, 'error', blk + '1', 'region-missing', f'Há valores {blk}2-{blk}8 mas falta {blk}1 (espaço fiscal).',
                       f'There are {blk}2-{blk}8 amounts but {blk}1 (tax region) is missing.')
            continue
        if r == '0':
            if blk != 'I':
                _issue(issues, 'error', blk + '1', 'region', f'{blk}1: "0" só é admitido em I1.', f'{blk}1: "0" is only allowed in I1.')
            elif has_any or 'J1' in fields or 'K1' in fields:
                _issue(issues, 'error', 'I1', 'region-zero', 'I1:0 indica documento sem IVA discriminado; não pode haver bases nem IVA.',
                       'I1:0 means a document with no VAT shown; there can be no bases or VAT.')
            continue
        if r not in REGIONS:
            _issue(issues, 'error', blk + '1', 'region', f'{blk}1: "{r}" não é um espaço fiscal (por exemplo PT, PT-AC, PT-MA).',
                   f'{blk}1: "{r}" is not a tax region (for example PT, PT-AC, PT-MA).')
            continue
        if r in [x for x, _ in regions]:
            _issue(issues, 'error', blk + '1', 'region-dup', f'{blk}1: o espaço fiscal {r} já aparece noutro bloco.',
                   f'{blk}1: the tax region {r} already appears in another block.')
        regions.append((r, blk))
        meaning[blk + '1'] = REGION_NAMES.get(r, (r, r))
    if 'K1' in fields and 'J1' not in fields:
        _issue(issues, 'warning', 'K1', 'region-gap', 'Há bloco K sem bloco J; use os blocos pela ordem I, J, K.',
               'There is a K block with no J block; use the blocks in the order I, J, K.')
    # per-rate checks
    for r, blk in regions:
        rt = rates_for(r, doc_date) if doc_date else None
        for bc, vc, idx, (npt, nen) in TIERS:
            base, vat = amounts.get(blk + bc), amounts.get(blk + vc)
            if base is not None and base > 0 and blk + vc not in fields:
                _issue(issues, 'warning', blk + vc, 'vat-missing', f'Há base à taxa {npt} ({blk}{bc}) sem o IVA ({blk}{vc}).',
                       f'There is a base at the {nen} rate ({blk}{bc}) with no VAT ({blk}{vc}).')
            if vat is not None and vat > 0 and blk + bc not in fields and d != 'ND':
                _issue(issues, 'warning', blk + bc, 'base-missing', f'Há IVA à taxa {npt} ({blk}{vc}) sem a base ({blk}{bc}); só é normal numa nota de débito que corrige o imposto.',
                       f'There is VAT at the {nen} rate ({blk}{vc}) with no base ({blk}{bc}); that is only normal on a debit note correcting the tax.')
            if base and vat is not None and rt:
                rate = Decimal(rt[idx])
                want = (base * rate / 100).quantize(C, ROUND_HALF_UP)
                tol = max(Decimal('0.05'), (base / 1000).quantize(C, ROUND_HALF_UP))
                if abs(want - vat) > tol:
                    implied = (vat * 100 / base).quantize(Decimal('0.1'), ROUND_HALF_UP)
                    _issue(issues, 'warning', blk + vc, 'rate',
                           f'{blk}{vc}: {_eur(vat)} € de IVA sobre {_eur(base)} € dá {implied} %; a taxa {npt} {REGION_IN[r]} nessa data era {rt[idx]} % ({_eur(want)} €).',
                           f'{blk}{vc}: {_eur(vat)} € of VAT on {_eur(base)} € is {implied} %; the {nen} rate in {REGION_NAMES[r][1]} on that date was {rt[idx]} % ({_eur(want)} €).')
    # totals
    vat_sum = sum((amounts[k] for k in amounts if k[0] in 'IJK' and k[1] in '468'), Decimal('0'))
    base_sum = sum((amounts[k] for k in amounts if k[0] in 'IJK' and k[1] in '2357'), Decimal('0'))
    stamp = amounts.get('M', Decimal('0'))
    other = amounts.get('L', Decimal('0'))
    totals = dict(vat=vat_sum, bases=base_sum, stamp=stamp, other=other)
    if 'N' in amounts:
        want_n = vat_sum + stamp
        totals['n_expected'] = want_n
        diff_n = abs(amounts['N'] - want_n)
        if diff_n:
            _issue(issues, 'warning' if diff_n <= Decimal('0.02') else 'error', 'N', 'n-sum', f'N: o total de impostos é {_eur(amounts["N"])} €, mas o IVA ({_eur(vat_sum)} €) mais o selo ({_eur(stamp)} €) dá {_eur(want_n)} €.',
                   f'N: total taxes are {_eur(amounts["N"])} €, but the VAT ({_eur(vat_sum)} €) plus stamp duty ({_eur(stamp)} €) is {_eur(want_n)} €.')
    if 'O' in amounts and 'N' in amounts:
        want_o = base_sum + other + amounts['N']
        totals['o_expected'] = want_o
        diff = abs(amounts['O'] - want_o)
        if diff:
            lvl = 'warning' if diff <= Decimal('0.02') else 'error'
            _issue(issues, lvl, 'O', 'o-sum', f'O: o total é {_eur(amounts["O"])} €, mas bases ({_eur(base_sum)} €) + não sujeito ({_eur(other)} €) + impostos ({_eur(amounts["N"])} €) dá {_eur(want_o)} €.',
                   f'O: the total is {_eur(amounts["O"])} €, but bases ({_eur(base_sum)} €) + not subject ({_eur(other)} €) + taxes ({_eur(amounts["N"])} €) is {_eur(want_o)} €.')
    if 'P' in amounts and 'O' in amounts and amounts['P'] > amounts['O']:
        _issue(issues, 'warning', 'P', 'withholding', 'P: a retenção na fonte é maior do que o total do documento.',
               'P: the withholding tax is larger than the document total.')
    # simplified invoice ceiling (CIVA art. 40.º n.º 1)
    if d == 'FS' and 'O' in amounts:
        buyer_company = b not in (None, CONSUMIDOR_FINAL) and c == 'PT' and check_nif(b)[2] == 'company'
        if amounts['O'] > SIMPLIFIED_RETAIL_MAX:
            if doc_date and doc_date < ART53_FS_START:
                _issue(issues, 'warning', 'O', 'fs-limit', 'Fatura simplificada acima de 1000 €: antes do DL 35/2025 não era admitida (art. 40.º n.º 1).',
                       'Simplified invoice over 1000 €: not allowed before DL 35/2025 (art. 40(1)).')
            else:
                _issue(issues, 'warning', 'O', 'fs-limit', 'Fatura simplificada acima de 1000 €: só é admitida a quem está isento pelo art. 53.º do CIVA (art. 40.º n.º 1 c), redação do DL 35/2025).',
                       'Simplified invoice over 1000 €: only allowed for a seller exempt under VAT Code art. 53 (art. 40(1)(c), as worded by DL 35/2025).')
        elif amounts['O'] > SIMPLIFIED_OTHER_MAX and buyer_company:
            _issue(issues, 'warning', 'O', 'fs-business', 'Fatura simplificada acima de 100 € a uma empresa: o limite de 1000 € é só para vendas a retalho a particulares (art. 40.º n.º 1 a)).',
                   'Simplified invoice over 100 € to a company: the 1000 € limit is only for retail sales to consumers (art. 40(1)(a)).')
        elif amounts['O'] > SIMPLIFIED_OTHER_MAX:
            _issue(issues, 'info', 'O', 'fs-retail', 'Fatura simplificada entre 100 € e 1000 €: só para vendas de bens a retalho a particulares, ou por isentos do art. 53.º (art. 40.º n.º 1).',
                   'Simplified invoice between 100 € and 1000 €: only for retail sales of goods to consumers, or by art. 53 exempt sellers (art. 40(1)).')
    # Q: hash characters; R: certificate
    q = fields.get('Q')
    if q is not None and not re.fullmatch(r'[A-Za-z0-9+/=]{4}', q):
        _issue(issues, 'error', 'Q', 'hash', 'Q: são 4 carateres do hash (letras, algarismos, "+", "/" ou "=").',
               'Q: it is 4 characters of the hash (letters, digits, "+", "/" or "=").')
    rr = fields.get('R')
    if rr is not None and not re.fullmatch(r'[0-9]{1,4}', rr):
        _issue(issues, 'error', 'R', 'cert', 'R: o número do certificado tem até 4 algarismos.', 'R: the certificate number has up to 4 digits.')
    s = fields.get('S')
    if s:
        kind = s.split(';', 1)[0]
        meaning['S'] = {'TB': ('Transferência bancária', 'Bank transfer'), 'MB': ('Referência Multibanco', 'Multibanco reference'),
                        'NU': ('Numerário', 'Cash')}.get(kind, ('Texto livre', 'Free text'))
    named = [(code, FIELD[code][3], FIELD[code][4], fields[code]) + tuple(meaning.get(code, ('', ''))) for code in ORDER if code in fields]
    return dict(ok=not any(i['level'] == 'error' for i in issues), fields=fields, named=named, issues=issues,
                totals=totals, date=doc_date)


_KIND = {'person': ('Pessoa singular', 'Individual'), 'nonresident': ('Não residente (retenção definitiva)', 'Non-resident (final withholding)'),
         'entity-at': ('Entidade atribuída pela AT', 'Entity number given by the AT'),
         'company': ('Pessoa coletiva (NIPC)', 'Company or other entity (NIPC)')}


def _nif_issue(issues, field, v, why, prefix_ok):
    txt = {'nif-format': ('não tem 9 algarismos', 'does not have 9 digits'),
           'nif-first': ('nenhum NIF começa por 0', 'no NIF starts with 0'),
           'nif-check': ('o último algarismo (dígito de controlo) não confere', 'the last digit (check digit) does not match')}[why]
    _issue(issues, 'error', field, why, f'{field}: "{v}" não é um NIF válido: {txt[0]}.', f'{field}: "{v}" is not a valid NIF: {txt[1]}.')


def _atcud_issues(issues, h, seq, doc_date, field='H'):
    """ATCUD rules (Portaria 195/2020 art. 3.º): CODE-NUMBER, code of at least 8 characters, NUMBER = the document's
    sequential number; "0" only before 2023. Appends to issues; returns the (pt, en) meaning or None."""
    p = f'{field}: ' if field else ''
    if h == '0':
        if doc_date and doc_date >= ATCUD_START:
            _issue(issues, 'error', field, 'atcud-zero', f'{p}ATCUD "0" só era aceite antes de 2023; desde 1 de janeiro de 2023 é obrigatório.',
                   f'{p}an ATCUD of "0" was only accepted before 2023; it has been compulsory since 1 January 2023.')
        else:
            _issue(issues, 'info', field, 'atcud-zero-ok', f'{p}ATCUD "0", aceite antes de 2023.', f'{p}ATCUD "0", accepted before 2023.')
        return None
    m = re.fullmatch(r'([^\s-]+)-([0-9]+)', h)
    if h.upper().startswith('ATCUD:'):
        _issue(issues, 'error', field, 'atcud-label', f'{p}no código QR vai só o código, sem "ATCUD:".',
               f'{p}the QR carries only the code, without "ATCUD:".')
        return None
    if not m:
        _issue(issues, 'error', field, 'atcud-format', f'{p}o ATCUD tem a forma CÓDIGO-NÚMERO (código de validação da série, hífen, número sequencial).',
               f'{p}the ATCUD looks like CODE-NUMBER (the series validation code, a hyphen, the sequential number).')
        return None
    vc, n = m.groups()
    if len(vc) < 8:
        _issue(issues, 'error', field, 'atcud-short', f'{p}o código de validação tem {len(vc)} carateres; tem no mínimo 8.',
               f'{p}the validation code has {len(vc)} characters; it has at least 8.')
    if seq is not None and n != seq:
        lvl = 'warning' if int(n) == int(seq) else 'error'
        _issue(issues, lvl, field, 'atcud-seq', f'{p}o número no ATCUD ({n}) não é o número do documento ({seq}).',
               f'{p}the number in the ATCUD ({n}) is not the document number ({seq}).')
    return (f'Código da série {vc}, documento {n}', f'Series code {vc}, document {n}')


def _as_date(d):
    if d is None or isinstance(d, date):
        return d
    s = str(d).strip()
    if re.fullmatch(r'[0-9]{8}', s):
        s = f'{s[:4]}-{s[4:6]}-{s[6:]}'
    return date.fromisoformat(s)


def check_atcud(value, doc_number=None, doc_date=None):
    """Check an ATCUD on its own, as printed on an invoice ("ATCUD:" in front is allowed here, unlike in the QR).
    doc_number: the document's number, either "FT A2026/12" or just "12" (optional).
    doc_date: a date, "YYYY-MM-DD" or "YYYYMMDD" (optional; decides whether "0" is still accepted, default today).
    Returns dict(ok, code, number, meaning=(pt, en) or None, issues=[...])."""
    issues = []
    v = (value or '').strip()
    if v.upper().startswith('ATCUD:'):
        v = v[6:].strip()
    if not v:
        _issue(issues, 'error', None, 'empty', 'Escreva o ATCUD.', 'Type the ATCUD.')
        return dict(ok=False, code=None, number=None, meaning=None, issues=issues)
    seq = None
    if doc_number is not None:
        mg = re.fullmatch(r'(?:[^ ]+ [^/ ]+/)?([0-9]+)', str(doc_number).strip())
        if not mg:
            _issue(issues, 'error', None, 'docno', 'O número do documento deve ter a forma "TIPO SÉRIE/NÚMERO" ou ser só o número.',
                   'The document number must look like "TYPE SERIES/NUMBER" or be the number alone.')
        else:
            seq = mg.group(1)
    dd = _as_date(doc_date) or date.today()
    meaning = _atcud_issues(issues, v, seq, dd, field=None)
    m = re.fullmatch(r'([^\s-]+)-([0-9]+)', v)
    return dict(ok=not any(i['level'] == 'error' for i in issues), code=m.group(1) if m else None,
                number=m.group(2) if m else None, meaning=meaning, issues=issues)


def describe_nif(value):
    """check_nif with words. Spaces, dots and hyphens are ignored; a leading "PT" (VAT form) is allowed.
    Returns dict(ok, code, kind, value, expected (the right last digit, when only it is wrong), pt, en)."""
    v = re.sub(r'[\s.\-]', '', str(value or '')).upper()
    vat_form = v.startswith('PT')
    if vat_form:
        v = v[2:]
    ok, code, kind = check_nif(v)
    r = dict(ok=ok, code=code, kind=kind, value=v, vat_form=vat_form, expected=None)
    if code == 'nif-check':
        r['expected'] = nif_check_digit(v[:8])
    if ok:
        r['pt'], r['en'] = _KIND[kind]
    else:
        txt = {'nif-format': ('não tem 9 algarismos', 'does not have 9 digits'),
               'nif-first': ('nenhum NIF começa por 0', 'no NIF starts with 0'),
               'nif-check': (f'o último algarismo devia ser {r["expected"]}', f'the last digit should be {r["expected"]}')}[code]
        r['pt'], r['en'] = f'Com erro: {txt[0]}.', f'Has an error: {txt[1]}.'
    return r


def build_qr(fields):
    """Join a {code: value} dict into QR text in the AT order (used by the examples to make test strings)."""
    return '*'.join(f'{c}:{fields[c]}' for c in ORDER if c in fields)


# ---------------------------------------------------------------------------------------------------------------
# Checklist mode
# ---------------------------------------------------------------------------------------------------------------
# Each item: key, (pt, en), article, condition (a context flag that makes it required, or None = always).
ART365 = 'CIVA art. 36.º n.º 5'
ITEMS = {
    'date':          (('Data', 'Date'), ART365, None),
    'number':        (('Numeração sequencial', 'Sequential number'), ART365, None),
    'seller_name':   (('Nome ou firma e sede ou domicílio do fornecedor', 'Seller name and registered address'), ART365 + ' a)', None),
    'seller_nif':    (('NIF do fornecedor', 'Seller NIF'), ART365 + ' a)', None),
    'buyer_name':    (('Nome e sede ou domicílio do cliente', 'Buyer name and address'), ART365 + ' a)', 'buyer_business'),
    'buyer_nif':     (('NIF do cliente', 'Buyer NIF'), ART365 + ' a)', 'buyer_business'),
    'buyer_nif_asked': (('NIF do cliente (pedido pelo cliente)', 'Buyer NIF (the buyer asked for it)'), 'CIVA art. 36.º n.º 16', 'buyer_asked_nif'),
    'goods':         (('Quantidade e denominação usual dos bens ou serviços', 'Quantity and usual description of the goods or services'), ART365 + ' b)', None),
    'net_price':     (('Preço sem IVA e outros elementos do valor tributável', 'Price before VAT and other parts of the taxable amount'), ART365 + ' c)', None),
    'vat_rates':     (('Taxas aplicáveis e montante do IVA', 'VAT rates and VAT amount'), ART365 + ' d)', 'vat_charged'),
    'exempt_reason': (('Motivo da não aplicação do IVA', 'Reason no VAT is charged'), ART365 + ' e)', 'no_vat'),
    'supply_date':   (('Data da entrega ou do serviço, se diferente da data da fatura', 'Date of supply, if not the invoice date'), ART365 + ' f)', 'supply_date_differs'),
    'per_rate':      (('Bens, preços e IVA separados por taxa', 'Goods, prices and VAT split by rate'), ART365 + ' (parágrafo final)', 'several_rates'),
    'reverse_charge': (('Menção "IVA - autoliquidação"', 'The words "IVA - autoliquidação"'), 'CIVA art. 36.º n.º 13', 'reverse_charge'),
    'self_billing':  (('Menção "autofaturação"', 'The word "autofaturação"'), 'CIVA art. 36.º n.º 11 c)', 'self_billing'),
    'representative': (('Nome, morada e NIF do representante fiscal', 'Name, address and NIF of the tax representative'), 'CIVA art. 36.º n.º 9', 'tax_representative'),
    'atcud':         (('ATCUD (código único do documento)', 'ATCUD (unique document code)'), 'Portaria 195/2020 art. 4.º n.º 1; obrigatório desde 1/1/2023', None),
    'qr':            (('Código QR', 'QR code'), 'Portaria 195/2020 art. 6.º n.º 1 (programas certificados)', 'certified_software'),
    'invoice_ref':   (('Referência à fatura que corrige', 'Reference to the invoice it corrects'), 'CIVA art. 36.º n.º 6', None),
    'changes':       (('O que muda em relação à fatura', 'What changes from the invoice'), 'CIVA art. 36.º n.º 6', None),
}
KINDS = {
    # full invoice (FT, FR)
    'invoice': ['date', 'number', 'seller_name', 'seller_nif', 'buyer_name', 'buyer_nif', 'buyer_nif_asked', 'goods', 'net_price',
                'vat_rates', 'exempt_reason', 'supply_date', 'per_rate', 'reverse_charge', 'self_billing', 'representative', 'atcud', 'qr'],
    # simplified invoice (FS), CIVA art. 40.º n.º 2 and 3
    'simplified': ['date', 'number', 'seller_name', 'seller_nif', 'goods', 'net_price', 'vat_rates', 'buyer_nif', 'buyer_nif_asked',
                   'exempt_reason', 'atcud', 'qr'],
    # credit and debit notes, CIVA art. 36.º n.º 6
    'correction': ['date', 'number', 'seller_name', 'seller_nif', 'buyer_name', 'buyer_nif', 'invoice_ref', 'changes', 'atcud', 'qr'],
}
# Simplified invoices use art. 40.º wording for some items
SIMPLIFIED_ART = {'seller_name': ('Nome ou denominação social do fornecedor', 'Seller name', 'CIVA art. 40.º n.º 2 a)'),
                  'seller_nif': (None, None, 'CIVA art. 40.º n.º 2 a)'),
                  'goods': (None, None, 'CIVA art. 40.º n.º 2 b)'),
                  'net_price': ('Preço (com ou sem IVA)', 'Price (with or without VAT)', 'CIVA art. 40.º n.º 2 c)'),
                  'vat_rates': ('Taxa ou taxas de IVA (e o IVA, se o preço for sem IVA)', 'VAT rate or rates (and the VAT, if the price is before VAT)', 'CIVA art. 40.º n.º 2 c)'),
                  'buyer_nif': ('NIF do cliente, se for sujeito passivo', 'Buyer NIF, if the buyer is a business', 'CIVA art. 40.º n.º 2 d)'),
                  'buyer_nif_asked': (None, None, 'CIVA art. 40.º n.º 3'),
                  'exempt_reason': (None, None, 'CIVA art. 40.º n.º 2 e)')}
CORRECTION_ART = {k: (None, None, 'CIVA art. 36.º n.º 6') for k in ('date', 'number', 'seller_name', 'seller_nif', 'buyer_name', 'buyer_nif')}
CONTEXT = ['buyer_business', 'buyer_asked_nif', 'vat_charged', 'no_vat', 'supply_date_differs', 'several_rates', 'reverse_charge',
           'self_billing', 'tax_representative', 'certified_software']


def checklist(kind, ticks, context=None):
    """kind: invoice | simplified | correction. ticks: iterable of item keys the document shows.
    context: dict of CONTEXT flags (missing = False, except vat_charged = not no_vat, certified_software = True).
    Returns dict(required=[...], missing=[dict(key, pt, en, article)], ok=bool)."""
    ctx = dict(context or {})
    ctx.setdefault('certified_software', True)
    ctx.setdefault('vat_charged', not ctx.get('no_vat', False))
    # correction notes: art. 36.º n.º 6 points to n.º 5 a), which names the buyer only if it is a taxable person,
    # so buyer_business stays False unless the caller sets it
    ticks = set(ticks)
    required, missing = [], []
    for key in KINDS[kind]:
        (pt, en), art, cond = ITEMS[key]
        if kind == 'simplified' and key in SIMPLIFIED_ART:
            p2, e2, art = SIMPLIFIED_ART[key]
            pt, en = p2 or pt, e2 or en
        if kind == 'correction' and key in CORRECTION_ART:
            art = CORRECTION_ART[key][2]
        if cond and not ctx.get(cond):
            continue
        if kind == 'simplified' and key == 'buyer_name':
            continue
        if key == 'buyer_nif_asked' and ctx.get('buyer_business'):
            continue          # already required by the line above
        required.append(key)
        if key not in ticks and not (key == 'buyer_nif_asked' and 'buyer_nif' in ticks):
            missing.append(dict(key=key, pt=pt, en=en, article=art))
    return dict(required=required, missing=missing, ok=not missing)


def simplified_allowed(total, retail_to_consumer=False, art53_exempt=False):
    """CIVA art. 40.º n.º 1: may this sale use a simplified invoice? Returns (bool, reason_pt, reason_en)."""
    total = Decimal(str(total))
    if art53_exempt:
        return True, 'Isento pelo art. 53.º: fatura simplificada em qualquer montante (art. 40.º n.º 1 c)).', \
            'Exempt under art. 53: a simplified invoice for any amount (art. 40(1)(c)).'
    if retail_to_consumer and total <= SIMPLIFIED_RETAIL_MAX:
        return True, 'Venda de bens a retalho a particular até 1000 € (art. 40.º n.º 1 a)).', \
            'Retail sale of goods to a consumer up to 1000 € (art. 40(1)(a)).'
    if total <= SIMPLIFIED_OTHER_MAX:
        return True, 'Até 100 € (art. 40.º n.º 1 b)).', 'Up to 100 € (art. 40(1)(b)).'
    return False, 'Acima do limite: tem de emitir fatura (art. 36.º).', 'Over the limit: a full invoice is needed (art. 36).'


def summary(issues, lang='en'):
    """One line: "Sem erros" / "2 erros, 1 aviso" (pt) or "No errors" / "2 errors, 1 warning" (en)."""
    e = sum(1 for i in issues if i['level'] == 'error')
    w = sum(1 for i in issues if i['level'] == 'warning')
    if lang == 'pt':
        parts = [f"{e} erro{'s' if e != 1 else ''}"] if e else ['Sem erros']
        if w:
            parts.append(f"{w} aviso{'s' if w != 1 else ''}")
    else:
        parts = [f"{e} error{'s' if e != 1 else ''}"] if e else ['No errors']
        if w:
            parts.append(f"{w} warning{'s' if w != 1 else ''}")
    return ', '.join(parts)


def main(argv=None):
    """Command line: python3 pt_fiscal_check.py [--pt] [--json] [TEXT]. TEXT (or stdin) may be QR text, a NIF or an ATCUD."""
    import sys, json
    args = list(sys.argv[1:] if argv is None else argv)
    lang = 'pt' if '--pt' in args else 'en'
    as_json = '--json' in args
    rest = [a for a in args if a not in ('--pt', '--json')]
    text = ' '.join(rest) if rest else sys.stdin.read()
    t = text.strip()
    if ':' in t and '*' in t or t[:2] == 'A:':
        r = check_qr(t)
        if as_json:
            print(json.dumps(dict(ok=r['ok'], fields=r['fields'], issues=r['issues'],
                                  totals={k: str(v) for k, v in r['totals'].items()}), ensure_ascii=False, indent=1))
        else:
            for code, pt, en, v, mpt, men in r['named']:
                print(f"{code:3} {(pt if lang == 'pt' else en):34} {v}  {mpt if lang == 'pt' else men}")
            for i in r['issues']:
                print(i['level'].upper(), i[lang])
            print(summary(r['issues'], lang))
    elif re.fullmatch(r'(PT)?[0-9 .]{9,13}', t.upper()):
        r = describe_nif(t)
        print(json.dumps(r, ensure_ascii=False) if as_json else r[lang])
    else:
        r = check_atcud(t)
        if as_json:
            print(json.dumps({k: v for k, v in r.items() if k != 'meaning'}, ensure_ascii=False, indent=1))
        else:
            for i in r['issues']:
                print(i['level'].upper(), i[lang])
            print(summary(r['issues'], lang))
    return 0 if r['ok'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
