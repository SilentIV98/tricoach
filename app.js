import { STRINGS } from './i18n.js';
import { Store } from './store.js';
import {
  generatePlan, nextMonday, addDays, WEEKDAYS, WEEKS, LENGTHS, PHASES, phaseOf,
  stepsToLines, weekSummary, isRecoveryWeek, isTestWeek,
  DEFAULT_RUN_PACE, DEFAULT_BIKE_KMH, DEFAULT_SWIM_100, fmtPace, parseMinSec, ZONE_FEEL, EFFORT_NAME, zoneTarget,
} from './plan.js';

const store = new Store();
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lang = () => store.settings.lang || 'en';
const t = (k, ...a) => { const v = STRINGS[lang()][k] ?? STRINGS.en[k] ?? k; return typeof v === 'function' ? v(...a) : v; };

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
const weekdayOf = (iso) => WEEKDAYS[(new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7];
const fmtDate = (iso, opts = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString(lang() === 'de' ? 'de-DE' : 'en-GB', { ...opts, timeZone: 'UTC' });

const SPORT_ICON = {
  swim: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 17c2 0 2-1.5 4-1.5S8 17 10 17s2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 4-1.5M2 21c2 0 2-1.5 4-1.5S8 21 10 21s2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 4-1.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="16" cy="6" r="2.2" fill="currentColor"/><path d="M5 13l5-5 3 3 3-1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  bike: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5.5" cy="16.5" r="3.5" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="18.5" cy="16.5" r="3.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M5.5 16.5L9 9h6l3.5 7.5M9 9l3 7.5h-6.5M12 6h3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  run: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="14.5" cy="4.5" r="2.2" fill="currentColor"/><path d="M7 21l3-6 3 2v5M10 15l1.5-5.5L15 11l3 1M11.5 9.5L8 10l-2 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  strength: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10v4M6 8v8M18 8v8M21 10v4M6 12h12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
};

// ---------- derived state ----------
function activitySport(typeKey = '') {
  const k = typeKey.toLowerCase();
  if (k.includes('swim')) return 'swim';
  if (k.includes('cycl') || k.includes('bik') || k.includes('ride')) return 'bike';
  if (k.includes('run')) return 'run';
  if (k.includes('strength') || k.includes('fitness_equipment') || k.includes('hiit')) return 'strength';
  return 'other';
}

function matchActivities(sessions, activities) {
  const map = {};
  const used = new Set();
  const byDate = {};
  (activities || []).forEach((a) => { (byDate[a.date] ||= []).push(a); });
  for (const s of [...sessions].sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order)) {
    const a = (byDate[s.date] || []).find((x) => !used.has(x.id) && activitySport(x.typeKey) === s.sport);
    if (a) { used.add(a.id); map[s.id] = a; }
  }
  return map;
}


// ---------- learning from Garmin ----------
// Once a day: compare what she actually did with the plan and adjust the
// future: easy pace/speed per sport, and overall load if sessions get missed.
const median = (xs) => { const a = [...xs].sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; };
const nudge = (oldV, obs, maxStep = 0.1) => { // move halfway, at most 10 %
  const target = (oldV + obs) / 2;
  return Math.min(oldV * (1 + maxStep), Math.max(oldV * (1 - maxStep), target));
};
const INDOOR = /indoor|virtual|treadmill/;

export function learnFromGarmin(plan, profile, activities, today) {
  const matched = matchActivities(plan.sessions, activities);
  const since = addDays(today, -28);
  const easy = (s) => !s.timeBased && (['longRun', 'run2', 'longBike', 'bike2'].includes(s.type) || /^W\d+ (Easy run|Endurance ride|Long)/.test(s.name.en) || s.sport === 'swim');
  const samples = { run: [], bike: [], swim: [] };
  for (const s of plan.sessions) {
    const a = matched[s.id];
    if (!a || s.date < since || s.date >= today || !easy(s) || !a.distanceM || !a.durationSec) continue;
    if (s.sport === 'run' && a.distanceM >= 2000 && !INDOOR.test(a.typeKey)) samples.run.push(a.durationSec / (a.distanceM / 1000));
    if (s.sport === 'bike' && a.distanceM >= 8000 && !INDOOR.test(a.typeKey)) samples.bike.push((a.distanceM / a.durationSec) * 3.6);
    if (s.sport === 'swim' && a.distanceM >= 300) samples.swim.push(a.durationSec / (a.distanceM / 100) / 1.3);
  }
  const p = { ...profile };
  const changes = [];
  const check = (field, obsList, minN, cur, round, fmt) => {
    if (obsList.length < minN) return;
    const next = round(nudge(cur, median(obsList)));
    if (Math.abs(next - cur) / cur >= 0.03) { changes.push({ kind: field, from: fmt(cur), to: fmt(next), n: obsList.length }); p[field] = next; }
  };
  check('runPace', samples.run, 3, Number(p.runPace) || DEFAULT_RUN_PACE[p.runLevel || 'some'], (x) => Math.round(x / 5) * 5, fmtPace);
  check('bikeKmh', samples.bike, 2, Number(p.bikeKmh) || DEFAULT_BIKE_KMH[p.bikeLevel || 'some'], (x) => Math.round(x * 2) / 2, String);
  check('swim100', samples.swim, 2, Number(p.swim100) || DEFAULT_SWIM_100[p.swimLevel || 'some'], (x) => Math.round(x / 5) * 5, fmtPace);

  // Load: share of the last 14 days' sessions she did.
  const recent = plan.sessions.filter((s) => s.date >= addDays(today, -14) && s.date < today && s.date >= plan.startDate);
  if (recent.length >= 3) {
    const done = recent.filter((s) => s.status === 'done' || matched[s.id]).length / recent.length;
    const adj = Number(p.volumeAdj) || 1;
    if (done < 0.6 && adj > 0.8) { p.volumeAdj = Math.round((adj - 0.1) * 100) / 100; changes.push({ kind: 'volumeDown', pct: Math.round((1 - p.volumeAdj) * 100) }); }
    else if (done >= 0.85 && adj < 1) { p.volumeAdj = Math.min(1, Math.round((adj + 0.05) * 100) / 100); changes.push({ kind: 'volumeUp' }); }
  }
  return { profile: p, changes };
}

// Rebuild sessions from today on with the new numbers, keeping her moves and skips.
function rebuildFuture(plan, profile, today) {
  const fresh = generatePlan({ ...profile, startDate: plan.startDate });
  const oldById = Object.fromEntries(plan.sessions.map((s) => [s.id, s]));
  const future = fresh.sessions.filter((s) => s.date >= today).map((s) => {
    const o = oldById[s.id];
    if (!o) return s;
    const keep = {};
    for (const k of ['date', 'day', 'movedFrom', 'status']) if (o[k] !== undefined) keep[k] = o[k];
    return { ...s, ...keep };
  });
  return { ...plan, sessions: [...plan.sessions.filter((s) => s.date < today), ...future] };
}

function adaptPlan() {
  const plan = store.get('plan'); const profile = store.get('profile');
  const acts = store.get('activities');
  const today = todayIso();
  if (!plan || !profile || !acts?.length || store.settings.adaptedOn === today) return;
  store.saveSettings({ adaptedOn: today });
  if (today < plan.startDate || today > plan.endDate) return;
  const { profile: p, changes } = learnFromGarmin(plan, profile, acts, today);
  if (!changes.length) return;
  const next = rebuildFuture(plan, p, today);
  next.adaptLog = [...(plan.adaptLog || []), { date: today, changes }].slice(-20);
  store.set('profile', p);
  store.set('plan', next);
}

// ---------- workout review: planned vs actual ----------
const EASY_TYPES = ['longRun', 'run2', 'longBike', 'bike2', 'swim2'];
const isEasySession = (s) => EASY_TYPES.includes(s.type) || /^W\d+ (Easy|Endurance|Long)/.test(s.name.en) || (s.sport === 'swim' && !s.name.en.includes('test'));
const fmtPaceKm = (secPerKm) => `${fmtPace(Math.round(secPerKm))} /km`;
const fmtSwim = (secPer100) => `${fmtPace(Math.round(secPer100))} /100 m`;
const fmtSpeed = (mps) => `${(mps * 3.6).toFixed(1)} km/h`;
const fmtSpeedFor = (sport, mps) => (sport === 'run' ? fmtPaceKm(1000 / mps) : sport === 'swim' ? fmtSwim(100 / mps) : fmtSpeed(mps));

export function reviewSession(s, a) {
  if (!a) return null;
  const plannedM = s.sport === 'swim' ? s.distance : s.km ? s.km * 1000 : null;
  const plannedSec = s.minutes * 60;
  const r = {
    plannedM, plannedSec, plannedSpeed: plannedM ? plannedM / plannedSec : null,
    actualM: a.distanceM || null, actualSec: a.durationSec || null, hr: a.avgHr,
    notes: [],
  };
  r.actualSpeed = r.actualM && r.actualSec ? r.actualM / r.actualSec : null;
  if (s.sport === 'strength') { r.notes.push({ k: 'strengthDone' }); return r; }
  if (r.plannedM && r.actualM) {
    r.distRatio = r.actualM / r.plannedM;
    if (r.distRatio < 0.85) r.notes.push({ k: 'shorter', pct: Math.round((1 - r.distRatio) * 100) });
    else if (r.distRatio > 1.15) r.notes.push({ k: 'longer', pct: Math.round((r.distRatio - 1) * 100) });
  }
  if (r.plannedSpeed && r.actualSpeed && !s.timeBased) {
    r.speedRatio = r.actualSpeed / r.plannedSpeed;
    const easy = isEasySession(s);
    if (r.speedRatio > 1.06) r.notes.push({ k: easy ? 'fasterEasy' : 'faster', pct: Math.round((r.speedRatio - 1) * 100) });
    else if (r.speedRatio < 0.92) r.notes.push({ k: easy ? 'slowerEasy' : 'slower', pct: Math.round((1 - r.speedRatio) * 100) });
  }
  if (!r.notes.length) r.notes.push({ k: 'onTarget' });
  return r;
}

function reviewBlock(s, a) {
  const r = reviewSession(s, a);
  if (!r) return '';
  const rows = [];
  if (r.actualM) rows.push([t('rvDistance'), s.sport === 'swim' ? `${Math.round(r.actualM)} m` : `${(r.actualM / 1000).toFixed(1)} km`, r.plannedM ? (s.sport === 'swim' ? `${r.plannedM} m` : `${(r.plannedM / 1000).toFixed(1)} km`) : '–']);
  if (r.actualSec) rows.push([t('rvTime'), `${Math.round(r.actualSec / 60)} ${t('min')}`, `~${s.minutes} ${t('min')}`]);
  if (r.actualSpeed && s.sport !== 'strength') rows.push([s.sport === 'bike' ? t('rvSpeed') : t('rvPace'), fmtSpeedFor(s.sport, r.actualSpeed), r.plannedSpeed ? `~${fmtSpeedFor(s.sport, r.plannedSpeed)}` : '–']);
  if (r.hr) rows.push([t('rvHr'), `${r.hr}`, '']);
  const good = r.notes.every((n) => ['onTarget', 'strengthDone', 'faster', 'slowerEasy'].includes(n.k));
  return `<div class="review ${good ? 'good' : 'off'}">
    <div class="rvhead">${t('rvTitle')} · ${esc(a.name)}</div>
    <table><thead><tr><th></th><th>${t('done')}</th><th>${t('planned')}</th></tr></thead><tbody>
      ${rows.map(([k, v, pl]) => `<tr><td>${k}</td><td class="num">${v}</td><td class="num muted">${pl}</td></tr>`).join('')}
    </tbody></table>
    <ul>${r.notes.map((n) => `<li>${esc(t('rv_' + n.k, n))}</li>`).join('')}</ul>
  </div>`;
}

// Patterns over the last 3 weeks -> suggestions she can apply with one tap.
function buildSuggestions(ctx) {
  const since = addDays(ctx.today, -21);
  const out = [];
  const dismissed = store.settings.dismissed || {};
  const profile = store.get('profile') || {};
  for (const sport of ['run', 'bike', 'swim']) {
    const ratios = ctx.sessions
      .filter((s) => s.sport === sport && s.date >= since && s.date < ctx.today && ctx.matched[s.id])
      .map((s) => reviewSession(s, ctx.matched[s.id])?.distRatio)
      .filter((x) => x);
    if (ratios.length < 3) continue;
    const med = median(ratios);
    const cur = Number(profile.sportVol?.[sport]) || 1;
    let sug = null;
    if (med < 0.85 && cur > 0.65) sug = { sport, kind: 'shorter', factor: 0.9, pct: Math.round((1 - med) * 100), n: ratios.length };
    if (med > 1.15 && cur < 1.35) sug = { sport, kind: 'longer', factor: 1.1, pct: Math.round((med - 1) * 100), n: ratios.length };
    if (!sug) continue;
    const key = `${sport}-${sug.kind}`;
    if (dismissed[key] && dayDiff(dismissed[key], ctx.today) < 14) continue;
    out.push({ ...sug, key });
  }
  return out;
}

function summaryLine(ctx) {
  const since = addDays(ctx.today, -21);
  const past = ctx.sessions.filter((s) => s.date >= since && s.date < ctx.today && s.date >= (ctx.plan.startDate || ''));
  if (!past.length) return '';
  const done = past.filter((s) => sessionStatus(s, ctx) === 'done').length;
  const parts = [t('sumDone', done, past.length)];
  for (const sport of ['run', 'bike', 'swim']) {
    const rs = past.filter((s) => s.sport === sport && ctx.matched[s.id]).map((s) => reviewSession(s, ctx.matched[s.id])?.speedRatio).filter((x) => x);
    if (rs.length >= 2) {
      const d = Math.round((median(rs) - 1) * 100);
      parts.push(t('sumSpeed', t('sport_' + sport), d));
    }
  }
  return parts.join(' · ');
}

function suggestionCards(list) {
  return list.map((g) => `<div class="note sug">
    <div>${esc(t('sug_' + g.kind, { ...g, sportName: t('sport_' + g.sport) }))}</div>
    <div class="btnrow"><button class="btn" data-dismiss="${g.key}">${t('sugIgnore')}</button><button class="btn primary" data-apply="${g.key}">${t('sugApply')}</button></div>
  </div>`).join('');
}

function applySuggestion(key) {
  const ctx = context();
  const g = buildSuggestions(ctx).find((x) => x.key === key);
  if (!g) return;
  const p = { ...store.get('profile') };
  p.sportVol = { ...(p.sportVol || {}) };
  p.sportVol[g.sport] = Math.round((Number(p.sportVol[g.sport]) || 1) * g.factor * 100) / 100;
  const next = rebuildFuture(ctx.plan, p, ctx.today);
  next.adaptLog = [...(ctx.plan.adaptLog || []), { date: ctx.today, changes: [{ kind: 'sportVol', sport: g.sport, pct: Math.round((g.factor - 1) * 100) }] }].slice(-20);
  store.set('profile', p);
  store.set('plan', next);
  store.saveSettings({ dismissed: { ...(store.settings.dismissed || {}), [key]: ctx.today } });
}

function sessionStatus(s, ctx) {
  if (s.status === 'skipped') return 'skipped';
  if (s.status === 'done' || ctx.matched[s.id]) return 'done';
  if (s.date < ctx.today) return 'missed';
  const p = ctx.pushed?.[s.id];
  if (p && p.date === s.date) return 'onWatch';
  return store.connected ? 'waiting' : 'none';
}

function context() {
  const plan = store.get('plan');
  const sessions = plan?.sessions || [];
  return {
    plan, sessions,
    today: todayIso(),
    matched: matchActivities(sessions, store.get('activities')),
    pushed: store.get('pushed') || {},
  };
}

function currentWeek(plan, today) {
  if (!plan) return 1;
  const d = dayDiff(plan.startDate, today);
  return Math.min(plan.weeks || WEEKS, Math.max(1, Math.floor(d / 7) + 1));
}

// ---------- rendering ----------
let tab = 'today';
let planWeek = null;
let ob = null; // onboarding state
let pickedDay = null; // day chosen in Today's week strip

// ---------- phone back button ----------
// One extra history entry is kept while there is somewhere to go back to, so
// Android's back button steps back inside the app instead of closing it.
let closer = null; // closes the open sheet or dialog
let ignorePop = false;
const canGoBack = () => Boolean(closer) || (ob ? (ob.step > 0 || (ob.rebuild && Boolean(store.get('plan')))) : tab !== 'today' || Boolean(pickedDay));
function syncBackTrap() {
  if (ignorePop) return; // a back step is already on its way
  const trapped = Boolean(history.state && history.state.trap);
  if (canGoBack() && !trapped) history.pushState({ trap: 1 }, '');
  else if (!canGoBack() && trapped) { ignorePop = true; history.back(); }
}
window.addEventListener('popstate', () => {
  if (ignorePop) { ignorePop = false; return; }
  if (closer) closer();
  else if (ob) {
    if (ob.rebuild && ob.step <= 1 && store.get('plan')) ob = null;
    else if (ob.step > 0) ob.step--;
    render();
  } else if (pickedDay) { pickedDay = null; render(); }
  else if (tab !== 'today') { tab = 'today'; planWeek = null; render(); window.scrollTo(0, 0); }
  syncBackTrap();
});

function applyTheme() {
  const pref = store.settings.theme || 'auto';
  const dark = pref === 'dark' || (pref === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  if (pref === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = pref;
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.content = dark ? '#0e0f11' : '#f3f1ec';
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

function render() {
  applyTheme();
  document.documentElement.lang = lang();
  const app = $('#app');
  if (ob || !store.get('plan')) {
    if (!ob) ob = newOnboarding();
    app.innerHTML = renderOnboarding();
    syncBackTrap();
    return;
  }
  const ctx = context();
  const body = { today: renderToday, plan: renderPlan, progress: renderProgress, settings: renderSettings }[tab](ctx);
  app.innerHTML = `
    <main class="screen">${body}</main>
    <nav class="tabs">
      ${['today', 'plan', 'progress', 'settings'].map((k) => `
        <button class="tab ${tab === k ? 'on' : ''}" data-tab="${k}">
          ${TAB_ICON[k]}<span>${t('tab' + k[0].toUpperCase() + k.slice(1))}</span>
        </button>`).join('')}
    </nav>`;
  const on = $('.wk.on');
  if (on) on.scrollIntoView({ inline: 'center', block: 'nearest' });
  syncBackTrap();
}

const TAB_ICON = {
  today: '<svg viewBox="0 0 24 24"><circle cx="12" cy="13.5" r="7.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 13.5V9.5M9.5 2.5h5M12 2.5V6M18.5 6.5l1.5-1.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  plan: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3 10h18M8 3v4M16 3v4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  progress: '<svg viewBox="0 0 24 24"><path d="M4 20V12M10 20V6M16 20v-9M22 20H2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  settings: '<svg viewBox="0 0 24 24"><path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="15" cy="6" r="2" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="9" cy="12" r="2" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="17" cy="18" r="2" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
};

const fmtKm = (km) => (lang() === 'de' ? String(km).replace('.', ',') : String(km));
function sessionMeta(s, withSport = true) {
  const parts = withSport ? [t('sport_' + s.sport)] : [];
  if (s.km) parts.push(`${fmtKm(s.km)} km`, `~${s.minutes} ${t('min')}`);
  else if (s.distance) parts.push(`${s.distance} m`, `~${s.minutes} ${t('min')}`);
  else parts.push(`${s.minutes} ${t('min')}`);
  return parts.join(' · ');
}

function sessionCard(s, ctx, { big = false } = {}) {
  const st = sessionStatus(s, ctx);
  const chip = {
    done: `<span class="chip ok">${t('stDone')}</span>`,
    skipped: `<span class="chip muted">${t('stSkipped')}</span>`,
    missed: `<span class="chip muted">${t('stMissed')}</span>`,
    onWatch: `<span class="chip watch">${t('stOnWatch')}</span>`,
    waiting: `<span class="chip muted">${t('stWaiting')}</span>`,
    none: '',
  }[st];
  const name = s.name[lang()].replace(/^W\d+ /, '').replace(/ · \d+ m$/, '');
  return `
    <button class="card session ${s.sport} ${big ? 'big' : ''} st-${st}" data-open="${esc(s.id)}">
      <span class="icon">${SPORT_ICON[s.sport]}</span>
      <span class="body">
        <span class="kick">${t('sport_' + s.sport)}</span>
        <span class="title">${esc(name)}</span>
        <span class="meta">${sessionMeta(s, false)}</span>
        ${chip ? `<span class="chiprow">${chip}</span>` : ''}
        ${big ? `<span class="desc">${esc(s.desc[lang()])}</span>` : ''}
      </span>
    </button>`;
}

const nWeeks = (plan) => plan?.weeks || WEEKS;
const phaseLine = (w, n) => `${PHASES[phaseOf(w, n)][lang()]}${isRecoveryWeek(w, n) ? ` · ${t('recoveryWeek')}` : ''}${isTestWeek(w, n) ? ` · ${t('testWeek')}` : ''}`;

function renderToday(ctx) {
  const { plan, sessions, today } = ctx;
  const w = currentWeek(plan, today);
  let html = `<header class="hero">
      <div class="kicker">${fmtDate(today, { weekday: 'long', day: 'numeric', month: 'long' })}</div>
      <div class="wkline"><span class="wklab">${t('weekWord')}</span><span class="wkno">${w}</span><span class="wkof">/ ${nWeeks(plan)}</span></div>
      <div class="phase">${phaseLine(w, nWeeks(plan))}</div>
    </header>`;

  if (today < plan.startDate) {
    html += `<div class="note">${t('planNotStarted', fmtDate(plan.startDate, { weekday: 'long', day: 'numeric', month: 'long' }))}</div>`;
  } else if (today > plan.endDate) {
    html += `<div class="note big">${t('planDone')}</div>`;
  }

  const lastAdapt = (plan.adaptLog || []).at(-1);
  if (lastAdapt && dayDiff(lastAdapt.date, today) <= 6) {
    html += `<div class="note adapt"><strong>${t('adaptTitle')}</strong><ul>${lastAdapt.changes.map((c) => `<li>${esc(t('adapt_' + c.kind, c))}</li>`).join('')}</ul></div>`;
  }

  const sugCount = buildSuggestions(ctx).length;
  if (sugCount) html += `<button class="note sug link" data-tab="progress">${t('sugPointer', sugCount)} →</button>`;

  const todays = sessions.filter((s) => s.date === today).sort((a, b) => a.order - b.order);
  if (todays.length) {
    html += todays.map((s) => sessionCard(s, ctx, { big: true })).join('');
  } else if (today >= plan.startDate && today <= plan.endDate) {
    html += `<div class="card rest"><div class="title">${t('restDay')}</div><div class="desc">${t('restText')}</div></div>`;
  }

  const next = sessions.filter((s) => s.date > today && s.status !== 'skipped').sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
  if (next.length) {
    const nd = next[0].date;
    html += `<h2>${t('nextUp')} · ${fmtDate(nd)}</h2>` + next.filter((s) => s.date === nd).map((s) => sessionCard(s, ctx)).join('');
  }

  // This week's progress; tap a day to see its sessions here.
  const wk = sessions.filter((s) => s.week === w);
  const weekDates = WEEKDAYS.map((_, i) => addDays(plan.startDate, (w - 1) * 7 + i));
  const picked = weekDates.includes(pickedDay) ? pickedDay : today;
  const planned = wk.reduce((a, s) => a + s.minutes, 0);
  const done = wk.filter((s) => sessionStatus(s, ctx) === 'done').reduce((a, s) => {
    const act = ctx.matched[s.id];
    return a + (act ? Math.round(act.durationSec / 60) : s.minutes);
  }, 0);
  const pct = planned ? Math.min(100, Math.round((done / planned) * 100)) : 0;
  html += `<h2>${t('thisWeek')}</h2>
    <div class="card weekbar">
      <div class="bar"><span style="width:${pct}%"></span></div>
      <div class="meta">${t('minutesDone', done, planned)}</div>
      <div class="dots">${WEEKDAYS.map((d, i) => {
        const date = addDays(plan.startDate, (w - 1) * 7 + i);
        const list = wk.filter((s) => s.date === date);
        return `<button class="dot-day ${date === today ? 'today' : ''} ${date === picked ? 'picked' : ''}" data-pick="${date}" aria-pressed="${date === picked}"><span class="dl">${t('days')[d]}</span>${list.map((s) => `<i class="dot ${s.sport} st-${sessionStatus(s, ctx)}"></i>`).join('') || '<i class="dot rest"></i>'}</button>`;
      }).join('')}</div>
      ${picked !== today ? `<div class="pickday">
        <div class="pickhead">${fmtDate(picked, { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        ${wk.filter((s) => s.date === picked).sort((a, b) => a.order - b.order).map((s) => sessionCard(s, ctx)).join('') || `<div class="restline">${t('restDay')}</div>`}
      </div>` : `<p class="hint tapnote">${t('tapDay')}</p>`}
    </div>`;
  if (!store.connected) html += `<p class="hint">${t('notConnected')}</p>`;
  return html;
}

function renderPlan(ctx) {
  const { plan, sessions, today } = ctx;
  const w = planWeek || currentWeek(plan, today);
  const sum = weekSummary(sessions, w);
  let html = `<header class="hero small"><h1>${t('tabPlan')}</h1></header>
    <div class="weeks" id="weeks">${Array.from({ length: nWeeks(plan) }, (_, i) => i + 1).map((n) => `
      <button class="wk ${n === w ? 'on' : ''} ${isRecoveryWeek(n, nWeeks(plan)) ? 'light' : ''}" data-week="${n}">${n}</button>`).join('')}
    </div>
    <div class="weekhead">
      <div><strong>${t('weekOf', w, nWeeks(plan))}</strong> · ${phaseLine(w, nWeeks(plan))}</div>
      <div class="meta">${Math.floor(sum.minutes / 60)} h ${sum.minutes % 60} ${t('min')} · ${['swim', 'bike', 'run', 'strength'].filter((k) => sum.by[k]).map((k) => `<span class="sp ${k}">${t('sport_' + k)} ${sum.by[k]}</span>`).join(' ')}</div>
    </div>`;
  WEEKDAYS.forEach((d, i) => {
    const date = addDays(plan.startDate, (w - 1) * 7 + i);
    const list = sessions.filter((s) => s.date === date).sort((a, b) => a.order - b.order);
    html += `<div class="day ${date === today ? 'today' : ''}">
      <div class="dlabel"><span>${t('days')[d]}</span><small>${fmtDate(date, { day: 'numeric', month: 'numeric' })}</small></div>
      <div class="dlist">${list.length ? list.map((s) => sessionCard(s, ctx)).join('') : `<div class="restline">${t('restDay')}</div>`}</div>
    </div>`;
  });
  return html;
}

function renderProgress(ctx) {
  const { plan, sessions, today } = ctx;
  const cw = currentWeek(plan, today);
  const N = nWeeks(plan);
  const rows = Array.from({ length: N }, (_, i) => {
    const w = i + 1;
    const list = sessions.filter((s) => s.week === w);
    const planned = list.reduce((a, s) => a + s.minutes, 0);
    const done = list.filter((s) => sessionStatus(s, ctx) === 'done').reduce((a, s) => a + (ctx.matched[s.id] ? Math.round(ctx.matched[s.id].durationSec / 60) : s.minutes), 0);
    return { w, planned, done };
  });
  const max = Math.max(...rows.map((r) => Math.max(r.planned, r.done)), 60);
  const W = 340; const H = 150; const bw = W / N;
  const bars = rows.map((r, i) => {
    const x = i * bw + 3; const w = bw - 6;
    const hp = (r.planned / max) * (H - 20); const hd = (r.done / max) * (H - 20);
    return `<rect x="${x}" y="${H - 16 - hp}" width="${w}" height="${hp}" rx="3" class="bp"/>
      ${r.w <= cw ? `<rect x="${x + 3}" y="${H - 16 - hd}" width="${w - 6}" height="${hd}" rx="2" class="bd"/>` : ''}
      <text x="${x + w / 2}" y="${H - 3}" text-anchor="middle" class="${r.w === cw ? 'cur' : ''}">${r.w}</text>`;
  }).join('');
  let html = `<header class="hero small"><h1>${t('tabProgress')}</h1></header>`;
  const sum = summaryLine(ctx);
  const sugs = buildSuggestions(ctx);
  html += `<h2>${t('rvSection')}</h2>`;
  if (sum) html += `<p class="sumline">${esc(sum)}</p>`;
  html += suggestionCards(sugs);
  const pastSessions = sessions.filter((s) => s.date < today || (s.date === today && ctx.matched[s.id]))
    .sort((a, b) => b.date.localeCompare(a.date) || b.order - a.order).slice(0, 10);
  html += pastSessions.length ? `<div class="card list rvlist">${pastSessions.map((s) => {
    const st = sessionStatus(s, ctx);
    const r = reviewSession(s, ctx.matched[s.id]);
    const verdict = r ? t('rvShort_' + r.notes[0].k, r.notes[0]) : t('st' + st[0].toUpperCase() + st.slice(1));
    const cls = !r ? 'muted' : ['onTarget', 'strengthDone', 'faster', 'slowerEasy'].includes(r.notes[0].k) ? 'ok' : 'off';
    return `<button class="row act" data-open="${esc(s.id)}"><span class="icon ${s.sport}">${SPORT_ICON[s.sport]}</span>
      <span class="grow"><strong>${esc(s.name[lang()].replace(/^W\d+ /, '').replace(/ · \d+ m$/, ''))}</strong><small>${fmtDate(s.date)}${r && r.actualM ? ` · ${s.sport === 'swim' ? `${Math.round(r.actualM)} m` : `${(r.actualM / 1000).toFixed(1)} km`}${r.plannedM ? ` / ${s.sport === 'swim' ? `${r.plannedM} m` : `${(r.plannedM / 1000).toFixed(1)} km`}` : ''}` : ''}</small></span>
      <span class="chip ${cls}">${esc(verdict)}</span></button>`;
  }).join('')}</div>` : `<p class="hint">${t('rvNone')}</p>`;
  html += `
    <h2>${t('weeklyMinutes')}</h2>
    <div class="card chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${t('weeklyMinutes')}">${bars}</svg>
      <div class="legend"><span><i class="lp"></i>${t('planned')}</span><span><i class="ld"></i>${t('done')}</span></div>
    </div>`;

  const daily = (store.get('daily') || []).slice(-7).reverse();
  if (daily.length) {
    html += `<h2>${t('daily')}</h2><div class="card list">${daily.map((d) => `
      <div class="row daily"><span class="d">${fmtDate(d.date)}</span>
        <span><b>${d.totalKcal ?? '–'}</b><small>${t('calories')}</small></span>
        <span><b>${d.restingHr ?? '–'}</b><small>${t('restingHr')}</small></span>
        <span><b>${d.sleepSec ? `${Math.floor(d.sleepSec / 3600)}:${String(Math.round((d.sleepSec % 3600) / 60)).padStart(2, '0')}` : '–'}</b><small>${t('sleep')}</small></span>
      </div>`).join('')}</div>`;
  }

  const matchedIds = new Set(Object.values(ctx.matched).map((a) => a.id));
  const acts = (store.get('activities') || []).filter((a) => !matchedIds.has(a.id)).sort((a, b) => b.start.localeCompare(a.start)).slice(0, 12);
  html += `<h2>${t('unplanned')}</h2>`;
  html += acts.length ? `<div class="card list">${acts.map((a) => {
    const sp = activitySport(a.typeKey);
    return `<div class="row act"><span class="icon ${sp}">${SPORT_ICON[sp] || ''}</span>
      <span class="grow"><strong>${esc(a.name)}</strong><small>${fmtDate(a.date)} · ${Math.round(a.durationSec / 60)} ${t('min')}${a.distanceM ? ` · ${(a.distanceM / (sp === 'swim' ? 1 : 1000)).toFixed(sp === 'swim' ? 0 : 1)} ${sp === 'swim' ? 'm' : 'km'}` : ''}${a.avgHr ? ` · ♥ ${a.avgHr}` : ''}</small></span></div>`;
  }).join('')}</div>` : `<p class="hint">${t('noUnplanned')}</p>`;
  return html;
}

function renderSettings() {
  const status = store.get('status');
  const last = status?.lastSync ? `${fmtDate(status.lastSync.slice(0, 10))} ${status.lastSync.slice(11, 16)} UTC${status.ok === false ? ` · ⚠ ${esc(status.message || '')}` : ''}` : t('never');
  return `<header class="hero small"><h1>${t('tabSettings')}</h1></header>
    <h2>${t('language')}</h2>
    <div class="seg">${['en', 'de'].map((l) => `<button class="${lang() === l ? 'on' : ''}" data-lang="${l}">${l === 'en' ? 'English' : 'Deutsch'}</button>`).join('')}</div>

    <h2>${t('theme')}</h2>
    <div class="seg">${['auto', 'light', 'dark'].map((m) => `<button class="${(store.settings.theme || 'auto') === m ? 'on' : ''}" data-theme-set="${m}">${t('theme_' + m)}</button>`).join('')}</div>

    <h2>${t('garminSync')}</h2>
    <div class="card form">
      <p class="hint">${t('syncExplain')}</p>
      <label>${t('repoLabel')}<input id="repo" placeholder="name/tricoach-data" value="${esc(store.settings.repo)}" autocapitalize="off" autocomplete="off" spellcheck="false"></label>
      <label>${t('tokenLabel')}<input id="token" type="password" placeholder="github_pat_…" value="${esc(store.settings.token)}" autocomplete="off"></label>
      <div class="btnrow"><button class="btn" data-act="saveConn">${t('save')}</button>
      ${store.connected ? `<button class="btn primary" data-act="syncNow">${t('syncNow')}</button>` : ''}</div>
      <p class="meta">${store.connected ? t('connected') : t('notConnected')} · ${t('lastSync')}: ${last}</p>
      <p class="msg" id="connMsg"></p>
    </div>

    <h2>${t('tabPlan')}</h2>
    <div class="card form">
      <button class="btn" data-act="editPlan">${t('editPlan')}</button>
      <div class="btnrow"><button class="btn" data-act="export">${t('exportData')}</button>
      <label class="btn file">${t('importData')}<input type="file" accept="application/json" id="importFile" hidden></label></div>
      <button class="btn danger" data-act="reset">${t('resetAll')}</button>
    </div>
    <p class="hint">${t('installHint')}</p>
    <p class="hint tiny">TriCoach · v1</p>`;
}

// ---------- session sheet ----------
function openSheet(id) {
  const ctx = context();
  const s = ctx.sessions.find((x) => x.id === id);
  if (!s) return;
  const st = sessionStatus(s, ctx);
  const act = ctx.matched[s.id];
  const lines = stepsToLines(s.steps, lang(), store.get('profile')?.strengthEquip || 'none');
  const weekStart = addDays(ctx.plan.startDate, (s.week - 1) * 7);
  const sheet = document.createElement('div');
  sheet.className = 'sheet-wrap';
  sheet.innerHTML = `<div class="sheet ${s.sport}" role="dialog" aria-modal="true">
      <div class="grab"></div>
      <div class="sh-head"><span class="icon">${SPORT_ICON[s.sport]}</span>
        <div><div class="kicker">${fmtDate(s.date, { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        <h3>${esc(s.name[lang()].replace(/^W\d+ /, '').replace(/ · \d+ m$/, ''))}</h3>
        <div class="meta">${sessionMeta(s, false)}</div></div></div>
      <p>${esc(s.desc[lang()])}</p>
      ${s.how ? `<div class="note how">${esc(s.how[lang()])}</div>` : ''}
      ${act ? reviewBlock(s, act) : ''}
      <h4>${t('steps')}</h4>
      <ol class="steps">${lines.map((l) => `<li>${esc(l.text)}${l.children ? `<ul>${l.children.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}</li>`).join('')}</ol>
      ${s.sport === 'run' || s.sport === 'bike' ? effortGuide(s.sport) : ''}
      ${s.date >= ctx.today ? `<h4>${t('moveTo')}</h4>
      <div class="move">${WEEKDAYS.map((d, i) => {
        const date = addDays(weekStart, i);
        const disabled = date < ctx.today;
        return `<button data-move="${date}" class="${date === s.date ? 'on' : ''}" ${disabled ? 'disabled' : ''}>${t('days')[d]}<small>${fmtDate(date, { day: 'numeric' })}</small></button>`;
      }).join('')}</div>` : ''}
      <div class="btnrow">
        ${st === 'skipped' ? `<button class="btn" data-status="">${t('unskip')}</button>` : `<button class="btn" data-status="skipped">${t('skip')}</button>`}
        ${s.status === 'done' ? `<button class="btn" data-status="">${t('unmarkDone')}</button>` : (!act ? `<button class="btn" data-status="done">${t('markDone')}</button>` : '')}
        <button class="btn primary" data-close>${t('close')}</button>
      </div>
    </div>`;
  document.body.appendChild(sheet);
  requestAnimationFrame(() => sheet.classList.add('open'));
  const close = () => { closer = null; sheet.classList.remove('open'); setTimeout(() => sheet.remove(), 200); syncBackTrap(); };
  closer = close;
  syncBackTrap();
  sheet.addEventListener('click', async (e) => {
    if (e.target === sheet || e.target.closest('[data-close]')) return close();
    const mv = e.target.closest('[data-move]');
    const stBtn = e.target.closest('[data-status]');
    if (mv && !mv.disabled) {
      updateSession(s.id, { date: mv.dataset.move, day: weekdayOf(mv.dataset.move), movedFrom: s.movedFrom || s.date });
      close(); render(); saveAndSync();
    } else if (stBtn) {
      updateSession(s.id, { status: stBtn.dataset.status || undefined });
      close(); render(); saveAndSync();
    }
  });
}

function effortGuide(sport) {
  const p = store.get('profile') || {};
  const rows = [1, 2, 3, 4].map((z) => {
    const tg = zoneTarget(sport, z, p);
    const val = tg.pace ? `${fmtPace(tg.pace - 10)}–${fmtPace(tg.pace + 10)}<small>/km</small>` : `${tg.kmh - 1}–${tg.kmh + 1}<small>km/h</small>`;
    return `<tr><td><span class="zb z${z}">${esc(EFFORT_NAME[z][lang()])}</span></td><td>${esc(ZONE_FEEL[z][lang()])}</td><td class="num">${val}</td></tr>`;
  }).join('');
  return `<details class="guide"><summary>${t('effortGuide')}</summary>
    <table>${rows}</table><p class="hint">${t('effortGuideHint')}</p></details>`;
}

function updateSession(id, patch) {
  const plan = structuredClone(store.get('plan'));
  const s = plan.sessions.find((x) => x.id === id);
  Object.assign(s, patch);
  if (!s.status) delete s.status;
  store.set('plan', plan);
}


// In-app confirm and toast (browser pop-ups look out of place and are blocked in some viewers).
function askConfirm(text) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'sheet-wrap';
    wrap.innerHTML = `<div class="sheet" role="alertdialog" aria-modal="true"><div class="grab"></div>
      <p class="confirm-text">${esc(text)}</p>
      <div class="btnrow"><button class="btn" data-no>${t('cancel')}</button><button class="btn primary" data-yes>${t('ok')}</button></div></div>`;
    document.body.appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add('open'));
    const done = (v) => { closer = null; wrap.classList.remove('open'); setTimeout(() => wrap.remove(), 200); resolve(v); syncBackTrap(); };
    closer = () => done(false);
    syncBackTrap();
    wrap.addEventListener('click', (e) => {
      if (e.target.closest('[data-yes]')) done(true);
      else if (e.target === wrap || e.target.closest('[data-no]')) done(false);
    });
  });
}
function toast(text) {
  const el = Object.assign(document.createElement('div'), { className: 'toast', textContent: text });
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

// ---------- onboarding ----------
function newOnboarding(existing) {
  const p = existing || store.get('profile');
  const base = {
    lang: lang(),
    daySports: { mon: [], tue: ['swim'], wed: ['run', 'strength'], thu: ['bike'], fri: ['swim'], sat: ['bike'], sun: ['run'] },
    days: {},
    longBikeDay: 'sat', longRunDay: 'sun',
    swimLevel: 'some', bikeLevel: 'some', bikeSetup: 'outdoor', runLevel: 'some',
    strengthEquip: 'none', poolLength: 25,
    weeks: 16, intensity: 'balanced', focus: { run: 'none', bike: 'none', swim: 'none' },
    startDate: nextMonday(addDays(todayIso(), 1)),
  };
  const merged = structuredClone(p ? { ...base, ...p, startDate: base.startDate } : base);
  if (p && !p.daySports) merged.daySports = daySportsFromPlan(store.get('plan')) || base.daySports; // older profile
  fixProfile(merged);
  return { step: existing || p ? 1 : 0, p: merged, rebuild: Boolean(existing || p) };
}

const OB_STEPS = ['welcome', 'level', 'length', 'intensity', 'focus', 'days', 'details', 'start'];
const SPORTS = ['swim', 'bike', 'run', 'strength'];

function daySportsFromPlan(plan) {
  if (!plan?.layout) return null;
  const sportOfType = (t) => (t.startsWith('swim') ? 'swim' : t.startsWith('strength') ? 'strength' : t.toLowerCase().includes('bike') ? 'bike' : 'run');
  return Object.fromEntries(WEEKDAYS.map((d) => [d, [...new Set((plan.layout[d] || []).map(sportOfType))]]));
}

function numInput(field, label, unit, value, placeholder) {
  return `<label class="numin"><span>${label}</span><span class="nf"><input data-num="${field}" inputmode="decimal" autocomplete="off" value="${esc(value)}" placeholder="${esc(placeholder)}"><small>${unit}</small></span></label>`;
}

function choice(field, options, value, compact = false) {
  return `<div class="choices ${compact ? 'compact' : ''}">${options.map(([v, label, sub]) => `<button class="choice ${String(value) === String(v) ? 'on' : ''}" data-set="${field}" data-val="${v}">${label}${sub ? `<small>${sub}</small>` : ''}</button>`).join('')}</div>`;
}

function renderOnboarding() {
  const { step, p } = ob;
  const name = OB_STEPS[step];
  const on = WEEKDAYS.filter((d) => (p.daySports[d] || []).length);
  const daysWith = (sp) => WEEKDAYS.filter((d) => (p.daySports[d] || []).includes(sp));
  let body = '';
  if (name === 'welcome') {
    body = `<div class="ob-hero"><div class="logo">${SPORT_ICON.swim}${SPORT_ICON.bike}${SPORT_ICON.run}</div>
      <h1>${t('obWelcomeTitle')}</h1><p>${t('obWelcomeText')}</p>
      <h2>${t('obLangTitle')}</h2>
      <div class="seg">${['en', 'de'].map((l) => `<button class="${lang() === l ? 'on' : ''}" data-lang="${l}">${l === 'en' ? 'English' : 'Deutsch'}</button>`).join('')}</div></div>`;
  } else if (name === 'days') {
    body = `<h1>${t('obDaysTitle')}</h1><p class="hint">${t('obDaysHint')}</p>
      <div class="sportdays">${WEEKDAYS.map((d) => {
        const list = p.daySports[d] || [];
        return `<div class="sdrow ${list.length ? 'on' : ''}">
          <div class="sdday">${t('daysLong')[d]}${list.length ? '' : `<small>${t('restDay')}</small>`}</div>
          <div class="sdchips">${SPORTS.map((sp) => `<button class="sdchip ${sp} ${list.includes(sp) ? 'on' : ''}" data-ds="${d}" data-sp="${sp}" aria-pressed="${list.includes(sp)}">${SPORT_ICON[sp]}<span>${t(sp === 'strength' ? 'chipGym' : 'sport_' + sp)}</span></button>`).join('')}</div>
        </div>`;
      }).join('')}</div>
      <div class="counts">${SPORTS.map((sp) => `<span class="sp ${sp}">${t('sport_' + sp)} ${daysWith(sp).length}×</span>`).join(' ')}</div>`;
  } else if (name === 'details') {
    const bikeD = daysWith('bike'); const runD = daysWith('run');
    body = `<h1>${t('obDetailsTitle')}</h1>
      ${bikeD.length > 1 ? `<h2>${t('obLongBike')}</h2>${choice('longBikeDay', bikeD.map((d) => [d, t('daysLong')[d]]), p.longBikeDay, true)}` : ''}
      ${runD.length > 1 ? `<h2>${t('obLongRun')}</h2>${choice('longRunDay', runD.map((d) => [d, t('daysLong')[d]]), p.longRunDay, true)}` : ''}
      ${bikeD.length ? `<h2>${t('obBikeSetup')}</h2>${choice('bikeSetup', [['outdoor', t('setupOutdoor')], ['indoor', t('setupIndoor')], ['both', t('setupBoth')]], p.bikeSetup, true)}` : ''}
      ${daysWith('swim').length ? `<h2>${t('poolLength')}</h2>${choice('poolLength', [[25, '25 m'], [50, '50 m']], p.poolLength || 25, true)}` : ''}
      ${daysWith('strength').length ? `<h2>${t('obEquip')}</h2>${choice('strengthEquip', [['none', t('equipNone')], ['dumbbells', t('equipDumbbells')], ['gym', t('equipGym')]], p.strengthEquip, true)}` : ''}`;
  } else if (name === 'level') {
    body = `<h1>${t('obLevelTitle')}</h1><p class="hint">${t('obLevelHint')}</p>
      <h2 class="sporth run">${SPORT_ICON.run}${t('sport_run')}</h2>${choice('runLevel', [['new', t('runNew')], ['some', t('runSome')], ['good', t('runGood')]], p.runLevel, true)}
      ${numInput('runPace', t('runPaceQ'), 'min/km', p.runPace ? fmtPace(p.runPace) : '', fmtPace(DEFAULT_RUN_PACE[p.runLevel || 'some']))}
      <h2 class="sporth swim">${SPORT_ICON.swim}${t('sport_swim')}</h2>${choice('swimLevel', [['new', t('swimNew')], ['some', t('swimSome')], ['good', t('swimGood')]], p.swimLevel, true)}
      ${numInput('swim100', t('swim100Q'), 'min/100 m', p.swim100 ? fmtPace(p.swim100) : '', fmtPace(DEFAULT_SWIM_100[p.swimLevel || 'some']))}
      <h2 class="sporth bike">${SPORT_ICON.bike}${t('sport_bike')}</h2>${choice('bikeLevel', [['new', t('bikeNew')], ['some', t('bikeSome')], ['good', t('bikeGood')]], p.bikeLevel, true)}
      ${numInput('bikeKmh', t('bikeKmhQ'), 'km/h', p.bikeKmh || '', String(DEFAULT_BIKE_KMH[p.bikeLevel || 'some']))}
      <p class="hint">${t('knowNumbers')}</p>`;
  } else if (name === 'length') {
    body = `<h1>${t('obLengthTitle')}</h1><p class="hint">${t('obLengthHint')}</p>
      ${choice('weeks', LENGTHS.map((n) => [n, t('weeksN', n), t('weeksSub' + n)]), p.weeks)}`;
  } else if (name === 'focus') {
    const f = p.focus || {};
    const opts = (sp) => ['none', 'endurance', 'speed'].map((k) => [k, t('focus_' + k), t(`focus_${k}_${sp}`)]);
    body = `<h1>${t('obFocusTitle')}</h1><p class="hint">${t('obFocusHint')}</p>
      <h2 class="sporth run">${SPORT_ICON.run}${t('sport_run')}</h2>${choice('focus.run', opts('run'), f.run || 'none', true)}
      <h2 class="sporth bike">${SPORT_ICON.bike}${t('sport_bike')}</h2>${choice('focus.bike', opts('bike'), f.bike || 'none', true)}
      <h2 class="sporth swim">${SPORT_ICON.swim}${t('sport_swim')}</h2>${choice('focus.swim', opts('swim'), f.swim || 'none', true)}`;
  } else if (name === 'intensity') {
    body = `<h1>${t('obIntensityTitle')}</h1>
      ${choice('intensity', ['gentle', 'balanced', 'ambitious'].map((k) => [k, t('int_' + k), t('int_' + k + 'Sub')]), p.intensity)}`;
  } else if (name === 'start') {
    const m1 = nextMonday(addDays(todayIso(), 1));
    const opts = [m1, addDays(m1, 7), addDays(m1, 14)];
    if (weekdayOf(todayIso()) === 'mon') opts.unshift(todayIso());
    const preview = generatePlan(p, { today: todayIso() });
    const w1 = weekSummary(preview.sessions, 1);
    body = `<h1>${t('obStartTitle')}</h1><p class="hint">${t('obStartHint')}</p>
      ${choice('startDate', opts.map((d) => [d, fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' })]), p.startDate)}
      <h2>${t('obSummaryTitle')}</h2>
      <div class="card">
        ${WEEKDAYS.filter((d) => preview.layout[d]).map((d) => `<div class="row"><span class="d">${t('days')[d]}</span><span>${preview.layout[d].map((ty) => {
          const s = preview.sessions.find((x) => x.week === 1 && x.day === d && x.type === ty);
          return s ? `<span class="sp ${s.sport}">${esc(s.name[lang()].replace(/^W1 /, '').replace(/ · .*/, ''))}</span>` : '';
        }).join(' + ')}</span></div>`).join('')}
        <p class="meta">${t('weeksN', nWeeks(preview))} · ${t('int_' + preview.intensity)} · ${t('weekOf', 1, nWeeks(preview))}: ${w1.minutes} ${t('min')}</p>
        ${['run', 'bike', 'swim'].filter((sp) => p.focus?.[sp] && p.focus[sp] !== 'none').map((sp) => `<span class="sp ${sp}">${t('sport_' + sp)}: ${t('focus_' + p.focus[sp])}</span>`).join(' ')}
      </div>
      ${preview.warnings.map((w) => `<div class="note warn">${t('warn_' + w)}</div>`).join('')}`;
  }
  const last = step === OB_STEPS.length - 1;
  return `<main class="screen ob">
      <div class="progress"><span style="width:${(step / (OB_STEPS.length - 1)) * 100}%"></span></div>
      ${body}
    </main>
    <div class="obnav">
      ${step > 0 ? `<button class="btn" data-ob="back">${t('obBack')}</button>` : (ob.rebuild && store.get('plan') ? `<button class="btn" data-ob="cancel">${t('close')}</button>` : '<span></span>')}
      <button class="btn primary" data-ob="${last ? 'create' : 'next'}" ${name === 'days' && on.length === 0 ? 'disabled' : ''}>${step === 0 ? t('obStart') : last ? t('obCreate') : t('obNext')}</button>
    </div>`;
}

function fixProfile(p) {
  // She picks the sports per day; everything else follows from that.
  const daysWith = (sp) => WEEKDAYS.filter((d) => (p.daySports[d] || []).includes(sp));
  const bikeD = daysWith('bike'); const runD = daysWith('run');
  if (!bikeD.includes(p.longBikeDay)) p.longBikeDay = bikeD.includes('sat') ? 'sat' : bikeD.includes('sun') ? 'sun' : bikeD.at(-1);
  if (!runD.includes(p.longRunDay)) p.longRunDay = runD.includes('sun') ? 'sun' : runD.includes('sat') ? 'sat' : runD.at(-1);
  p.poolDays = daysWith('swim');
  p.strength = daysWith('strength').length;
  p.days = Object.fromEntries(WEEKDAYS.map((d) => [d, { on: (p.daySports[d] || []).length > 0, minutes: 75 }]));
  delete p.doubles;
}

function createPlan() {
  const p = ob.p;
  p.lang = lang();
  const old = store.get('plan');
  const today = todayIso();
  let plan;
  if (ob.rebuild && old && today >= old.startDate && today <= old.endDate) {
    // Mid-plan change: keep the same start and week numbers, replace only the future.
    plan = generatePlan({ ...p, startDate: old.startDate });
    const past = old.sessions.filter((s) => s.date < today);
    plan.sessions = [...past, ...plan.sessions.filter((s) => s.date >= today)];
    p.startDate = old.startDate;
  } else {
    plan = generatePlan(p);
  }
  store.set('profile', p);
  store.set('plan', plan);
  ob = null;
  tab = 'today';
  render();
  saveAndSync();
}

// ---------- sync ----------
let syncing = false;
async function saveAndSync() {
  if (!store.connected || syncing) return;
  syncing = true;
  document.body.classList.add('syncing');
  try {
    await store.sync(); // saving plan.json starts the sync job on GitHub by itself
    adaptPlan();
    if (store.dirty.size) await store.sync(); // push the adjusted plan, which re-sends changed workouts
  } catch (e) {
    console.warn(e);
  } finally {
    syncing = false;
    document.body.classList.remove('syncing');
    render();
  }
}

// ---------- events ----------
document.addEventListener('click', async (e) => {
  const el = e.target.closest('button, [data-tab]');
  if (!el) return;
  if (el.dataset.tab) { tab = el.dataset.tab; planWeek = null; pickedDay = null; render(); window.scrollTo(0, 0); return; }
  if (el.dataset.themeSet) { store.saveSettings({ theme: el.dataset.themeSet }); render(); return; }
  if (el.dataset.lang) { store.saveSettings({ lang: el.dataset.lang }); if (ob) ob.p.lang = el.dataset.lang; render(); return; }
  if (el.dataset.week) { planWeek = Number(el.dataset.week); render(); return; }
  if (el.dataset.apply) { applySuggestion(el.dataset.apply); render(); saveAndSync(); toast(t('sugApplied')); return; }
  if (el.dataset.dismiss) { store.saveSettings({ dismissed: { ...(store.settings.dismissed || {}), [el.dataset.dismiss]: todayIso() } }); render(); return; }
  if (el.dataset.pick) { pickedDay = pickedDay === el.dataset.pick ? null : el.dataset.pick; render(); return; }
  if (el.dataset.open) { openSheet(el.dataset.open); return; }

  if (ob) {
    const p = ob.p;
    if (el.dataset.ds) {
      const d = el.dataset.ds; const sp = el.dataset.sp;
      const list = p.daySports[d] || [];
      p.daySports[d] = list.includes(sp) ? list.filter((x) => x !== sp) : SPORTS.filter((x) => x === sp || list.includes(x));
      fixProfile(p); render(); return;
    }
    if (el.dataset.set) {
      const v = el.dataset.val;
      if (el.dataset.set.startsWith('focus.')) p.focus = { ...(p.focus || {}), [el.dataset.set.slice(6)]: v };
      else p[el.dataset.set] = ['strength', 'poolLength', 'weeks'].includes(el.dataset.set) ? Number(v) : v;
      render(); return;
    }
    if (el.dataset.ob === 'next') { fixProfile(p); ob.step++; render(); window.scrollTo(0, 0); return; }
    if (el.dataset.ob === 'back') { ob.step--; render(); return; }
    if (el.dataset.ob === 'cancel') { ob = null; render(); return; }
    if (el.dataset.ob === 'create') { fixProfile(p); createPlan(); return; }
  }

  const act = el.dataset.act;
  if (act === 'saveConn') {
    const msg = $('#connMsg');
    store.saveSettings({ repo: $('#repo').value.trim().replace(/^https:\/\/github.com\//, '').replace(/\/$/, ''), token: $('#token').value.trim() });
    if (!store.connected) { msg.textContent = t('saved'); return; }
    msg.textContent = '…';
    try {
      const info = await store.testConnection();
      msg.textContent = `${t('connected')}: ${info.name}${info.private ? '' : ' ⚠ public!'}`;
      if (store.get('plan')) { store.dirty.add('plan'); store.dirty.add('profile'); }
      await saveAndSync();
    } catch (err) { msg.textContent = `${t('error')}: ${err.message}`; }
  } else if (act === 'syncNow') {
    const msg = $('#connMsg');
    try { await store.sync(); await store.triggerGarminSync(); msg.textContent = t('syncStarted'); setTimeout(() => saveAndSync(), 90_000); } catch (err) { msg.textContent = `${t('error')}: ${err.message}`; }
  } else if (act === 'editPlan') {
    if (await askConfirm(t('confirmRebuild'))) { ob = newOnboarding(store.get('profile')); render(); }
  } else if (act === 'export') {
    const blob = new Blob([store.exportAll()], { type: 'application/json' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `tricoach-backup-${todayIso()}.json` });
    a.click();
  } else if (act === 'reset') {
    if (await askConfirm(t('confirmReset'))) { store.reset(); location.reload(); }
  }
});

const NUM_LIMITS = { runPace: [180, 720], swim100: [60, 300], bikeKmh: [10, 45] };
document.addEventListener('change', async (e) => {
  if (e.target.dataset.num && ob) {
    const f = e.target.dataset.num; const raw = e.target.value.trim();
    const v = f === 'bikeKmh' ? Number(raw.replace(',', '.')) : parseMinSec(raw);
    const [lo, hi] = NUM_LIMITS[f];
    if (!raw) { delete ob.p[f]; e.target.classList.remove('bad'); } else if (v && v >= lo && v <= hi) { ob.p[f] = f === 'bikeKmh' ? Math.round(v * 10) / 10 : v; e.target.classList.remove('bad'); } else e.target.classList.add('bad');
    return;
  }
  if (e.target.id === 'importFile' && e.target.files[0]) {
    try { store.importAll(await e.target.files[0].text()); render(); toast(t('saved')); } catch (err) { toast(`${t('error')}: ${err.message}`); }
  }
});

// Re-render at midnight / when returning to the app, and pull fresh Garmin data.
document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); saveAndSync(); } });

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

adaptPlan();
render();
saveAndSync();
