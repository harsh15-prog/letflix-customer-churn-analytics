import * as echarts from 'echarts';
import {cohorts, labels, snapshot, trend, type Dataset, type Filters} from './metrics';

declare global { interface Window { LETFLIX_EXECUTIVE: Dataset } }
const d = window.LETFLIX_EXECUTIVE;
const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id)! as T;
const format = (value: number, decimal = 1) => new Intl.NumberFormat('en-US', {maximumFractionDigits: decimal, minimumFractionDigits: decimal}).format(value);
const compact = new Intl.NumberFormat('en-US', {notation: 'compact', maximumFractionDigits: 1});
const usd = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1});
const month = (index: number, long = false) => new Date(d.months[index] + '-01T00:00:00Z').toLocaleDateString('en-US', {month: long ? 'long' : 'short', year: 'numeric', timeZone: 'UTC'});
const shortMonth = (index: number) => month(index).split(' ')[0];
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const red = '#f34c59', rose = '#ffa2a8', ink = '#b6b5bf', grid = '#33343b';
const fields = ['year','quarter','month','tier','tenure','region','device','cause'];
const selectors = Object.fromEntries(fields.map(name => [name, byId<HTMLSelectElement>(name)]));
const years = [...new Set(d.months.map(key => key.slice(0, 4)))];
const metricLabels = ['Customer Churn Rate', 'MRR Churn', 'Net Subscriber Additions', 'Average Subscriber Tenure', 'Average Watch Hours per User'];
const bucketNames = ['Under 2 h', '2–9.9 h', '10–24.9 h', '25+ h'];

function setOptions(key: string, values: [string | number, string][], first: string, value?: string) {
  const element = selectors[key];
  const chosen = value ?? element.value;
  const blank = key === 'cause' ? '0' : '-1';
  element.replaceChildren(new Option(first, blank), ...values.map(([id, name]) => new Option(name, String(id))));
  element.value = [...element.options].some(item => item.value === chosen) ? chosen : blank;
}
function indexed(values: string[]): [number, string][] { return values.map((name, i) => [i, name]); }
setOptions('year', years.map(year => [year, year]), 'All years', '2025');
setOptions('quarter', [1,2,3,4].map(i => [i, 'Q' + i]), 'All quarters');
setOptions('tier', indexed(d.tiers), 'All tiers');
setOptions('tenure', indexed(labels), 'All tenures');
setOptions('region', indexed(d.regions), 'All regions');
setOptions('device', indexed(d.devices), 'All devices');
setOptions('cause', [[1,'Voluntary'],[2,'Involuntary']], 'All churn types');

function readPeriod() {
  const year = selectors.year.value, q = Number(selectors.quarter.value);
  const windows = d.months.map((key, i) => ({key, i})).filter(({key}) =>
    (year === '-1' || key.startsWith(year)) && (q < 0 || Math.ceil(Number(key.slice(-2)) / 3) === q));
  setOptions('month', windows.map(({i}) => [i, month(i)]), 'All months');
  const exact = Number(selectors.month.value);
  return exact >= 0 ? [exact, exact] : [windows[0].i, windows.at(-1)!.i];
}

const charts = Object.fromEntries(['line','bar','scatter'].map(id => [id, echarts.init(byId(id), undefined, {renderer:'canvas'})]));
for (const [key, chart] of Object.entries(charts)) new ResizeObserver(() => chart.resize()).observe(byId(key));
const base = (): echarts.EChartsOption => ({
  color: [red, rose], textStyle: {color: ink, fontFamily:'Segoe UI, Arial, sans-serif', fontSize:12},
  animation: !reduced.matches, animationDuration: 700, animationDurationUpdate: 680,
  animationEasing: 'cubicOut', animationEasingUpdate: 'cubicInOut',
  grid: {left:53, right:18, top:31, bottom:40},
  tooltip:{backgroundColor:'#28292f', borderColor:'#4b4a54', textStyle:{color:'#fff'}, confine:true},
});
const valueAxis = (name?: string, percentage = false): echarts.YAXisComponentOption => ({
  type:'value', name, min:0, splitNumber:4, axisLabel:{color:ink, formatter: percentage ? '{value}%' : '{value}'},
  splitLine:{lineStyle:{color:grid}}, nameTextStyle:{color:ink},
});
const categories = (items: string[]): echarts.XAXisComponentOption => ({
  type:'category', data: items, axisTick:{show:false}, axisLine:{lineStyle:{color:grid}},
  axisLabel:{color:ink, fontSize:11, hideOverlap:true},
});

function table(id: string, headers: string[], rows: (string | number)[][]) {
  const el = document.createElement('table');
  const head = el.createTHead().insertRow();
  headers.forEach(label => {
    const th = document.createElement('th'); th.textContent = label; th.scope = 'col'; head.append(th);
  });
  const body = el.createTBody();
  rows.forEach(line => {
    const row = body.insertRow();
    line.forEach(value => { row.insertCell().textContent = String(value); });
  });
  byId(id).replaceChildren(el);
}

function draw(f: Filters, sums: ReturnType<typeof snapshot>) {
  const series = trend(d, f);
  charts.line.setOption({...base(), tooltip:{...base().tooltip, trigger:'axis', valueFormatter:v => v == null ? '—' : format(Number(v)) + '%'},
    xAxis:categories(series.map(p => series.length > 12 ? month(p.month) : shortMonth(p.month))),
    yAxis:valueAxis(undefined,true),
    series:[{id:'churn',name:'Monthly churn',type:'line',smooth:.27,symbol:'circle',symbolSize:6,
      data:series.map(p => ({name: d.months[p.month], value:p.rate == null ? null : +p.rate.toFixed(2)})),
      lineStyle:{color:red,width:2.75},areaStyle:{color:new echarts.graphic.LinearGradient(0,0,0,1,[
        {offset:0,color:'rgba(243,76,89,.35)'},{offset:1,color:'rgba(243,76,89,.025)'},
      ])}}]});
  table('line-table',['Month','Opening','Churned','Rate'],series.map(p => [month(p.month),p.base,p.events,p.rate == null ? '—' : format(p.rate)+'%']));

  const chosen = d.tiers.map((_, index) => index).filter(index => f.tier < 0 || f.tier === index);
  const packs = ['Voluntary','Involuntary'].map((label,i) => ({
    id:label, name:label, type:'bar' as const, stack:'churn', barMaxWidth:65,
    data:chosen.map(index => ({name:d.tiers[index],value:sums.tiers[index][i]})), emphasis:{focus:'series' as const},
  }));
  charts.bar.setOption({...base(), tooltip:{...base().tooltip,trigger:'axis',axisPointer:{type:'shadow'}},
    grid:{left:42,right:16,top:42,bottom:42}, legend:{top:4,textStyle:{color:ink}},
    xAxis:categories(chosen.map(i=>d.tiers[i]).map(s=>s === d.tiers[0] ? 'Standard with\nAds' : s)),
    yAxis:valueAxis(), series:packs});
  table('bar-table',['Tier','Voluntary','Involuntary'],chosen.map(i=>[d.tiers[i],...sums.tiers[i]]));

  const points = sums.buckets.flatMap(([count,churned,watch], index) =>
    count ? [{name:bucketNames[index], value:[+(watch/count).toFixed(1), +(100*churned/count).toFixed(2), count, churned]}] : []);
  charts.scatter.setOption({...base(), tooltip:{...base().tooltip, formatter:params => {
      const point = Array.isArray(params) ? params[0] : params;
      const [hours,rate,count,events] = point.value as number[];
      return point.name + '<br>' + format(hours) + ' h average watch<br>' + format(rate) + '% churn · ' + events + '/' + count;
    }}, grid:{left:51,right:22,top:18,bottom:49},
    xAxis:{type:'value',name:'Prior watch hours',nameLocation:'middle',nameGap:29,min:0,splitLine:{lineStyle:{color:grid}},
      axisLabel:{color:ink}},yAxis:valueAxis(undefined,true),
    series:[{id:'engagement', type:'scatter',name:'Watch time',data:points,symbolSize:v=>Math.min(30,10+Math.sqrt(v[2])*.16),
      itemStyle:{color:red,borderColor:rose,borderWidth:1.5,opacity:.82},
      animationDurationUpdate:780}],
    graphic:points.length ? [] : [{id:'empty',type:'text',left:'center',top:'middle',style:{text:'No prior-month usage for this selection',fill:ink}}]
  }, {replaceMerge:['graphic']});
  table('scatter-table',['Watch band','Average hours','Rate','Opening'],points.map(p => [p.name,p.value[0],format(p.value[1])+'%',p.value[2]]));
}

function drawCohorts(f: Filters) {
  const result = cohorts(d, f);
  const ageCount = Math.min(13, f.end - result[0].cohort + 1);
  byId('cohort-title').textContent = f.cause ? 'Cohorts free of selected churn' : 'Cohort retention';
  byId('cohort-caption').textContent = f.cause
    ? 'Share without ' + (f.cause === 1 ? 'a voluntary' : 'an involuntary') + ' exit through each month'
    : 'Paid accounts at each month since signup';
  const key = result.map(row=>row.cohort).join(',') + ':' + ageCount;
  const container = byId('cohorts');
  let heat = container.querySelector('table');
  if (container.dataset.key !== key || !heat) {
    heat = document.createElement('table');
    const header = heat.createTHead().insertRow();
    for (const label of ['Cohort','Size',...Array.from({length:ageCount},(_,i)=>'M'+i)]) {
      const th = document.createElement('th'); th.scope = 'col'; th.textContent = label; header.append(th);
    }
    const body = heat.createTBody();
    for (const item of result) {
      const row = body.insertRow();
      const label = document.createElement('th'); label.scope = 'row'; label.textContent = month(item.cohort); row.append(label);
      for (let i = 0; i <= ageCount; i++) row.insertCell();
    }
    container.dataset.key = key;
    container.replaceChildren(heat);
    if (!reduced.matches) {
      heat.animate([{opacity:.35,transform:'translateY(4px)'},{opacity:1,transform:'translateY(0)'}],
                   {duration:360,easing:'ease-out'});
    }
  }
  const rows = Array.from(heat.tBodies[0].rows);
  result.forEach((row,i)=>{
    rows[i].cells[1].textContent = row.size.toLocaleString('en-US');
    row.values.slice(0,ageCount).forEach((value,j)=>{
      const cell = rows[i].cells[j+2];
      cell.className = value == null ? 'blank' : 'heat';
      cell.textContent = value == null ? '—' : Math.round(value)+'%';
      cell.title = value == null ? 'Outside the selected period or tenure' : format(value)+'% of '+row.size;
      cell.style.setProperty('--shade', value == null ? 'transparent' : 'color-mix(in srgb, #ec535e '+value+'%, #29292f)');
    });
  });
}

const cards = metricLabels.map((label,index)=>{
  const card = document.createElement('article');
  const heading = document.createElement('h3'), value = document.createElement('strong'), delta = document.createElement('span');
  card.className='kpi'; heading.textContent=label; value.id='metric-'+index; value.className='value'; delta.className='delta';
  card.append(heading,value,delta); byId('kpis').append(card);
  return {value,delta,frame:0,amount:null as number | null};
});
function formatted(index: number, value: number) {
  return index===0 ? format(value)+'%' : index===1 ? usd.format(value) : index===2 ? compact.format(Math.round(value))
    : format(value)+(index===3 ? ' mo' : ' h');
}
function animate(card: typeof cards[number], index: number, target: number | null) {
  cancelAnimationFrame(card.frame);
  card.value.dataset.value = target == null ? '' : String(target);
  if (target == null || reduced.matches) {
    card.amount = target; card.value.textContent = target == null ? '—' : formatted(index,target); return;
  }
  const start = card.amount ?? 0, begin = performance.now();
  function tick(now: number) {
    const fraction = Math.min(1,(now-begin)/560);
    card.amount = start + (target!-start)*(1-(1-fraction)**3);
    card.value.textContent = formatted(index,card.amount);
    if (fraction<1) card.frame=requestAnimationFrame(tick);
  }
  card.frame=requestAnimationFrame(tick);
}

function refresh() {
  const [start,end] = readPeriod();
  const f: Filters = {start,end,tier:+selectors.tier.value,region:+selectors.region.value,
    device:+selectors.device.value,tenure:+selectors.tenure.value,cause:+selectors.cause.value};
  const result = snapshot(d,f), previousStart = start-(end-start+1);
  const prior = previousStart >= 0 ? snapshot(d,{...f,start:previousStart,end:start-1}) : null;
  const title = start===end ? month(end,true) : month(start)+' – '+month(end);
  byId('period').textContent=title;
  byId('comparison').textContent=prior ? 'vs '+(start-1===previousStart ? month(start-1) : month(previousStart)+' – '+month(start-1)) : 'No comparable previous period';
  byId('cause-note').hidden=!f.cause;
  result.values.forEach((value,i)=>{
    const card=cards[i], prev=prior?.values[i];
    animate(card,i,value);
    const change=value==null||prev==null ? null : i===0||i>1 ? value-prev : prev ? (value-prev)/prev*100 : null;
    const unit=[' pp','%','',' mo',' h'][i];
    card.delta.textContent=change==null ? '— vs prior period' : (change>0?'+':'')+format(change,i===2?0:1)+unit+' vs prior';
    const favorable=i<2 ? change!=null&&change<0 : change!=null&&change>0;
    card.delta.className='delta'+(change ? favorable?' good':' bad' : '');
  });
  byId('screen-status').textContent=title+': '+result.churn+' churn events across the selected segments.';
  draw(f,result);
  drawCohorts(f);
}

selectors.year.addEventListener('change',()=>{
  if (selectors.year.value==='-1') selectors.quarter.value='-1';
  selectors.month.value='-1'; refresh();
});
selectors.quarter.addEventListener('change',()=>{
  if (selectors.year.value==='-1' && selectors.quarter.value!=='-1') selectors.year.value=years.at(-1)!;
  selectors.month.value='-1'; refresh();
});
fields.filter(field=>field!=='year'&&field!=='quarter').forEach(field=>selectors[field].addEventListener('change',refresh));
byId('reset').addEventListener('click',()=>{
  selectors.year.value=years.at(-1)!; selectors.cause.value='0';
  for (const key of ['quarter','month','tier','tenure','region','device']) selectors[key].value='-1';
  readPeriod();
  selectors.month.value=String(d.months.length-1);
  refresh();
});
reduced.addEventListener('change',refresh);
readPeriod();
selectors.month.value=String(d.months.length-1);
refresh();
