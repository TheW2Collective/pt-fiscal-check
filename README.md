# pt-fiscal-check

Portuguese invoice checks in one file each, with no dependencies: **NIF/NIPC** check digit and type, **ATCUD**, and the **AT invoice QR code** read field by field (A: to S:), with the totals and the VAT rate in force on the document date. New in 1.1: a **SAF-T (PT) 1.04_01 structural check** that reads the whole file in the browser or in Node. Every message comes in pt-PT and English. The JavaScript (`src/pt-fiscal-check.mjs`) and the Python (`pt_fiscal_check.py`) are the same engine and pass the same test file.

**Try it in your browser:** https://thew2collective.github.io/pt-fiscal-check/ (nothing is sent anywhere).

[Português abaixo](#português)

## Use

**Browser or Deno**, straight from jsDelivr:

```html
<script type="module">
  import { checkQr, summary } from 'https://cdn.jsdelivr.net/gh/TheW2Collective/pt-fiscal-check@v1.1.0/src/pt-fiscal-check.mjs';
  const r = checkQr('A:512345678*B:999999990*C:PT*D:FS*E:N*F:20260314*G:FS M2026/154*H:JJ3K7PQR-154*I1:PT-MA*I3:5.00*I4:0.20*I7:10.00*I8:2.20*N:2.40*O:17.40*Q:aB3x*R:1234*S:NU;17.40');
  console.log(summary(r.issues, 'en'));   // "No errors"
</script>
```

**Node 18+:** copy `src/pt-fiscal-check.mjs` into your project, or `npm install github:TheW2Collective/pt-fiscal-check#v1.1.0`, then `import { checkQr } from 'pt-fiscal-check'`.

**Python 3.9+:** copy `pt_fiscal_check.py`.

```python
import pt_fiscal_check as pfc
r = pfc.check_qr(qr_text)
r['ok'], pfc.summary(r['issues'], 'en')          # (True, 'No errors')
pfc.check_atcud('ATCUD:JJ3K7PQR-154', doc_number='FS M2026/154')['ok']   # True
pfc.describe_nif('PT 600 084 779')['en']         # 'Company or other entity (NIPC)'
```

Command line: `python3 pt_fiscal_check.py [--pt] [--json] "<QR text, NIF or ATCUD>"` (exit code 1 when there is an error).

## What it checks

| Part | Rules |
|---|---|
| NIF / NIPC | 9 ASCII digits; check digit with weights 9 to 2, modulo 11; type from the first digits (Decreto-Lei 14/2013, art. 4.º and 6.º): individual, non-resident (45), number given by the AT (7), company or other entity |
| ATCUD | Series validation code of at least 8 characters, a hyphen, the sequential number; the number must be the document's (Portaria 195/2020, art. 3.º); "0" only before 2023; "ATCUD:" belongs on paper, not inside the QR |
| QR, shape | Every code A to S, in the AT order, no duplicates or unknown codes, maximum sizes, required fields (A to H, I1, N, O, Q, R), no spaces around values, ASCII digits only |
| QR, values | SAF-T (PT) 1.04 document types and the statuses each allows; real dates; ISO country and tax region codes (PT, PT-AC, PT-MA); amounts as `1234.50` |
| QR, sums | N = all VAT + stamp duty; O = all bases + not subject + N (1 or 2 cents off is a warning, more is an error) |
| QR, rates | VAT at the region's rate on the document date (mainland 6/13/23; Madeira 4/12/22, reduced 5 % until 30 Sep 2024; Azores 4/9/16 from 1 Jul 2021); a warning, never an error |
| Simplified invoices | The art. 40.º limits of the VAT Code (1 000 € retail to consumers, 100 € otherwise, any amount for art. 53.º exempt sellers) |
| `checklist()` | What CIVA art. 36.º, 40.º and Portaria 195/2020 ask an invoice, simplified invoice or credit/debit note to show, each missing item with its article |

## Limits

- A right check digit means a NIF is correctly written, not that it exists or whose it is. For EU VAT numbers, use VIES.
- Only the AT knows whether a series validation code is real and the full signature is not in the QR (field Q has 4 characters of it). An invoice that was reported shows in the buyer's e-fatura.
- Rates are warnings because an invoice can mix lines and round per line. Zero-rated and exempt lines go in I2/J2/K2 and are not rate-checked. This is not tax advice.

## Check the structure of a SAF-T (PT) file

**Structural check, not AT validation.** `src/saft-check.mjs` reads a SAF-T (PT) 1.04_01 file as a stream (no DOM, so a 50 MB file is fine) and lists what is wrong, element by element, with an XPath-like location, the line number and a message in pt-PT and English. In the [playground](https://thew2collective.github.io/pt-fiscal-check/) (SAF-T tab) the file is read in your browser and never uploaded. JavaScript only (browser, Deno, Node 18+); there is no Python twin yet.

```js
import { checkSaft, saftSummary } from 'https://cdn.jsdelivr.net/gh/TheW2Collective/pt-fiscal-check@v1.1.0/src/saft-check.mjs';
const r = await checkSaft(file);             // a File/Blob, bytes, a string, a ReadableStream or an async iterable
saftSummary(r, 'en');                        // "2 errors, 1 warning"
r.findings[0];   // {level: 'error', code: 'totals-gross', path: '/AuditFile/SourceDocuments/SalesInvoices/Invoice[2]/DocumentTotals/GrossTotal', line: 318, doc: 'FT A/2', pt: '…', en: '…'}
```

In Node: `checkSaft(fs.createReadStream('saft.xml'))`. The encoding comes from the XML declaration (SAF-T files are often Windows-1252).

| Part | What is checked |
|---|---|
| XSD structure | Every element against the AT's 1.04_01 XSD: allowed here, required, once only, in order; every value against its type, pattern, list, length and range; no empty fields; unique IDs and references to customers, suppliers, products and accounts that exist. The model in `src/saft-model.mjs` is generated from the official XSD by `tools/saft_model.py`. |
| XSD 1.1 assertions | The 19 `xs:assert` rules most tools skip: exemption reason and code with a 0 rate (and only then), `TaxBase` lines at price 0, tax on RC (cash VAT) receipt lines, `TaxonomyCode`/`GroupingCode` by `GroupingCategory`. |
| Header | `TaxRegistrationNumber` and a NIF-form `CompanyID` with the NIF check digit, `StartDate <= EndDate`, `FiscalYear`, `SoftwareCertificateNumber` (0 means uncertified). |
| Documents | ATCUD present and well formed, number equal to the document's, "0" only before 2023, one validation code per series; `Hash` 172 Base64 characters, or "0" only if the program is uncertified; Portuguese customer and supplier NIFs; document date inside the file's period; numbering gaps and dates out of order in a series. |
| VAT | `TaxCode` RED/INT/NOR with `TaxPercentage` against the dated table for PT, PT-AC and PT-MA (warning); ISE at 0 %; line taxes present in the `TaxTable`. |
| Totals | `NetTotal + TaxPayable = GrossTotal` per document; `NumberOfEntries`, `TotalDebit` and `TotalCredit` of SalesInvoices, WorkingDocuments and Payments against the lines (leaving out status A, and F for invoices, as Portaria 302/2016 says); `NumberOfMovementLines` and `TotalQuantityIssued`; ledger totals. |

54 check codes in all, listed with their words in `SAFT_CHECKS`. It does not verify the signature, the hash chain, whether the AT knows the series or whether `TaxPayable` matches the lines, and the AT's validator has rules of its own. Sources, dates and sha256 of the XSD and the Portaria: [docs/saft-sources.md](docs/saft-sources.md).

Tests: `tests/saft/make_saft.py` writes synthetic files only (a made-up company, the public-body NIFs already used in `tests/cases.json`, made-up hashes): 5 valid files, one per document type plus one with all four, and 47 broken variants with one fault each and the exact codes they must give. `sh tests/saft/xsd-check.sh` checks them with `xmllint --schema` against the official XSD, so the valid files are proven valid and xmllint agrees on every broken one.

## API

| JavaScript | Python | Returns |
|---|---|---|
| `checkQr(text, {today})` | `check_qr(text, today=None)` | `{ok, fields, named, issues, totals, date}`; each issue is `{level: error \| warning \| info, field, code, pt, en}` |
| `checkAtcud(value, {docNumber, docDate})` | `check_atcud(value, doc_number=None, doc_date=None)` | `{ok, code, number, meaning, issues}` |
| `checkNif(n)` | `check_nif(n)` | `[ok, code, kind]`, code `ok \| nif-format \| nif-first \| nif-check` |
| `describeNif(value)` | `describe_nif(value)` | `{ok, code, kind, value, vat_form, expected, pt, en}` |
| `checklist(kind, ticks, context)` | `checklist(kind, ticks, context)` | `{required, missing: [{key, pt, en, article}], ok}` |
| `simplifiedAllowed(total, {retailToConsumer, art53Exempt})` | `simplified_allowed(total, retail_to_consumer, art53_exempt)` | `[allowed, reason_pt, reason_en]` |
| `summary(issues, lang)`, `buildQr(fields)`, `ratesFor(region, isoDate)` | `summary`, `build_qr`, `rates_for` | helpers |

Issue codes are stable and listed in `tests/cases.json`; the words may improve.

## Tests

`node --test` and `python3 -m unittest discover -s tests` run the same `tests/cases.json`: the seven worked examples from the AT specification, 38 made-up invoices whose expected results were worked out by hand first (the arithmetic is in `tests/make_cases.py`), ATCUD, checklist and simplified-invoice cases, and NIFs that are either the specification's examples, patterned numbers made up for the tests, or the published numbers of public bodies. No private person's number is used. `tests/messages.json` holds the Python engine's exact words, so the JavaScript must match them letter for letter. GitHub Actions runs both suites on Node 18 and 22 and Python 3.9 and 3.13, plus the SAF-T files against the official XSD with xmllint.

## Sources and upkeep

Read on 1 January 2027: the AT [QR code technical specifications](https://info.portaldasfinancas.gov.pt/en/tax-information/doing-business/invoicing-and-accounting-systems/qr-code/Documents/qr-code-technical-specifications.pdf), version 1.1 (30 Oct 2020, [Portuguese](https://info.portaldasfinancas.gov.pt/pt/apoio_ao_contribuinte/Negocios/Faturacao/Regras_mecanismos_comunicacao/Comunicacao_de_series_ATCUD/Codigo_barras_bidimensional/Documents/Especificacoes_Tecnicas_Codigo_QR.pdf)); [Portaria 195/2020](https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/legislacao/diplomas_legislativos/Documents/Portaria_195_2020.pdf); [Decreto-Lei 28/2019](https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/legislacao/diplomas_legislativos/Documents/Decreto_Lei_28_2019.pdf); [Despacho 351/2021-XXII](https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/legislacao/Despachos_SEAF/Documents/Despacho_SEAAF_351_2021_XXII.pdf); VAT Code [art. 36.º](https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/codigos_tributarios/civa_rep/Pages/iva36.aspx) and [art. 40.º](https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/codigos_tributarios/civa_rep/Pages/iva40.aspx); [Ofício Circulado 25045/2024](https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/legislacao/instrucoes_administrativas/Documents/Oficio_circulado_25045_2024.pdf); the [SAF-T (PT) 1.04_01 XSD](https://info.portaldasfinancas.gov.pt/apps/saft-pt04/saftpt1.04_01.xsd).

The AT specification has been at version 1.1 since October 2020. VAT rates live in one `RATES` table per file; a new rate is a new row with its start date, plus a case in `tests/make_cases.py`. We re-read the specification and the rates every January and July.

Made by [The W2 Collective](https://thew2collective.com/), a software company in Funchal, Madeira. MIT licence.

---

## Português

Verificações de faturas portuguesas, um ficheiro por linguagem, sem dependências: dígito de controlo e tipo do **NIF/NIPC**, **ATCUD** e o **código QR da fatura** campo a campo (de A: a S:), com os totais e a taxa de IVA em vigor na data do documento. Novo na 1.1: **verificação da estrutura do ficheiro SAF-T (PT) 1.04_01**, no navegador ou em Node. Todas as mensagens vêm em português e em inglês. O JavaScript (`src/pt-fiscal-check.mjs`) e o Python (`pt_fiscal_check.py`) são o mesmo motor e passam o mesmo ficheiro de testes.

**Experimente no navegador:** https://thew2collective.github.io/pt-fiscal-check/ (nada é enviado).

Artigo para programadores, com exemplos que correm: [ATCUD e código QR da fatura: como ler e validar](docs/atcud-codigo-qr-fatura.md).

### Usar

```js
import { checkQr, checkAtcud, describeNif, summary } from 'https://cdn.jsdelivr.net/gh/TheW2Collective/pt-fiscal-check@v1.1.0/src/pt-fiscal-check.mjs';
summary(checkQr(textoDoQr).issues, 'pt');                         // "Sem erros" ou "1 erro, 2 avisos"
checkAtcud('ATCUD:JJ3K7PQR-154', { docNumber: 'FS M2026/154' }).ok;  // true
describeNif('600084778').pt;                                      // "Com erro: o último algarismo devia ser 9."
```

```python
import pt_fiscal_check as pfc
r = pfc.check_qr(texto_do_qr)
for i in r['issues']:
    print(i['level'], i['pt'])
```

Na linha de comandos: `python3 pt_fiscal_check.py --pt "<texto do QR, NIF ou ATCUD>"`.

### O que verifica

- **NIF/NIPC:** 9 algarismos, dígito de controlo (pesos 9 a 2, módulo 11) e tipo pelos primeiros algarismos (Decreto-Lei n.º 14/2013).
- **ATCUD:** código de validação da série com pelo menos 8 carateres, hífen e número sequencial, que tem de ser o do documento (Portaria n.º 195/2020, art. 3.º); «0» só antes de 2023.
- **Código QR:** campos e ordem da especificação da AT, tamanhos, obrigatórios, tipos e estados do SAF-T (PT), datas, espaços fiscais, montantes; N = IVA + selo; O = bases + não sujeito + N; taxa de IVA da região nessa data (só aviso); limites da fatura simplificada (CIVA art. 40.º).
- **`checklist()`:** o que os art. 36.º e 40.º do CIVA e a Portaria pedem numa fatura, fatura simplificada ou nota de crédito/débito, com o artigo de cada elemento em falta.

### Verificar a estrutura do ficheiro SAF-T (PT)

**Verificação da estrutura, não é a validação da AT.** O `src/saft-check.mjs` lê um ficheiro SAF-T (PT) 1.04_01 aos bocados (sem DOM, por isso 50 MB não são problema) e diz o que está errado, elemento a elemento, com o caminho, o número da linha e a mensagem em português e em inglês. No [playground](https://thew2collective.github.io/pt-fiscal-check/) (separador SAF-T) o ficheiro é lido no seu navegador e não é enviado.

```js
import { checkSaft, saftSummary } from 'https://cdn.jsdelivr.net/gh/TheW2Collective/pt-fiscal-check@v1.1.0/src/saft-check.mjs';
const r = await checkSaft(ficheiro);
saftSummary(r, 'pt');                          // "2 erros, 1 aviso"
for (const f of r.findings) console.log(f.level, f.path, f.pt);
```

- **Estrutura do XSD da AT:** elementos permitidos, obrigatórios, repetidos e fora de ordem; formato, lista, comprimento e intervalo de cada valor; campos vazios; identificadores repetidos e referências a clientes, fornecedores, produtos e contas que não existem.
- **As 19 regras `xs:assert` (XSD 1.1):** motivo e código de isenção com taxa 0 (e só então), linhas com `TaxBase`, imposto nas linhas dos recibos RC, `TaxonomyCode`.
- **Cabeçalho:** NIF da empresa, `StartDate` <= `EndDate`, `FiscalYear`, programa certificado.
- **Documentos:** ATCUD (presente, bem formado, número igual ao do documento, «0» só antes de 2023, um código por série), `Hash` com 172 carateres, NIF de clientes e fornecedores portugueses, data dentro do período, números em falta e datas fora de ordem numa série.
- **IVA:** taxa de RED/INT/NOR pela tabela datada do Continente, Açores e Madeira (aviso), ISE a 0 %, impostos das linhas na `TaxTable`.
- **Totais:** `NetTotal + TaxPayable = GrossTotal`; `NumberOfEntries`, `TotalDebit` e `TotalCredit` contra as linhas, sem os documentos anulados (e faturados, nas faturas), como diz a Portaria n.º 302/2016.

Não verifica a assinatura nem a cadeia de hashes, nem se a AT conhece a série; o validador da AT tem regras próprias. Fontes, datas e sha256: [docs/saft-sources.md](docs/saft-sources.md). Os testes usam só ficheiros sintéticos (5 válidos, confirmados com `xmllint` contra o XSD oficial, e 47 com um erro cada).

### Limites

Um dígito de controlo certo quer dizer que o NIF está bem escrito, não que existe nem de quem é. Se o código da série é verdadeiro só a AT sabe, e a assinatura completa não está no QR. Uma fatura comunicada aparece no e-fatura do cliente. Não é aconselhamento fiscal.

### Testes e fontes

`node --test` e `python3 -m unittest discover -s tests` correm o mesmo `tests/cases.json`: os sete exemplos da especificação da AT, 38 faturas inventadas com os resultados calculados à mão primeiro, casos de ATCUD, de requisitos e de fatura simplificada, e NIF que são exemplos da especificação, números inventados para os testes ou números publicados de entidades públicas. Nenhum número de um particular. Fontes lidas a 1 de janeiro de 2027, com as ligações na secção em inglês acima.

Feito pela [The W2 Collective](https://thew2collective.com/), empresa de software no Funchal, Madeira. Licença MIT.
