import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {snapshot, trend, cohorts, type Dataset, type Filters} from './metrics.ts';

const raw = readFileSync(new URL('../dist/executive/data.js', import.meta.url), 'utf8');
const data: Dataset = JSON.parse(raw.replace('window.LETFLIX_EXECUTIVE=', '').trim().slice(0, -1));
const f: Filters = {start:23,end:23,tier:-1,region:-1,device:-1,tenure:-1,cause:0};
const near = (actual: number | null, expected: number) => assert.ok(actual != null && Math.abs(actual-expected) < 1e-10);

test('December KPIs and chart trend reconcile to fixed source records', () => {
  const result = snapshot(data,f);
  const december = data.rows.filter(row => row[1] === 23);
  const closing = december.filter(row => row[6] & 2);
  assert.equal(result.opening,3233);
  assert.equal(result.churn,169);
  assert.equal(result.joined,241);
  assert.equal(result.values[2],72);
  near(result.values[0],169 / 3233 * 100);
  near(result.values[1],december.filter(row => [1,2].includes(row[7])).reduce((sum,row) => sum + data.prices[row[3]],0) / 100);
  near(result.values[3],closing.reduce((sum,row) => sum + row[9],0) / closing.length);
  near(trend(data,f).at(-1)!.rate,169 / 3233 * 100);
});

test('cause leaves the starting denominator intact and counts only selected exits', () => {
  const result = snapshot(data,{...f,cause:2});
  assert.equal(result.opening,3233);
  assert.equal(result.churn,47);
  assert.ok(result.tiers.every(pair => pair[0] === 0));
  const annual = snapshot(data,{...f,start:12});
  assert.ok(annual.openingLost < annual.churn && annual.values[0]! <= 100);
});

test('cohorts hide unobserved months and cause-free retention stays non-increasing', () => {
  const last = cohorts(data,f).at(-1)!;
  assert.equal(last.size,241);
  assert.equal(last.values[0],100);
  assert.equal(last.values[1],null);
  const first = cohorts(data,{...f,cause:1})[0].values;
  assert.ok(first[7]! <= first[6]!);
});
