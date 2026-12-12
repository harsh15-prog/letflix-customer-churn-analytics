# Letflix Customer Churn & Retention Analytics

<!-- project-brief:start -->

> **Problem I faced** — I wanted to see which subscribers leave and where retention drops off.

**How I figured it out** — I modeled fictional subscription histories and broke churn down by plan, engagement, and cohort.

**What I built** — An executive dashboard with animated filters, churn KPIs, and a retention heatmap.

**Workflow** — Generate account-month data → compute metrics → build the static dashboard → explore with filters.

**Tech used** — Python, TypeScript, Apache ECharts, GitHub Pages

[Open live demo](https://harsh15-prog.github.io/letflix-customer-churn-analytics/executive/)

<!-- project-brief:end -->

## Executive dashboard

[Open the live Letflix dashboard](https://harsh15-prog.github.io/letflix-customer-churn-analytics/executive/).

Open `dist/executive/index.html` in a browser. The executive version uses TypeScript and Apache ECharts. The data and compiled charts are bundled locally. Use `npm ci` and `npm run build:executive` to rebuild from the fixed dataset. The earlier dashboard is available at `dist/index.html`.

The executive dashboard uses the existing 95,726 simulated account-month rows. Its device field is a seeded simulation, and the original Mobile tier is labeled Standard with Ads. MRR uses illustrative USD tier prices of $6.99, $14.99 and $20.99. Regions are the source's North, South, East, and West groupings. The dashboard explains how period denominators and selected churn types affect the cards and cohort heatmap.

Letflix is a fictional video streaming service for Project 2. The dataset is fully simulated and models common streaming subscription, viewing and billing behavior.

## Business problem

Letflix wants to know how many paying accounts leave, which groups have the highest churn, and what behaviors tend to precede it. The customer success team needs to distinguish voluntary cancellations from accounts that lose access after repeated payment failures. Product and content teams can examine patterns in viewing activity, playback quality and engagement with the catalog.

## How we will measure churn

- A customer churns when their last paid subscription ends. A cancellation request counts on the effective end date. A payment failure counts after retry attempts and the grace period end and the subscription actually expires. Trials and temporary pauses are tracked separately.
- Monthly customer churn is the number of customers active at the start of the month who churn during the month, divided by the number active at the start. Each customer counts at most once. Customers who join and leave in the same month are tracked separately. Report reactivations separately so they do not hide churn events.
- Measure retention by signup cohort and months since the customer's first paid subscription. Compare churn across plans, tenure, usage and payment history. Report lost monthly recurring revenue and distinguish voluntary and involuntary churn.
- Measure churn at the billing-account level. An account may have several viewer profiles, and viewing activity rolls up to the account. An inactive account with a current paid subscription is still active for churn calculations.

## Proposed data and workflow

| Data | What it helps explain |
| --- | --- |
| Billing accounts, viewer profiles, signup dates and regions | Retention for different signup cohorts and account types. Use fictional account IDs and coarse regions. |
| Plans and subscription events | Paid starts, renewals, upgrades, downgrades, pauses, cancellation requests, effective end dates and reactivations. These events define churn and recurring revenue. |
| Billing attempts and outcomes | Successful charges, declines, retries, successful recovery and grace-period expiry. These distinguish involuntary churn from customer cancellations. |
| Synthetic content catalog | Titles, genres, release dates and duration. Use fictional titles and account-level viewing preferences to measure catalog engagement. |
| Viewing sessions and playback events | Playback timestamp, profile, title, device, watch minutes, completion, and playback errors. Derive active days, days since last watch, and changes in viewing over 7- and 30-day windows. |
| Support contacts and cancellation feedback | Issue category, reported date, resolution time and optional reason for cancellation. Use cancellation feedback to explain departures after the fact. |

Use an operational PostgreSQL database and a seeded Python simulator. Give the data realistic overlaps, such as quiet accounts that keep paying, active accounts that cancel, and failed payments that recover. A Python ETL will publish validated subscription events and monthly account snapshots to reporting tables. SQL will calculate the KPIs used by a FastAPI and React dashboard and automated Excel reports. Use GitHub Actions for scheduled updates.

## Build order

1. Define subscription states, edge cases, KPI formulas and the database schema.
2. Generate simulated source records and implement the ETL. Test cancellations, expired grace periods, pauses, reactivations and customers with multiple subscriptions.
3. Build cohort retention and churn analyses. Reconcile the dashboard totals to known test cases before interpreting customer behavior.
4. Build the dashboard and Excel exports, then verify refresh and deployment. Consider a simple model for the next 30 days after the descriptive analysis. If one is included, use only information available before the prediction date, exclude cancellation outcomes and post-cancellation feedback, and test on a later period. Report associations and simulated results with their limitations.
