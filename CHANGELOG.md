# Changelog

## 1.1.0 (1 January 2027)

- New: `src/saft-check.mjs`, a structural check of SAF-T (PT) 1.04_01 files, in the browser and in Node, with no dependencies. It reads the file as a stream (no DOM), checks every element and value against a model generated from the AT's official XSD (`src/saft-model.mjs`, by `tools/saft_model.py`), the 19 XSD 1.1 assertions, header NIF and dates, ATCUD, Hash, VAT rates by region and date, document totals and the section control totals (Portaria 302/2016). 54 check codes, each finding with a path, a line number and words in pt-PT and English. It is a structural check, not AT validation.
- New: SAF-T tab in the playground. The file is read in a Web Worker in your browser; nothing is uploaded.
- New: synthetic SAF-T test files (`tests/saft/`, made by `tests/saft/make_saft.py`): 5 valid files and 47 broken ones with one fault each. `tests/saft/xsd-check.sh` checks them with `xmllint` against the official XSD; CI runs it.
- New: `docs/saft-sources.md` with the URLs, dates and sha256 of the XSD, Portaria 302/2016 and the VAT-rate sources.
- Fixed: the README's link to the 1.04_01 XSD (the AT serves it at `saftpt1.04_01.xsd`, lower case).
- `package.json` exports `pt-fiscal-check/saft`. The NIF, ATCUD and QR engines are unchanged (JavaScript and Python).

## 1.0.0 (1 January 2027)

- First release: NIF/NIPC, ATCUD and the AT invoice QR code, in JavaScript and Python, with the playground.
