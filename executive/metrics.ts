export type Row = [number, number, number, number, number, number, number, number, number, number];
export type Dataset = {rows: Row[]; months: string[]; tiers: string[]; regions: string[]; devices: string[]; prices: number[]; accounts: number};
export type Filters = {start: number; end: number; tier: number; region: number; device: number; tenure: number; cause: number};
export const labels = ['0–3 Months', '4–12 Months', '1+ Years'];
export const segment = (months: number) => months <= 3 ? 0 : months <= 12 ? 1 : 2;
export const isOpen = (row: Row) => Boolean(row[6] & 1);
export const isPaid = (row: Row) => Boolean(row[6] & 2);
export const lost = (row: Row) => row[7] === 1 || row[7] === 2;
export const matches = (row: Row, f: Filters) => (f.tier < 0 || row[3] === f.tier) &&
  (f.region < 0 || row[4] === f.region) && (f.device < 0 || row[5] === f.device);
export const withinTenure = (row: Row, f: Filters) => f.tenure < 0 || segment(row[1] - row[2]) === f.tenure;
export const causeMatches = (row: Row, f: Filters) => lost(row) && (!f.cause || f.cause === row[7]);

export function snapshot(data: Dataset, f: Filters) {
  const opening = new Set<number>();
  let openingLost = 0, churn = 0, mrr = 0, joined = 0, tenure = 0, ending = 0, watch = 0, watchBase = 0;
  const tiers = data.tiers.map(() => [0, 0]);
  const buckets = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const row of data.rows) {
    const [account, month, , tier, , , , event, hours, paidMonths] = row;
    if (month < f.start || month > f.end || !matches(row, f)) continue;
    const inScope = withinTenure(row, f);
    if (month === f.start && inScope && isOpen(row)) opening.add(account);
    if (lost(row) && opening.delete(account) && causeMatches(row, f)) openingLost++;
    if (!inScope) continue;
    if (causeMatches(row, f)) {
      churn++;
      mrr += data.prices[tier];
      tiers[tier][event - 1]++;
    }
    if (event === 3) joined++;
    if (month === f.end && isPaid(row)) { ending++; tenure += paidMonths; }
    if (isOpen(row) || isPaid(row)) { watch += hours; watchBase++; }
  }
  const openingCount = countOpening(data, f);
  // A viewing bucket uses the preceding month, including zero hours, for each opening paid account.
  const previousHours = new Map<number, number>();
  for (const row of data.rows) {
    if (row[1] < f.start - 1 || row[1] > f.end || !matches(row, f)) continue;
    if (row[1] >= f.start && isOpen(row) && withinTenure(row, f) && previousHours.has(row[0])) {
      const hours = previousHours.get(row[0])!;
      const bucket = buckets[hours < 2 ? 0 : hours < 10 ? 1 : hours < 25 ? 2 : 3];
      bucket[0]++;
      bucket[1] += Number(causeMatches(row, f));
      bucket[2] += hours;
    }
    previousHours.set(row[0], row[8]);
  }
  return {opening: openingCount, openingLost, churn, joined, ending, watchBase, tiers, buckets,
          values: [openingCount ? 100 * openingLost / openingCount : null, mrr / 100,
                   joined - churn, ending ? tenure / ending : null, watchBase ? watch / watchBase : null]};
}

function countOpening(data: Dataset, f: Filters) {
  return data.rows.filter(r => r[1] === f.start && matches(r, f) && withinTenure(r, f) && isOpen(r)).length;
}

export function trend(data: Dataset, f: Filters) {
  const start = f.start === f.end ? Math.max(0, f.end - 11) : f.start;
  const opening = new Map<number, number>(), churn = new Map<number, number>();
  for (const row of data.rows) {
    const month = row[1];
    if (month < start || month > f.end || !matches(row, f) || !withinTenure(row, f) || !isOpen(row)) continue;
    opening.set(month, (opening.get(month) ?? 0) + 1);
    if (causeMatches(row, f)) churn.set(month, (churn.get(month) ?? 0) + 1);
  }
  return Array.from({length: f.end - start + 1}, (_, index) => {
    const month = index + start, base = opening.get(month) ?? 0, events = churn.get(month) ?? 0;
    return {month, base, events, rate: base ? 100 * events / base : null};
  });
}

export function cohorts(data: Dataset, f: Filters) {
  const first = f.start === f.end ? Math.max(0, f.end - 7) : f.start;
  const groups = Array.from({length: f.end - first + 1}, (_, index) => first + index);
  const base = new Map<number, number>();
  const counts = new Map<string, number>();
  const experienced = new Set<number>();
  for (const row of data.rows) {
    const [account, month, cohort] = row;
    const age = month - cohort;
    if (cohort < first || cohort > f.end || month > f.end || age < 0 || !matches(row, f)) continue;
    if (age === 0 && row[7] === 3) base.set(cohort, (base.get(cohort) ?? 0) + 1);
    if (f.cause && row[7] === f.cause) experienced.add(account);
    if (age > 12 || !withinTenure(row, f)) continue;
    if (f.cause ? !experienced.has(account) : isPaid(row)) {
      const key = cohort + ':' + age;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return groups.map(cohort => ({cohort, size: base.get(cohort) ?? 0, values: Array.from({length: 13}, (_, age) => {
    const size = base.get(cohort) ?? 0;
    if (!size || cohort + age > f.end || (f.tenure >= 0 && segment(age) !== f.tenure)) return null;
    return (counts.get(cohort + ':' + age) ?? 0) * 100 / size;
  })}));
}
