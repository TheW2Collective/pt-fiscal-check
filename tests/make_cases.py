#!/usr/bin/env python3
"""Writes tests/cases.json (and messages.json), the shared cases both test suites run (tests/test_pt_fiscal_check.py and
tests/pt-fiscal-check.test.mjs). Run: python3 tests/make_cases.py. The test suites fail if cases.json is out of date.

Every expected result was worked out by hand first (the arithmetic is in the comment above each case), starting from
the seven worked examples in the AT QR code specification v1.1. NIFs: the AT specification's own examples
(123456789, 500000000, 999999990), patterned company numbers made up here with the check digit computed by hand
(512345678, 599999993), and the published numbers of six public bodies (Portal BASE, read 1 Jan 2027). Never a
private person's number.
"""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import pt_fiscal_check as E

TODAY = '2026-12-24'
CASES = dict(nif=[], qr=[], atcud=[], checklist=[], simplified=[], totals=[], named=[])


def qr(name, text, ok, codes, today=TODAY, infos=None):
    """codes: the exact set of (level, code) for errors and warnings. infos: info codes that must be present."""
    if hasattr(today, 'isoformat'):
        today = today.isoformat()
    CASES['qr'].append(dict(name=name, text=text, today=today, ok=ok, codes=sorted([list(c) for c in codes]),
                            infos=sorted(infos or [])))


def nif(name, value, ok, code, kind=None):
    CASES['nif'].append(dict(name=name, value=value, ok=ok, code=code, kind=kind))

# ---- NIF / NIPC. Weights 9..2, modulo 11; remainder 0 or 1 -> check digit 0, else 11 - remainder.
# 123456789: 1*9+2*8+3*7+4*6+5*5+6*4+7*3+8*2 = 156, 156 mod 11 = 2, 11-2 = 9 -> valid.
nif('123456789 (AT spec example) valid, individual', '123456789', True, 'ok', 'person')
# 500000000: 5*9 = 45, 45 mod 11 = 1 (< 2) -> 0 -> valid, company.
nif('500000000 (AT spec example) valid, company', '500000000', True, 'ok', 'company')
# 512345678: 45+8+14+18+20+20+18+14 = 157, 157 mod 11 = 3, 11-3 = 8 -> valid.
nif('512345678 (made up) valid', '512345678', True, 'ok', 'company')
# 599999993: 45 + 9*(8+7+6+5+4+3+2) = 45+315 = 360, 360 mod 11 = 8, 11-8 = 3 -> valid.
nif('599999993 (made up) valid', '599999993', True, 'ok', 'company')
# 999999990: 9*44 = 396 = 36*11, r = 0 -> 0 -> valid (AT: "consumidor final").
nif('999999990 (final consumer) valid', '999999990', True, 'ok', 'company')
# 451234561: 36+40+7+12+15+16+15+12 = 153, 153 mod 11 = 10, 11-10 = 1 -> valid; "45" = non-resident (DL 14/2013 art. 4.º n.º 3).
nif('451234561 (made up) non-resident', '451234561', True, 'ok', 'nonresident')
# 700000003: 7*9 = 63, 63 mod 11 = 8, 11-8 = 3 -> valid; 7 = number given by the AT (art. 6.º n.º 3).
nif('700000003 (made up) entity given by the AT', '700000003', True, 'ok', 'entity-at')
nif('512345679 wrong check digit', '512345679', False, 'nif-check', 'company')
nif('012345678 starts with 0', '012345678', False, 'nif-first', None)
nif('12345678 only 8 digits', '12345678', False, 'nif-format', None)
nif('1234567890 ten digits', '1234567890', False, 'nif-format', None)
nif('12345678A letter', '12345678A', False, 'nif-format', None)
# Public bodies, numbers as published on Portal BASE (base.gov.pt), read 1 Jan 2027. Hand check of the first:
# 600084779: 6*9+0+0+0+8*5+4*4+7*3+7*2 = 54+40+16+21+14 = 145, 145 mod 11 = 2, 11-2 = 9 -> valid.
nif('600084779 Autoridade Tributária e Aduaneira', '600084779', True, 'ok', 'company')
# 600054128: 54+0+0+0+5*5+4*4+1*3+2*2 = 54+25+16+3+4 = 102, 102 mod 11 = 3, 11-3 = 8 -> valid.
nif('600054128 Assembleia da República', '600054128', True, 'ok', 'company')
# 502237490: 45+0+14+12+15+28+12+18 = 144, 144 mod 11 = 1 -> 0 -> valid.
nif('502237490 Instituto Nacional de Estatística', '502237490', True, 'ok', 'company')
# 500792771: 45+0+0+42+45+8+21+14 = 175, 175 mod 11 = 10, 11-10 = 1 -> valid.
nif('500792771 Banco de Portugal', '500792771', True, 'ok', 'company')
# 511217315: 45+8+7+12+5+28+9+2 = 116, 116 mod 11 = 6, 11-6 = 5 -> valid.
nif('511217315 Câmara Municipal do Funchal', '511217315', True, 'ok', 'company')
# 671001230: 54+56+7+0+0+4+6+6 = 133, 133 mod 11 = 1 -> 0 -> valid.
nif('671001230 Tribunal Administrativo e Fiscal do Funchal', '671001230', True, 'ok', 'company')
nif('600084778 AT number with the last digit changed', '600084778', False, 'nif-check', 'company')

# describe_nif / describeNif: cleaning and the expected digit.
CASES['describe'] = [
    dict(name='VAT form with spaces', value='PT 600 084 779', ok=True, code='ok', vat_form=True, expected=None, en='Company or other entity (NIPC)'),
    dict(name='dots and hyphens', value='600.084-779', ok=True, code='ok', vat_form=False, expected=None, en='Company or other entity (NIPC)'),
    dict(name='wrong last digit names the right one', value='600084778', ok=False, code='nif-check', vat_form=False, expected=9,
         en='Has an error: the last digit should be 9.'),
]

# ---- The seven AT examples (spec v1.1 section 5): all must pass with no error and no warning.
AT = {
    'AT ex.1 invoice, 3 regions': 'A:123456789*B:999999990*C:PT*D:FT*E:N*F:20191231*G:FT AB2019/0035*H:CSDF7T5H-0035*I1:PT*I2:12000.00*I3:15000.00*I4:900.00*I5:50000.00*I6:6500.00*I7:80000.00*I8:18400.00*J1:PT-AC*J2:10000.00*J3:25000.56*J4:1000.02*J5:75000.00*J6:6750.00*J7:100000.00*J8:18000.00*K1:PT-MA*K2:5000.00*K3:12500.00*K4:625.00*K5:25000.00*K6:3000.00*K7:40000.00*K8:8800.00*L:100.00*M:25.00*N:64000.02*O:513600.58*P:100.00*Q:kLp0*R:9999*S:TB;PT00000000000000000000000;513500.58',
    'AT ex.2 simplified invoice': 'A:123456789*B:999999990*C:PT*D:FS*E:N*F:20190812*G:FS CDVF/12345*H:CDF7T5HD-12345*I1:PT*I7:0.65*I8:0.15*N:0.15*O:0.80*Q:YhGV*R:9999*S:NU;0.80',
    'AT ex.3 pro forma': 'A:500000000*B:123456789*C:PT*D:PF*E:N*F:20190123*G:PF G2019CB/145789*H:HB6FT7RV-145789*I1:PT*I2:12345.34*I3:12532.65*I4:751.96*I5:52789.00*I6:6862.57*I7:32425.69*I8:7457.91*N:15072.44*O:125165.12*Q:r/fY*R:9999',
    'AT ex.4 transport document': 'A:500000000*B:123456789*C:PT*D:GT*E:N*F:20190720*G:GT G234CB/50987*H:GTVX4Y8B-50987*I1:0*N:0.00*O:0.00*Q:5uIg*R:9999',
    'AT ex.5 French VAT': 'A:123456789*B:4443332215*C:FR*D:FT*E:N*F:20190526*G:ABC BNH/4561*H:DK5ZJ2HN-4561*I1:FR*I7:100.00*I8:20.00*N:20.00*O:120.00*Q:YJRE*R:9999',
    'AT ex.6 tax-only debit note, Madeira': 'A:123456789*B:500000000*C:PT*D:ND*E:N*F:20190216*G:M1F KLG/6145*H:RQD8L6DG-6145*I1:PT-MA*I6:26.50*N:26.50*O:26.50*Q:h1rB*R:9999',
    'AT ex.7 margin scheme, Azores': 'A:500000000*B:123456789*C:PT*D:FT*E:N*F:20191124*G:NF 19A/789145*H:JL9DS4TT-789145*I1:PT-AC*I7:50.00*I8:9.00*L:1000.00*N:9.00*O:1059.00*Q:d8/K*R:9999',
}
# Hand check of ex.1: bases 12000+15000+50000+80000 + 10000+25000.56+75000+100000 + 5000+12500+25000+40000 = 449500.56;
# + L 100.00 = 449600.56; VAT 900+6500+18400 + 1000.02+6750+18000 + 625+3000+8800 = 63975.02; + M 25.00 = N 64000.02 (ok);
# 449600.56 + 64000.02 = 513600.58 = O (ok). Rates 2019: PT 6/13/23, PT-AC 4/9/18, PT-MA 5/12/22: 15000*6% = 900,
# 25000.56*4% = 1000.02, 12500*5% = 625, 40000*22% = 8800 ... all exact.
for name, text in AT.items():
    r = qr(name, text, True, set(), infos={'pre-qr'})
CASES['totals'].append(dict(name='AT ex.1 totals: VAT 63975.02, N expected 64000.02, O expected 513600.58',
                           text=AT['AT ex.1 invoice, 3 regions'], today=TODAY,
                           totals=dict(vat='63975.02', n_expected='64000.02', o_expected='513600.58')))
CASES['named'].append(dict(name='AT ex.1 named fields: K1 reads "Madeira", D reads "Invoice"',
                           text=AT['AT ex.1 invoice, 3 regions'], today=TODAY, expect={'K1': 'Madeira', 'D': 'Invoice', 'A': 'Individual'}))
# The PDF's own copy of ex.4 has "A: 500000000" with a space after each colon: readable, but flagged.
qr('AT ex.4 as printed (spaces after colons) -> warnings only', 'A: 500000000*B: 123456789*C: PT*D: GT*E: N*F: 20190720*G: GT G234CB/50987*H: GTVX4Y8B-50987*I1: 0*N: 0.00*O: 0.00*Q: 5uIg*R: 9999',
   True, {('warning', 'spaces')})

# ---- Made-up Madeira cases, 2026.
# M1. Cafe in Funchal, simplified invoice 14 Mar 2026: 5.00 at the reduced rate (4 %) -> 0.20; 10.00 at the standard
# rate (22 %) -> 2.20. N = 0.20 + 2.20 = 2.40; O = 5.00 + 10.00 + 2.40 = 17.40.
M1 = dict(A='512345678', B='999999990', C='PT', D='FS', E='N', F='20260314', G='FS M2026/154', H='JJ3K7PQR-154',
          I1='PT-MA', I3='5.00', I4='0.20', I7='10.00', I8='2.20', N='2.40', O='17.40', Q='aB3x', R='1234', S='NU;17.40')
qr('M1 Madeira cafe, 4 % and 22 %, all correct', E.build_qr(M1), True, set())
# M2. Same, but the till used the mainland 23 %: 10.00 * 23 % = 2.30; N 2.50; O 17.50. Sums agree, so no error;
# 2.30 vs 2.20 is 0.10 over a 0.05 tolerance -> warning "rate".
qr('M2 mainland 23 % on a Madeira invoice -> rate warning', E.build_qr({**M1, 'I8': '2.30', 'N': '2.50', 'O': '17.50'}), True, {('warning', 'rate')})
# M3. N typed as 2.50 while VAT is 2.40 (O = 15.00 + 2.50 = 17.50 is consistent with N) -> error on N only.
qr('M3 total taxes do not add up -> N error', E.build_qr({**M1, 'N': '2.50', 'O': '17.50'}), False, {('error', 'n-sum')})
# M4. O = 17.41: one cent over -> warning (rounding), not error.
qr('M4 total one cent off -> warning', E.build_qr({**M1, 'O': '17.41'}), True, {('warning', 'o-sum')})
# M5. O = 18.40: one euro over -> error.
qr('M5 total one euro off -> error', E.build_qr({**M1, 'O': '18.40'}), False, {('error', 'o-sum')})
# M6. ATCUD ends in 155 but the document is 154 -> error.
qr('M6 ATCUD number is not the document number', E.build_qr({**M1, 'H': 'JJ3K7PQR-155'}), False, {('error', 'atcud-seq')})
# M7. ATCUD "0" on a 2026 document -> error; on a 2022 document -> info only (Despacho 351/2021-XXII).
qr('M7a ATCUD "0" in 2026 -> error', E.build_qr({**M1, 'H': '0'}), False, {('error', 'atcud-zero')})
qr('M7b ATCUD "0" in 2022 -> accepted', E.build_qr({**M1, 'H': '0', 'F': '20220610', 'G': 'FS M2022/154', 'I4': '0.25', 'N': '2.45', 'O': '17.45'}),
   True, set(), infos={'atcud-zero-ok'})
# (M7b: 2022, Madeira reduced was 5 %: 5.00 * 5 % = 0.25; N = 0.25 + 2.20 = 2.45; O = 15.00 + 2.45 = 17.45.)
# M8. "ATCUD:" label copied into H -> error; validation code of 3 characters -> error.
qr('M8a "ATCUD:" inside H', E.build_qr({**M1, 'H': 'ATCUD:JJ3K7PQR-154'}), False, {('error', 'atcud-label')})
qr('M8b validation code too short', E.build_qr({**M1, 'H': 'ABC-154'}), False, {('error', 'atcud-short')})
# M9. Issuer NIF with a wrong last digit.
qr('M9 issuer NIF fails the check digit', E.build_qr({**M1, 'A': '512345679'}), False, {('error', 'nif-check')})
# M10. Buyer is a Portuguese company with a mistyped NIF.
qr('M10 buyer NIF fails', E.build_qr({**M1, 'B': '599999994'}), False, {('error', 'nif-check')})
# M11. Spanish buyer written with the ES prefix -> warning (the AT asks for no prefix).
qr('M11 foreign buyer number with country prefix', E.build_qr({**M1, 'B': 'ESB12345678', 'C': 'ES'}), True, {('warning', 'prefix')})
# M12. Missing Q (hash characters) -> error.
m = dict(M1); del m['Q']
qr('M12 required field Q missing', E.build_qr(m), False, {('error', 'missing')})
# M13. Comma decimal "10,00" in I7 -> money error. The sums then skip I7: N 2.40 still equals VAT 2.40; O expected
# 5.00 + 2.40 = 7.40 vs 17.40 -> O error too.
qr('M13 comma as decimal separator', E.build_qr({**M1, 'I7': '10,00'}), False, {('error', 'money'), ('error', 'o-sum')})
# M14. Region "PT-MD" is not a region -> error (and its amounts are not rate-checked).
qr('M14 wrong region code', E.build_qr({**M1, 'I1': 'PT-MD'}), False, {('error', 'region')})
# M15. B before A -> order error.
qr('M15 fields out of order', 'B:999999990*A:512345678*' + E.build_qr({k: v for k, v in M1.items() if k not in 'AB'}), False, {('error', 'order')})
# M16. Unknown code T and a duplicate C.
qr('M16 unknown code', E.build_qr(M1) + '*T:1', False, {('error', 'unknown')})
# (the second C is dropped, so the order check still sees A, B, C, D ...)
qr('M17 duplicate field', E.build_qr(M1).replace('*C:PT*', '*C:PT*C:PT*'), False, {('error', 'duplicate')})
# M18. Status T ("on behalf of third parties") exists only for transport documents, not for FS.
qr('M18 status T on an invoice', E.build_qr({**M1, 'E': 'T'}), False, {('error', 'status')})
# M19. A reader app wrapped the text over three lines -> joined, same result as M1.
t = E.build_qr(M1)
qr('M19 line breaks in the paste are ignored', t[:40] + '\n' + t[40:90] + '\r\n' + t[90:], True, set())
# M20. Madeira reduced rate change on 1 Oct 2024 (Ofício Circulado 25045/2024): 100.00 at 5 % = 5.00.
# Dated 15 Sep 2024 -> fine; dated 15 Oct 2024 -> 4 % expected (4.00), 5.00 is 1.00 over -> warning.
M20 = dict(A='599999993', B='500000000', C='PT', D='FT', E='N', F='20240915', G='FT A2024/88', H='KQ2W8ZX4-88', I1='PT-MA',
           I3='100.00', I4='5.00', N='5.00', O='105.00', Q='Zz9+', R='321')
qr('M20a Madeira 5 % before 1 Oct 2024', E.build_qr(M20), True, set())
qr('M20b Madeira 5 % after 1 Oct 2024 -> warning', E.build_qr({**M20, 'F': '20241015'}), True, {('warning', 'rate')})
# M21. Simplified invoice of 1 220.00 (1000.00 + 22 % = 220.00) -> over 1000 € -> warning (art. 40.º n.º 1).
qr('M21 simplified invoice over 1000 €',
   E.build_qr({k: v for k, v in {**M1, 'I7': '1000.00', 'I8': '220.00', 'N': '220.00', 'O': '1220.00'}.items() if k not in ('I3', 'I4')}),
   True, {('warning', 'fs-limit')})
# M22. Simplified invoice of 250.00 + 22 % = 305.00 -> info (retail or art. 53 only), no warning.
qr('M22 simplified invoice 305 € -> info only',
   E.build_qr({k: v for k, v in {**M1, 'I7': '250.00', 'I8': '55.00', 'N': '55.00', 'O': '305.00'}.items() if k not in ('I3', 'I4')}),
   True, set(), infos={'fs-retail'})
# M23. Invoice with stamp duty: rent of equipment 200.00 at 22 % = 44.00; stamp duty M 8.00; N = 44.00 + 8.00 = 52.00;
# O = 200.00 + 52.00 = 252.00. Withholding P 50.00 does not enter O.
M23 = dict(A='512345678', B='599999993', C='PT', D='FT', E='N', F='20261201', G='FT A2026/7', H='PL4M2N8Q-7', I1='PT-MA',
           I7='200.00', I8='44.00', M='8.00', N='52.00', O='252.00', P='50.00', Q='Qw/e', R='1234')
qr('M23 stamp duty and withholding', E.build_qr(M23), True, set())
qr('M24 withholding larger than the total', E.build_qr({**M23, 'P': '300.00'}), True, {('warning', 'withholding')})
# M25. Invoice (FT) with VAT and no base -> warning (only a debit note may do that, AT example 6).
qr('M25 VAT with no base on an invoice', E.build_qr({**{k: v for k, v in M23.items() if k != 'I7'}, 'O': '52.00'}), True, {('warning', 'base-missing')})
# M26. I1:0 (no VAT shown) together with bases -> error.
qr('M26 I1:0 with amounts', E.build_qr({**M23, 'I1': '0'}), False, {('error', 'region-zero')})
# M27. Document dated in the future (25 Dec 2026 vs today 24 Dec) -> warning.
qr('M27 future date', E.build_qr({**M23, 'F': '20261225'}), True, {('warning', 'future')})
# M28. Document number without the "TYPE SERIES/NUMBER" shape -> G error (and the ATCUD is not compared).
qr('M28 bad document number', E.build_qr({**M23, 'G': 'FT-A2026-7'}), False, {('error', 'docno')})
# M29. Two blocks for the same region -> error.
qr('M29 same region twice', E.build_qr({**M23, 'J1': 'PT-MA', 'J7': '10.00', 'J8': '2.20', 'N': '54.20', 'O': '264.20'}), False, {('error', 'region-dup')})
# M30. Empty paste.
qr('M30 empty paste', '   ', False, {('error', 'empty')})
# M31. Thousands separator "1.000,00" style amount in O -> money error; with O unusable there is no O sum check.
qr('M31 thousands separator', E.build_qr({**M23, 'O': '1,252.00'}), False, {('error', 'money')})

# ---- Checklist mode.

# ---- Fixes after the independent review (24 Dec 2026).
# R1. N one cent off (VAT 2.40, N 2.41, O 17.41 consistent with N) -> warning, not error.
qr('R1 total taxes one cent off -> warning', E.build_qr({**M1, 'N': '2.41', 'O': '17.41'}), True, {('warning', 'n-sum')})
# R2. Non-ASCII digits are not digits for the AT (fullwidth NIF, Arabic-Indic date).
qr('R2a fullwidth digits in the NIF', E.build_qr({**M1, 'A': '\uff15\uff11\uff12\uff13\uff14\uff15\uff16\uff17\uff18'}), False, {('error', 'nif-format')})
qr('R2b Arabic-Indic digits in the date', E.build_qr({**M1, 'F': '\u0662\u0660\u0662\u0666\u0660\u0663\u0661\u0664'}), False, {('error', 'date')})
# R3. Simplified invoice of 305.00 to a Portuguese company (B 500000000) -> warning (art. 40.º n.º 1 a) is for consumers).
qr('R3 simplified invoice 305 € to a company',
   E.build_qr({k: v for k, v in {**M1, 'B': '500000000', 'I7': '250.00', 'I8': '55.00', 'N': '55.00', 'O': '305.00'}.items() if k not in ('I3', 'I4')}),
   True, {('warning', 'fs-business')})
ALL_INV = ['date', 'number', 'seller_name', 'seller_nif', 'buyer_name', 'buyer_nif', 'goods', 'net_price', 'vat_rates', 'atcud', 'qr']

# ---- ATCUD on its own (Portaria 195/2020 art. 3.º: series validation code of at least 8 characters, "-", sequential number).
def atcud(name, value, ok, codes, doc_number=None, doc_date='2026-03-14', code=None, number=None, infos=None):
    CASES['atcud'].append(dict(name=name, value=value, doc_number=doc_number, doc_date=doc_date, ok=ok,
                               codes=sorted([list(c) for c in codes]), infos=sorted(infos or []), code=code, number=number))

atcud('A1 well formed, matches the document', 'JJ3K7PQR-154', True, set(), doc_number='FS M2026/154', code='JJ3K7PQR', number='154')
atcud('A2 as printed, with "ATCUD:"', 'ATCUD:JJ3K7PQR-154', True, set(), doc_number='154', code='JJ3K7PQR', number='154')
atcud('A3 number is not the document number', 'JJ3K7PQR-155', False, {('error', 'atcud-seq')}, doc_number='154', code='JJ3K7PQR', number='155')
atcud('A4 leading zero only -> warning', 'JJ3K7PQR-0154', True, {('warning', 'atcud-seq')}, doc_number='154', code='JJ3K7PQR', number='0154')
atcud('A5 "0" in 2022 -> accepted', '0', True, set(), doc_date='2022-06-10', infos=['atcud-zero-ok'])
atcud('A6 "0" in 2027 -> error', '0', False, {('error', 'atcud-zero')}, doc_date='20270101')
atcud('A7 validation code of 3 characters', 'ABC-154', False, {('error', 'atcud-short')}, code='ABC', number='154')
atcud('A8 no hyphen', 'JJ3K7PQR154', False, {('error', 'atcud-format')})
atcud('A9 empty', '  ', False, {('error', 'empty')})
atcud('A10 document number in the wrong shape', 'JJ3K7PQR-154', False, {('error', 'docno')}, doc_number='FT-A-154', code='JJ3K7PQR', number='154')
atcud('A11 AT spec example 1', 'CSDF7T5H-0035', True, set(), doc_number='FT AB2019/0035', doc_date='2019-12-31', code='CSDF7T5H', number='0035')

# ---- Checklist mode. missing: the exact list of missing keys, in order; articles: their articles, when checked.
def cl(name, kind, ticks, context, missing, articles=None, required_has=(), required_lacks=()):
    CASES['checklist'].append(dict(name=name, kind=kind, ticks=list(ticks), context=context, missing=missing, articles=articles,
                                   required_has=list(required_has), required_lacks=list(required_lacks)))

SIMPLE = ['date', 'number', 'seller_name', 'seller_nif', 'goods', 'net_price', 'vat_rates', 'atcud', 'qr']
cl('C1 B2B invoice without the buyer NIF -> art. 36.º n.º 5 a)', 'invoice', [k for k in ALL_INV if k != 'buyer_nif'], dict(buyer_business=True),
   ['buyer_nif'], ['CIVA art. 36.º n.º 5 a)'])
cl('C2 consumer invoice with no VAT, no reason given -> art. 36.º n.º 5 e) only', 'invoice',
   ['date', 'number', 'seller_name', 'seller_nif', 'goods', 'net_price', 'atcud', 'qr'], dict(no_vat=True), ['exempt_reason'], required_lacks=['vat_rates'])
cl('C3 reverse charge needs "IVA - autoliquidação"', 'invoice', ALL_INV, dict(buyer_business=True, reverse_charge=True), ['reverse_charge'])
cl('C4 simplified invoice to a consumer, complete', 'simplified', SIMPLE, {}, [], required_lacks=['buyer_name'])
cl('C5 consumer asked for the NIF -> art. 40.º n.º 3', 'simplified', SIMPLE, dict(buyer_asked_nif=True), ['buyer_nif_asked'], ['CIVA art. 40.º n.º 3'])
cl('C6 credit note without the invoice reference -> art. 36.º n.º 6', 'correction',
   ['date', 'number', 'seller_name', 'seller_nif', 'buyer_name', 'buyer_nif', 'changes', 'atcud', 'qr'], {}, ['invoice_ref'])
cl('C7 pre-printed invoice book: ATCUD still required, QR not', 'invoice',
   ['date', 'number', 'seller_name', 'seller_nif', 'goods', 'net_price', 'vat_rates'], dict(certified_software=False), ['atcud'], required_lacks=['qr'])
cl('C8 two VAT rates: split per rate required', 'invoice', ALL_INV + ['supply_date'],
   dict(buyer_business=True, several_rates=True, supply_date_differs=True), ['per_rate'])
cl('R4 credit note to a consumer is complete without buyer details', 'correction',
   ['date', 'number', 'seller_name', 'seller_nif', 'invoice_ref', 'changes', 'atcud', 'qr'], {}, [], required_lacks=['buyer_nif'])
cl('R5 credit note to a company needs the buyer name and NIF', 'correction',
   ['date', 'number', 'seller_name', 'seller_nif', 'invoice_ref', 'changes', 'atcud', 'qr'], dict(buyer_business=True), ['buyer_name', 'buyer_nif'])

# ---- When may a simplified invoice be used (art. 40.º n.º 1)?
CASES['simplified'] = [
    dict(name='S1 retail sale to a consumer, 150 € -> allowed', total=150, retail_to_consumer=True, art53_exempt=False, allowed=True),
    dict(name='S2 service of 150 € -> not allowed', total=150, retail_to_consumer=False, art53_exempt=False, allowed=False),
    dict(name='S3 art. 53 exempt seller, 5000 € -> allowed', total=5000, retail_to_consumer=False, art53_exempt=True, allowed=True),
    dict(name='S4 exactly 100 € -> allowed', total=100, retail_to_consumer=False, art53_exempt=False, allowed=True),
    dict(name='S5 retail sale of 1000.01 € -> not allowed', total='1000.01', retail_to_consumer=True, art53_exempt=False, allowed=False),
]


def render():
    return json.dumps(CASES, ensure_ascii=False, indent=1, sort_keys=True) + '\n'


def render_messages():
    """messages.json: the Python engine's exact words for every QR case, so the JavaScript port is held to them too."""
    out = []
    for c in CASES['qr']:
        r = E.check_qr(c['text'], today=E._as_date(c['today']))
        out.append(dict(name=c['name'], text=c['text'], today=c['today'],
                        issues=[[i['level'], i['field'], i['code'], i['pt'], i['en']] for i in r['issues']],
                        named=[list(x) for x in r['named']]))
    return json.dumps(out, ensure_ascii=False, indent=1) + '\n'


if __name__ == '__main__':
    with open(os.path.join(HERE, 'cases.json'), 'w', encoding='utf-8', newline='\n') as f:
        f.write(render())
    with open(os.path.join(HERE, 'messages.json'), 'w', encoding='utf-8', newline='\n') as f:
        f.write(render_messages())
    print({k: len(v) for k, v in CASES.items()})
