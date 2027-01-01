#!/usr/bin/env python3
"""Write the synthetic SAF-T (PT) 1.04_01 test files and tests/saft/cases.json.

Everything here is made up: the company "Oficina Exemplo, Lda" and its NIF 512345678 (a patterned number with a
hand-worked check digit, as in tests/cases.json), the software, the products and the prices. The customers use
the public-body NIFs already in tests/cases.json (as published on Portal BASE) and the AT's "consumidor final"
999999990. No real client or W2 data. The hashes are random Base64 of the right length, not signatures.

Usage:
  python3 tests/saft/make_saft.py                 # write tests/saft/*.xml and cases.json
  python3 tests/saft/make_saft.py --big 20 OUT    # write a valid ~20 MB file to OUT (not kept in the repo)
"""
import base64
import hashlib
import json
import os
import sys
from decimal import Decimal, ROUND_HALF_UP

HERE = os.path.dirname(os.path.abspath(__file__))
NS = 'urn:OECD:StandardAuditFile-Tax:PT_1.04_01'
RATES = {('PT', 'RED'): 6, ('PT', 'INT'): 13, ('PT', 'NOR'): 23,
         ('PT-MA', 'RED'): 4, ('PT-MA', 'INT'): 12, ('PT-MA', 'NOR'): 22,
         ('PT-AC', 'RED'): 4, ('PT-AC', 'INT'): 9, ('PT-AC', 'NOR'): 16}
VC = 'JFBK9XQ2'      # made-up ATCUD validation codes, one per series
CODES = {'FT A': 'JFBK9XQ2', 'NC B': 'KHTM3WZ7', 'FS C': 'LPRS4VN8', 'FR D': 'MQTW5XB9', 'OR E': 'NBCD6FG2',
         'PF F': 'PGHJ7KL3', 'GR G': 'QMNP8RS4', 'GT H': 'RSTV9WX5', 'RG R': 'SWXZ2BC6', 'RC S': 'TBCF3DG7'}
CUSTOMERS = [
    ('C1', '502237490', 'Instituto Nacional de Estatística, I.P.', 'Av. António José de Almeida', 'Lisboa', '1000-043', 'PT'),
    ('C2', '511217315', 'Câmara Municipal do Funchal', 'Praça do Município', 'Funchal', '9004-512', 'PT'),
    ('C3', '999999990', 'Consumidor final', 'Desconhecido', 'Desconhecido', 'Desconhecido', 'PT'),
    ('C4', 'ESX9999999X', 'Cliente Exemplo Madrid, S.L.', 'Calle Ejemplo 1', 'Madrid', '28001', 'ES'),
]
PRODUCTS = [('P1', 'P', 'Leitor de etiquetas NFC (exemplo)'), ('S1', 'S', 'Horas de configuração (exemplo)'),
            ('S2', 'S', 'Alojamento mensal (exemplo)')]
M = Decimal('0.01')


def money(x):
    return str(Decimal(x).quantize(M, ROUND_HALF_UP))


def fake_hash(seed):
    raw = b''.join(hashlib.sha512(f'{seed}/{i}'.encode()).digest() for i in range(2))[:128]
    return base64.b64encode(raw).decode()                  # 172 characters, like an RSA-1024 signature


def esc(s):
    return str(s).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')


class W:
    """Tiny writer: w.open(name) / w.leaf(name, value) / w.close()."""
    def __init__(self):
        self.out = []
        self.stack = []

    def open(self, name):
        self.out.append('  ' * len(self.stack) + f'<{name}>')
        self.stack.append(name)

    def close(self):
        name = self.stack.pop()
        self.out.append('  ' * len(self.stack) + f'</{name}>')

    def leaf(self, name, value):
        if value is not None:
            self.out.append('  ' * len(self.stack) + f'<{name}>{esc(value)}</{name}>')

    def text(self):
        return '\n'.join(self.out) + '\n'


def header(w, start='2026-11-01', end='2026-11-30'):
    w.open('Header')
    for k, v in [('AuditFileVersion', '1.04_01'), ('CompanyID', 'Funchal 512345678'), ('TaxRegistrationNumber', '512345678'),
                 ('TaxAccountingBasis', 'F'), ('CompanyName', 'Oficina Exemplo, Lda'), ('BusinessName', 'Oficina Exemplo')]:
        w.leaf(k, v)
    w.open('CompanyAddress')
    for k, v in [('StreetName', 'Rua do Exemplo'), ('AddressDetail', 'Rua do Exemplo, 1'), ('City', 'Funchal'),
                 ('PostalCode', '9000-000'), ('Region', 'Madeira'), ('Country', 'PT')]:
        w.leaf(k, v)
    w.close()
    for k, v in [('FiscalYear', start[:4]), ('StartDate', start), ('EndDate', end), ('CurrencyCode', 'EUR'),
                 ('DateCreated', '2026-12-02'), ('TaxEntity', 'Global'), ('ProductCompanyTaxID', '599999993'),
                 ('SoftwareCertificateNumber', '9999'), ('ProductID', 'FaturaExemplo/Software Exemplo, Lda'),
                 ('ProductVersion', '1.0'), ('HeaderComment', 'Ficheiro sintético de teste (pt-fiscal-check)')]:
        w.leaf(k, v)
    w.close()


def master(w, customers=CUSTOMERS, table_skip=()):
    w.open('MasterFiles')
    for cid, nif, name, street, city, pc, country in customers:
        w.open('Customer')
        w.leaf('CustomerID', cid)
        w.leaf('AccountID', 'Desconhecido')
        w.leaf('CustomerTaxID', nif)
        w.leaf('CompanyName', name)
        w.open('BillingAddress')
        w.leaf('AddressDetail', street)
        w.leaf('City', city)
        w.leaf('PostalCode', pc)
        w.leaf('Country', country)
        w.close()
        w.leaf('SelfBillingIndicator', '0')
        w.close()
    for code, typ, desc in PRODUCTS:
        w.open('Product')
        w.leaf('ProductType', typ)
        w.leaf('ProductCode', code)
        w.leaf('ProductDescription', desc)
        w.leaf('ProductNumberCode', code)
        w.close()
    w.open('TaxTable')
    words = {'RED': 'Taxa reduzida', 'INT': 'Taxa intermédia', 'NOR': 'Taxa normal'}
    for (region, code), rate in RATES.items():
        if (region, code) in table_skip:
            continue
        w.open('TaxTableEntry')
        for k, v in [('TaxType', 'IVA'), ('TaxCountryRegion', region), ('TaxCode', code),
                     ('Description', f'{words[code]} {region}'), ('TaxPercentage', str(rate))]:
            w.leaf(k, v)
        w.close()
    w.open('TaxTableEntry')
    for k, v in [('TaxType', 'IVA'), ('TaxCountryRegion', 'PT'), ('TaxCode', 'ISE'), ('Description', 'Isento'), ('TaxPercentage', '0')]:
        w.leaf(k, v)
    w.close()
    w.close()
    w.close()


# A document: (series, number, date, customer, status, lines); a line: (product, qty, price, region, code, exemption)
ISE = ('Isento artigo 14.º do RITI', 'M16')
INVOICES = [
    ('FT', 'A', 1, '2026-11-03', 'C1', 'N', [('P1', 2, '50.00', 'PT', 'NOR', None), ('S1', 1, '120.00', 'PT', 'INT', None)]),
    ('FT', 'A', 2, '2026-11-10', 'C2', 'N', [('S1', 3, '45.00', 'PT-MA', 'NOR', None), ('P1', 1, '80.00', 'PT-MA', 'RED', None)]),
    ('FT', 'A', 3, '2026-11-17', 'C4', 'N', [('S2', 1, '300.00', 'PT', 'ISE', ISE)]),
    ('FT', 'A', 4, '2026-11-26', 'C1', 'A', [('S2', 1, '99.00', 'PT', 'NOR', None)]),
    ('NC', 'B', 1, '2026-11-20', 'C1', 'N', [('P1', 1, '50.00', 'PT', 'NOR', None)]),
    ('FS', 'C', 1, '2026-11-21', 'C3', 'N', [('P1', 1, '12.50', 'PT-AC', 'NOR', None)]),
    ('FR', 'D', 1, '2026-11-25', 'C2', 'N', [('S1', 2, '40.00', 'PT-AC', 'INT', None)]),
]
WORKDOCS = [
    ('OR', 'E', 1, '2026-11-05', 'C1', 'N', [('S1', 10, '45.00', 'PT', 'NOR', None)]),
    ('PF', 'F', 1, '2026-11-12', 'C2', 'N', [('S2', 12, '25.00', 'PT-MA', 'NOR', None), ('P1', 3, '80.00', 'PT-MA', 'INT', None)]),
]
MOVEMENTS = [
    ('GR', 'G', 1, '2026-11-02', 'C1', 'N', [('P1', 2, '50.00', 'PT', 'NOR', None), ('P1', 1, '50.00', 'PT', 'NOR', None)]),
    ('GT', 'H', 1, '2026-11-09', 'C2', 'N', [('P1', 4, '80.00', 'PT-MA', 'NOR', None)]),
]


def line_amounts(lines):
    net = tax = Decimal(0)
    for prod, qty, price, region, code, ex in lines:
        amount = Decimal(qty) * Decimal(price)
        rate = 0 if code == 'ISE' else RATES[(region, code)]
        net += amount
        tax += (amount * rate / 100).quantize(M, ROUND_HALF_UP)
    return net, tax


def doc_lines(w, lines, debit, date, tax_required=True):
    for i, (prod, qty, price, region, code, ex) in enumerate(lines, 1):
        amount = Decimal(qty) * Decimal(price)
        rate = 0 if code == 'ISE' else RATES[(region, code)]
        desc = dict((p[0], p[2]) for p in PRODUCTS)[prod]
        w.open('Line')
        w.leaf('LineNumber', i)
        w.leaf('ProductCode', prod)
        w.leaf('ProductDescription', desc)
        w.leaf('Quantity', qty)
        w.leaf('UnitOfMeasure', 'UN')
        w.leaf('UnitPrice', price)
        if date:
            w.leaf('TaxPointDate', date)
        w.leaf('Description', desc)
        w.leaf('DebitAmount' if debit else 'CreditAmount', money(amount))
        w.open('Tax')
        w.leaf('TaxType', 'IVA')
        w.leaf('TaxCountryRegion', region)
        w.leaf('TaxCode', code)
        w.leaf('TaxPercentage', str(rate))
        w.close()
        if ex:
            w.leaf('TaxExemptionReason', ex[0])
            w.leaf('TaxExemptionCode', ex[1])
        w.close()


def status(w, tag, st, date, source='P'):
    w.open('DocumentStatus')
    w.leaf(tag, st)
    w.leaf(tag + 'Date', date + 'T10:00:00')
    w.leaf('SourceID', 'operador1')
    w.leaf('SourcePayment' if tag == 'PaymentStatus' else 'SourceBilling', source)
    w.close()


def totals(w, net, tax, pay=None):
    w.open('DocumentTotals')
    w.leaf('TaxPayable', money(tax))
    w.leaf('NetTotal', money(net))
    w.leaf('GrossTotal', money(net + tax))
    if pay:
        w.open('Payment')
        w.leaf('PaymentMechanism', pay)
        w.leaf('PaymentAmount', money(net + tax))
        w.leaf('PaymentDate', pay_date[0])
        w.close()
    w.close()


pay_date = ['']


def sales(w, docs):
    debit = credit = Decimal(0)
    for typ, ser, n, date, cust, st, lines in docs:
        net, tax = line_amounts(lines)
        if st not in ('A', 'F'):
            if typ == 'NC':
                debit += net
            else:
                credit += net
    w.open('SalesInvoices')
    w.leaf('NumberOfEntries', len(docs))
    w.leaf('TotalDebit', money(debit))
    w.leaf('TotalCredit', money(credit))
    for typ, ser, n, date, cust, st, lines in docs:
        no = f'{typ} {ser}/{n}'
        w.open('Invoice')
        w.leaf('InvoiceNo', no)
        w.leaf('ATCUD', f"{CODES[typ + ' ' + ser]}-{n}")
        status(w, 'InvoiceStatus', st, date)
        w.leaf('Hash', fake_hash(no))
        w.leaf('HashControl', '1')
        w.leaf('Period', int(date[5:7]))
        w.leaf('InvoiceDate', date)
        w.leaf('InvoiceType', typ)
        w.open('SpecialRegimes')
        for k in ('SelfBillingIndicator', 'CashVATSchemeIndicator', 'ThirdPartiesBillingIndicator'):
            w.leaf(k, '0')
        w.close()
        w.leaf('SourceID', 'operador1')
        w.leaf('SystemEntryDate', date + 'T10:00:00')
        w.leaf('CustomerID', cust)
        doc_lines(w, lines, typ == 'NC', date)
        net, tax = line_amounts(lines)
        pay_date[0] = date
        totals(w, net, tax, 'NU' if typ in ('FS', 'FR') else None)
        w.close()
    w.close()


def working(w, docs):
    credit = sum((line_amounts(d[6])[0] for d in docs if d[5] != 'A'), Decimal(0))
    w.open('WorkingDocuments')
    w.leaf('NumberOfEntries', len(docs))
    w.leaf('TotalDebit', '0.00')
    w.leaf('TotalCredit', money(credit))
    for typ, ser, n, date, cust, st, lines in docs:
        no = f'{typ} {ser}/{n}'
        w.open('WorkDocument')
        w.leaf('DocumentNumber', no)
        w.leaf('ATCUD', f"{CODES[typ + ' ' + ser]}-{n}")
        status(w, 'WorkStatus', st, date)
        w.leaf('Hash', fake_hash(no))
        w.leaf('HashControl', '1')
        w.leaf('Period', int(date[5:7]))
        w.leaf('WorkDate', date)
        w.leaf('WorkType', typ)
        w.leaf('SourceID', 'operador1')
        w.leaf('SystemEntryDate', date + 'T09:00:00')
        w.leaf('CustomerID', cust)
        doc_lines(w, lines, False, date)
        net, tax = line_amounts(lines)
        totals(w, net, tax)
        w.close()
    w.close()


def movements(w, docs):
    nlines = sum(len(d[6]) for d in docs if d[5] != 'A')
    qty = sum((Decimal(l[1]) for d in docs if d[5] != 'A' for l in d[6]), Decimal(0))
    w.open('MovementOfGoods')
    w.leaf('NumberOfMovementLines', nlines)
    w.leaf('TotalQuantityIssued', money(qty))
    for typ, ser, n, date, cust, st, lines in docs:
        no = f'{typ} {ser}/{n}'
        w.open('StockMovement')
        w.leaf('DocumentNumber', no)
        w.leaf('ATCUD', f"{CODES[typ + ' ' + ser]}-{n}")
        status(w, 'MovementStatus', st, date)
        w.leaf('Hash', fake_hash(no))
        w.leaf('HashControl', '1')
        w.leaf('Period', int(date[5:7]))
        w.leaf('MovementDate', date)
        w.leaf('MovementType', typ)
        w.leaf('SystemEntryDate', date + 'T08:00:00')
        w.leaf('CustomerID', cust)
        w.leaf('SourceID', 'operador1')
        w.leaf('MovementStartTime', date + 'T08:30:00')
        for i, (prod, q, price, region, code, ex) in enumerate(lines, 1):
            desc = dict((p[0], p[2]) for p in PRODUCTS)[prod]
            w.open('Line')
            w.leaf('LineNumber', i)
            w.leaf('ProductCode', prod)
            w.leaf('ProductDescription', desc)
            w.leaf('Quantity', q)
            w.leaf('UnitOfMeasure', 'UN')
            w.leaf('UnitPrice', price)
            w.leaf('Description', desc)
            w.leaf('CreditAmount', money(Decimal(q) * Decimal(price)))
            w.open('Tax')
            for k, v in [('TaxType', 'IVA'), ('TaxCountryRegion', region), ('TaxCode', code), ('TaxPercentage', str(RATES[(region, code)]))]:
                w.leaf(k, v)
            w.close()
            w.close()
        net, tax = line_amounts(lines)
        totals(w, net, tax)
        w.close()
    w.close()


def payments(w):
    # RG R/1 pays FT A/1 in full; RC S/1 is a cash-VAT receipt with the tax on its line
    net1, tax1 = line_amounts(INVOICES[0][6])
    rc_net, rc_tax = Decimal('100.00'), Decimal('23.00')
    w.open('Payments')
    w.leaf('NumberOfEntries', 2)
    w.leaf('TotalDebit', '0.00')
    w.leaf('TotalCredit', money(net1 + tax1 + rc_net))
    for no, n, date, typ, gross, lines in [('RG R/1', 1, '2026-11-24', 'RG', net1 + tax1, [('FT A/1', '2026-11-03', net1 + tax1, None)]),
                                           ('RC S/1', 1, '2026-11-27', 'RC', rc_net + rc_tax, [('FT A/2', '2026-11-10', rc_net, ('PT', 'NOR', 23))])]:
        w.open('Payment')
        w.leaf('PaymentRefNo', no)
        w.leaf('ATCUD', f"{CODES[no.split('/')[0]]}-{n}")
        w.leaf('Period', 11)
        w.leaf('TransactionDate', date)
        w.leaf('PaymentType', typ)
        status(w, 'PaymentStatus', 'N', date)
        w.open('PaymentMethod')
        w.leaf('PaymentMechanism', 'TB')
        w.leaf('PaymentAmount', money(gross))
        w.leaf('PaymentDate', date)
        w.close()
        w.leaf('SourceID', 'operador1')
        w.leaf('SystemEntryDate', date + 'T11:00:00')
        w.leaf('CustomerID', 'C1' if typ == 'RG' else 'C2')
        for i, (orig, idate, amount, tax) in enumerate(lines, 1):
            w.open('Line')
            w.leaf('LineNumber', i)
            w.open('SourceDocumentID')
            w.leaf('OriginatingON', orig)
            w.leaf('InvoiceDate', idate)
            w.close()
            w.leaf('CreditAmount', money(amount))
            if tax:
                w.open('Tax')
                for k, v in [('TaxType', 'IVA'), ('TaxCountryRegion', tax[0]), ('TaxCode', tax[1]), ('TaxPercentage', str(tax[2]))]:
                    w.leaf(k, v)
                w.close()
            w.close()
        tax = rc_tax if typ == 'RC' else Decimal(0)
        w.open('DocumentTotals')
        w.leaf('TaxPayable', money(tax))
        w.leaf('NetTotal', money(gross - tax))
        w.leaf('GrossTotal', money(gross))
        w.close()
        w.close()
    w.close()


def audit_file(parts, **kw):
    w = W()
    w.out.append('<?xml version="1.0" encoding="UTF-8"?>')
    w.out.append(f'<AuditFile xmlns="{NS}">')
    w.stack.append('AuditFile')
    header(w)
    master(w, **kw)
    if parts:
        w.open('SourceDocuments')
        if 'sales' in parts:
            sales(w, INVOICES)
        if 'movement' in parts:
            movements(w, MOVEMENTS)
        if 'working' in parts:
            working(w, WORKDOCS)
        if 'payments' in parts:
            payments(w)
        w.close()
    w.close()
    return w.text()


def nth_replace(text, old, new, n=1):
    i = -1
    for _ in range(n):
        i = text.find(old, i + 1)
        if i < 0:
            raise SystemExit(f'mutation anchor not found: {old!r} (occurrence {n})')
    return text[:i] + new + text[i + len(old):]


def block(text, start_anchor, tag, n=1):
    """Return (start, end) of the n-th <tag>...</tag> element that starts at or after start_anchor."""
    a = 0
    for _ in range(n):
        a = text.find(start_anchor, a + 1 if a else 0)
    s = text.rfind(f'<{tag}>', 0, a)
    e = text.find(f'</{tag}>', a) + len(f'</{tag}>')
    return s, e


# One fault each: (name, codes expected exactly, xmllint should pass?, description, function text -> text)
def cases(base):
    R = nth_replace
    ft1, ft2, ft3, fs1 = '<InvoiceNo>FT A/1</InvoiceNo>', '<InvoiceNo>FT A/2</InvoiceNo>', '<InvoiceNo>FT A/3</InvoiceNo>', '<InvoiceNo>FS C/1</InvoiceNo>'
    hash_ft1 = fake_hash('FT A/1')
    cust_c2 = base[base.find('<Customer>', base.find('<CustomerID>C2</CustomerID>') - 40):]
    cust_c2 = cust_c2[:cust_c2.find('</Customer>') + len('</Customer>')]

    def drop_tag(t, anchor, tag):
        i = t.find(anchor)
        s = t.find(f'<{tag}>', i)
        e = t.find(f'</{tag}>', s) + len(f'</{tag}>')
        return t[:s] + t[e:]

    def swap_period_date(t):
        s, e = block(t, ft1, 'Invoice')
        d = t[s:e]
        p = d[d.find('<Period>'):d.find('</Period>') + 9]
        dd = d[d.find('<InvoiceDate>'):d.find('</InvoiceDate>') + 14]
        d = d.replace(p, '@@P@@').replace(dd, p).replace('@@P@@', dd)
        return t[:s] + d + t[e:]

    def in_block(anchor, tag, old, new, n=1):
        def f(t):
            s, e = block(t, anchor, tag)
            return t[:s] + R(t[s:e], old, new, n) + t[e:]
        return f

    return [
        ('namespace', ['namespace'], False, 'Namespace of version 1.03_01', lambda t: t.replace('PT_1.04_01"', 'PT_1.03_01"', 1)),
        ('missing-atcud', ['missing-element'], False, 'FT A/1 has no ATCUD', lambda t: drop_tag(t, ft1, 'ATCUD')),
        ('order', ['order'], False, 'InvoiceDate before Period in FT A/1', swap_period_date),
        ('unexpected-element', ['unexpected-element'], False, 'An element the XSD does not know, in Header',
         lambda t: R(t, '<CurrencyCode>EUR</CurrencyCode>', '<CurrencyCode>EUR</CurrencyCode>\n    <Moeda>EUR</Moeda>')),
        ('too-many', ['too-many'], False, 'Hash twice in FT A/1', lambda t: R(t, f'<Hash>{hash_ft1}</Hash>', f'<Hash>{hash_ft1}</Hash>\n      <Hash>{hash_ft1}</Hash>')),
        ('value-empty', ['value-empty'], False, 'Empty CompanyName in Header', lambda t: R(t, '<CompanyName>Oficina Exemplo, Lda</CompanyName>', '<CompanyName></CompanyName>')),
        ('value-enum', ['value-enum'], False, 'InvoiceStatus "X"', in_block(ft2, 'Invoice', '<InvoiceStatus>N</InvoiceStatus>', '<InvoiceStatus>X</InvoiceStatus>')),
        ('value-pattern', ['value-pattern'], False, 'Customer country "Portugal"', lambda t: R(t, '<Country>PT</Country>', '<Country>Portugal</Country>', 2)),
        ('value-date', ['value-date'], False, '30 February as TaxPointDate', in_block(ft2, 'Invoice', '<TaxPointDate>2026-11-10</TaxPointDate>', '<TaxPointDate>2026-02-30</TaxPointDate>')),
        ('value-datetime', ['value-datetime'], False, 'SystemEntryDate with a space instead of T',
         in_block(ft2, 'Invoice', '<SystemEntryDate>2026-11-10T10:00:00</SystemEntryDate>', '<SystemEntryDate>2026-11-10 10:00:00</SystemEntryDate>')),
        ('value-decimal', ['value-decimal'], False, 'UnitPrice with a decimal comma', in_block(ft1, 'Invoice', '<UnitPrice>50.00</UnitPrice>', '<UnitPrice>50,00</UnitPrice>')),
        ('value-integer', ['value-integer'], False, 'LineNumber "1a"', in_block(ft2, 'Invoice', '<LineNumber>1</LineNumber>', '<LineNumber>1a</LineNumber>')),
        ('value-length', ['value-length'], False, 'ProductDescription over 200 characters',
         lambda t: R(t, '<ProductDescription>Alojamento mensal (exemplo)</ProductDescription>', '<ProductDescription>' + 'Alojamento mensal ' * 12 + '</ProductDescription>')),
        ('value-range', ['value-range'], False, 'Negative Quantity', in_block(ft3, 'Invoice', '<Quantity>1</Quantity>', '<Quantity>-1</Quantity>')),
        ('unexpected-text', ['unexpected-text'], False, 'Loose text inside a Line', in_block(ft2, 'Invoice', '<LineNumber>2</LineNumber>', 'texto solto\n        <LineNumber>2</LineNumber>')),
        ('xml-malformed', ['xml-malformed'], False, 'A bare "&" in CompanyName', lambda t: R(t, '<CompanyName>Oficina Exemplo, Lda</CompanyName>', '<CompanyName>Oficina Exemplo & Filhos, Lda</CompanyName>')),
        ('duplicate-key', ['duplicate-key'], False, 'Customer C2 twice', lambda t: R(t, cust_c2, cust_c2 + '\n    ' + cust_c2.strip())),
        ('missing-reference', ['missing-reference'], False, 'FT A/2 for customer C9, not in MasterFiles', in_block(ft2, 'Invoice', '<CustomerID>C2</CustomerID>', '<CustomerID>C9</CustomerID>')),
        ('header-nif', ['header-nif'], True, 'Company NIF with a wrong check digit', lambda t: R(t, '<TaxRegistrationNumber>512345678</TaxRegistrationNumber>', '<TaxRegistrationNumber>512345679</TaxRegistrationNumber>')),
        ('header-companyid', ['header-companyid'], True, 'CompanyID a NIF with a wrong check digit', lambda t: R(t, '<CompanyID>Funchal 512345678</CompanyID>', '<CompanyID>512345670</CompanyID>')),
        ('header-period', ['header-period'], True, 'StartDate after EndDate', lambda t: R(t, '<StartDate>2026-11-01</StartDate>', '<StartDate>2026-12-01</StartDate>')),
        ('header-fiscal-year', ['header-fiscal-year'], True, 'FiscalYear 2025 for November 2026', lambda t: R(t, '<FiscalYear>2026</FiscalYear>', '<FiscalYear>2025</FiscalYear>')),
        ('customer-nif', ['customer-nif'], True, 'Portuguese customer NIF with a wrong check digit', lambda t: R(t, '<CustomerTaxID>502237490</CustomerTaxID>', '<CustomerTaxID>502237491</CustomerTaxID>')),
        ('date-outside-period', ['date-outside-period'], True, 'FT A/1 dated before the file period',
         in_block(ft1, 'Invoice', '<InvoiceDate>2026-11-03</InvoiceDate>', '<InvoiceDate>2026-10-30</InvoiceDate>')),
        ('atcud-zero', ['atcud-zero'], True, 'ATCUD "0" on a 2026 invoice', lambda t: R(t, f'<ATCUD>{CODES["FT A"]}-2</ATCUD>', '<ATCUD>0</ATCUD>')),
        ('atcud-seq', ['atcud-seq'], True, 'ATCUD number 7 on FT A/2', lambda t: R(t, f'<ATCUD>{CODES["FT A"]}-2</ATCUD>', f'<ATCUD>{CODES["FT A"]}-7</ATCUD>')),
        ('atcud-short', ['atcud-short'], True, 'ATCUD validation code of 5 characters', lambda t: R(t, f'<ATCUD>{CODES["FS C"]}-1</ATCUD>', '<ATCUD>LPRS4-1</ATCUD>')),
        ('atcud-format', ['atcud-format'], True, 'ATCUD without the hyphen', lambda t: R(t, f'<ATCUD>{CODES["FS C"]}-1</ATCUD>', f'<ATCUD>{CODES["FS C"]}1</ATCUD>')),
        ('atcud-series-code', ['atcud-series-code'], True, 'Two validation codes in series FT A', lambda t: R(t, f'<ATCUD>{CODES["FT A"]}-2</ATCUD>', '<ATCUD>ZXCV8BNM-2</ATCUD>')),
        ('hash-length', ['hash-length'], True, 'Hash cut to 171 characters', lambda t: R(t, f'<Hash>{hash_ft1}</Hash>', f'<Hash>{hash_ft1[:171]}</Hash>')),
        ('hash-zero', ['hash-zero'], True, 'Hash "0" in a certified program\'s file', lambda t: R(t, f'<Hash>{hash_ft1}</Hash>', '<Hash>0</Hash>')),
        ('hash-format', ['hash-format'], True, 'Hash with a character outside Base64', lambda t: R(t, f'<Hash>{hash_ft1}</Hash>', f'<Hash>{hash_ft1[:100]}#{hash_ft1[101:]}</Hash>')),
        ('tax-rate', ['tax-rate'], True, 'Madeira standard rate written as 23', in_block(ft2, 'Invoice', '<TaxPercentage>22</TaxPercentage>', '<TaxPercentage>23</TaxPercentage>')),
        ('tax-ise-rate', ['tax-ise-rate', 'assert-exemption-rate'], True, 'ISE line at 23 %', in_block(ft3, 'Invoice', '<TaxPercentage>0</TaxPercentage>', '<TaxPercentage>23</TaxPercentage>')),
        ('tax-not-in-table', ['tax-not-in-table'], True, 'PT-AC INT used but not in the TaxTable', None),
        ('assert-exemption-rate', ['assert-exemption-rate'], True, 'Rate 0 with no exemption reason',
         in_block(ft3, 'Invoice', f'<TaxExemptionReason>{ISE[0]}</TaxExemptionReason>\n          <TaxExemptionCode>{ISE[1]}</TaxExemptionCode>\n', '')),
        ('assert-exemption-pair', ['assert-exemption-pair'], True, 'Exemption reason without its code',
         in_block(ft3, 'Invoice', f'\n          <TaxExemptionCode>{ISE[1]}</TaxExemptionCode>', '')),
        ('assert-taxbase', ['assert-taxbase'], True, 'TaxBase on a line with a price',
         in_block(ft2, 'Invoice', '<UnitPrice>45.00</UnitPrice>', '<UnitPrice>45.00</UnitPrice>\n          <TaxBase>135.00</TaxBase>')),
        ('assert-rc-tax', ['assert-rc-tax'], True, 'RC receipt line without Tax', in_block('<PaymentRefNo>RC S/1</PaymentRefNo>', 'Payment',
         '<Tax>\n            <TaxType>IVA</TaxType>\n            <TaxCountryRegion>PT</TaxCountryRegion>\n            <TaxCode>NOR</TaxCode>\n            <TaxPercentage>23</TaxPercentage>\n          </Tax>\n', '')),
        ('totals-gross', ['totals-gross'], True, 'GrossTotal with an extra leading digit', in_block(ft2, 'Invoice', '<GrossTotal>', '<GrossTotal>9')),
        ('section-entries', ['section-entries'], True, 'NumberOfEntries one too many', lambda t: R(t, '<NumberOfEntries>7</NumberOfEntries>', '<NumberOfEntries>8</NumberOfEntries>')),
        ('section-credit', ['section-credit'], True, 'TotalCredit counts the cancelled FT A/4', None),
        ('section-debit', ['section-debit'], True, 'TotalDebit left at 0.00', None),
        ('section-lines', ['section-lines'], True, 'NumberOfMovementLines 4 for 3 lines', lambda t: R(t, '<NumberOfMovementLines>3</NumberOfMovementLines>', '<NumberOfMovementLines>4</NumberOfMovementLines>')),
        ('section-quantity', ['section-quantity'], True, 'TotalQuantityIssued off by one', lambda t: R(t, '<TotalQuantityIssued>7.00</TotalQuantityIssued>', '<TotalQuantityIssued>8.00</TotalQuantityIssued>')),
        ('series-gap', ['series-gap'], True, 'FT A/4 numbered 5', lambda t: R(R(t, '<InvoiceNo>FT A/4</InvoiceNo>', '<InvoiceNo>FT A/5</InvoiceNo>'), f'<ATCUD>{CODES["FT A"]}-4</ATCUD>', f'<ATCUD>{CODES["FT A"]}-5</ATCUD>')),
        ('series-date-order', ['series-date-order'], True, 'FT A/2 dated after FT A/3',
         in_block(ft2, 'Invoice', '<InvoiceDate>2026-11-10</InvoiceDate>', '<InvoiceDate>2026-11-18</InvoiceDate>')),
    ]


def main(argv):
    if argv[:1] == ['--big']:
        return big(float(argv[1]), argv[2])
    files = {'valid-sales.xml': ['sales'], 'valid-movement.xml': ['movement'], 'valid-working.xml': ['working'],
             'valid-payments.xml': ['payments'], 'valid-all.xml': ['sales', 'movement', 'working', 'payments']}
    manifest = {'generated_by': 'tests/saft/make_saft.py', 'valid': [], 'broken': []}
    for name, parts in files.items():
        open(os.path.join(HERE, name), 'w', encoding='utf-8', newline='\n').write(audit_file(parts))
        manifest['valid'].append(name)
    base = audit_file(files['valid-all.xml'])
    os.makedirs(os.path.join(HERE, 'broken'), exist_ok=True)
    for name, codes, xsd_ok, desc, fn in cases(base):
        if name == 'tax-not-in-table':
            text = audit_file(files['valid-all.xml'], table_skip=(('PT-AC', 'INT'),))
        elif name == 'section-credit':
            s = base.find('<TotalCredit>') + len('<TotalCredit>')
            e = base.find('</TotalCredit>', s)
            text = base[:s] + money(Decimal(base[s:e]) + 99) + base[e:]
        elif name == 'section-debit':
            s = base.find('<TotalDebit>') + len('<TotalDebit>')
            e = base.find('</TotalDebit>', s)
            text = base[:s] + '0.00' + base[e:]
        else:
            text = fn(base)
        assert text != base, name
        fname = f'broken/{name}.xml'
        open(os.path.join(HERE, fname), 'w', encoding='utf-8', newline='\n').write(text)
        manifest['broken'].append({'file': fname, 'codes': codes, 'xsd_valid': xsd_ok, 'fault': desc})
    open(os.path.join(HERE, 'cases.json'), 'w', encoding='utf-8', newline='\n').write(json.dumps(manifest, ensure_ascii=False, indent=1) + '\n')
    print(f"{len(manifest['valid'])} valid, {len(manifest['broken'])} broken")


def big(mb, out):
    """A valid file of about mb megabytes: many invoices spread over the series and the three regions."""
    import random
    rnd = random.Random(953)
    target = int(mb * 1024 * 1024)
    per_doc = len(audit_file(['sales'])) - len(audit_file([]))
    n = max(1, int(target / (per_doc / len(INVOICES)) * 0.83))
    docs = []
    regions = ['PT', 'PT-MA', 'PT-AC']
    counters = {}
    for i in range(n):
        typ, ser = [('FT', 'A'), ('FT', 'A'), ('FT', 'A'), ('FS', 'C'), ('FR', 'D'), ('NC', 'B')][i % 6]
        counters[(typ, ser)] = counters.get((typ, ser), 0) + 1
        day = 1 + (i * 30) // n
        date = f'2026-11-{day:02d}'
        lines = []
        for _ in range(1 + rnd.randrange(3)):
            region = regions[rnd.randrange(3)]
            code = ['RED', 'INT', 'NOR'][rnd.randrange(3)]
            lines.append((PRODUCTS[rnd.randrange(3)][0], 1 + rnd.randrange(5), f'{rnd.randrange(100, 20000) / 100:.2f}', region, code, None))
        docs.append((typ, ser, counters[(typ, ser)], date, CUSTOMERS[rnd.randrange(4)][0], 'N', lines))
    w = W()
    w.out.append('<?xml version="1.0" encoding="UTF-8"?>')
    w.out.append(f'<AuditFile xmlns="{NS}">')
    w.stack.append('AuditFile')
    header(w)
    master(w)
    w.open('SourceDocuments')
    sales(w, docs)
    w.close()
    w.close()
    data = w.text()
    open(out, 'w', encoding='utf-8', newline='\n').write(data)
    print(f'{out}: {len(data.encode()) / 1048576:.1f} MB, {n} invoices')


if __name__ == '__main__':
    main(sys.argv[1:])
