#!/bin/sh
# Check the synthetic files against the AT's official XSD with xmllint (XSD 1.0 copy, see tools/saft_xsd10.py).
# The valid files must pass; each broken file must pass or fail as cases.json says (xsd_valid).
# Usage: sh tests/saft/xsd-check.sh [path/to/SAFTPT1.04_01.xsd]   (downloads it from the AT if no path is given)
set -eu
cd "$(dirname "$0")/../.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
xsd=${1:-}
if [ -z "$xsd" ]; then
  xsd="$tmp/SAFTPT1.04_01.xsd"
  if ! curl -fsSL --retry 2 -A 'Mozilla/5.0 (pt-fiscal-check tests)' -o "$xsd" https://info.portaldasfinancas.gov.pt/apps/saft-pt04/saftpt1.04_01.xsd; then
    echo "Could not download the XSD from the AT."
    if [ "${XSD_OPTIONAL:-0}" = 1 ]; then echo "XSD_OPTIONAL=1: skipping."; exit 0; fi
    exit 2
  fi
fi
python3 tools/saft_xsd10.py "$xsd" "$tmp/xsd10.xsd"
fail=0
for f in $(python3 -c "import json; print(' '.join(json.load(open('tests/saft/cases.json'))['valid']))"); do
  if xmllint --noout --schema "$tmp/xsd10.xsd" "tests/saft/$f" 2>"$tmp/err"; then echo "ok    valid  $f"; else echo "FAIL  valid  $f"; head -3 "$tmp/err"; fail=1; fi
done
python3 -c "import json
for c in json.load(open('tests/saft/cases.json'))['broken']: print(c['file'], 1 if c['xsd_valid'] else 0)" > "$tmp/list"
while read -r f want; do
  if xmllint --noout --schema "$tmp/xsd10.xsd" "tests/saft/$f" >/dev/null 2>&1; then got=1; else got=0; fi
  if [ "$got" = "$want" ]; then echo "ok    xsd=$got $f"; else echo "FAIL  xsd=$got (want $want) $f"; fail=1; fi
done < "$tmp/list"
exit $fail
