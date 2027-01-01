# SAF-T (PT) check: sources

Read on 1 January 2027. The checker (`src/saft-check.mjs`) follows these files; nothing here is from memory.

## The data structure

| What | Official URL | Read | sha256 |
|---|---|---|---|
| SAF-T (PT) XSD, version 1.04_01 (`doc:ModificationDate` 2022-05-17, targetNamespace `urn:OECD:StandardAuditFile-Tax:PT_1.04_01`) | https://info.portaldasfinancas.gov.pt/apps/saft-pt04/saftpt1.04_01.xsd (linked from the AT page [SAF-T (PT) - Versão Portuguesa](https://info.portaldasfinancas.gov.pt/pt/apoio_ao_contribuinte/Negocios/Faturacao/SAF_T_PT/SAF_T_PT_Versao_PT/Paginas/default.aspx)) | 2027-01-01, 104,696 bytes, Windows-1252 | `292c0ab4611e3f5a0cdf2abb4e62d9bd41254dc2e76a1fae4d35a8b132d79350` |
| Portaria n.º 302/2016, de 2 de dezembro: the structure notes (field by field: required, technical notes, format) | https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/legislacao/diplomas_legislativos/Documents/Portaria_302_2016.pdf | 2027-01-01, 997,225 bytes, 105 pages | `7ef94dfc0d1e8677f5c705abe301148e1cdedfb7a4305634259be095ca37a0d0` |

The XSD is not copied into this repository. `tools/saft_model.py` reads it (and refuses any file with another sha256) and writes `src/saft-model.mjs`: every element, its order, how often it may appear, and the facets of every value (pattern, list, length, range). `tests/saft/xsd-check.sh` downloads it from the URL above when it runs.

### XSD 1.1 and xmllint

The AT's XSD uses two XSD 1.1 features (`vc:minVersion="1.1"`). libxml2's `xmllint` reads XSD 1.0 only, so `tools/saft_xsd10.py` makes a copy for it with exactly two changes:

1. the 19 `<xs:assert>` rules are removed. The checker tests them itself (codes `assert-exemption-rate`, `assert-exemption-amount`, `assert-exemption-pair`, `assert-taxbase`, `assert-rc-tax`, `assert-taxonomy`);
2. the one `<xs:all>` (GeneralLedgerEntries `Lines`: DebitLine and CreditLine, each unbounded) becomes `<xs:choice maxOccurs="unbounded">`, which is a little looser.

With that copy, `xmllint --schema` accepts all 5 valid test files and agrees with `tests/saft/cases.json` on every broken file.

### Rules taken from Portaria 302/2016

- 4.1.1 to 4.1.3: SalesInvoices `NumberOfEntries` counts every document, including status A and F; `TotalDebit` and `TotalCredit` are control sums of the lines' `DebitAmount` and `CreditAmount`, leaving out documents with `InvoiceStatus` A or F.
- 4.2.1 and 4.2.2: MovementOfGoods `NumberOfMovementLines` and `TotalQuantityIssued` leave out documents with `MovementStatus` A.
- 4.3.1 to 4.3.3 (WorkingDocuments, `WorkStatus`) and 4.4.1 to 4.4.3 (Payments, `PaymentStatus`): `NumberOfEntries` counts every document; the totals leave out status A.
- 3.1 to 3.3: GeneralLedgerEntries totals are the sums of all debit and credit lines.
- 4.1.4.4 (`Hash`): the signature under Portaria 363/2010, 172 characters, or "0" when certification is not required. `HashControl` is "0" for an uncertified program.
- `ATCUD`: "0" until it was regulated. Since 1 January 2023 (Decreto-Lei 28/2019 and Portaria 195/2020, see the QR sources in the README) it is compulsory; the ATCUD rules are the same as in `checkAtcud`.
- 4.1.4.20.3 (`GrossTotal`): the document total with taxes, not reduced by withholding tax. The checker asks `GrossTotal = NetTotal + TaxPayable` to the cent.
- AT FAQ [Outras Obrigações > SAF-T PT > Questões Técnicas](https://info.portaldasfinancas.gov.pt/pt/apoio_contribuinte/questoes_frequentes/pages/faqs-00082.aspx), read 2027-01-01: "no SAF-T (PT), não podem existir campos vazios sob pena de violação do esquema de validação" (Anexo I, n.º 1, alíneas b) e d) of Portaria 302/2016). Hence `value-empty`.

## VAT rates by region

The same table as the QR check (`RATES` in `src/pt-fiscal-check.mjs`, job 862). Re-read on 1 January 2027 from the same sources:

| Region | Reduced | Intermediate | Standard | From | Source re-read today |
|---|---|---|---|---|---|
| PT (mainland) | 6 % | 13 % | 23 % | 2012-01-01 (Lei 55-A/2010) | CIVA art. 18.º n.º 1 a) to c), [AT consolidated text](https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/codigos_tributarios/civa_rep/Pages/iva18.aspx) |
| PT-AC (Azores) | 4 % | 9 % | 16 % | 2021-07-01 | [Ofício Circulado 25045/2024](https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/legislacao/instrucoes_administrativas/Documents/Oficio_circulado_25045_2024.pdf), point 1 and annex (DLR 15-A/2021/A; Despacho 194/2021-XXII) |
| PT-MA (Madeira) | 4 % | 12 % | 22 % | reduced 4 % from 2024-10-01; 12 % and 22 % since 2012-04-01 | Ofício Circulado 25045/2024, point 2 and annex (DLR 6/2024/M art. 21.º; Lei 14-A/2012) |

Ofício Circulado 25045/2024: 263,273 bytes, sha256 `94bfb6ebb07104791e8abaaf3ef488ca1761cee19f084795e94929c3a93a6048`.

Two older rows come from job 862's table and were not re-read today: Madeira's reduced rate of 5 % from 2012-04-01 to 2024-09-30 (the Ofício calls the 4 % "a nova taxa") and the Azores' 18 % standard rate before 1 July 2021 (AT QR specification v1.1, examples 1 and 7). Dates outside the table (mainland before 2012, Azores before 2019) get no rate check.

The rate check is a warning, not an error: it compares `TaxPercentage` with the rate in force on the document date or on the line's `TaxPointDate`, and stays quiet if either matches. Payments (receipts) are not rate-checked, because a cash-VAT receipt carries the rate of the invoice it pays.

## What it does not check

- That the AT would accept the file, that the series were communicated, that the ATCUD validation codes are the AT's, or that any NIF belongs to anyone.
- The Hash signature itself (it needs the producer's public key) and the chain of hashes.
- Whether `TaxPayable` matches the lines (the lines carry rates, not tax amounts, and rounding rules differ between programs).
- The AT's own validator has more rules than the XSD. This tool is a structural check, not AT validation.

## Upkeep

When the AT publishes a new XSD: download it, compare its sha256 with the one above, run `python3 tools/saft_model.py NEW.xsd --any > src/saft-model.mjs`, update `OFFICIAL_SHA256` in both tools, then `python3 tests/saft/make_saft.py`, `node --test` and `sh tests/saft/xsd-check.sh NEW.xsd`.
