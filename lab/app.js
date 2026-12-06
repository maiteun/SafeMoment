// SafeMoment Touch ID Lab — Research 화면
// 모든 수치는 data/metrics.json (analysis/explore_dataset.py 산출물)에서 읽는다. 하드코딩한 분석값 없음.

const NS = 'http://www.w3.org/2000/svg';
const $ = (sel) => document.querySelector(sel);
const fmt = (n, d = 0) => Number(n).toLocaleString('ko-KR', { maximumFractionDigits: d, minimumFractionDigits: d });
const ms = (n) => `${fmt(n)}ms`;

function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}

function text(parent, x, y, str, attrs = {}) {
  const t = el('text', { x, y, ...attrs }, parent);
  t.textContent = str;
  return t;
}

function makeSvg(container, height, label) {
  container.innerHTML = '';
  const w = Math.max(280, container.clientWidth);
  const s = el('svg', { viewBox: `0 0 ${w} ${height}`, width: w, height, role: 'img', 'aria-label': label }, container);
  return { s, w };
}

// 막대 끝(데이터 쪽)만 4px 둥글게, 기준선 쪽은 각지게
function hbarPath(x0, y, len, h, r = 4) {
  r = Math.min(r, len / 2, h / 2);
  return `M${x0},${y}h${len - r}a${r},${r} 0 0 1 ${r},${r}v${h - 2 * r}a${r},${r} 0 0 1 -${r},${r}h-${len - r}z`;
}
function vbarPath(x, yBase, w, len, r = 4) {
  r = Math.min(r, len / 2, w / 2);
  if (len <= 0) return '';
  return `M${x},${yBase}v-${len - r}a${r},${r} 0 0 1 ${r},-${r}h${w - 2 * r}a${r},${r} 0 0 1 ${r},${r}v${len - r}z`;
}

function table(container, head, rows) {
  container.innerHTML = `<div class="scroll"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`)
    .join('')}</tbody></table></div>`;
}

// ---------- tooltip (data-tip 위임) ----------
const tip = $('#tip');
function showTip(e) {
  const t = e.target.closest && e.target.closest('[data-tip]');
  if (!t) { tip.hidden = true; return; }
  tip.innerHTML = t.dataset.tip;
  tip.hidden = false;
  const pad = 8;
  const x = Math.min(e.clientX + 14, window.innerWidth - tip.offsetWidth - pad);
  const y = e.clientY - tip.offsetHeight - 12 < pad ? e.clientY + 18 : e.clientY - tip.offsetHeight - 12;
  tip.style.left = `${Math.max(pad, x)}px`;
  tip.style.top = `${y}px`;
}
document.addEventListener('pointermove', showTip);
document.addEventListener('pointerdown', showTip);
window.addEventListener('scroll', () => { tip.hidden = true; }, { passive: true });

// ---------- 차트 ----------

// 가로 막대: rows = [{label, value, tip}]
function hbar(container, rows, { max, ticks, fmtVal, label, labelW = 64 }) {
  const rowH = 30, top = 4, bottom = 24;
  const h = top + rows.length * rowH + bottom;
  const { s, w } = makeSvg(container, h, label);
  const x0 = labelW, x1 = w - 52;
  const sx = (v) => x0 + (v / max) * (x1 - x0);
  for (const t of ticks) {
    el('line', { x1: sx(t), x2: sx(t), y1: top, y2: h - bottom, class: t === 0 ? 'baseline' : 'grid' }, s);
    text(s, sx(t), h - 6, fmtVal(t), { 'text-anchor': 'middle', class: 'axis-label' });
  }
  rows.forEach((r, i) => {
    const y = top + i * rowH + 6;
    const bh = rowH - 12;
    text(s, x0 - 8, y + bh / 2 + 4, r.label, { 'text-anchor': 'end' });
    const len = Math.max(2, sx(Math.min(r.value, max)) - x0);
    el('path', { d: hbarPath(x0, y, len, bh), class: 'mark bar', 'data-tip': r.tip }, s);
    text(s, x0 + len + 6, y + bh / 2 + 4, fmtVal(r.value, true), { class: 'value' });
  });
}

// 키 중심은 B 그룹별로 추정돼 있다. 히트맵 라벨 위치에는 두 그룹 중심의 평균을 쓴다.
function cells(kp) {
  const by = new Map();
  for (const k of kp.key_centers) {
    const key = `${k.row},${k.col}`;
    if (!by.has(key)) by.set(key, { row: k.row, col: k.col, xs: [], ys: [], per: {} });
    const c = by.get(key);
    c.xs.push(k.x); c.ys.push(k.y); c.per[k.B] = k;
  }
  const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  return [...by.values()].map((c) => ({ ...c, x: avg(c.xs), y: avg(c.ys) }));
}

function heatmap(container, kp) {
  const size = Math.min(container.clientWidth || 320, 360);
  container.innerHTML = '';
  const pad = 24;
  const inner = size - pad - 8;
  const s = el('svg', { viewBox: `0 0 ${size} ${size}`, width: size, height: size, role: 'img', 'aria-label': '전체 터치 위치 밀도 히트맵' }, container);
  const dens = kp.density_40x40.counts; // [xbin][ybin]
  const n = dens.length;
  const cell = inner / n;
  const maxC = Math.max(...dens.flat());
  el('rect', { x: pad, y: 0, width: inner, height: inner, fill: 'none', class: 'baseline' }, s);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const c = dens[i][j];
      if (!c) continue;
      const op = Math.sqrt(c / maxC); // 한쪽으로 쏠린 분포라 제곱근 스케일
      el('rect', {
        x: pad + i * cell, y: j * cell, width: cell + 0.3, height: cell + 0.3,
        class: 'mark cell', 'fill-opacity': (0.08 + 0.92 * op).toFixed(3),
        'data-tip': `X ${kp.density_40x40.x_edges[i]}~${kp.density_40x40.x_edges[i + 1]}<br>Y ${kp.density_40x40.y_edges[j]}~${kp.density_40x40.y_edges[j + 1]}<br>터치 ${fmt(c)}개`,
      }, s);
    }
  }
  const share = kp.cell_share_pct;
  for (const k of cells(kp)) {
    const cx = pad + k.x * inner, cy = k.y * inner;
    el('circle', { cx, cy, r: 3, class: 'center' }, s);
    text(s, cx, cy + 18, `${share[k.row][k.col].toFixed(1)}%`, { 'text-anchor': 'middle', class: 'value', 'paint-order': 'stroke', stroke: 'var(--surface)', 'stroke-width': 3 });
  }
  for (const t of [0, 0.5, 1]) {
    text(s, pad + t * inner, inner + 16, t, { 'text-anchor': 'middle', class: 'axis-label' });
    text(s, pad - 6, t * inner + 4, t, { 'text-anchor': 'end', class: 'axis-label' });
  }
}

function histogram(container, h, median, label) {
  const { s, w } = makeSvg(container, 220, label);
  const top = 10, bottom = 28, left = 44, right = 8;
  const H = 220 - top - bottom;
  const counts = h.counts, edges = h.edges;
  const maxC = Math.max(...counts);
  const niceMax = Math.ceil(maxC / 500) * 500;
  const bw = (w - left - right) / counts.length;
  const sy = (v) => (v / niceMax) * H;
  for (let t = 0; t <= niceMax; t += niceMax / 4) {
    el('line', { x1: left, x2: w - right, y1: top + H - sy(t), y2: top + H - sy(t), class: t === 0 ? 'baseline' : 'grid' }, s);
    text(s, left - 6, top + H - sy(t) + 4, fmt(t), { 'text-anchor': 'end', class: 'axis-label' });
  }
  counts.forEach((c, i) => {
    const last = i === counts.length - 1;
    const range = last ? `${fmt(edges[i])}ms 이상` : `${fmt(edges[i])}~${fmt(edges[i + 1])}ms`;
    el('path', { d: vbarPath(left + i * bw + 1, top + H, Math.max(1, bw - 2), sy(c)), class: 'mark bar', 'data-tip': `${range}<br>${fmt(c)}회` }, s);
    // 넓은 히트 영역
    el('rect', { x: left + i * bw, y: top, width: bw, height: H, fill: 'transparent', 'data-tip': `${range}<br>${fmt(c)}회` }, s);
  });
  const xMax = edges[edges.length - 1];
  for (let t = 0; t <= xMax; t += 500) {
    text(s, left + (t / xMax) * (w - left - right), 220 - 8, t === xMax ? `${fmt(t)}+` : fmt(t), { 'text-anchor': 'middle', class: 'axis-label' });
  }
  const mx = left + (median / xMax) * (w - left - right);
  el('line', { x1: mx, x2: mx, y1: top, y2: top + H, class: 'band-line' }, s);
  text(s, mx + 6, top + 12, `중앙값 ${ms(median)}`, { class: 'value' });
}

function strip(container, ids, q) {
  const rows = [...ids].sort((a, b) => a.median_ms - b.median_ms);
  const rowH = 30, top = 8, bottom = 28, left = 56, right = 12;
  const h = top + rows.length * rowH + bottom;
  const { s, w } = makeSvg(container, h, '예시 ID 12개의 시도별 전체 입력 시간');
  const xMax = 6000;
  const sx = (v) => left + (Math.min(v, xMax) / xMax) * (w - left - right);
  el('rect', { x: sx(q.p25), y: top, width: sx(q.p75) - sx(q.p25), height: rows.length * rowH, class: 'band' }, s);
  el('line', { x1: sx(q.p50), x2: sx(q.p50), y1: top, y2: top + rows.length * rowH, class: 'band-line' }, s);
  for (let t = 0; t <= xMax; t += 1000) {
    el('line', { x1: sx(t), x2: sx(t), y1: top, y2: top + rows.length * rowH, class: t === 0 ? 'baseline' : 'grid', 'stroke-opacity': 0.7 }, s);
    text(s, sx(t), h - 8, t === xMax ? `${t / 1000}초+` : `${t / 1000}초`, { 'text-anchor': 'middle', class: 'axis-label' });
  }
  rows.forEach((r, i) => {
    const cy = top + i * rowH + rowH / 2;
    text(s, left - 8, cy + 4, r.label, { 'text-anchor': 'end' });
    r.total_time_ms.forEach((v, k) => {
      el('circle', {
        cx: sx(v), cy, r: 5, class: 'mark dot', 'fill-opacity': 0.55,
        'data-tip': `${r.label} · ${k + 1}번째 행<br>전체 입력 시간 ${ms(v)}${v > xMax ? ' (축 범위 밖)' : ''}`,
      }, s);
    });
    el('line', {
      x1: sx(r.median_ms), x2: sx(r.median_ms), y1: cy - 9, y2: cy + 9, class: 'median-tick',
      'data-tip': `${r.label} 중앙값 ${ms(r.median_ms)}<br>시도 ${r.attempts}회`,
    }, s);
  });
}

function boxes(container, groups) {
  const rowH = 44, top = 6, bottom = 28, left = 56, right = 16;
  const h = top + groups.length * rowH + bottom;
  const { s, w } = makeSvg(container, h, '기기 관련 변수 B 그룹별 전체 입력 시간 분포');
  const xMax = 5000;
  const sx = (v) => left + (Math.min(v, xMax) / xMax) * (w - left - right);
  for (let t = 0; t <= xMax; t += 1000) {
    el('line', { x1: sx(t), x2: sx(t), y1: top, y2: top + groups.length * rowH, class: t === 0 ? 'baseline' : 'grid' }, s);
    text(s, sx(t), h - 8, `${t / 1000}초`, { 'text-anchor': 'middle', class: 'axis-label' });
  }
  groups.forEach((g, i) => {
    const cy = top + i * rowH + rowH / 2;
    const q = g.quantiles;
    const tipHtml = `B=${g.key} · ${fmt(g.attempts)}회<br>5%: ${ms(q.p5)} · 25%: ${ms(q.p25)}<br>중앙값: ${ms(q.p50)}<br>75%: ${ms(q.p75)} · 95%: ${ms(q.p95)}`;
    text(s, left - 8, cy + 4, `B=${g.key}`, { 'text-anchor': 'end' });
    el('line', { x1: sx(q.p5), x2: sx(q.p95), y1: cy, y2: cy, class: 'whisker' }, s);
    el('rect', { x: sx(q.p25), y: cy - 10, width: sx(q.p75) - sx(q.p25), height: 20, rx: 4, class: 'box', 'data-tip': tipHtml }, s);
    el('line', { x1: sx(q.p50), x2: sx(q.p50), y1: cy - 10, y2: cy + 10, class: 'median-tick', 'data-tip': tipHtml }, s);
    el('rect', { x: sx(q.p5), y: cy - 14, width: sx(q.p95) - sx(q.p5), height: 28, fill: 'transparent', 'data-tip': tipHtml }, s);
  });
}

// ---------- 렌더링 ----------

function render(m) {
  const meta = m.meta, sc = m.schema, tm = m.timing, v = m.variability, kp = m.keypad;
  const src = `데이터: KakaoBank 2023 V1 (커밋 ${meta.dataset_commit.slice(0, 7)}) · 분석 처리: SafeMoment · 생성일: ${meta.generated}`;
  document.querySelectorAll('[data-src]').forEach((f) => {
    f.innerHTML = src + (f.hasAttribute('data-filter') ? `<br>처리 규칙: ${meta.filter.rule} — ${fmt(meta.filter.kept_attempts)}회 사용, ${fmt(meta.filter.dropped_attempts)}회 제외` : '');
  });

  const cv = v.total_time_cv_per_id.quantiles;
  $('#hero-stat').innerHTML = `
    <div class="big"><div class="num">약 ${Math.round(cv.p50 * 100)}%</div>
      <div class="cap">같은 ID 안에서 전체 입력 시간이 평균 대비 흔들리는 정도(변동계수의 ID별 중앙값). 같은 ID = 같은 사람으로 가정.</div></div>
    <div class="big"><div class="num">${fmt(sc.unique_ids)}개 ID · ${fmt(sc.rows)}회</div>
      <div class="cap">카카오뱅크 공개 데이터의 입력 시도 수. 화면의 모든 수치는 이 데이터를 직접 집계한 값입니다.</div></div>`;

  // 01
  const rpi = sc.rows_per_id;
  $('#tiles').innerHTML = [
    [fmt(sc.rows), '입력 시도', '6자리 숫자 1회 입력 = 1행'],
    [fmt(sc.unique_ids), 'ID (A_new)', `ID당 ${rpi.min}~${rpi.max}회, 중앙값 ${fmt(rpi.median)}회`],
    [fmt(sc.null_cells), '결측 셀', `중복 행 ${fmt(sc.duplicate_rows)}`],
    [fmt(meta.filter.kept_attempts), '시간 분석 사용', `${fmt(meta.filter.dropped_attempts)}회 제외 (이상 간격)`],
  ].map(([val, l, sub]) => `<div class="tile"><div class="v">${val}</div><div class="l">${l}</div><div class="s">${sub}</div></div>`).join('');
  $('#data-note').innerHTML = `컬럼: 시간 <code>T1</code>~<code>T5</code>, 좌표 <code>X1</code>~<code>X6</code>·<code>Y1</code>~<code>Y6</code>, 기기 관련 <code>B</code>, 인구통계 관련 <code>C</code>·<code>D</code>. 같은 ID 안에서 B·C·D가 바뀌는 경우는 ${sc.ids_with_varying.B + sc.ids_with_varying.C + sc.ids_with_varying.D}건입니다.`;

  // 02
  const cum = tm.cumulative_column_medians, ivm = tm.interval_medians_all_rows;
  const msTicks = [0, 500, 1000, 1500, 2000];
  const msFmt = (t, isVal) => (isVal ? ms(t) : fmt(t));
  const medianBars = (obj) => Object.entries(obj).map(([k, val]) => ({ label: k, value: val, tip: `${k} 중앙값 ${ms(val)} (전체 ${fmt(sc.rows)}행)` }));
  const drawReadme = () => {
    hbar($('#c-cum'), medianBars(cum), { max: 2000, ticks: msTicks, fmtVal: msFmt, label: 'T1~T5 중앙값', labelW: 36 });
    hbar($('#c-int'), medianBars(ivm), { max: 2000, ticks: msTicks, fmtVal: msFmt, label: 'I1~I5 중앙값', labelW: 36 });
  };
  drawReadme();
  $('#readme-obs').textContent = `전체 ${fmt(sc.rows)}행 중 ${fmt(sc.t_strictly_increasing_rows)}행에서 T1 < T2 < T3 < T4 < T5가 성립합니다. 독립적인 간격이라면 나오기 어려운 패턴입니다. 차분한 간격의 중앙값은 ${Object.values(ivm).map((x) => fmt(x)).join(' · ')}ms로 서로 비슷합니다.`;
  table($('#t-readme'), ['순서', 'CSV 값 중앙값', '차분 간격 중앙값'],
    [1, 2, 3, 4, 5].map((i) => [`${i}`, ms(cum[`T${i}`]), ms(ivm[`I${i}`])]));

  // 03
  const drawHeat = () => heatmap($('#c-heat'), kp);
  drawHeat();
  const keyCells = cells(kp);
  const shares = keyCells.map((k) => kp.cell_share_pct[k.row][k.col]);
  const raw = kp.raw_position_first_touch;
  $('#keypad-obs').textContent = `전체 터치 ${fmt(kp.touches)}개가 ${keyCells.length}개 칸에 ${Math.min(...shares)}~${Math.max(...shares)}%씩 거의 고르게 나뉩니다. 첫 터치 X좌표의 같은 ID 안 흔들림(표준편차 중앙값 ${raw.X1.within_id_sd_median})이 ID별 평균끼리의 차이(${raw.X1.between_id_sd_of_means})보다 큽니다.`;
  table($('#t-keypad'), ['칸 (행, 열)', '키 중심 B=0 (X, Y)', '키 중심 B=1 (X, Y)', '터치 비율'],
    keyCells.map((k) => [`${k.row + 1}, ${k.col + 1}`, `${k.per[0].x}, ${k.per[0].y}`, `${k.per[1].x}, ${k.per[1].y}`, `${kp.cell_share_pct[k.row][k.col]}%`]));

  // 04
  const seg = $('#seg');
  const keys = Object.keys(tm.interval_by_position);
  let cur = keys[0];
  const ordinal = ['첫', '두', '세', '네', '다섯'];
  const drawHist = () => {
    const d = tm.interval_by_position[cur];
    histogram($('#c-hist'), d.hist, d.quantiles.p50, `${cur} 터치 간격 히스토그램`);
    const q = d.quantiles;
    const idx = keys.indexOf(cur);
    $('#hist-obs').textContent = `${ordinal[idx]} 번째 간격(${idx + 1}→${idx + 2}번째 터치)의 중앙값은 ${ms(q.p50)}, 가운데 50%는 ${ms(q.p25)}~${ms(q.p75)}, 상위 5%는 ${ms(q.p95)} 이상입니다. 오른쪽으로 긴 꼬리가 있어 평균보다 중앙값으로 요약했습니다.`;
    table($('#t-hist'), ['구간', '횟수'], d.hist.counts.map((c, i) => [i === d.hist.counts.length - 1 ? `${fmt(d.hist.edges[i])}ms 이상` : `${fmt(d.hist.edges[i])}~${fmt(d.hist.edges[i + 1])}ms`, fmt(c)]));
  };
  seg.innerHTML = keys.map((k, i) => `<button type="button" data-k="${k}" aria-pressed="${k === cur}">${i + 1}→${i + 2}번째</button>`).join('');
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    cur = b.dataset.k;
    seg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x.dataset.k === cur));
    drawHist();
  });
  drawHist();

  // 05
  const tq = tm.total_time.quantiles;
  $('#strip-legend').innerHTML = '<span><i class="l-dot"></i>입력 1회</span><span><i class="l-med"></i>ID별 중앙값</span><span><i class="l-band"></i>전체 시도의 가운데 50%</span><span><i class="l-line"></i>전체 중앙값</span>';
  const drawStrip = () => strip($('#c-strip'), m.sample_ids.ids, tq);
  drawStrip();
  const lt = v.log_total_time;
  $('#strip-obs').textContent = `${fmt(v.ids)}개 ID 전체로 보면, 같은 ID 안의 변동계수 중앙값이 ${cv.p50} (사분위 ${cv.p25}~${cv.p75})입니다. 가운데 절반의 ID가 시도마다 평균의 ${Math.round(cv.p25 * 100)}~${Math.round(cv.p75 * 100)}% 정도 오르내립니다. 한편 ID별 중앙값도 서로 달라, 빠르기에는 사람 간 차이가 함께 나타납니다 (log 전체 입력 시간: 같은 ID 안 표준편차 중앙값 ${lt.within_id_sd_median}, ID 평균끼리의 표준편차 ${lt.between_id_sd_of_means}).`;
  table($('#t-strip'), ['ID', '시도 수', '중앙값', '최소', '최대'],
    m.sample_ids.ids.map((r) => [r.label, r.attempts, ms(r.median_ms), ms(Math.min(...r.total_time_ms)), ms(Math.max(...r.total_time_ms))]));

  // 06
  const share = Object.values(v.interval_share).map((x) => x.icc1);
  const shareMean = share.reduce((a, b) => a + b, 0) / share.length;
  const iccRows = [
    { label: '입력 빠르기', value: lt.icc1, tip: `log(전체 입력 시간)의 ICC(1)<br>전체 행 기준: ${v.sensitivity_all_rows.log_total_time_icc1}` },
    { label: '리듬 모양', value: shareMean, tip: `각 간격 ÷ 전체 입력 시간, 간격 5개의 ICC 평균<br>범위 ${Math.min(...share)}~${Math.max(...share)}` },
    { label: '키 중심 오프셋 X', value: kp.offset_from_key_center.dx.icc1, tip: '누른 칸의 추정 중심에서 벗어난 가로 거리' },
    { label: '키 중심 오프셋 Y', value: kp.offset_from_key_center.dy.icc1, tip: '누른 칸의 추정 중심에서 벗어난 세로 거리' },
    { label: '첫 터치 좌표 X', value: raw.X1.icc1, tip: '원래 좌표 — 무작위 키 배치가 대부분을 결정' },
    { label: '첫 터치 좌표 Y', value: raw.Y1.icc1, tip: '원래 좌표 — 무작위 키 배치가 대부분을 결정' },
  ];
  const drawIcc = () => hbar($('#c-icc'), iccRows, { max: 1, ticks: [0, 0.25, 0.5, 0.75, 1], fmtVal: (t) => fmt(t, 2), label: '특징별 ICC(1)', labelW: 116 });
  drawIcc();
  $('#icc-obs').textContent = `입력 빠르기의 ICC는 ${fmt(lt.icc1, 2)}로 가장 높고, 속도를 뺀 리듬 모양은 평균 ${fmt(shareMean, 2)}, 키 중심에서 벗어난 정도는 ${fmt(kp.offset_from_key_center.dx.icc1, 2)}~${fmt(kp.offset_from_key_center.dy.icc1, 2)}, 원래 좌표는 ${fmt(raw.X1.icc1, 2)}~${fmt(raw.Y1.icc1, 2)}입니다.`;
  table($('#t-icc'), ['특징', 'ICC(1)'], iccRows.map((r) => [r.label, fmt(r.value, 3)]));

  // 07
  const bg = Object.entries(tm.total_time_by_B).map(([key, g]) => ({ key, ...g }));
  const drawBox = () => boxes($('#c-box'), bg);
  drawBox();
  $('#box-obs').textContent = bg.map((g) => `B=${g.key} ${fmt(g.attempts)}회의 중앙값 ${ms(g.quantiles.p50)}`).join(', ') + '입니다.';
  table($('#t-box'), ['그룹', '시도', '5%', '25%', '중앙값', '75%', '95%'],
    bg.map((g) => [`B=${g.key}`, fmt(g.attempts), ...['p5', 'p25', 'p50', 'p75', 'p95'].map((p) => ms(g.quantiles[p]))]));

  let lastW = window.innerWidth;
  window.addEventListener('resize', () => {
    if (window.innerWidth === lastW) return;
    lastW = window.innerWidth;
    drawReadme(); drawHeat(); drawHist(); drawStrip(); drawIcc(); drawBox();
  });
}

fetch('data/metrics.json')
  .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
  .then(render)
  .catch((err) => {
    const box = $('#error');
    box.hidden = false;
    box.textContent = `분석 데이터(data/metrics.json)를 불러오지 못했습니다: ${err.message}. 로컬에서는 파일을 직접 열지 말고 저장소 루트에서 "python3 -m http.server" 후 /lab/ 으로 접속하세요.`;
  });
