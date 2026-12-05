import { STRINGS, UI_LANGS, UI_LANG_FOR, t } from './i18n.js';
import { barChart, hbarChart, lineChart, balanceBeam } from './charts.js';

// ---------- state ----------
const S = {
  biz: localStorage.getItem('mz_biz') || 'biz_fatima',
  lang: localStorage.getItem('mz_lang') || null,
  tab: 'home',
  data: null,
  chats: {}, // biz -> [{role, content, charts, proposals}]
  lastRun: null,
  pendingDecision: null,
};
const $ = (id) => document.getElementById(id);
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'on') for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) e.append(kid instanceof Node ? kid : String(kid));
  return e;
};
const fill = (node, ...kids) => node.replaceChildren(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
const L = () => S.lang;
const tr = (key, vars) => t(L(), key, vars);

// ---------- formatting ----------
const nf = () => new Intl.NumberFormat(L() === 'en' ? 'en-GB' : 'fr-FR', { maximumFractionDigits: 0 });
const money = (v) => nf().format(Math.round(Number(v)));
const dm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const monthShort = (ym) => new Intl.DateTimeFormat(STRINGS[L()].locale, { month: 'short', timeZone: 'UTC' }).format(new Date(`${ym}-15T00:00:00Z`));
const pct = (x) => `${x > 0 ? '+' : ''}${Math.round(x)}%`;

// ---------- API ----------
async function api(path, body) {
  const res = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const j = await res.json().catch(() => ({}));
  if (!res.ok && !j.error && !('ok' in j)) throw new Error(`HTTP ${res.status}`);
  return j;
}
const loadState = async () => {
  S.data = await api(`/api/state?business_id=${encodeURIComponent(S.biz)}`);
  return S.data;
};

// ---------- language ----------
function applyLang() {
  const s = STRINGS[L()];
  document.documentElement.lang = L() === 'ar' ? 'ar' : L() === 'tzm' ? 'zgh' : L();
  document.documentElement.dir = s.dir;
  document.body.classList.toggle('tfng', L() === 'tzm');
  for (const n of document.querySelectorAll('[data-i18n]')) n.textContent = tr(n.dataset.i18n);
  $('ask').placeholder = tr('ask_placeholder');
  $('mic').setAttribute('aria-label', tr('speak'));
  $('send').setAttribute('aria-label', tr('send'));
  const langs = $('langs');
  fill(langs, ...UI_LANGS.map((code) => h('button', { type: 'button', 'aria-pressed': String(code === L()), class: code === 'tzm' ? 'tf' : null, on: { click: () => setLang(code) } }, STRINGS[code].lang_name)));
}
function setLang(code) {
  S.lang = code;
  localStorage.setItem('mz_lang', code);
  applyLang();
  renderAll();
}

// ---------- tabs ----------
function setTab(tab) {
  S.tab = tab;
  for (const b of document.querySelectorAll('.tabbar button')) {
    if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  for (const v of ['home', 'agent', 'actions', 'insights']) $(`view-${v}`).hidden = v !== tab;
  if (tab === 'agent') setTimeout(() => $('ask').focus(), 50);
}

// ---------- alerts as sentences ----------
function alertSentence(a) {
  const d = a.data || {};
  const cat = (c) => tr(`categories.${c}`);
  switch (a.type) {
    case 'overdraft_now': return tr('alerts.overdraft_now', { balance: money(d.balance) });
    case 'cash_shortfall': return tr('alerts.cash_shortfall', { date: dm(d.date), days: d.days_away, trigger: d.likely_trigger ? tr('alerts.cash_shortfall_trigger', { who: d.likely_trigger.counterparty }) : '' });
    case 'low_cash_ahead': return tr('alerts.low_cash_ahead', { balance: money(d.balance), date: dm(d.date) });
    case 'possible_duplicate': return tr('alerts.possible_duplicate', { amount: money(Math.abs(d.amount)), who: d.counterparty, d1: dm(d.dates[0]), d2: dm(d.dates[1]) });
    case 'spending_spike': return tr('alerts.spending_spike', { category: cat(d.category), amount: money(d.amount), pct: d.increase_pct });
    case 'seasonal_event': return tr('alerts.seasonal_event', { event: tr(`events.${d.event}`), days: d.days_away, pct: d.last_time ? d.last_time.revenue_change_pct : 0 });
    case 'score_milestone': return tr('alerts.score_milestone', { threshold: d.threshold, score: d.score });
    case 'mixed_spending': return tr('alerts.mixed_spending', { pct: Math.round(d.personal_or_unclassified_share * 100) });
    default: return a.type;
  }
}

// ---------- HOME ----------
function renderHome() {
  const d = S.data;
  if (!d) return;
  const v = $('view-home');
  const pending = d.agent.pending_actions;
  const latest = d.agent.notifications[0];
  const top = d.alerts.find((a) => a.severity === 'high');
  let voice;
  if (latest && pending.length) {
    voice = h('article', { class: 'voice arrive' },
      h('p', { class: 'voice-who' }, h('span', { class: 'dot', 'aria-hidden': 'true' }), 'Mizan'),
      h('p', { class: 'voice-text', dir: 'auto' }, latest.message),
      h('div', { class: 'voice-actions' }, h('button', { type: 'button', class: 'btn btn-primary', on: { click: () => setTab('actions') } }, `${tr('see_actions')} (${pending.length})`)));
  } else if (top) {
    voice = h('article', { class: 'voice' },
      h('p', { class: 'voice-who' }, h('span', { class: 'dot', 'aria-hidden': 'true' }), 'Mizan'),
      h('p', { class: 'voice-text' }, alertSentence(top)),
      h('div', { class: 'voice-actions' }, h('button', { type: 'button', class: 'btn btn-primary', on: { click: () => runDaily() } }, tr('demo_check'))));
  } else {
    voice = h('article', { class: 'voice calm' }, h('p', { class: 'voice-who' }, h('span', { class: 'dot', 'aria-hidden': 'true' }), 'Mizan'), h('p', { class: 'voice-text' }, tr('all_good')));
  }

  const bal = d.forecast.start_balance;
  const lm = d.kpis.last_month;
  const pm = d.kpis.previous_month;
  const revDelta = pm && pm.revenue ? ((lm.revenue / pm.revenue) - 1) * 100 : null;

  const sc = d.score;
  const tip = sc.tips[0]?.factor;
  const scoreCard = h('button', { type: 'button', class: 'score', on: { click: () => setTab('insights') }, 'aria-label': `${tr('score_title')} ${sc.score}/100` },
    balanceBeam(sc.score, tr('score_title')),
    h('div', {},
      h('p', { class: 'score-num', dir: 'ltr' }, String(sc.score), h('small', {}, ' /100')),
      h('p', { class: 'score-band' }, `${tr('score_title')} · ${tr(`bands.${sc.band}`)}`),
      tip ? h('p', { class: 'score-tip' }, tr('score_tip', { tip: tr(`tips.${tip}`) })) : null));

  const others = d.alerts.filter((a) => a !== top || latest);
  fill(v, 
    voice,
    h('div', { class: 'balance' }, h('p', { class: 'balance-label' }, tr('balance_today')), h('p', { class: `balance-value ${bal < 0 ? 'neg' : ''}` }, money(bal), h('small', {}, 'MAD'))),
    h('section', { class: 'month' },
      h('h3', {}, `${tr('last_month')} · ${monthShort(lm.month)}`),
      h('div', { class: 'month-grid' },
        h('div', {}, h('p', { class: 'k' }, tr('sales')), h('p', { class: 'v' }, money(lm.revenue))),
        h('div', {}, h('p', { class: 'k' }, tr('spending')), h('p', { class: 'v' }, money(lm.outflows))),
        h('div', {}, h('p', { class: 'k' }, tr('net')), h('p', { class: `v ${lm.net < 0 ? 'neg' : ''}` }, money(lm.net)))),
      h('p', { class: 'delta' }, [revDelta !== null ? `${tr('sales')} ${tr('vs_prev', { pct: pct(revDelta) })}` : '', lm.overdraft_days ? ` · ${tr('overdraft_days', { n: lm.overdraft_days })}` : ''].join(''))),
    scoreCard,
    others.length ? h('section', { class: 'list' }, ...others.slice(0, 5).map((a) => h('div', { class: `alert ${a.severity}` }, h('p', {}, alertSentence(a))))) : null,
  );
}

// ---------- AGENT (chat) ----------
const chat = () => (S.chats[S.biz] ||= []);
function renderChat() {
  const c = $('chat');
  const msgs = [h('div', { class: 'msg agent' }, tr('agent_intro'))];
  for (const m of chat()) {
    if (m.role === 'user') msgs.push(h('div', { class: 'msg me', dir: 'auto' }, m.content));
    else if (m.role === 'thinking') msgs.push(h('div', { class: 'msg agent thinking' }, tr('thinking')));
    else {
      const box = h('div', { class: 'msg agent', dir: 'auto' }, m.content);
      for (const spec of m.charts || []) box.append(chartFromSpec(spec));
      if (m.proposals?.length) box.append(h('div', { class: 'prepared' }, m.proposals.map((p) => tr(`action_types.${p.type}`)).join(' · '), ' — ', h('button', { type: 'button', class: 'link-btn', on: { click: () => setTab('actions') } }, tr('tab_actions'))));
      if ('speechSynthesis' in window) box.append(h('div', { class: 'msg-tools' }, h('button', { type: 'button', class: 'link-btn', on: { click: () => speak(m.content) } }, tr('listen'))));
      msgs.push(box);
    }
  }
  fill(c, ...msgs);
  c.scrollTop = c.scrollHeight;
  fill($('chips'), ...tr('suggestions').map((s) => h('button', { type: 'button', dir: 'auto', on: { click: () => ask(s) } }, s)));
}

async function ask(text) {
  text = String(text || '').trim();
  if (!text || S.busy) return;
  S.busy = true;
  const history = chat().filter((m) => m.role === 'user' || m.role === 'agent').slice(-6).map((m) => ({ role: m.role === 'agent' ? 'assistant' : 'user', content: m.content }));
  chat().push({ role: 'user', content: text }, { role: 'thinking' });
  renderChat();
  try {
    const r = await api('/api/agent', { business_id: S.biz, message: text, history });
    chat().pop();
    if (r.error) throw new Error(r.error.message);
    chat().push({ role: 'agent', content: r.reply, charts: r.charts, proposals: r.proposals });
    showRun(r, 'Question du client');
    await refresh();
  } catch {
    chat().pop();
    chat().push({ role: 'agent', content: tr('error_network') });
  } finally {
    S.busy = false;
    renderChat();
  }
}

// voice in / voice out
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const speechLang = () => ({ ar: 'ar-MA', fr: 'fr-FR', en: 'en-US', tzm: 'fr-FR' })[L()];
let rec = null;
function toggleMic() {
  if (!SR) return;
  if (rec) {
    rec.stop();
    return;
  }
  rec = new SR();
  rec.lang = speechLang();
  rec.interimResults = false;
  rec.onresult = (e) => {
    const text = e.results[0][0].transcript;
    $('ask').value = text;
    ask(text);
    $('ask').value = '';
  };
  rec.onend = () => {
    rec = null;
    $('mic').classList.remove('recording');
    $('ask').placeholder = tr('ask_placeholder');
  };
  $('mic').classList.add('recording');
  $('ask').placeholder = tr('listening');
  rec.start();
}
function speak(text) {
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = /[؀-ۿ]/.test(text) ? 'ar-MA' : speechLang();
  speechSynthesis.speak(u);
}

// ---------- ACTIONS (approval queue) ----------
function paramsLine(a) {
  const p = a.params;
  switch (a.type) {
    case 'REQUEST_DATA_CONSENT': return p.purposes.map((x) => tr(`consent_purposes.${x}`)).join(' + ');
    case 'SEND_PAYMENT_LINK': return `${money(p.amount)} MAD · ${p.description}${p.customer_name ? ` · ${p.customer_name}` : ''}`;
    case 'CREATE_QR_CODE': return `${p.type}${p.amount ? ` · ${money(p.amount)} MAD` : ''}`;
    case 'REQUEST_OVERDRAFT': return `${money(p.amount)} MAD · ${p.duration_months} ${L() === 'ar' ? 'شهور' : L() === 'en' ? 'months' : 'mois'}`;
    case 'CONTACT_SUPPLIER_ABOUT_DUPLICATE': return `${money(p.amount)} MAD · ${p.counterparty}`;
    case 'SET_CASH_RESERVE_GOAL': return `${money(p.weekly_amount)} MAD / ${L() === 'ar' ? 'سيمانة' : L() === 'en' ? 'week' : 'semaine'} → ${money(p.target_amount)} MAD`;
    default: return '';
  }
}

function resultBlock(a) {
  const r = a.result;
  if (!r) return a.error ? h('p', { class: 'result' }, a.error.message) : null;
  switch (a.type) {
    case 'SEND_PAYMENT_LINK':
      return h('div', { class: 'result' }, `${tr('result_link')} : `, h('a', { href: r.url, target: '_blank', rel: 'noopener' }, r.url), ' ', h('a', { href: r.share_url, target: '_blank', rel: 'noopener' }, tr('share_whatsapp')));
    case 'CONTACT_SUPPLIER_ABOUT_DUPLICATE': {
      const btn = h('button', { type: 'button', class: 'link-btn' }, tr('copy'));
      btn.addEventListener('click', async () => {
        await navigator.clipboard?.writeText(r.draft_message);
        btn.textContent = tr('copied');
      });
      return h('div', { class: 'result' }, tr('result_draft'), h('p', { class: 'draft', dir: 'ltr' }, r.draft_message), btn);
    }
    case 'REQUEST_OVERDRAFT': return h('p', { class: 'result' }, tr('result_overdraft', { amount: money(r.authorizedAmount.value), date: r.endDate }));
    case 'REQUEST_DATA_CONSENT': return h('p', { class: 'result' }, tr('result_consent'));
    case 'SET_CASH_RESERVE_GOAL': return h('p', { class: 'result' }, tr('result_goal'));
    case 'CREATE_QR_CODE': return h('p', { class: 'result' }, 'QR ✓');
    default: return null;
  }
}

function renderActions() {
  const d = S.data;
  if (!d) return;
  const pending = d.agent.pending_actions;
  const badge = $('badge');
  badge.hidden = !pending.length;
  badge.textContent = String(pending.length);
  const v = $('view-actions');
  const kids = [h('h3', { class: 'section-title' }, tr('waiting'))];
  if (!pending.length) kids.push(h('p', { class: 'empty' }, tr('nothing_waiting')));
  for (const a of pending) {
    kids.push(h('article', { class: 'card pending' },
      h('h4', {}, tr(`action_types.${a.type}`)),
      h('p', { class: 'params', dir: 'auto' }, paramsLine(a)),
      h('p', { class: 'reason' }, `${tr('why')} : ${tr(`action_why.${a.type}`)}`),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn btn-primary', on: { click: () => startDecision(a, 'approve') } }, tr('approve')),
        h('button', { type: 'button', class: 'btn', on: { click: () => startDecision(a, 'reject') } }, tr('reject'))),
      a.needs_otp ? h('p', { class: 'lock' }, '🔒 OTP') : null));
  }
  const done = d.agent.recent_actions;
  if (done.length) {
    kids.push(h('h3', { class: 'section-title' }, tr('history')));
    for (const a of done) kids.push(h('article', { class: 'card' }, h('h4', {}, tr(`action_types.${a.type}`), ' ', h('span', { class: `status ${a.status}` }, tr(`status.${a.status}`))), h('p', { class: 'params', dir: 'auto' }, paramsLine(a)), resultBlock(a)));
  }
  fill(v, ...kids);
}

function startDecision(a, decision) {
  S.pendingDecision = { action: a, decision };
  if (decision === 'reject') return decide();
  if (a.type === 'REQUEST_DATA_CONSENT') {
    fill($('consent-purposes'), ...a.params.purposes.map((p) => h('li', {}, tr(`consent_purposes.${p}`))));
    $('consent-dialog').showModal();
    return;
  }
  if (a.needs_otp) {
    $('otp').value = '';
    $('otp-error').hidden = true;
    $('otp-what').textContent = `${tr(`action_types.${a.type}`)} · ${paramsLine(a)}`;
    $('otp-dialog').showModal();
    setTimeout(() => $('otp').focus(), 50);
    return;
  }
  decide();
}

async function decide(otp) {
  const { action, decision } = S.pendingDecision;
  const r = await api('/api/approve', { business_id: S.biz, action_id: action.id, decision, otp });
  if (!r.ok && r.error?.code === 'OTP_INVALID') {
    $('otp-error').textContent = tr('otp_wrong');
    $('otp-error').hidden = false;
    if (!$('otp-dialog').open) $('otp-dialog').showModal();
    return false;
  }
  S.pendingDecision = null;
  if (r.follow_up) showRun(r.follow_up, 'Accord du client → l’agent reprend sa tâche');
  else consoleNote(decision === 'approve' ? `Action exécutée par le client : ${action.type}` : `Action refusée par le client : ${action.type}`);
  await refresh();
  return true;
}

// ---------- INSIGHTS ----------
function chartFromSpec(spec) {
  const fmt = (v) => money(v);
  if (spec.metric === 'expenses_by_category') return hbarChart({ labels: spec.x.map((k) => tr(`categories.${k.replace('category.', '')}`)), values: spec.series[0].values, label: tr('expenses_30d'), fmt });
  if (spec.metric === 'cash_forecast') return lineChart({ labels: spec.x.map(dm), values: spec.series[0].values, low: spec.series[1]?.values, high: spec.series[2]?.values, label: tr('forecast_30d'), fmt, annotate: spec.annotations?.[0] ? { x: dm(spec.annotations[0].x), label: tr('below_zero') } : null });
  if (spec.metric === 'score_history') return lineChart({ labels: spec.x.map((x) => monthShort(x.slice(0, 7))), values: spec.series[0].values, label: tr('score_history'), fmt: (v) => String(v), zeroLine: false, yRange: [0, 100] });
  return barChart({ labels: spec.x.map(monthShort), values: spec.series[0].values, label: tr('revenue_12m'), fmt });
}
function renderInsights() {
  const d = S.data;
  if (!d) return;
  const c = d.charts;
  const card = (title, spec, legend) => h('section', { class: 'chart-card' }, h('h3', {}, title), chartFromSpec(spec), legend || null);
  const sc = d.score;
  fill($('view-insights'), 
    card(tr('forecast_30d'), c.cash_forecast, h('p', { class: 'legend' }, h('span', {}, h('i', { style: 'background:rgba(30,139,195,.3)' }), tr('forecast_range')), h('span', {}, h('i', { style: 'background:#B42318' }), tr('below_zero')))),
    card(tr('revenue_12m'), c.revenue),
    card(tr('expenses_30d'), c.expenses),
    h('section', { class: 'chart-card' }, h('h3', {}, `${tr('score_title')} · ${sc.score}/100`), chartFromSpec(c.score_history),
      h('ul', { class: 'purposes' }, ...sc.factors.map((f) => h('li', {}, `${tr(`factors.${f.key}`)} : ${Math.round(f.points)}/${f.max}`))),
      h('p', { class: 'hint' }, tr('score_note'))),
  );
}

// ---------- console (behind the scenes) ----------
function showRun(r, label) {
  S.lastRun = { r, label };
  renderConsole();
}
function consoleNote(text) {
  S.lastRun = { r: null, label: text };
  renderConsole();
}
function renderConsole() {
  const run = $('run');
  if (S.lastRun) {
    const { r, label } = S.lastRun;
    if (!r) fill(run, h('p', {}, label));
    else {
      const brain = (r.brain || []).join(', ') || '—';
      const security = r.flags?.length ? r.flags.map((f) => h('span', { class: 'pill warn' }, f.split(':').slice(0, 2).join(': '))) : [h('span', { class: 'pill ok' }, 'aucun signal de sécurité')];
      fill(run, 
        h('p', {}, h('strong', {}, label)),
        h('div', { class: 'run-meta' }, h('span', { class: 'pill' }, `cerveau : ${brain}`), h('span', { class: 'pill' }, `${r.trace.length} appels d’outils`), h('span', { class: 'pill' }, `${r.proposals.length} action(s) proposée(s)`), ...security),
        h('ol', { class: 'steps' }, ...r.trace.map((s) => h('li', {}, h('span', { class: 'n' }, `#${s.step}`), h('span', {}, h('code', {}, s.tool), h('span', { class: 'args', dir: 'auto' }, JSON.stringify(s.args).slice(0, 220))), h('span', { class: `pill ${s.ok ? 'ok' : 'bad'}` }, s.ok ? 'ok' : s.error || 'refusé')))),
        r.llm_errors?.length ? h('p', { class: 'muted' }, `Repli automatique : ${r.llm_errors.map((e) => `${e.provider} ${e.status || ''}`).join(', ')}`) : null,
      );
    }
  }
  const d = S.data;
  if (!d) return;
  const statusPill = (s) => h('span', { class: `pill ${s.startsWith('functional') ? 'ok' : s.startsWith('excluded') ? 'bad' : s.startsWith('future') ? '' : 'warn'}` }, s.startsWith('functional') ? 'fonctionnel' : s.startsWith('simulated') ? 'simulé (contrat CIH)' : s.startsWith('future') ? 'futur' : 'exclu volontairement');
  fill($('cih'), h('p', { class: 'muted' }, `Mode : ${d.cih.mode === 'mock' ? 'sandbox CIH simulée (contrat BaaS Pro v1.0)' : 'serveur sandbox CIH'} · cerveau : ${d.agent.brain_chain.join(' → ')}`),
    h('table', { class: 'cih-table' }, h('tbody', {}, ...d.cih.integration.map((row) => h('tr', {}, h('td', {}, h('code', {}, row.service), h('div', { class: 'use' }, row.use)), h('td', {}, statusPill(row.status)))))));
  fill($('audit'), ...(d.agent.audit.length ? d.agent.audit.map((a) => h('li', {}, h('span', { class: 'who' }, a.actor), h('span', {}, h('code', {}, a.action)), h('span', { class: 'hash', title: 'Empreinte chaînée' }, a.hash))) : [h('li', {}, h('span', { class: 'muted' }, 'Aucune entrée.'))]));
}

// ---------- header ----------
function renderHead() {
  const p = S.data?.profile;
  if (!p) return;
  $('hello').textContent = tr('greeting', { name: p.owner_first_name });
  $('hello').classList.toggle('tf', L() === 'tzm');
  $('biz').textContent = `${p.display_name} · ${p.city}`;
  $('avatar').textContent = p.owner_first_name.slice(0, 1);
}

function renderAll() {
  renderHead();
  renderHome();
  renderChat();
  renderActions();
  renderInsights();
  renderConsole();
}

async function refresh() {
  await loadState();
  renderAll();
}

// ---------- demo controls ----------
async function withBusy(btn, fn) {
  btn.disabled = true;
  try {
    await fn();
  } catch {
    consoleNote(tr('error_network'));
  } finally {
    btn.disabled = false;
  }
}
async function runDaily() {
  await withBusy($('demo-check'), async () => {
    const r = await api('/api/agent', { business_id: S.biz, trigger: 'daily_check' });
    showRun(r, 'Vérification du matin (déclenchée automatiquement à 8h)');
    await refresh();
    setTab('home');
  });
}

// ---------- boot ----------
async function boot() {
  $('persona').value = S.biz;
  for (const b of document.querySelectorAll('.tabbar button')) b.addEventListener('click', () => setTab(b.dataset.tab));
  $('composer').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('ask').value;
    $('ask').value = '';
    ask(text);
  });
  if (SR) $('mic').addEventListener('click', toggleMic);
  else $('mic').hidden = true;
  $('demo-check').addEventListener('click', runDaily);
  $('demo-event').addEventListener('click', () => withBusy($('demo-event'), async () => {
    const r = await api('/api/simulate-event', { business_id: S.biz, type: 'transaction.created' });
    showRun(r.response?.agent || { trace: [], proposals: [], flags: [], brain: [] }, `Webhook CIH ${r.sent?.type} · signature HMAC ${r.signature_verified ? 'vérifiée' : 'REJETÉE'}`);
    await refresh();
  }));
  $('demo-reset').addEventListener('click', () => withBusy($('demo-reset'), async () => {
    S.data = await api('/api/state', { business_id: S.biz, reset: true });
    S.chats[S.biz] = [];
    S.lastRun = null;
    fill($('run'), h('p', { class: 'muted' }, 'Démo réinitialisée.'));
    renderAll();
    setTab('home');
  }));
  $('persona').addEventListener('change', async (e) => {
    S.biz = e.target.value;
    localStorage.setItem('mz_biz', S.biz);
    S.lastRun = null;
    await loadState();
    S.lang = UI_LANG_FOR[S.data.profile.preferred_language] || 'fr';
    localStorage.setItem('mz_lang', S.lang);
    applyLang();
    renderAll();
    setTab('home');
  });
  // dialogs
  $('otp-cancel').addEventListener('click', () => $('otp-dialog').close());
  $('otp-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const ok = await decide($('otp').value.trim());
    if (ok) $('otp-dialog').close();
  });
  $('consent-cancel').addEventListener('click', () => $('consent-dialog').close());
  $('consent-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('consent-dialog').close();
    await decide();
  });

  await loadState();
  if (!S.lang || !STRINGS[S.lang]) S.lang = UI_LANG_FOR[S.data.profile.preferred_language] || 'fr';
  applyLang();
  renderAll();
  setTab('home');
}

boot().catch(() => {
  document.body.append(h('p', { class: 'error', style: 'padding:24px' }, 'MizanPro ne peut pas joindre son API (/api/state). Lancez « netlify dev » ou vérifiez le déploiement.'));
});
