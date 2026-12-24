"""Refresh the GeoNames city directory; country shards are fetched only on demand by the UI."""
import io
import json
import re
import urllib.request
import zipfile
from datetime import date
from pathlib import Path

URL = 'https://download.geonames.org/export/dump/cities15000.zip'
root = Path(__file__).resolve().parents[1] / 'public' / 'cities'
root.mkdir(parents=True, exist_ok=True)
with urllib.request.urlopen(URL, timeout=90) as response:
    content = response.read()
groups = {}
with zipfile.ZipFile(io.BytesIO(content)) as archive:
    for line in archive.read('cities15000.txt').decode('utf-8').splitlines():
        row = line.split('\t')
        country = row[8]
        if not re.fullmatch('[A-Z]{2}', country) or country == 'AQ':
            continue
        aliases = row[3].split(',')
        chinese = next((name for name in aliases if re.fullmatch('[\u4e00-\u9fff·]+', name)), row[1])
        groups.setdefault(country, []).append(dict(id='geonames:' + row[0], name=chinese,
            english=row[2] or row[1], countryId=country, longitude=float(row[5]), latitude=float(row[4]),
            admin=row[10], population=int(row[14] or 0), aliases=list(dict.fromkeys([row[1], row[2], chinese]))))
for country, cities in groups.items():
    cities.sort(key=lambda city: -city['population'])
    (root / (country + '.json')).write_text(json.dumps(cities, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
(root / 'SOURCE.json').write_text(json.dumps(dict(source=URL, license='CC BY 4.0', attribution='GeoNames',
    date=str(date.today()), records=sum(map(len, groups.values())), coverage='Cities over 15000 inhabitants or capitals; not a complete locality gazetteer.'), ensure_ascii=False, indent=2), encoding='utf-8')
print('Imported', sum(map(len, groups.values())), 'cities in', len(groups), 'country shards')
