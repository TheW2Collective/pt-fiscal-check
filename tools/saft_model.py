#!/usr/bin/env python3
"""Turn the AT's SAF-T (PT) 1.04_01 XSD into src/saft-model.mjs, the compact content model the checker uses.

Usage: python3 tools/saft_model.py path/to/SAFTPT1.04_01.xsd > src/saft-model.mjs

Standard library only. The XSD itself is not kept in this repository; docs/saft-sources.md gives its official URL
and sha256, and this script refuses any other file unless --any is given.
"""
import hashlib
import json
import re
import sys
import xml.etree.ElementTree as ET

XS = '{http://www.w3.org/2001/XMLSchema}'
OFFICIAL_SHA256 = '292c0ab4611e3f5a0cdf2abb4e62d9bd41254dc2e76a1fae4d35a8b132d79350'
BUILTIN = {'string', 'integer', 'nonNegativeInteger', 'decimal', 'date', 'dateTime', 'gYear', 'positiveInteger'}


def main(argv):
    path = [a for a in argv if not a.startswith('--')][0]
    raw = open(path, 'rb').read()
    sha = hashlib.sha256(raw).hexdigest()
    if sha != OFFICIAL_SHA256 and '--any' not in argv:
        sys.exit(f'{path}: sha256 {sha} is not the official 1.04_01 XSD ({OFFICIAL_SHA256}); use --any to force')
    root = ET.fromstring(raw)
    gel = {e.get('name'): e for e in root.findall(XS + 'element')}
    gct = {e.get('name'): e for e in root.findall(XS + 'complexType')}
    gst = {e.get('name'): e for e in root.findall(XS + 'simpleType')}
    types = {}
    anon = [0]

    def occurs(e):
        mn = int(e.get('minOccurs', '1'))
        mx = e.get('maxOccurs', '1')
        return mn, (-1 if mx == 'unbounded' else int(mx))

    def simple(st):
        r = st.find(XS + 'restriction')
        base = r.get('base')
        if base.startswith('xs:'):
            spec = {'b': base[3:]}
        else:
            spec = dict(simple_named(base))
            spec['p'] = [list(x) for x in spec.get('p', [])]   # each derivation step: its patterns are OR'ed, steps AND'ed
            spec.pop('e', None) if r.find(XS + 'enumeration') is not None else None
        step, enums = [], []
        for f in r:
            tag = f.tag[len(XS):]
            v = f.get('value')
            if tag == 'pattern':
                step.append(' '.join(v.split()) if '\n' in v else v)
            elif tag == 'enumeration':
                enums.append(v)
            elif tag in ('minLength', 'maxLength', 'length', 'totalDigits', 'fractionDigits'):
                spec[{'minLength': 'mnl', 'maxLength': 'mxl', 'length': 'len', 'totalDigits': 'td', 'fractionDigits': 'fd'}[tag]] = int(v)
            elif tag in ('minInclusive', 'maxInclusive'):
                spec[{'minInclusive': 'mni', 'maxInclusive': 'mxi'}[tag]] = v
            elif tag in ('annotation', 'whiteSpace'):
                pass
            else:
                raise SystemExit(f'unhandled facet {tag}')
        if step:
            spec.setdefault('p', []).append(step)
        if enums:
            spec['e'] = enums
        if spec.get('p') == []:
            del spec['p']
        return spec

    cache = {}

    def simple_named(name):
        if name.startswith('xs:'):
            return {'b': name[3:]}
        return simple(gst[name])

    def type_id(name=None, node=None):
        """Register a type and return its id. Named types keep their name; anonymous ones get A<n>."""
        if name is not None:
            if name.startswith('xs:'):
                tid = name
                if tid not in types:
                    assert name[3:] in BUILTIN, name
                    types[tid] = ['s', {'b': name[3:]}]
                return tid
            if name in types:
                return name
            if name in gst:
                types[name] = ['s', simple(gst[name])]
            else:
                types[name] = None                      # placeholder against recursion
                types[name] = ['c', content(gct[name])]
            return name
        anon[0] += 1
        tid = f'A{anon[0]}'
        if node.tag == XS + 'simpleType':
            types[tid] = ['s', simple(node)]
        else:
            types[tid] = ['c', content(node)]
        return tid

    def element(e):
        mn, mx = occurs(e)
        if e.get('ref'):
            g = gel[e.get('ref')]
            name = g.get('name')
            decl = g
        else:
            name = e.get('name')
            decl = e
        key = id(decl)
        if key not in cache:
            if decl.get('type'):
                cache[key] = type_id(decl.get('type'))
            else:
                inner = decl.find(XS + 'complexType')
                if inner is None:
                    inner = decl.find(XS + 'simpleType')
                if inner is None:
                    cache[key] = type_id('xs:string')
                else:
                    cache[key] = type_id(node=inner)
        return ['e', name, mn, mx, cache[key]]

    def particle(p):
        tag = p.tag[len(XS):]
        if tag == 'element':
            return element(p)
        mn, mx = occurs(p)
        items = [particle(c) for c in p if c.tag[len(XS):] in ('element', 'sequence', 'choice', 'all')]
        return [{'sequence': 's', 'choice': 'c', 'all': 'a'}[tag], mn, mx, items]

    def content(ct):
        for c in ct:
            t = c.tag[len(XS):]
            if t in ('sequence', 'choice', 'all'):
                return particle(c)
            if t in ('simpleContent', 'complexContent'):
                raise SystemExit('unhandled ' + t)
        return ['s', 1, 1, []]

    rootdecl = element(gel['AuditFile'])

    constraints = []
    ad = gel['AuditFile']
    for c in ad:
        t = c.tag[len(XS):]
        if t in ('unique', 'key', 'keyref'):
            sel = c.find(XS + 'selector').get('xpath').replace('ns:', '')
            fld = c.find(XS + 'field').get('xpath').replace('ns:', '')
            constraints.append([t, c.get('name'), 'AuditFile/' + sel, fld, c.get('refer')])

    asserts = []
    for a in root.iter(XS + 'assert'):
        asserts.append(' '.join(a.get('test').split()))

    model = {'version': root.get('version'), 'ns': root.get('targetNamespace'), 'sha256': sha,
             'root': rootdecl, 'types': types, 'constraints': constraints, 'asserts': len(asserts)}
    out = json.dumps(model, ensure_ascii=False, separators=(',', ':'))
    print('// Generated by tools/saft_model.py from the AT\'s SAF-T (PT) 1.04_01 XSD (sha256 ' + sha + ').')
    print('// Do not edit by hand. Source URL and date: docs/saft-sources.md.')
    print('export const MODEL = ' + out + ';')
    print('export default MODEL;')


if __name__ == '__main__':
    main(sys.argv[1:])
