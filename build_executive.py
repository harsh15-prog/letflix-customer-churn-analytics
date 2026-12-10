"""Prepare the executive dashboard from the existing fixed Letflix snapshot."""

import csv
import gzip
import json
from collections import Counter
from pathlib import Path
from random import Random

ROOT = Path(__file__).resolve().parent
TIERS = ('Standard with Ads', 'Standard', 'Premium')
REGIONS = ('North', 'South', 'East', 'West')
DEVICES = ('Smart TV', 'Mobile', 'Tablet', 'Web')
PRICES = (699, 1499, 2099)
PLAN = {'Mobile': 0, 'Standard': 1, 'Premium': 2}
EVENT = {'voluntary': 1, 'involuntary': 2, 'paid_start': 3}


def month_index(label):
    year, month = map(int, label.split('-'))
    return (year - 2024) * 12 + month - 1


def main():
    rng = Random(60214)
    accounts, paid_months, rows, months = {}, Counter(), [], set()
    with gzip.open(ROOT / 'dist/data/letflix-account-month.csv.gz', 'rt', encoding='utf-8', newline='') as file:
        for record in csv.DictReader(file):
            key = record['account_id']
            month = month_index(record['month'])
            months.add(record['month'])
            if key not in accounts:
                accounts[key] = (len(accounts), rng.choices(range(4), weights=(47, 31, 8, 14))[0])
            number, device = accounts[key]
            paid = record['closing_state'] == 'paid'
            paid_months[key] += paid
            flags = int(record['opening_state'] == 'paid') + 2 * paid
            rows.append((number, month, month_index(record['first_paid_month']), PLAN[record['plan']],
                         REGIONS.index(record['region']), device, flags, EVENT.get(record['event'], 0),
                         float(record['watch_hours']), paid_months[key]))
    assert len(rows) == len({(row[0], row[1]) for row in rows})
    assert all(row[6] & 1 and not row[6] & 2 for row in rows if row[7] in (1, 2))
    out = ROOT / 'dist/executive/data.js'
    out.parent.mkdir(parents=True, exist_ok=True)
    payload = dict(rows=rows, months=sorted(months), tiers=TIERS, regions=REGIONS, devices=DEVICES,
                   prices=PRICES, accounts=len(accounts))
    out.write_text('window.LETFLIX_EXECUTIVE='+json.dumps(payload, separators=(',', ':'))+';\n', encoding='utf-8')
    print(f'Prepared {len(rows):,} account-months from {len(accounts):,} accounts.')


if __name__ == '__main__':
    main()
