"use strict";

const data = window.LETFLIX_DATA;
const get = (id) => document.getElementById(id);
const fmt = new Intl.NumberFormat("en-IN");
const inr = new Intl.NumberFormat("en-IN", {style: "currency", currency: "INR", maximumFractionDigits: 0});
const dates = new Intl.DateTimeFormat("en-GB", {month: "short", year: "numeric", timeZone: "UTC"});
const monthName = (key) => dates.format(new Date(key + "-01T00:00:00Z"));
const percentage = (n) => n == null ? "—" : n.toFixed(2) + "%";
const ratio = (events, opening) => opening ? 100 * events / opening : null;
const escaped = (value) => String(value).replace(/[&<>"']/g, (char) => ({
  "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;",
})[char]);
const views = {
  overview: ["Customer churn", "Track paid subscriber loss and the recurring revenue it represents."],
  cohorts: ["Retention cohorts", "Follow each signup group from its first paid month."],
  signals: ["Churn signals", "Explore the behavior and billing events that preceded churn."],
  methodology: ["Data and methodology", "Definitions, assumptions and the reproducible source dataset."],
};
const elements = {month: get("month"), plan: get("plan"), region: get("region")};
const latest = data.months.at(-1);
let currentView = "overview";
let trendRows = [];
let chartPositions = [];
let selectedPoint = null;

function option(value, label = value) {
  return Object.assign(document.createElement("option"), {value, textContent: label});
}

for (const month of [...data.months].reverse()) elements.month.append(option(month, monthName(month)));
for (const plan of data.plans) elements.plan.append(option(plan));
for (const region of data.regions) elements.region.append(option(region));
get("coverage").textContent = monthName(data.months[0]) + " – " + monthName(latest);
get("source-summary").textContent =
  fmt.format(data.accounts) + " fictional billing accounts across " + fmt.format(data.rows) +
  " account-month rows from " + monthName(data.months[0]) + " to " + monthName(latest) + ".";

function scoped(row) {
  return (!elements.plan.value || row.plan === elements.plan.value) &&
         (!elements.region.value || row.region === elements.region.value);
}

function totals(month, plan = null) {
  const counts = Object.fromEntries(data.metrics.map((field) => [field, 0]));
  for (const row of data.cells) {
    if (row.month !== month || !scoped(row) || (plan && row.plan !== plan)) continue;
    row.metrics.forEach((value, index) => { counts[data.metrics[index]] += value; });
  }
  return counts;
}

function detailTable(labels, rows, numbers = []) {
  const numeric = new Set(numbers);
  const headings = labels.map((label, i) =>
    '<th scope="col"' + (numeric.has(i) ? ' class="num"' : '') + '>' + escaped(label) + '</th>');
  const body = rows.map((row) => '<tr>' + row.map((value, i) => {
    if (i === 0) return '<th scope="row">' + escaped(value) + '</th>';
    return '<td' + (numeric.has(i) ? ' class="num"' : '') + '>' + escaped(value) + '</td>';
  }).join("") + '</tr>');
  return '<table><thead><tr>' + headings.join("") + '</tr></thead><tbody>' + body.join("") + '</tbody></table>';
}

function selectedSegments(name) {
  const result = data.segments[name].map((label) => ({label, opening: 0, churned: 0}));
  for (const row of data.cells) {
    if (row.month !== elements.month.value || !scoped(row)) continue;
    row.segments[name].forEach(([opening, churned], i) => {
      result[i].opening += opening;
      result[i].churned += churned;
    });
  }
  return result.map((row) => ({...row, rate: ratio(row.churned, row.opening)}));
}

function renderMetrics(current, prior) {
  const rate = ratio(current.churned, current.opening);
  const previousRate = prior && ratio(prior.churned, prior.opening);
  const delta = rate !== null && previousRate != null ? rate - previousRate : null;
  const metrics = [
    ["Churn rate", percentage(rate), delta === null ? "Prior month unavailable" :
      (delta > 0 ? "+" : "") + delta.toFixed(2) + " pp vs prior month", delta > 0 ? "bad" : delta < 0 ? "good" : ""],
    ["Accounts lost", fmt.format(current.churned), fmt.format(current.opening) + " opening paid accounts", ""],
    ["Lost monthly revenue", inr.format(current.mrr_lost), "Monthly fees on churned accounts", ""],
    ["Active paid accounts", fmt.format(current.closing), fmt.format(current.reactivated) + " reactivated this month", ""],
  ];
  get("metrics").innerHTML = metrics.map(([label, value, note, tone]) =>
    '<dl class="metric"><dt>' + escaped(label) + '</dt><dd>' + escaped(value) +
    '</dd><small class="' + tone + '">' + escaped(note) + '</small></dl>').join("");
}

function renderOverview() {
  const month = elements.month.value;
  const end = data.months.indexOf(month);
  const current = totals(month);
  const prior = end > 0 ? totals(data.months[end - 1]) : null;
  renderMetrics(current, prior);
  trendRows = data.months.slice(Math.max(0, end - 11), end + 1).map((key) => {
    const row = totals(key);
    return {month: key, ...row, rate: ratio(row.churned, row.opening)};
  });
  get("trend-table").innerHTML = detailTable(["Month", "Opening", "Lost", "Churn rate"],
    trendRows.map((row) => [monthName(row.month), fmt.format(row.opening), fmt.format(row.churned), percentage(row.rate)]),
    [1, 2, 3]);
  const split = current.churned ? 100 * current.voluntary / current.churned : 0;
  get("donut").style.setProperty("--share", split + "%");
  get("donut").classList.toggle("empty", !current.churned);
  get("donut").setAttribute("aria-label", current.voluntary + " voluntary exits and " + current.involuntary + " payment-related exits");
  get("donut-count").textContent = fmt.format(current.churned);
  get("reason-legend").innerHTML = [
    ["Voluntary", current.voluntary], ["Payment-related", current.involuntary],
  ].map(([label, count]) => '<div class="reason-row"><i></i><span>' + label + '</span><strong>' +
    fmt.format(count) + ' · ' + (current.churned ? Math.round(100 * count / current.churned) + "%" : "—") +
    '</strong></div>').join("");
  const plans = elements.plan.value ? [elements.plan.value] : data.plans;
  get("plan-table").innerHTML = detailTable(["Plan", "Opening", "Lost", "Churn"],
    plans.map((plan) => {
      const row = totals(month, plan);
      return [plan, fmt.format(row.opening), fmt.format(row.churned), percentage(ratio(row.churned, row.opening))];
    }), [1, 2, 3]);
  const watchGroups = selectedSegments("watch");
  const low = watchGroups[0], high = watchGroups.at(-1);
  get("overview-finding").innerHTML = low.opening && high.opening ?
    '<p>Churn was <strong>' + percentage(low.rate) + '</strong> for accounts that watched under two hours (' +
    fmt.format(low.churned) + '/' + fmt.format(low.opening) + '), and <strong>' + percentage(high.rate) +
    '</strong> for accounts that watched 25 hours or more (' + fmt.format(high.churned) + '/' +
    fmt.format(high.opening) + ').</p>' : '<p>There are too few opening accounts in these two watch-time groups for a comparison.</p>';
  selectedPoint = null;
  get("chart-tooltip").hidden = true;
  drawTrend();
}

function drawTrend() {
  const canvas = get("trend");
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height || !trendRows.length) return;
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(width * scale);
  canvas.height = Math.floor(height * scale);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  const left = 41, right = width - 13, top = 17, bottom = height - 34;
  const maximum = Math.max(8, Math.ceil(Math.max(...trendRows.map((r) => r.rate ?? 0)) / 4) * 4);
  ctx.font = "12px Segoe UI, Arial";
  ctx.textBaseline = "middle";
  for (let tick = 0; tick <= 4; tick++) {
    const y = bottom - (bottom - top) * tick / 4;
    ctx.fillStyle = "#b3aec6";
    ctx.textAlign = "right";
    ctx.fillText(maximum * tick / 4 + "%", left - 10, y);
    ctx.strokeStyle = "#302c40";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
  }
  chartPositions = trendRows.map((row, i) => ({
    x: trendRows.length === 1 ? (left + right) / 2 : left + (right - left) * i / (trendRows.length - 1),
    y: row.rate == null ? null : bottom - (bottom - top) * row.rate / maximum,
  }));
  const points = chartPositions.filter((point) => point.y !== null);
  if (points.length > 1) {
    const fill = ctx.createLinearGradient(0, top, 0, bottom);
    fill.addColorStop(0, "rgba(170,149,255,.32)");
    fill.addColorStop(1, "rgba(170,149,255,.02)");
    ctx.beginPath();
    ctx.moveTo(points[0].x, bottom);
    points.forEach(({x, y}) => ctx.lineTo(x, y));
    ctx.lineTo(points.at(-1).x, bottom);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = "#b19aff";
    ctx.lineWidth = 2.6;
    ctx.lineJoin = "round";
    ctx.beginPath();
    points.forEach(({x, y}, i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.stroke();
  }
  const skip = Math.max(1, Math.ceil(trendRows.length / Math.floor((right - left) / 48 || 1)));
  chartPositions.forEach(({x, y}, i) => {
    if (y !== null) {
      ctx.beginPath();
      ctx.arc(x, y, i === selectedPoint ? 5 : 3, 0, 2 * Math.PI);
      ctx.fillStyle = "#c7b7ff";
      ctx.fill();
    }
    if (i % skip === 0 || (i === trendRows.length - 1 && i % skip > 1)) {
      ctx.textAlign = i === 0 ? "left" : i === trendRows.length - 1 ? "right" : "center";
      ctx.fillStyle = "#b3aec6";
      ctx.fillText(monthName(trendRows[i].month).slice(0, 3), x, bottom + 19);
    }
  });
}

function pointDetails(index) {
  if (!chartPositions[index]) return;
  selectedPoint = index;
  drawTrend();
  const row = trendRows[index];
  const point = chartPositions[index];
  const tip = get("chart-tooltip");
  tip.textContent = monthName(row.month) + " · " + percentage(row.rate) + " · " + fmt.format(row.churned) + " lost";
  tip.hidden = false;
  tip.style.left = Math.max(0, Math.min(point.x - tip.offsetWidth / 2, get("trend").clientWidth - tip.offsetWidth)) + "px";
  tip.style.top = Math.max(0, (point.y ?? 30) - 42) + "px";
}

function clearPoint() {
  selectedPoint = null;
  get("chart-tooltip").hidden = true;
  drawTrend();
}

function renderCohorts() {
  const end = data.months.indexOf(elements.month.value);
  const rows = new Map();
  for (const row of data.cohorts.filter(scoped)) {
    const monthIndex = data.months.indexOf(row.month);
    if (monthIndex > end) continue;
    if (!rows.has(row.month)) rows.set(row.month, {size: 0, active: Array(13).fill(0)});
    const aggregate = rows.get(row.month);
    aggregate.size += row.size;
    row.active.slice(0, 13).forEach((amount, age) => { aggregate.active[age] += amount; });
  }
  const limit = Number(get("cohort-window").value);
  const maxAge = Math.min(12, end);
  const headers = ["Signup cohort", "Accounts", ...Array.from({length:maxAge + 1}, (_, age) => "M" + age)];
  const body = [...rows].sort(([a], [b]) => b.localeCompare(a)).slice(0, limit).map(([month, row]) => {
    const observedAge = end - data.months.indexOf(month);
    const cells = row.active.slice(0, maxAge + 1).map((count, age) => {
      if (age > observedAge) return '<td class="unobserved" aria-label="Not yet observed">—</td>';
      const score = count / row.size;
      return '<td class="heat" style="--score:' + score.toFixed(4) + '" title="' + fmt.format(count) + "/" +
        fmt.format(row.size) + ' accounts">' + (100 * score).toFixed(0) + '%</td>';
    });
    return '<tr><th scope="row">' + escaped(monthName(month)) + '</th><td class="num">' +
      fmt.format(row.size) + '</td>' + cells.join("") + '</tr>';
  });
  get("cohort-table").innerHTML = body.length ?
    '<table><thead><tr>' + headers.map((heading) => '<th scope="col">' + heading + '</th>').join("") +
    '</tr></thead><tbody>' + body.join("") + '</tbody></table>' : '<p class="empty">No cohorts for these filters.</p>';
}

function renderSignals() {
  const rows = selectedSegments(get("signal").value);
  const scale = Math.max(1, ...rows.map((row) => row.rate ?? 0));
  get("signal-bars").innerHTML = rows.map((row) => '<div class="signal-row"><span>' + escaped(row.label) +
    '</span><span class="track" aria-hidden="true"><span style="width:' + (100 * (row.rate ?? 0) / scale) +
    '%"></span></span><strong>' + percentage(row.rate) + '</strong></div>').join("");
  get("signal-table").innerHTML = detailTable(["Segment", "Opening", "Lost", "Churn rate"], rows.map((row) =>
    [row.label, fmt.format(row.opening), fmt.format(row.churned), percentage(row.rate)]), [1, 2, 3]);
  const reasons = new Map();
  for (const row of data.cells) {
    if (row.month !== elements.month.value || !scoped(row)) continue;
    for (const [reason, count] of Object.entries(row.reasons)) reasons.set(reason, (reasons.get(reason) || 0) + count);
  }
  get("recorded-reasons").innerHTML = reasons.size ? detailTable(["Reason", "Accounts"],
    [...reasons].sort((a, b) => b[1] - a[1]).map(([reason, count]) => [reason, fmt.format(count)]), [1]) :
    '<p class="empty">No churn reasons for this selection.</p>';
}

function refresh() {
  get("reset").hidden = elements.month.value === latest && !elements.plan.value && !elements.region.value;
  get("filter-status").textContent = [monthName(elements.month.value), elements.plan.value || "All plans",
    elements.region.value || "All regions"].join(", ");
  if (currentView === "overview") renderOverview();
  if (currentView === "cohorts") renderCohorts();
  if (currentView === "signals") renderSignals();
}

function navigate() {
  const fromHash = window.location.hash.substring(1);
  currentView = Object.hasOwn(views, fromHash) ? fromHash : "overview";
  for (const [id] of Object.entries(views)) get(id).hidden = id !== currentView;
  for (const link of document.querySelectorAll("[data-view]")) {
    if (link.dataset.view === currentView) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  get("page-title").textContent = views[currentView][0];
  get("page-description").textContent = views[currentView][1];
  get("toolbar").hidden = currentView === "methodology";
  get("export").hidden = currentView === "methodology";
  document.title = "Letflix · " + views[currentView][0];
  refresh();
}

function exportSummary() {
  const month = elements.month.value;
  const row = totals(month);
  const fields = ["month", "plan", "region", ...data.metrics, "churn_rate_pct"];
  const values = [month, elements.plan.value || "All plans", elements.region.value || "All regions",
    ...data.metrics.map((key) => row[key]), ratio(row.churned, row.opening)?.toFixed(2) ?? ""];
  const file = new Blob([fields.join(","), "\n", values.join(","), "\n"], {type:"text/csv;charset=utf-8"});
  const url = URL.createObjectURL(file);
  const link = Object.assign(document.createElement("a"), {href:url, download:"letflix-summary-" + month + ".csv"});
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

new ResizeObserver(drawTrend).observe(get("trend"));
get("trend").addEventListener("pointermove", (event) => {
  const x = event.clientX - get("trend").getBoundingClientRect().left;
  let closest = 0;
  chartPositions.forEach((point, i) => {
    if (Math.abs(x - point.x) < Math.abs(x - chartPositions[closest].x)) closest = i;
  });
  if (closest !== selectedPoint) pointDetails(closest);
});
get("trend").addEventListener("pointerleave", clearPoint);
get("trend").addEventListener("blur", clearPoint);
get("trend").addEventListener("keydown", (event) => {
  if (!["ArrowLeft", "ArrowRight", "Escape"].includes(event.key)) return;
  event.preventDefault();
  if (event.key === "Escape") return clearPoint();
  const index = selectedPoint ?? (event.key === "ArrowLeft" ? trendRows.length : -1);
  pointDetails(Math.min(trendRows.length - 1, Math.max(0, index + (event.key === "ArrowLeft" ? -1 : 1))));
});
Object.values(elements).forEach((element) => element.addEventListener("change", refresh));
get("signal").addEventListener("change", refresh);
get("cohort-window").addEventListener("change", refresh);
get("reset").addEventListener("click", () => {
  elements.month.value = latest;
  elements.plan.value = elements.region.value = "";
  refresh();
  elements.month.focus();
});
get("export").addEventListener("click", exportSummary);
window.addEventListener("hashchange", navigate);
navigate();
