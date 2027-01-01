#!/usr/bin/env python3
"""Make an XSD 1.0 copy of the AT's SAF-T (PT) 1.04_01 XSD, so xmllint (libxml2 speaks XSD 1.0 only) can use it.

Usage: python3 tools/saft_xsd10.py SAFTPT1.04_01.xsd OUT.xsd

Two XSD 1.1 features are changed, nothing else:
  1. the 19 <xs:assert> rules are removed (saft-check.mjs checks them itself: assert-* codes);
  2. the one <xs:all> (GeneralLedgerEntries Lines: DebitLine and CreditLine, each unbounded) becomes
     <xs:choice maxOccurs="unbounded">, which is looser: it no longer demands at least one of each.
"""
import hashlib
import re
import sys

OFFICIAL_SHA256 = '292c0ab4611e3f5a0cdf2abb4e62d9bd41254dc2e76a1fae4d35a8b132d79350'

src, out = sys.argv[1], sys.argv[2]
raw = open(src, 'rb').read()
if hashlib.sha256(raw).hexdigest() != OFFICIAL_SHA256:
    sys.exit(f'{src} is not the official 1.04_01 XSD (sha256 {OFFICIAL_SHA256})')
s = raw.decode('cp1252')
n_assert = len(re.findall(r'<xs:assert\b', s))
s = re.sub(r'\s*<xs:assert\b.*?(/>|</xs:assert>)', '', s, flags=re.S)
n_all = s.count('<xs:all>')
s = s.replace('<xs:all>', '<xs:choice maxOccurs="unbounded">').replace('</xs:all>', '</xs:choice>')
open(out, 'wb').write(s.encode('cp1252'))
print(f'{out}: {n_assert} xs:assert removed, {n_all} xs:all made a choice; sha256 {hashlib.sha256(s.encode("cp1252")).hexdigest()}')
