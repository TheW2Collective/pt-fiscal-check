#!/usr/bin/env python3
"""Python test suite (as sets of (level, code), like the AT examples were checked): python3 -m unittest discover -s tests   (or python3 tests/test_pt_fiscal_check.py)
Runs every case in tests/cases.json; tests/pt-fiscal-check.test.mjs runs the same file against the JavaScript engine."""
import json, os, sys, unittest
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)
import pt_fiscal_check as E
import make_cases

with open(os.path.join(HERE, 'cases.json'), encoding='utf-8') as f:
    CASES = json.load(f)


def levels(issues):
    return sorted(list(x) for x in {(i['level'], i['code']) for i in issues if i['level'] != 'info'}), sorted({i['code'] for i in issues if i['level'] == 'info'})


class Cases(unittest.TestCase):
    def test_cases_file_is_current(self):
        with open(os.path.join(HERE, 'cases.json'), encoding='utf-8') as f:
            self.assertEqual(f.read(), make_cases.render(), 'run python3 tests/make_cases.py')
        with open(os.path.join(HERE, 'messages.json'), encoding='utf-8') as f:
            self.assertEqual(f.read(), make_cases.render_messages(), 'run python3 tests/make_cases.py')

    def test_nif(self):
        for c in CASES['nif']:
            with self.subTest(c['name']):
                self.assertEqual(list(E.check_nif(c['value'])), [c['ok'], c['code'], c['kind']])

    def test_describe_nif(self):
        for c in CASES['describe']:
            with self.subTest(c['name']):
                r = E.describe_nif(c['value'])
                for k in ('ok', 'code', 'vat_form', 'expected', 'en'):
                    self.assertEqual(r[k], c[k], k)

    def test_qr(self):
        for c in CASES['qr']:
            with self.subTest(c['name']):
                r = E.check_qr(c['text'], today=E._as_date(c['today']))
                got, infos = levels(r['issues'])
                self.assertEqual(r['ok'], c['ok'])
                self.assertEqual(got, c['codes'])
                self.assertTrue(set(c['infos']) <= set(infos), infos)

    def test_totals_and_names(self):
        for c in CASES['totals']:
            r = E.check_qr(c['text'], today=E._as_date(c['today']))
            for k, v in c['totals'].items():
                self.assertEqual(str(r['totals'][k]), v, k)
        for c in CASES['named']:
            r = E.check_qr(c['text'], today=E._as_date(c['today']))
            named = {x[0]: x[5] for x in r['named']}
            for k, v in c['expect'].items():
                self.assertEqual(named[k], v, k)

    def test_atcud(self):
        for c in CASES['atcud']:
            with self.subTest(c['name']):
                r = E.check_atcud(c['value'], doc_number=c['doc_number'], doc_date=c['doc_date'])
                got, infos = levels(r['issues'])
                self.assertEqual(r['ok'], c['ok'])
                self.assertEqual(got, c['codes'])
                self.assertTrue(set(c['infos']) <= set(infos), infos)
                self.assertEqual((r['code'], r['number']), (c['code'], c['number']))

    def test_checklist(self):
        for c in CASES['checklist']:
            with self.subTest(c['name']):
                r = E.checklist(c['kind'], c['ticks'], c['context'])
                self.assertEqual([m['key'] for m in r['missing']], c['missing'])
                self.assertEqual(r['ok'], not c['missing'])
                if c['articles'] is not None:
                    self.assertEqual([m['article'] for m in r['missing']], c['articles'])
                for k in c['required_has']:
                    self.assertIn(k, r['required'])
                for k in c['required_lacks']:
                    self.assertNotIn(k, r['required'])

    def test_simplified(self):
        for c in CASES['simplified']:
            with self.subTest(c['name']):
                r = E.simplified_allowed(c['total'], retail_to_consumer=c['retail_to_consumer'], art53_exempt=c['art53_exempt'])
                self.assertEqual(r[0], c['allowed'])

    def test_every_message_in_both_languages(self):
        for c in CASES['qr']:
            for i in E.check_qr(c['text'], today=E._as_date(c['today']))['issues']:
                self.assertTrue(i['pt'] and i['en'] and i['pt'] != i['en'] or i['code'] == 'spaces', i)


if __name__ == '__main__':
    unittest.main(verbosity=1)
