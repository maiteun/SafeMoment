// SafeMoment Prototype — 한 손 PIN 키패드와 추가 확인 흐름 (개념안)
// 입력 기록은 메모리에만 두고 저장·전송하지 않는다. "평소와 다른 입력"은 시연 스위치로만 재현한다.

const $ = (sel) => document.querySelector(sel);
const fmt = (n, d = 0) => Number(n).toLocaleString('ko-KR', { maximumFractionDigits: d, minimumFractionDigits: d });

const STEPS = [
  ['consent', '1. 동의'],
  ['pin', '2. 엄지 키패드'],
  ['onehand', '3. 한 손 모드'],
  ['arc', '4. 엄지 호 키패드'],
  ['suggest', '5. 한 손 모드 제안'],
  ['verify', '6. 한 번 더 확인'],
  ['alt', '7. 다른 방법'],
  ['settings', '8. 설정'],
  ['compare', '9. 비교 모드'],
];

const state = {
  screen: 'consent',
  consent: false,
  behavior: true,
  layout: 'thumb',
  align: 'center',
  demoUnusual: false,
  suggestDismissed: false,
  pin: newPin(),
  entered: [],
  order: shuffle(),
  taps: [],
  attempts: [],
  last: null,
  msg: '',
  cmp: null,
};
let M = null; // metrics.json

function newPin() {
  return Array.from({ length: 6 }, () => Math.floor(Math.random() * 10)).join('');
}
function shuffle() {
  const d = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  for (let i = d.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}
const median = (a) => {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const sd = (a) => {
  if (a.length < 2) return NaN;
  const m = a.reduce((s, v) => s + v, 0) / a.length;
  return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1));
};

// ---------- 키패드 ----------
// 3×4 격자. 숫자 10개를 9칸 + 맨 아래 가운데에 매번 무작위 배치, 맨 아래 왼쪽은 빈칸
// (공개 데이터의 키 위치, 2021년 앱 화면 캡처와 같은 형태).
// 엄지 호 배치: 쥔 손 쪽 아래 모서리를 엄지 뿌리로 보고, 세 겹의 호 위에 키를 놓는다.
// 좌표는 320×320 기준(%로 변환). 엄지가 편한 가운데 호에 키를 가장 많이 두고,
// 누르기 어려운 먼 호와 엄지 뿌리 쪽 호의 키는 크게 둔다(Trudeau 외 2012, Park 외 2008).
const ARC = { near: { r: 118, size: 62, phis: [25, 65] }, mid: { r: 196, size: 54, phis: [8, 26.5, 45, 63.5, 82] }, far: { r: 276, size: 64, phis: [10, 33, 57, 80] } };
function arcSlots() {
  const slots = [];
  for (const ring of ['far', 'mid', 'near']) {
    for (const phi of ARC[ring].phis) {
      const rad = (phi * Math.PI) / 180;
      slots.push({ ring, size: ARC[ring].size, x: 320 - ARC[ring].r * Math.cos(rad), y: 320 - ARC[ring].r * Math.sin(rad) });
    }
  }
  return slots; // far 4 + mid 5 + near 2 = 11 (숫자 10 + 지우기)
}
function arcKeypadHTML({ align, order }) {
  const slots = arcSlots();
  const del = slots.findIndex((s) => s.ring === 'near'); // 자주 쓰지 않는 지우기를 엄지 뿌리 쪽 아래 칸에
  let di = 0;
  const html = slots.map((s, i) => {
    const x = align === 'left' ? 320 - s.x : s.x;
    const st = `left:${((x - s.size / 2) / 320) * 100}%;top:${((s.y - s.size / 2) / 320) * 100}%;width:${(s.size / 320) * 100}%;height:${(s.size / 320) * 100}%`;
    if (i === del) return `<button type="button" class="key fn" data-fn="del" aria-label="지우기" style="${st}">⌫</button>`;
    const d = order[di++];
    return `<button type="button" class="key ring-${s.ring}" data-d="${d}" data-col="${s.ring === 'far' ? (align === 'left' ? 2 : 0) : s.ring === 'near' ? (align === 'left' ? 0 : 2) : 1}" data-ring="${s.ring}" style="${st}">${d}</button>`;
  }).join('');
  return `<div class="kp arc ${align}" id="kp">${html}</div>`;
}

function keypadHTML({ layout, align, order }) {
  if (layout === 'arc') return arcKeypadHTML({ align: align === 'left' ? 'left' : 'right', order });
  const pos = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10];
  const cells = Array(12).fill(null);
  pos.forEach((p, i) => { cells[p] = order[i]; });
  const html = cells.map((d, p) => {
    const col = p % 3, row = Math.floor(p / 3);
    if (p === 9) return '<span class="key empty" aria-hidden="true"></span>';
    if (p === 11) return '<button type="button" class="key fn" data-fn="del" aria-label="지우기">⌫</button>';
    return `<button type="button" class="key" data-d="${d}" data-col="${col}" data-row="${row}">${d}</button>`;
  }).join('');
  const cls = layout === 'thumb' ? `thumb ${align}` : 'standard';
  return `<div class="kp ${cls}" id="kp">${html}</div>`;
}

function alignHTML() {
  const b = (v, l) => `<button type="button" data-align="${v}" aria-pressed="${state.align === v}">${l}</button>`;
  if (state.layout === 'arc') {
    if (state.align === 'center') state.align = 'right';
    return `<span>엄지 호 키패드</span><div class="align" role="group" aria-label="쥔 손">${b('left', '◀ 왼손')}${b('right', '오른손 ▶')}</div>`;
  }
  if (state.layout !== 'thumb') return '<span>현재 방식 (전체 폭)</span>';
  return `<span>엄지 키패드</span><div class="align" role="group" aria-label="키패드 위치">${b('left', '◀ 왼손')}${b('center', '가운데')}${b('right', '오른손 ▶')}</div>`;
}

// ---------- 화면 ----------
const screens = {
  consent() {
    return `
      <h2>누르는 습관으로<br>한 번 더 지켜드릴게요</h2>
      <p>PIN을 누르는 리듬과 위치를 비밀번호와 함께 확인하는 기능이에요. 켜지 않아도 PIN으로 그대로 이용할 수 있어요.</p>
      <ul class="consent-list">
        <li><b>쓰는 정보</b>PIN을 누를 때의 시간 간격과 키 안에서 누른 위치</li>
        <li><b>쓰지 않는 정보</b>누른 숫자, 위치 정보, 연락처, 다른 앱 사용 기록</li>
        <li><b>언제든 끌 수 있어요</b>설정에서 끄면 쌓인 정보도 함께 지울 수 있어요</li>
      </ul>
      <label class="check"><input type="checkbox" id="c-agree" ${state.consent ? 'checked' : ''}><span>[필수] 행동 특징 정보(민감정보) 처리에 별도로 동의합니다</span></label>
      <div class="grow"></div>
      <button type="button" class="p-btn" id="c-yes" ${state.consent ? '' : 'disabled'}>동의하고 켜기</button>
      <button type="button" class="p-btn sub" id="c-no">켜지 않고 PIN만 쓰기</button>`;
  },

  pin() {
    const dots = Array.from({ length: 6 }, (_, i) => `<i class="${i < state.entered.length ? 'on' : ''}"></i>`).join('');
    return `
      <div class="pin-head">
        <span class="practice">연습용 PIN <code>${state.pin}</code></span>
        <p class="pin-warn">실제 비밀번호는 입력하지 마세요</p>
        <h2>PIN을 입력해 주세요</h2>
      </div>
      <div class="dots" id="dots">${dots}</div>
      <p class="pin-msg ${state.msg.startsWith('!') ? 'err' : ''}" id="pin-msg">${state.msg.replace(/^!/, '')}</p>
      <div class="kp-area">
        <div class="kp-tools">${alignHTML()}</div>
        ${keypadHTML({ layout: state.layout, align: state.align, order: state.order })}
      </div>`;
  },

  done() {
    const a = state.last;
    return `
      <div class="done-mark" aria-hidden="true">✓</div>
      <h2 class="center-t">확인됐어요</h2>
      <p class="center-t">${state.behavior ? '평소처럼 입력해서 추가 확인 없이 통과했어요.' : '행동 확인을 끈 상태라 PIN만 확인했어요.'}</p>
      ${a ? `<div class="stat-line"><span>이번 입력 시간 (첫 터치 → 마지막 터치)</span><b>${fmt(a.total / 1000, 2)}초</b></div>
      <div class="stat-line"><span>터치 간격 중앙값</span><b>${fmt(median(a.intervals))}ms</b></div>` : ''}
      <div class="grow"></div>
      <button type="button" class="p-btn" data-go="pin">다시 입력해 보기</button>
      <button type="button" class="p-btn sub" data-go="settings">설정 보기</button>`;
  },

  verify() {
    return `
      <div class="verify-ico" aria-hidden="true">🔐</div>
      <h2>안전을 위해<br>한 번 더 확인할게요</h2>
      <p>PIN은 맞게 입력하셨어요. 평소 입력과 조금 달라 보여서 다른 방법으로 한 번만 더 확인할게요.</p>
      <button type="button" class="p-link" id="why">왜 이 화면이 떴나요?</button>
      <div class="grow"></div>
      <button type="button" class="p-btn" data-go="alt">다른 방법으로 확인하기</button>
      <button type="button" class="p-btn sub" data-go="pin">PIN 다시 입력하기</button>`;
  },

  alt() {
    const item = (ico, t, s) => `<button type="button" data-altok="1"><span class="ico" aria-hidden="true">${ico}</span><span><b>${t}</b><small>${s}</small></span></button>`;
    return `
      <button type="button" class="p-back" data-go="verify" aria-label="뒤로">←</button>
      <h2>어떤 방법으로 확인할까요?</h2>
      <p>편한 방법을 고르세요. 어떤 방법이든 PIN을 다시 외울 필요는 없어요.</p>
      <div class="alt-list">
        ${item('👆', '휴대폰 생체인증', '이 기기에 등록된 지문이나 얼굴')}
        ${item('💬', '휴대폰 본인확인', '문자로 받은 인증번호 입력')}
        ${item('🪪', '신분증 확인', '신분증 촬영으로 확인')}
      </div>
      <p class="policy">추가 확인을 띄우는 기준과 남은 시도 횟수 안내 <span class="chip">정책 영역 · 미정</span></p>
      <div class="grow"></div>
      <p style="font-size:12px">확인 수단 목록은 예시입니다. 실제 서비스의 수단과 다를 수 있습니다.</p>`;
  },

  altok() {
    return `
      <div class="done-mark" aria-hidden="true">✓</div>
      <h2 class="center-t">확인됐어요</h2>
      <p class="center-t">불편을 드려 죄송해요. 다음부터 더 정확하게 알아볼 수 있도록 이번 입력도 습관에 반영할게요.</p>
      <div class="grow"></div>
      <button type="button" class="p-btn" data-go="pin">처음으로</button>
      <button type="button" class="p-btn sub" data-go="settings">입력 습관 다시 익히기</button>`;
  },

  settings() {
    const cur = state.layout === 'standard' ? 'standard' : state.layout === 'arc' ? `arc-${state.align}` : state.align;
    const b = (v, l) => `<button type="button" data-layout="${v}" aria-pressed="${cur === v}">${l}</button>`;
    return `
      <button type="button" class="p-back" data-go="pin" aria-label="뒤로">←</button>
      <h2>PIN·보안 설정</h2>
      <div class="set-group">
        <h3>누르는 습관으로 보호</h3>
        <div class="set-row"><span>행동 확인 사용<small>끄면 PIN만으로 확인해요</small></span><label class="tog"><input type="checkbox" id="s-beh" ${state.behavior ? 'checked' : ''} aria-label="행동 확인 사용"><span></span></label></div>
        <div class="set-row"><span>새 기기에서 다시 익히기<small>폰을 바꿨다면 습관을 처음부터 익혀요</small></span><button type="button" class="mini" id="s-relearn">다시 익히기</button></div>
        <div class="set-row"><span>쌓인 입력 정보<small id="s-count">이 탭에서 기록된 입력 ${state.attempts.length}회</small></span><button type="button" class="mini" id="s-clear">지우기</button></div>
      </div>
      <div class="set-group">
        <h3>키패드 위치</h3>
        <div class="seg-mini" role="group" aria-label="키패드 위치">${b('standard', '전체 폭 (현재 방식)')}${b('left', '왼손')}${b('center', '엄지 가운데')}${b('right', '오른손')}${b('arc-left', '엄지 호 왼손')}${b('arc-right', '엄지 호 오른손')}</div>
      </div>`;
  },

  compare() {
    const c = state.cmp;
    if (!c || c.phase === 'intro') {
      return `
        <h2>세 배치로 직접 눌러 보기</h2>
        <p>같은 연습용 PIN을 현재 방식(전체 폭), 엄지 격자, 엄지 호 배치로 각각 5번씩 입력해요. 끝나면 내 입력 시간과 흔들림을 비교해 보여드려요.</p>
        <ul class="consent-list">
          <li><b>순서는 무작위</b>먼저 하는 쪽이 손에 덜 익어 불리할 수 있어서 순서를 섞어요</li>
          <li><b>휴대폰으로 해 주세요</b>마우스 클릭은 손가락 터치와 달라 비교가 어려워요</li>
          <li><b>기록은 이 탭에만</b>저장하거나 전송하지 않아요</li>
        </ul>
        <div class="grow"></div>
        <button type="button" class="p-btn" id="cmp-start">시작하기</button>`;
    }
    if (c.phase === 'result') return compareResult();
    const r = c.order[c.round];
    const done = c.data[r].length;
    const prog = Array.from({ length: 5 }, (_, i) => `<i class="${i < done ? 'on' : ''}"></i>`).join('');
    const dots = Array.from({ length: 6 }, (_, i) => `<i class="${i < state.entered.length ? 'on' : ''}"></i>`).join('');
    return `
      <div class="pin-head">
        <span class="practice">연습용 PIN <code>${c.pin}</code></span>
        <h2>${c.round + 1}/${c.order.length} · ${LAYOUT_NAME[r]}</h2>
      </div>
      <div class="cmp-prog">${prog}</div>
      <p class="cmp-tag">${done}/5회 완료</p>
      <div class="dots" id="dots">${dots}</div>
      <p class="pin-msg ${state.msg.startsWith('!') ? 'err' : ''}" id="pin-msg">${state.msg.replace(/^!/, '')}</p>
      <div class="kp-area">
        ${keypadHTML({ layout: r, align: state.align, order: state.order })}
      </div>`;
  },
};

const LAYOUT_NAME = { standard: '현재 방식 (전체 폭)', thumb: '엄지 격자', arc: '엄지 호' };
const LAYOUT_SHORT = { standard: '현재', thumb: '격자', arc: '호' };

function summarize(list) {
  return {
    n: list.length,
    total: median(list.map((a) => a.total)),
    interval: median(list.flatMap((a) => a.intervals)),
    cv: sd(list.map((a) => a.total)) / (list.reduce((s, a) => s + a.total, 0) / list.length),
    off: median(list.flatMap((a) => a.offsets)),
  };
}

function compareResult() {
  const c = state.cmp;
  const keys = ['standard', 'thumb', 'arc'];
  const S = Object.fromEntries(keys.map((k) => [k, summarize(c.data[k])]));
  const mouse = c.pointerTypes.has('mouse');
  const bars = (title, pick, unit, d = 0) => {
    const vals = keys.map((k) => pick(S[k]));
    const mx = Math.max(...vals) || 1;
    return `<div class="res-row"><h4>${title}</h4>${keys.map((k, i) => `
      <div class="res-bar"><span>${LAYOUT_SHORT[k]}</span><div class="t"><div class="f${i ? ' b' : ''}" style="width:${(vals[i] / mx) * 100}%"></div></div><span class="n">${fmt(vals[i], d)}${unit}</span></div>`).join('')}</div>`;
  };
  return `
    <h2>내 입력 비교 결과</h2>
    <p>${c.order.map((k) => LAYOUT_SHORT[k]).join(' → ')} 순서로 각 5회 입력했어요.${mouse ? ' <b>마우스 입력이 섞여 있어요.</b>' : ''}</p>
    <div class="res">
      ${bars('입력 시간 중앙값 (첫 터치 → 마지막 터치)', (x) => x.total, 'ms')}
      ${bars('터치 간격 중앙값', (x) => x.interval, 'ms')}
      ${bars('시도마다의 흔들림 (변동계수)', (x) => x.cv * 100, '%', 1)}
      ${bars('키 중심에서 벗어난 정도 (키 크기 대비)', (x) => x.off * 100, '%', 1)}
    </div>
    <p class="caveat">한 사람이 15번 입력한 결과예요. 어느 배치가 더 낫다는 증거가 아니라, 가설을 직접 느껴 보는 체험이에요. 여러 사람이 참여한 테스트가 있어야 판단할 수 있어요.</p>
    <div class="grow"></div>
    <button type="button" class="p-btn sub" id="cmp-again">다시 비교하기</button>`;
}

// ---------- 렌더 ----------
function render() {
  const view = ['onehand', 'suggest', 'arc'].includes(state.screen) ? 'pin' : state.screen;
  $('#screen').innerHTML = screens[view]();
  $('#screen').scrollTop = 0;
  const stepKey = { done: 'pin', altok: 'alt' }[state.screen] || state.screen;
  document.querySelectorAll('#steps button').forEach((b) => b.setAttribute('aria-current', b.dataset.s === stepKey ? 'step' : 'false'));
  renderNotes(stepKey);
}

function go(screen) {
  hideSheet();
  hideToast();
  state.msg = '';
  state.entered = [];
  state.taps = [];
  if (screen === 'onehand') { state.layout = 'thumb'; state.align = 'right'; }
  if (screen === 'suggest') { state.layout = 'thumb'; state.align = 'center'; }
  if (screen === 'arc') { state.layout = 'arc'; state.align = 'right'; }
  state.screen = screen;
  state.order = shuffle();
  render();
  if (screen === 'suggest') showSuggest('right', true);
}

// ---------- 입력 처리 ----------
function onKey(e) {
  const k = e.target.closest('.key');
  if (!k) return;
  e.preventDefault();
  if (k.dataset.fn === 'del') { state.entered.pop(); state.taps.pop(); return refreshPin(); }
  if (state.entered.length >= 6) return;
  const r = k.getBoundingClientRect();
  state.taps.push({
    t: performance.now(),
    col: +k.dataset.col,
    off: Math.hypot((e.clientX - r.left) / r.width - 0.5, (e.clientY - r.top) / r.height - 0.5),
    dx: (e.clientX - r.left) / r.width - 0.5,
    type: e.pointerType || 'unknown',
  });
  noteSeen(e.pointerType);
  state.entered.push(k.dataset.d);
  refreshPin();
  if (state.entered.length === 6) setTimeout(finishAttempt, 120);
}

function refreshPin() {
  const dots = $('#dots');
  if (dots) dots.querySelectorAll('i').forEach((d, i) => d.classList.toggle('on', i < state.entered.length));
}

function attemptFromTaps(taps) {
  const ts = taps.map((t) => t.t);
  return {
    total: ts[5] - ts[0],
    intervals: ts.slice(1).map((t, i) => t - ts[i]),
    offsets: taps.map((t) => t.off),
    taps,
  };
}

function finishAttempt() {
  const inCompare = state.screen === 'compare';
  const target = inCompare ? state.cmp.pin : state.pin;
  const ok = state.entered.join('') === target;
  const taps = state.taps;
  state.entered = [];
  state.taps = [];
  state.order = shuffle();
  if (!ok) {
    state.msg = '!PIN이 맞지 않아요. 다시 입력해 주세요';
    render();
    const d = $('#dots');
    if (d) d.classList.add('shake');
    return;
  }
  const a = attemptFromTaps(taps);
  if (inCompare) {
    const c = state.cmp;
    c.data[c.order[c.round]].push(a);
    taps.forEach((t) => c.pointerTypes.add(t.type));
    if (c.data[c.order[c.round]].length >= 5) {
      if (c.round < c.order.length - 1) { c.round += 1; state.msg = `좋아요. 이제 ${LAYOUT_NAME[c.order[c.round]]} 배치로 5번 입력해 주세요`; } else { c.phase = 'result'; state.msg = ''; }
    } else state.msg = '';
    return render();
  }
  state.attempts.push(a);
  state.last = a;
  state.msg = '';
  if (state.behavior && state.demoUnusual) {
    state.demoUnusual = false;
    $('#demo-unusual').checked = false;
    state.screen = 'verify';
    return render();
  }
  state.screen = 'done';
  render();
  maybeSuggest();
}

// 시연용 규칙: 가운데 배치에서 최근 12회 터치 중 한쪽 끝 열의 벗어남이 반대쪽보다 1.4배 이상 크면 반대쪽으로 붙이기를 제안
function maybeSuggest() {
  if (state.layout !== 'thumb' || state.align !== 'center' || state.suggestDismissed) return;
  const recent = state.attempts.slice(-4).flatMap((a) => a.taps);
  const left = recent.filter((t) => t.col === 0).map((t) => t.off);
  const right = recent.filter((t) => t.col === 2).map((t) => t.off);
  if (left.length < 5 || right.length < 5) return;
  const l = median(left), r = median(right);
  if (l >= r * 1.4) showSuggest('right');
  else if (r >= l * 1.4) showSuggest('left');
}

// ---------- 시트·토스트 ----------
function showSheet(html) {
  $('#sheet').innerHTML = html;
  $('#sheet').hidden = false;
  $('#sheet-back').hidden = false;
}
function hideSheet() { $('#sheet').hidden = true; $('#sheet-back').hidden = true; }
function hideToast() { $('#toast').hidden = true; }

function showSuggest(side, demo = false) {
  if (state.screen !== 'pin' && state.screen !== 'suggest' && state.screen !== 'done') return;
  if (state.screen === 'done') { state.screen = 'pin'; render(); }
  const label = side === 'right' ? '오른쪽' : '왼쪽';
  $('#toast').innerHTML = `<p>${label} 손으로 누르기 편하게 키패드를 ${label}으로 붙일까요?${demo ? '<br><small style="opacity:.7">시연: 한쪽 끝 키에서 터치가 반복해서 흔들릴 때 뜨는 제안</small>' : ''}</p>
    <div class="row"><button type="button" class="no" id="t-no">괜찮아요</button><button type="button" class="yes" id="t-yes" data-side="${side}">${label}으로 붙이기</button></div>`;
  $('#toast').hidden = false;
}

// ---------- 이벤트 ----------
$('#phone').addEventListener('pointerdown', (e) => {
  if (e.target.closest('.kp')) onKey(e);
});
$('#phone').addEventListener('click', (e) => {
  const t = e.target;
  // 키보드로 누른 키(click만 발생, detail 0)도 같은 입력으로 처리
  const key = t.closest('.key');
  if (key && e.detail === 0) {
    const r = key.getBoundingClientRect();
    return onKey({ target: key, preventDefault() {}, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, pointerType: 'keyboard' });
  }
  const goBtn = t.closest('[data-go]');
  if (goBtn) return go(goBtn.dataset.go);
  if (t.closest('[data-altok]')) { state.screen = 'altok'; return render(); }
  const al = t.closest('[data-align]');
  if (al) { state.align = al.dataset.align; return render(); }
  const lay = t.closest('[data-layout]');
  if (lay) {
    const v = lay.dataset.layout;
    if (v === 'standard') state.layout = 'standard';
    else if (v.startsWith('arc-')) { state.layout = 'arc'; state.align = v.slice(4); }
    else { state.layout = 'thumb'; state.align = v; }
    return render();
  }
  if (t.id === 'c-yes') { state.behavior = true; return go('pin'); }
  if (t.id === 'c-no') { state.behavior = false; return go('pin'); }
  if (t.id === 'why') {
    return showSheet(`<h3>왜 이 화면이 떴나요?</h3>
      <p>누르는 리듬과 위치는 자세, 한 손 사용, 걷는 중인지 같은 상황에 따라 같은 사람이라도 달라질 수 있어요. 잘못 입력하신 게 아니에요.</p>
      <p>이번 입력이 평소와 조금 달라 보여서 안전을 위해 한 번 더 확인하는 거예요. 정확한 판단 이유는 보안을 위해 알려드리지 않아요.</p>
      <button type="button" class="p-btn sub" data-go="settings">새 폰으로 바꿨다면: 입력 습관 다시 익히기</button>
      <button type="button" class="p-btn" id="sheet-close">확인</button>`);
  }
  if (t.id === 'sheet-close' || t.id === 'sheet-back') return hideSheet();
  if (t.id === 't-no') { state.suggestDismissed = true; return hideToast(); }
  if (t.id === 't-yes') { state.layout = 'thumb'; state.align = t.dataset.side; hideToast(); state.screen = 'onehand'; return render(); }
  if (t.id === 's-relearn') { state.attempts = []; return showSheet('<h3>다시 익히는 중이에요</h3><p>앞으로 몇 번의 입력은 습관을 익히는 데만 쓰고, 평소와 다르다는 이유로 추가 확인을 요청하지 않아요.</p><p style="font-size:12px">익히는 기간은 정책 영역이라 정하지 않았어요.</p><button type="button" class="p-btn" id="sheet-close">확인</button>'); }
  if (t.id === 's-clear') { state.attempts = []; state.last = null; return render(); }
  if (t.id === 'cmp-start' || t.id === 'cmp-again') {
    const order = ['standard', 'thumb', 'arc'];
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    state.cmp = { phase: 'run', order, round: 0, data: { standard: [], thumb: [], arc: [] }, pin: newPin(), pointerTypes: new Set() };
    state.entered = []; state.taps = []; state.msg = ''; state.order = shuffle();
    return render();
  }
});
$('#phone').addEventListener('change', (e) => {
  if (e.target.id === 'c-agree') { state.consent = e.target.checked; $('#c-yes').disabled = !state.consent; }
  if (e.target.id === 's-beh') state.behavior = e.target.checked;
});

$('#steps').innerHTML = STEPS.map(([s, l]) => `<button type="button" data-s="${s}">${l}</button>`).join('');
$('#steps').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.s === 'compare') state.cmp = null;
  go(b.dataset.s);
});
$('#demo-unusual').addEventListener('change', (e) => { state.demoUnusual = e.target.checked; if (e.target.checked && !['pin', 'onehand', 'suggest', 'arc'].includes(state.screen)) go('pin'); });
$('#demo-suggest').addEventListener('click', () => { if (!['pin', 'onehand', 'suggest'].includes(state.screen)) go('pin'); state.align = 'center'; state.layout = 'thumb'; render(); showSuggest('right', true); });
$('#demo-newpin').addEventListener('click', () => { state.pin = newPin(); if (['pin', 'onehand', 'arc'].includes(state.screen)) render(); });

const seen = new Set();
function noteSeen(type) {
  if (!type || seen.has(type)) return;
  seen.add(type);
  $('#pointer-note').textContent = `입력 방식: ${[...seen].map((t) => ({ touch: '손가락 터치', mouse: '마우스', pen: '펜' }[t] || t)).join(', ')}${seen.has('mouse') ? ' · 마우스는 터치와 달라 비교 모드 결과가 의미 없을 수 있어요' : ''}`;
}

// ---------- 주석 ----------
function notesData() {
  const r = M && M.reach, v = M && M.variability, k = M && M.keypad;
  const byD = r ? Object.fromEntries(r.interval_by_distance.map((x) => [x.cells, x.median_ms])) : {};
  const far = r ? r.interval_by_distance.filter((x) => x.cells >= 3) : [];
  const reachLine = r
    ? `앞 키에서 멀수록 다음 키까지 오래 걸립니다. 같은 키 ${fmt(byD[0])}ms → 1칸 ${fmt(byD[1])}ms → 2칸 ${fmt(byD[2])}ms → 3칸 이상 ${fmt(Math.min(...far.map((x) => x.median_ms)))}~${fmt(Math.max(...far.map((x) => x.median_ms)))}ms. 같은 사람 안에서 봐도 ID ${fmt(r.within_id.ids)}개 중 ${fmt(r.within_id.share_far_slower * 100)}%가 먼 키에서 더 느렸습니다(중앙값 +${fmt(r.within_id.far_minus_near_median_ms)}ms).`
    : '데이터를 불러오지 못했습니다.';
  const col = k && k.x_offset_sd_by_column;
  const colLine = col
    ? `키 중심에서의 가로 흩어짐이 왼쪽 열에서 가장 큽니다: B=0 왼쪽 ${col['0'].col0} · 오른쪽 ${col['0'].col2}, B=1 왼쪽 ${col['1'].col0} · 오른쪽 ${col['1'].col2}. 두 기기 그룹 모두 같은 방향입니다. 어느 손으로 눌렀는지는 데이터에 없습니다.`
    : '데이터를 불러오지 못했습니다.';
  const varLine = v
    ? `같은 ID 안에서도 6자리 전체 입력 시간이 평균의 약 ${Math.round(v.total_time_cv_per_id.quantiles.p50 * 100)}% 흔들립니다(변동계수 중앙값, ${fmt(v.ids)}개 ID). 사람마다 가장 일관된 신호인 빠르기도 ICC ${fmt(v.log_total_time.icc1, 2)} 수준입니다.`
    : '데이터를 불러오지 못했습니다.';
  const D = (s) => `<span class="ev-tag data">우리 분석</span>${s}`;
  const L = (s) => `<span class="ev-tag lit">연구</span>${s}`;
  const S2 = (s) => `<span class="ev-tag sec">2차</span>${s}`;
  const X = (s) => `<span class="ev-tag lim">한계</span>${s}`;
  return {
    consent: {
      title: '행동 정보 활용 안내·동의', tags: ['설계 요건'],
      ev: [
        L('개인정보보호법 시행령 제18조 제3호는 "개인의 신체적, 생리적, 행동적 특징에 관한 정보로서 특정 개인을 알아볼 목적으로" 생성한 정보를 민감정보로 봅니다. 민감정보는 다른 동의와 별도로 동의를 받아야 합니다(법 제23조).'),
        L('가속도 센서 데이터만으로도 활동, 건강, 입력한 텍스트까지 추정될 수 있다는 연구가 있습니다(Kröger 외, 2019). 그래서 쓰는 정보와 쓰지 않는 정보를 나눠 보여줍니다.'),
        L('NIST SP 800-63B-4는 생체인증이 아닌 대체 수단을 항상 제공하라고 요구합니다. "켜지 않고 PIN만 쓰기"가 그 자리입니다.'),
      ],
      design: ['동의 체크를 해야 "켜기" 버튼이 활성화됩니다.', '거절해도 서비스는 그대로 이용할 수 있습니다.'],
      limits: [X('PIN 입력 리듬이 법상 민감정보에 명시적으로 해당하는지는 확인하지 못했습니다. 법률 검토가 필요합니다.')],
    },
    pin: {
      title: '엄지 키패드', tags: ['H1'],
      ev: [
        D(reachLine),
        L('현장 관찰 1,333건 중 화면을 조작하던 780명의 49%가 한 손으로 폰을 쥐었습니다(Hoober, 2013).'),
        S2('현재 방식(AS-IS): 2021-09-09 개인 블로그의 카카오뱅크 앱 캡처를 보면, 6자리 인증 비밀번호 입력 키패드는 화면 아래쪽 전체 폭을 쓰는 3×4 격자이고 숫자 배치가 매번 바뀝니다. 맨 아래 줄은 왼쪽 빈칸, 가운데 숫자, 오른쪽 지우기입니다. 현재 앱과는 다를 수 있습니다.'),
        D('캡처 속 키 열의 가로 위치는 화면 폭의 0.16·0.50·0.83이고, 공개 데이터에서 추정한 키 중심은 0.16·0.51·0.84입니다. 맨 아래 줄에 가운데 칸만 숫자인 것도 같습니다. 공개 데이터가 이런 전체 폭 키패드에서 수집됐을 가능성이 높습니다(추정).'),
      ],
      design: ['키패드 폭을 줄이고 키 사이 간격을 좁혀 엄지 이동 거리를 줄였습니다. 키 높이는 거의 유지했습니다.', '숫자 배치는 매번 무작위로 섞습니다. 보안 장치는 그대로입니다.', '키패드 위 버튼으로 왼손·가운데·오른손 위치를 바로 바꿀 수 있습니다.', '설정에서 "전체 폭 (현재 방식)"을 고르면 현재 방식과 비교할 수 있습니다. 비교 모드에서는 세 배치의 입력 시간을 직접 잴 수 있습니다.'],
      limits: [X('키 간격을 줄이면 잘못 누르는 경우가 늘 수 있습니다. 이 맞교환은 여러 사람이 참여한 테스트로만 판단할 수 있습니다.'), X('공개 데이터의 키패드 실제 크기(mm)는 알 수 없어 거리는 "칸" 단위로만 비교했습니다.')],
    },
    onehand: {
      title: '한 손 모드', tags: ['H1', 'H2'],
      ev: [
        D(colLine),
        L('한 손 사용자의 67%가 오른손 엄지로 눌렀습니다(Hoober, 2013).'),
        L('같은 저자는 2017년 관찰에서 "사람들은 몇 초마다 쥐는 방식을 바꾼다"고 보완했습니다(Hoober, 2017).'),
      ],
      design: ['키패드를 쥔 손 쪽으로 붙여 반대쪽 끝 키까지의 거리를 줄입니다.', '쥐는 방식이 자주 바뀐다는 근거에 따라, 고정 설정이 아니라 키패드 위에서 한 번에 바꿀 수 있게 했습니다.'],
      limits: [X('손 쪽으로 붙였을 때 실제로 정확도가 오르는지는 검증하지 않았습니다.')],
    },
    arc: {
      title: '엄지 호 키패드', tags: ['H2′', '실험안'],
      ev: [
        L('오른손 사용자 10명의 한 손 탭 실험에서, 엄지 뿌리 가까운 오른쪽 아래 키가 가장 느리고 부정확했습니다(엄지를 과하게 굽혀야 함). 엄지가 편한 자세인 오른쪽 위·왼쪽 가운데 키가 가장 좋았습니다. 저자들은 자주 쓰는 키를 엄지 뿌리 근처에 두지 말라고 권합니다(Trudeau 외, J. Biomechanics, 2012).'),
        L('한 손 엄지 입력 30명 실험에서 키가 클수록 성공률이 높았고, 작은 키는 가장자리·모서리에서 가장 많이 실패했습니다(Park 외, MobileHCI, 2008. 소형 PDA로 실험).'),
        D(colLine),
        L('한 손용 곡선·사분원 키보드는 작은 키의 QWERTY보다 오류가 적었지만 더 빠르지는 않았습니다(Zhang & Deng, AVI, 2022, 18명).'),
      ],
      design: ['가설 H2′: 엄지가 편한 가운데 띠에 키를 많이 두고, 누르기 어려운 먼 끝과 엄지 뿌리 쪽 키를 크게 만들면 위치에 따른 부정확함이 줄어들 것이다.', '쥔 손 쪽 아래 모서리를 엄지 뿌리로 보고 세 겹의 호에 키를 놓았습니다. 가운데 호에 5개(크기 54), 먼 호에 4개(64), 엄지 뿌리 쪽 호에 2개(62)입니다(320 기준 단위).', '엄지 뿌리 쪽에는 자주 쓰지 않는 지우기를 두었습니다.', '숫자 10개는 매번 무작위로 섞습니다. 왼손·오른손 버튼으로 좌우를 뒤집습니다.'],
      limits: [X('PIN 숫자판의 호 배치를 직접 실험한 연구는 찾지 못했습니다. 실험안입니다.'), X('무작위 키패드는 고정 키패드보다 입력이 느리다는 보고가 있습니다(Ryu 외, 2010. 검색 결과로만 확인). 격자가 아닌 배치는 숫자 찾는 시간을 더 늘릴 수 있습니다. 비교 모드에서 직접 재 볼 수 있습니다.'), X('엄지가 닿는 범위는 손 크기, 기기 크기, 쥐는 방식에 따라 달라집니다(Bergstrom-Lehtovirta & Oulasvirta, CHI, 2014. 검색 결과로만 확인). 여기 반지름은 시연용 값 하나입니다.')],
    },
    suggest: {
      title: '한 손 모드 제안', tags: ['H2', '차별화'],
      ev: [D(colLine), L('한 손 사용자의 67%가 오른손 엄지를 씁니다(Hoober, 2013).')],
      design: ['행동 데이터를 본인 확인에만 쓰지 않고, <b>누르기 쉽게 돕는 데도</b> 씁니다.', '입력이 한쪽 끝 열에서 반복해서 흔들리면 반대쪽으로 붙이기를 <b>제안만</b> 하고 자동으로 바꾸지 않습니다. "괜찮아요"를 누르면 다시 묻지 않습니다.', '시연 규칙: 가운데 배치에서 최근 4회 입력 중 한쪽 끝 열의 벗어남 중앙값이 반대쪽보다 1.4배 이상 크면 제안합니다.'],
      limits: [X('제안 규칙은 시연용입니다. 입력 패턴만으로 쥔 손을 맞힐 수 있는지는 검증하지 않았습니다.')],
    },
    verify: {
      title: '한 번 더 확인', tags: ['H3'],
      ev: [
        D(varLine),
        L('같은 사람도 앉아 있을 때와 걸을 때 판별 성능이 다릅니다(HMOG, EER 10.05% vs 7.16%, Sitová 외, 2016). 터치 습관 인증의 오류율은 같은 세션 0%에서 1주일 뒤 4% 아래로 올라갑니다(Touchalytics, Frank 외, 2013).'),
        L('NIST SP 800-63B-4: 생체 비교는 확률적이라 단독 인증 수단으로 인정하지 않습니다. 키 입력 패턴과 폰을 쥐는 각도도 생체인증으로 분류합니다.'),
      ],
      design: ['"평소와 다른 입력이 감지됐어요" 대신 "안전을 위해 한 번 더 확인할게요"라고 씁니다. PIN은 맞았다는 사실을 먼저 알려 사용자를 탓하지 않습니다.', '"왜 이 화면이 떴나요?"에서는 원인을 단정하지 않고, 자세나 상황에 따라 누르는 방식이 달라질 수 있다고 설명합니다.', '새 기기라면 습관을 다시 익히는 경로로 바로 갈 수 있습니다.'],
      limits: [X('이 화면은 시연 도구의 스위치로만 뜹니다. 실제 판정 모델은 없습니다.'), X('새 문구가 불안을 줄이는지는 사용자 반응을 측정해야 알 수 있습니다.')],
    },
    alt: {
      title: '다른 방법으로 확인', tags: ['H3', 'NIST'],
      ev: [
        L('NIST SP 800-63B-4 §3.2.3: 생체인증이 아닌 대체 인증 수단을 항상 제공해야 합니다.'),
        L('같은 문서 §8: 남은 시도 횟수를 명확히 안내하고, 기다려야 한다면 얼마나 기다려야 하는지 알리라고 권고합니다.'),
      ],
      design: ['대체 수단을 여러 개 보여주고 사용자가 고르게 합니다.', '남은 시도 안내 자리는 만들어 두되 값은 비워 둡니다.'],
      limits: [X('추가 확인을 띄우는 기준, 시도 횟수, 잠금 정책은 보안 정책 영역이라 정하지 않았습니다.'), X('확인 수단 목록은 예시이며 카카오뱅크의 실제 수단을 확인하지 않았습니다.')],
    },
    settings: {
      title: '설정', tags: ['설계 요건', 'H3'],
      ev: [
        L('개인정보보호법상 민감정보 별도 동의(법 제23조)와 연결해, 동의를 거둘 수 있는 자리가 필요합니다.'),
        D('기기 관련 변수 B에 따라 키패드 모양 자체가 다릅니다(B=1의 세로 키 간격이 더 넓음). 폰을 바꾸면 입력 습관도 달라질 수 있어 "다시 익히기"를 둡니다.'),
      ],
      design: ['행동 확인 끄기, 새 기기에서 다시 익히기, 쌓인 입력 정보 지우기를 한 곳에 모았습니다.', '키패드 위치(전체 폭 현재 방식, 왼손, 엄지 가운데, 오른손)를 고를 수 있습니다.'],
      limits: [X('다시 익히는 기간과 그동안의 보안 수준은 정책 영역이라 정하지 않았습니다.')],
    },
    compare: {
      title: '비교 모드', tags: ['H1 체험'],
      ev: [D(reachLine)],
      design: ['같은 연습용 PIN을 현재 방식(전체 폭), 엄지 격자, 엄지 호 배치로 5회씩 입력하고, 입력 시간·간격·흔들림·키 중심 벗어남을 비교합니다.', '먼저 하는 쪽이 불리할 수 있어 순서를 무작위로 정합니다.', '입력 방식(터치/마우스)을 기록해 마우스가 섞이면 알려 줍니다.'],
      limits: [X('한 사람의 결과라 일반화할 수 없습니다.'), X('웹 키패드는 네이티브 앱과 측정 환경이 달라 공개 데이터 수치와 직접 비교하지 않습니다.')],
    },
  };
}

function renderNotes(key) {
  const n = notesData()[key];
  const li = (a) => a.map((x) => `<li>${x}</li>`).join('');
  $('#notes').innerHTML = `
    <article class="note-card">
      <div class="tags">${n.tags.map((t) => `<span>${t}</span>`).join('')}</div>
      <h2>${n.title}</h2>
      <h3>근거</h3><ul>${li(n.ev)}</ul>
      <h3>설계 결정</h3><ul>${li(n.design)}</ul>
      <h3>이 화면이 증명하지 않는 것</h3><ul>${li(n.limits)}</ul>
      <p class="src muted">우리 분석: KakaoBank Touch Data V1 (2023) 직접 집계 · 분석 코드 analysis/explore_dataset.py${M ? ` · 생성일 ${M.meta.generated}` : ''}<br>
      연구: Hoober (UXmatters, 2013-02-18 / 2017-03-06), Sitová 외 (IEEE TIFS, 2016), Frank 외 (IEEE TIFS, 2013), NIST SP 800-63B-4, Kröger 외 (ICCSP, 2019), 개인정보 보호법 제23조·시행령 제18조</p>
    </article>`;
}

fetch('../data/metrics.json')
  .then((r) => (r.ok ? r.json() : null))
  .catch(() => null)
  .then((m) => { M = m; render(); });
render();
