# ATCUD e código QR da fatura: como ler e validar, com código

*Verificado em 1 de janeiro de 2027 contra a versão 1.1 das especificações técnicas do código QR da AT (outubro de 2020) e a Portaria n.º 195/2020. Não é aconselhamento fiscal.*

Este artigo é para quem programa: faturação, leitura de faturas de fornecedores, conferência de despesas. Explica o que está dentro do código QR de uma fatura portuguesa e o que se pode confirmar só com esse texto. Cada exemplo corre com os dois ficheiros deste repositório, [`pt_fiscal_check.py`](../pt_fiscal_check.py) e [`src/pt-fiscal-check.mjs`](../src/pt-fiscal-check.mjs), sem dependências.

## As regras, em quatro linhas

- **ATCUD** é o código único do documento: o código de validação que a AT atribui à série (no mínimo 8 carateres), um hífen e o número sequencial do documento. Portaria n.º 195/2020, art. 3.º.
- Vai em todas as faturas e documentos fiscalmente relevantes, seja qual for o meio de emissão (art. 4.º n.º 1). Em 2022 foi facultativo (Despacho n.º 351/2021-XXII, alínea e)); é obrigatório desde 1 de janeiro de 2023.
- **Código QR**: obrigatório nos documentos emitidos por programas certificados (art. 6.º n.º 1) desde 1 de janeiro de 2021. Até o ATCUD ser obrigatório, o campo H levava «0».
- O conteúdo do QR está definido nas [especificações técnicas da AT](https://info.portaldasfinancas.gov.pt/pt/apoio_ao_contribuinte/Negocios/Faturacao/Regras_mecanismos_comunicacao/Comunicacao_de_series_ATCUD/Codigo_barras_bidimensional/Documents/Especificacoes_Tecnicas_Codigo_QR.pdf): campos `código:valor` separados por `*`, pela ordem de A a S.

## O que está dentro do código QR

| Campos | O que dizem | Obrigatório |
|---|---|---|
| A a H | Quem emite, quem compra, tipo, estado, data, número do documento, ATCUD | Sim, todos |
| I1 a K8 | Bases e IVA por espaço fiscal (PT, PT-AC, PT-MA), até três blocos | I1 sim; o resto se existir |
| L, M, N, O, P | Não sujeito, imposto do selo, total de impostos, total do documento, retenção | N e O sim |
| Q, R | 4 carateres da assinatura e n.º do certificado do programa | Sim |
| S | Outras informações (por exemplo, forma de pagamento) | Não |

Regras que apanham muita gente: montantes com ponto decimal e duas casas, sem separador de milhares (`1234.50`, nunca `1.234,50`); um campo sem informação não aparece (não se escreve `L:0.00`); o NIF do cliente vai sem o prefixo do país; consumidor final sem NIF é `999999990`.

## Ler um QR, campo a campo

Um café no Funchal, fatura simplificada de 14 de março de 2026: 5,00 € à taxa reduzida da Madeira (4 %) e 10,00 € à taxa normal (22 %). O NIF do emitente é inventado, com o dígito de controlo certo.

```python
import pt_fiscal_check as pfc

qr = ('A:512345678*B:999999990*C:PT*D:FS*E:N*F:20260314*G:FS M2026/154*H:JJ3K7PQR-154'
      '*I1:PT-MA*I3:5.00*I4:0.20*I7:10.00*I8:2.20*N:2.40*O:17.40*Q:aB3x*R:1234*S:NU;17.40')
r = pfc.check_qr(qr)
print(pfc.summary(r['issues'], 'pt'))            # Sem erros
for code, pt, en, value, meaning_pt, meaning_en in r['named']:
    print(code, pt, value, meaning_pt)
```

```
A   NIF do emitente                    512345678      Pessoa coletiva (NIPC)
B   NIF do adquirente                  999999990      Consumidor final (sem NIF)
D   Tipo de documento                  FS             Fatura simplificada
F   Data do documento                  20260314       14/03/2026
G   Identificação única do documento   FS M2026/154   Número sequencial 154
H   ATCUD                              JJ3K7PQR-154   Código da série JJ3K7PQR, documento 154
I1  Espaço fiscal                      PT-MA          Madeira
...
```

O mesmo em JavaScript (Node 18+ ou no navegador):

```js
import { checkQr, summary } from './src/pt-fiscal-check.mjs';

const r = checkQr(qr);
console.log(summary(r.issues, 'pt'));            // Sem erros
console.log(r.totals);                           // { vat: '2.40', n_expected: '2.40', o_expected: '17.40', ... }
```

No navegador, sem instalar nada:

```html
<script type="module">
  import { checkQr } from 'https://cdn.jsdelivr.net/gh/TheW2Collective/pt-fiscal-check@v1.0.0/src/pt-fiscal-check.mjs';
</script>
```

## O que se confirma só com o texto do QR

1. **Os NIF.** Dígito de controlo com pesos 9 a 2, módulo 11 (resto 0 ou 1 dá 0); o primeiro algarismo diz o tipo (Decreto-Lei n.º 14/2013, art. 4.º e 6.º). O B só é verificado como NIF quando C é `PT`.
2. **O ATCUD bate com o documento.** O número depois do hífen tem de ser o número sequencial de G (art. 3.º n.º 3 da Portaria).

   ```python
   r = pfc.check_qr(qr.replace('H:JJ3K7PQR-154', 'H:JJ3K7PQR-155'))
   # erro: H: o número no ATCUD (155) não é o número do documento (154).
   ```

3. **Os totais somam.** N = IVA de todos os blocos + M; O = todas as bases + L + N. As sete faturas de exemplo da AT cumprem as duas somas ao cêntimo. Um ou dois cêntimos de diferença dão aviso (arredondamentos por linha); mais do que isso dá erro.
4. **A taxa de IVA era a dessa região nessa data.** Só aviso, com tolerância de 0,05 € ou 0,1 % da base. Na Madeira a taxa reduzida passou de 5 % para 4 % a 1 de outubro de 2024 (Ofício Circulado n.º 25045/2024).

   ```python
   r = pfc.check_qr(qr.replace('I8:2.20*N:2.40*O:17.40', 'I8:2.30*N:2.50*O:17.50'))
   # aviso: I8: 2.30 € de IVA sobre 10.00 € dá 23.0 %; a taxa normal na Madeira nessa data era 22 % (2.20 €).
   ```

5. **Forma de cada campo.** Códigos de documento e estados do SAF-T (PT) 1.04, datas reais, tamanhos máximos, ordem dos campos, códigos repetidos ou desconhecidos, algarismos que não são ASCII.

## Validar um ATCUD impresso

Na fatura impressa o ATCUD aparece como `ATCUD:JJ3K7PQR-154`, por cima do QR. Dentro do QR vai só `JJ3K7PQR-154`.

```python
pfc.check_atcud('ATCUD:JJ3K7PQR-154', doc_number='FS M2026/154')['ok']      # True
pfc.check_atcud('0', doc_date='2027-01-05')['ok']                           # False: «0» só antes de 2023
pfc.describe_nif('600084778')['pt']                                         # 'Com erro: o último algarismo devia ser 9.'
```

```js
import { checkAtcud, describeNif } from './src/pt-fiscal-check.mjs';
checkAtcud('ATCUD:JJ3K7PQR-154', { docNumber: 'FS M2026/154' }).ok;          // true
describeNif('PT 600 084 779').pt;                                           // 'Pessoa coletiva (NIPC)'
```

Na linha de comandos:

```
$ python3 pt_fiscal_check.py --pt "ATCUD:JJ3K7PQR-154"
Sem erros
$ python3 pt_fiscal_check.py --pt "ABC-154"
ERROR o código de validação tem 3 carateres; tem no mínimo 8.
1 erro
```

## O que não se consegue confirmar

- **Se a série e o código de validação existem.** Só a AT sabe que código deu a cada série. Uma fatura comunicada aparece no e-fatura de quem tem o NIF do cliente.
- **Se a assinatura é verdadeira.** O QR leva só 4 carateres do hash (campo Q); a assinatura completa está no SAF-T do emitente.
- **Se o NIF existe ou de quem é.** Um dígito de controlo certo só diz que o número está bem escrito.

## Fontes

- AT, [Especificações técnicas do código QR](https://info.portaldasfinancas.gov.pt/pt/apoio_ao_contribuinte/Negocios/Faturacao/Regras_mecanismos_comunicacao/Comunicacao_de_series_ATCUD/Codigo_barras_bidimensional/Documents/Especificacoes_Tecnicas_Codigo_QR.pdf), versão 1.1 ([em inglês](https://info.portaldasfinancas.gov.pt/en/tax-information/doing-business/invoicing-and-accounting-systems/qr-code/Documents/qr-code-technical-specifications.pdf)); [página do código QR](https://info.portaldasfinancas.gov.pt/pt/apoio_ao_contribuinte/Negocios/Faturacao/Regras_mecanismos_comunicacao/Comunicacao_de_series_ATCUD/Codigo_barras_bidimensional/Paginas/default.aspx) no Portal das Finanças.
- [Portaria n.º 195/2020](https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/legislacao/diplomas_legislativos/Documents/Portaria_195_2020.pdf), de 13 de agosto (ATCUD e código QR).
- [Decreto-Lei n.º 28/2019](https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/legislacao/diplomas_legislativos/Documents/Decreto_Lei_28_2019.pdf), art. 7.º n.º 3 e 35.º; [Comunicação de séries e ATCUD](https://info.portaldasfinancas.gov.pt/pt/apoio_ao_contribuinte/Negocios/Faturacao/Regras_mecanismos_comunicacao/Comunicacao_de_series_ATCUD/Comunicacao_Series_a_AT_e_ATCUD/Paginas/default.aspx).
- [Despacho n.º 351/2021-XXII](https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/legislacao/Despachos_SEAF/Documents/Despacho_SEAAF_351_2021_XXII.pdf) (ATCUD facultativo em 2022).
- Código do IVA, [art. 36.º](https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/codigos_tributarios/civa_rep/Pages/iva36.aspx) e [art. 40.º](https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/codigos_tributarios/civa_rep/Pages/iva40.aspx); [Ofício Circulado n.º 25045/2024](https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/legislacao/instrucoes_administrativas/Documents/Oficio_circulado_25045_2024.pdf) (taxas das regiões autónomas).
- [SAF-T (PT) 1.04_01, esquema XSD](https://info.portaldasfinancas.gov.pt/apps/saft-pt04/SAFTPT1.04_01.xsd) (tipos de documento, estados, códigos de país e de região).

Escrito por [The W2 Collective](https://thew2collective.com/), Funchal. Definições curtas de [ATCUD](https://thew2collective.com/glossario/#atcud) e [NIF](https://thew2collective.com/glossario/#nif) no nosso glossário.
