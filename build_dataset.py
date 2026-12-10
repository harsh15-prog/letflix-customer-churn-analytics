"""Generate the fixed Letflix dataset and the website's validated summaries."""

import csv
import gzip
import io
import json
from collections import Counter, defaultdict
from dataclasses import dataclass
from math import exp
from pathlib import Path
from random import Random

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / "dist" / "data"
SEED = 24861
PLANS = {"Mobile": 149, "Standard": 399, "Premium": 649}
REGIONS = ("North", "South", "East", "West")
GENRES = ("Drama", "Comedy", "Documentary", "Thriller", "Family", "Science fiction")
FIRST_MONTH = 6
MONTHS = 30
ACTIVE = "paid"
PAUSED = "paused"
ENDED = "ended"

METRICS = ("opening", "churned", "voluntary", "involuntary", "mrr_lost", "closing",
           "new", "reactivated", "paused", "resumed")
SEGMENTS = {
    "watch": ("Under 2 hours", "2–9.9 hours", "10–24.9 hours", "25+ hours"),
    "payments": ("No failed attempts", "One or more failed attempts"),
    "playback": ("0–2 playback errors", "3+ playback errors"),
    "support": ("No contacts", "One or more contacts"),
    "tenure": ("0–2 months", "3–5 months", "6–11 months", "12+ months"),
}
FIELDS = ("account_id", "month", "first_paid_month", "plan", "region", "profiles", "preferred_genre",
          "opening_state", "closing_state", "event", "churn_reason", "monthly_price_inr", "lost_mrr_inr",
          "watch_hours", "active_days", "sessions", "playback_errors", "failed_payment_attempts",
          "support_contacts", "prior_watch_hours", "prior_playback_errors", "prior_failed_payment_attempts",
          "prior_support_contacts")


def month_key(index):
    year, month = divmod(2023 * 12 + 6 + index, 12)
    return f"{year}-{month + 1:02}"


@dataclass
class Account:
    account_id: str
    first: int
    plan: str
    region: str
    profiles: int
    genre: str
    affinity: float
    state: str = "new"
    last_activity: tuple | None = None


def new_account(rng, index, sequence):
    return Account(f"LX-{sequence:06}", index, rng.choices(tuple(PLANS), (33, 47, 20))[0],
                   rng.choices(REGIONS, (26, 30, 18, 26))[0], rng.choices((1, 2, 3, 4), (43, 37, 15, 5))[0],
                   rng.choice(GENRES), rng.betavariate(2.2, 2.4))


def simulate_month(rng, account, index):
    previous = account.last_activity
    opening = account.state
    age = index - account.first
    price = PLANS[account.plan]
    paid_activity = opening in {"new", ACTIVE}
    hours = round(max(0, rng.gauss(35 * account.affinity + 3, 9)), 1) if paid_activity else 0
    sessions = max(1, round(hours * rng.uniform(1.4, 2.7))) if hours else 0
    days = min(30, round(sessions * rng.uniform(.42, .8)))
    playback = min(sessions, round(sessions * rng.betavariate(1.1, 17))) if sessions else 0
    support = int(paid_activity and rng.random() < .06 + .022 * min(playback, 9))
    failed = rng.choice((1, 1, 2, 3)) if paid_activity and rng.random() < .105 else 0
    event, reason, lost = "", "", 0

    if opening == "new":
        account.state, event = ACTIVE, "paid_start"
    elif opening == ACTIVE:
        prior_hours, prior_errors, prior_payment, prior_support = previous or (0, 0, 0, 0)
        nonpayment = failed > 0 and rng.random() < (.13 + .14 * bool(prior_payment))
        season = .012 if index % 12 in (0, 1, 8) else 0
        voluntary = (.018 + .067 * exp(-prior_hours / 9) + .013 * (prior_errors >= 3)
                     + .018 * bool(prior_support) + .012 * (age < 3) + season)
        if nonpayment:
            account.state, event, reason, lost = ENDED, "involuntary", "Payment grace expired", price
            failed = max(failed, 2)
        elif rng.random() < voluntary:
            account.state, event, lost = ENDED, "voluntary", price
            reason = rng.choices(("Low usage", "Price", "Catalog fit", "Playback quality", "Other"),
                                 (4 if prior_hours < 8 else 1, 3, 2, 3 if prior_errors >= 3 else 1, 1))[0]
        elif rng.random() < .011:
            account.state, event = PAUSED, "paused"
    elif opening == PAUSED and rng.random() < .39:
        account.state, event = ACTIVE, "resumed"
    elif opening == ENDED and rng.random() < .023:
        account.state, event = ACTIVE, "reactivated"

    account.last_activity = (hours, playback, failed, support)
    return (
        account.account_id, month_key(index), month_key(account.first), account.plan, account.region,
        account.profiles, account.genre, opening, account.state, event, reason, price, lost, hours,
        days, sessions, playback, failed, support, *(previous or ("", "", "", "")),
    )


def activity_segment(value, limits):
    return sum(value >= limit for limit in limits)


def group():
    return {
        "metrics": [0] * len(METRICS),
        "segments": {name: [[0, 0] for _ in labels] for name, labels in SEGMENTS.items()},
        "reasons": {},
    }


def add_summary(cell, account, row, index):
    opening, closing, event, reason, lost = row[7], row[8], row[9], row[10], row[12]
    churned = event in {"voluntary", "involuntary"}
    values = (opening == ACTIVE, churned, event == "voluntary", event == "involuntary", lost,
              closing == ACTIVE, event == "paid_start", event == "reactivated", event == "paused", event == "resumed")
    for position, value in enumerate(values):
        cell["metrics"][position] += value
    if not opening == ACTIVE:
        return
    if churned:
        cell["reasons"][reason] = cell["reasons"].get(reason, 0) + 1
    prior_hours, prior_errors, prior_failures, prior_support = row[19:23]
    segments = (
        activity_segment(prior_hours, (2, 10, 25)), bool(prior_failures), prior_errors >= 3,
        bool(prior_support), activity_segment(index - account.first, (3, 6, 12)),
    )
    for name, level in zip(SEGMENTS, segments, strict=True):
        counts = cell["segments"][name][level]
        counts[0] += 1
        counts[1] += churned


def validate_rows(cells):
    for cell in cells:
        opening, churned, voluntary, involuntary, _, closing, new, reactivated, paused, resumed = cell["metrics"]
        assert voluntary + involuntary == churned <= opening
        assert closing == opening + new + reactivated + resumed - paused - churned
        assert sum(cell["reasons"].values()) == churned
        for levels in cell["segments"].values():
            assert sum(pair[0] for pair in levels) == opening
            assert sum(pair[1] for pair in levels) == churned


def month_totals(cells, month):
    counts = Counter()
    for row in cells:
        if row["month"] == month:
            counts.update(dict(zip(METRICS, row["metrics"], strict=True)))
    return counts


def write_analysis(payload):
    month = payload["months"][-1]
    latest = month_totals(payload["cells"], month)
    total = sum(month_totals(payload["cells"], m)["churned"] for m in payload["months"])
    watch = [[0, 0] for _ in SEGMENTS["watch"]]
    for cell in payload["cells"]:
        if cell["month"] == month:
            for dest, (opening, churned) in zip(watch, cell["segments"]["watch"], strict=True):
                dest[0] += opening
                dest[1] += churned
    rates = [churned / opening * 100 for opening, churned in watch]
    text = f"""# Letflix churn analysis

The fixed dataset covers January 2024 through December 2025 and contains {payload['accounts']:,} fictional billing accounts across {payload['rows']:,} account-month rows. The dashboard is powered by the same data.

In December 2025, **{latest['churned']:,} of {latest['opening']:,}** opening paid accounts churned (**{latest['churned']/latest['opening']:.2%}**), totaling **₹{latest['mrr_lost']:,} in lost monthly recurring revenue**. There were **{latest['voluntary']:,} voluntary** and **{latest['involuntary']:,} involuntary** cancellations. The reporting period contains **{total:,} churn events**. A reactivated account can contribute another event in a later month.

Accounts that watched under two hours in the prior month had **{rates[0]:.2f}%** churn (**{watch[0][1]:,}/{watch[0][0]:,}**). Accounts that watched at least 25 hours had **{rates[3]:.2f}%** churn (**{watch[3][1]:,}/{watch[3][0]:,}**). Compare these groups within each plan and tenure segment before deciding where to focus retention outreach.

Churn counts one effective paid subscription loss per opening paid account and month. Lost MRR sums the departing accounts' monthly plan prices. Cohort retention measures the share of accounts with a paid subscription at month-end relative to their signup cohort. Returning accounts can raise later retention. Voluntary reasons and payment grace expiry are known at the outcome and are used for explanation. The Signals view uses preceding-month activity and billing, plus tenure at the start of the measured month.

These rates reflect simulated behavior. The simulator makes outcomes partly dependent on prior engagement and payment activity. The results verify the analysis and illustrate a plausible business pattern.
"""
    (ROOT / "ANALYSIS.md").write_text(text, encoding="utf-8")


def main():
    rng = Random(SEED)
    OUTPUT.mkdir(parents=True, exist_ok=True)
    cells, active_by_cohort, acquired = {}, Counter(), Counter()
    accounts = []
    rows = 0
    visible_accounts = set()

    with (OUTPUT / "letflix-account-month.csv.gz").open("wb") as target:
        with gzip.GzipFile(fileobj=target, filename="", mode="wb", mtime=0) as compressed:
            with io.TextIOWrapper(compressed, encoding="utf-8", newline="") as stream:
                writer = csv.writer(stream, lineterminator="\n")
                writer.writerow(FIELDS)
                for index in range(MONTHS):
                    additions = rng.randint(130, 245) + (35 if index % 12 in (5, 6, 10) else 0)
                    for _ in range(additions):
                        account = new_account(rng, index, len(accounts) + 1)
                        accounts.append(account)
                        acquired[(account.first, account.plan, account.region)] += 1
                    for account in accounts:
                        row = simulate_month(rng, account, index)
                        if index < FIRST_MONTH:
                            continue
                        rows += 1
                        visible_accounts.add(account.account_id)
                        writer.writerow(row)
                        key = (row[1], account.plan, account.region)
                        cell = cells.setdefault(key, group())
                        add_summary(cell, account, row, index)
                        if account.state == ACTIVE and account.first >= FIRST_MONTH:
                            active_by_cohort[(account.first, index, account.plan, account.region)] += 1

    validate_rows(cells.values())
    exhibit = [{"month": month, "plan": plan, "region": region, **info}
               for (month, plan, region), info in sorted(cells.items())]
    cohorts = [
        {"month": month_key(start), "plan": plan, "region": region, "size": size,
         "active": [active_by_cohort[(start, index, plan, region)] for index in range(start, MONTHS)]}
        for (start, plan, region), size in sorted(acquired.items()) if start >= FIRST_MONTH
    ]
    assert all(group["size"] >= max(group["active"]) and group["size"] == group["active"][0] for group in cohorts)
    result = {"months": [month_key(i) for i in range(FIRST_MONTH, MONTHS)], "plans": list(PLANS),
              "regions": REGIONS, "metrics": METRICS, "segments": SEGMENTS, "cells": exhibit,
              "cohorts": cohorts, "accounts": len(visible_accounts), "rows": rows, "seed": SEED}
    (OUTPUT / "dashboard-data.js").write_text(
        "window.LETFLIX_DATA = " + json.dumps(result, ensure_ascii=False, separators=(",", ":")) + ";\n",
        encoding="utf-8",
    )
    write_analysis(result)
    print(f"{len(visible_accounts):,} accounts, {rows:,} rows, {len(exhibit)} month/plan/region groups")
    print(f"Latest month: {dict(month_totals(exhibit, result['months'][-1]))}")


if __name__ == "__main__":
    main()
