// TriCoach — 16-week triathlon foundation plan generator.
// Pure functions, no DOM: used by the app and by the tests.
//
// A plan is a list of sessions. Each session carries language-neutral
// structured steps (sent to Garmin by the sync job) plus names and
// descriptions in English and German.

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
export const WEEKS = 16; // default plan length
export const LENGTHS = [8, 12, 16, 20];

// Volume and hard-session settings per intensity choice.
export const INTENSITY = {
  gentle: { volume: 0.85, maxZone: 3, bricks: 'few' },
  balanced: { volume: 1.0, maxZone: 4, bricks: 'some' },
  ambitious: { volume: 1.15, maxZone: 4, bricks: 'more' },
};

export const PHASES = [
  { key: 'foundation', en: 'Foundation', de: 'Fundament' },
  { key: 'endurance', en: 'Endurance', de: 'Ausdauer' },
  { key: 'strength', en: 'Strength & tempo', de: 'Kraft & Tempo' },
  { key: 'sharpen', en: 'Sharpen & test', de: 'Schärfen & Testen' },
];

// Four phases spread evenly over the plan; every 4th week is lighter;
// the last week is a lighter week with benchmark tests.
export const phaseOf = (w, n = WEEKS) => Math.min(3, Math.floor(((w - 1) * 4) / n)); // 0..3
export const isRecoveryWeek = (w, n = WEEKS) => w % 4 === 0 && w !== n;
export const isTestWeek = (w, n = WEEKS) => w === n;

// Load multiplier: rises steadily (about +7 % a week, at most +60 % overall),
// drops to 75 % in lighter weeks and 70 % in the test week.
export function weekMult(w, n = WEEKS) {
  const ramp = Math.min(0.6, 0.075 * Math.max(1, n - 2));
  const build = (x) => 1 + ramp * ((x - 1) / Math.max(1, n - 2));
  if (isTestWeek(w, n)) return 0.7 * build(n - 1);
  if (isRecoveryWeek(w, n)) return 0.75 * build(w);
  return build(w);
}

function isBrickWeek(w, n, level) {
  if (isRecoveryWeek(w, n) || isTestWeek(w, n)) return false;
  const ph = phaseOf(w, n);
  if (level === 'few') return ph >= 2 && w % 2 === 0;
  if (level === 'more') return ph >= 1;
  return ph >= 1 && w % 2 === 0;
}

// Maps a week of an N-week plan to the matching week of a 16-week plan
// (used for the run/walk progression).
const eq16 = (w, n) => Math.min(16, Math.max(1, Math.round(1 + ((w - 1) * 15) / Math.max(1, n - 1))));

// Base minutes at multiplier 1.0, by level.
const BASE = {
  longBike: { new: 45, some: 60, good: 75 },
  bike: { new: 35, some: 45, good: 55 },
  longRun: { new: 30, some: 45, good: 60 },
  run: { new: 20, some: 30, good: 40 },
  swim: { new: 25, some: 30, good: 45 },
};
const MAX_MIN = { longBike: 150, bike: 75, longRun: 110, run: 60, swim: 60 };
const STRENGTH_MIN = 30;

// ---------- small helpers ----------
const round5 = (x) => Math.max(5, Math.round(x / 5) * 5);
const round50 = (x) => Math.max(50, Math.round(x / 50) * 50);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const L = (en, de) => ({ en, de });

export function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

export function nextMonday(fromIso) {
  const [y, m, d] = fromIso.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sun
  const delta = dow === 1 ? 0 : (8 - dow) % 7;
  return addDays(fromIso, delta);
}

export const sportOf = (type) =>
  type.startsWith('swim') ? 'swim'
    : type.startsWith('strength') ? 'strength'
      : type.toLowerCase().includes('bike') ? 'bike' : 'run';

// ---------- step builders (language-neutral) ----------
const S = {
  warm: (sec, zone = 1, label) => ({ t: 'warmup', sec, zone, label }),
  cool: (sec, zone = 1, label) => ({ t: 'cooldown', sec, zone, label }),
  work: (sec, zone, label) => ({ t: 'interval', sec, zone, label }),
  easy: (sec, zone = 1, label) => ({ t: 'recovery', sec, zone, label }),
  rep: (n, steps) => ({ t: 'repeat', n, steps }),
  swimWarm: (m) => ({ t: 'warmup', m, stroke: 'any', label: L('easy, any stroke', 'locker, beliebige Lage') }),
  swimCool: (m) => ({ t: 'cooldown', m, stroke: 'any', label: L('easy', 'locker') }),
  swim: (m, label, stroke = 'free') => ({ t: 'interval', m, stroke, label }),
  swimRest: (sec) => ({ t: 'rest', sec }),
};

export const ZONE_TEXT = {
  1: L('very easy', 'sehr locker'),
  2: L('easy, you can chat', 'locker, Plaudertempo'),
  3: L('comfortably hard, short sentences', 'angenehm hart, kurze Sätze'),
  4: L('hard, only a few words', 'hart, nur wenige Worte'),
  5: L('very hard', 'sehr hart'),
};

// How each zone feels, for the effort guide.
export const EFFORT_NAME = { 1: L('Very easy', 'Sehr locker'), 2: L('Easy', 'Locker'), 3: L('Tempo', 'Tempo'), 4: L('Hard', 'Hart') };
export const ZONE_FEEL = {
  1: L('Breathing barely raised; warm-ups, cool-downs and recoveries.', 'Atmung kaum erhöht; Aufwärmen, Ausklang und Erholung.'),
  2: L('You can talk in full sentences. Most of your training is here.', 'Du kannst in ganzen Sätzen reden. Der Großteil des Trainings liegt hier.'),
  3: L('“Comfortably hard”. Only short sentences. Tempo blocks.', '„Angenehm hart“. Nur kurze Sätze. Tempo-Abschnitte.'),
  4: L('Breathing heavily, only a few words. Short intervals only.', 'Schwer atmen, nur ein paar Worte. Nur kurze Intervalle.'),
};
export const ZONE_SPEED_FACTOR = { 1: 0.9, 2: 1, 3: 1.1, 4: 1.18, 5: 1.25 };

// Her pace (run, s/km) or speed (bike, km/h) for a zone.
export function zoneTarget(sport, zone, p) {
  const sp = easySpeed(sport, p) * (ZONE_SPEED_FACTOR[zone] || 1);
  return sport === 'run' ? { pace: Math.round(1000 / sp / 5) * 5 } : { kmh: Math.round(sp * 3.6) };
}

// ---------- strength exercise catalog ----------
// garmin: [category, exerciseName] for each equipment level.
export const EXERCISES = {
  squat: { en: 'Squat', de: 'Kniebeuge', garmin: { none: ['SQUAT', 'AIR_SQUAT'], dumbbells: ['SQUAT', 'GOBLET_SQUAT'], gym: ['SQUAT', 'GOBLET_SQUAT'] } },
  lunge: { en: 'Reverse lunge', de: 'Ausfallschritt rückwärts', garmin: { none: ['LUNGE', 'LUNGE'], dumbbells: ['LUNGE', 'DUMBBELL_REVERSE_LUNGE'], gym: ['LUNGE', 'DUMBBELL_REVERSE_LUNGE'] } },
  hipRaise: { en: 'Glute bridge', de: 'Beckenheben', garmin: { none: ['HIP_RAISE', 'HIP_RAISE'], dumbbells: ['HIP_RAISE', 'HIP_RAISE'], gym: ['HIP_RAISE', 'HIP_RAISE'] } },
  calf: { en: 'Calf raise', de: 'Wadenheben', garmin: { none: ['CALF_RAISE', 'CALF_RAISE'], dumbbells: ['CALF_RAISE', 'CALF_RAISE'], gym: ['CALF_RAISE', 'CALF_RAISE'] } },
  plank: { en: 'Plank', de: 'Unterarmstütz', timed: true, garmin: { none: ['PLANK', 'PLANK'], dumbbells: ['PLANK', 'PLANK'], gym: ['PLANK', 'PLANK'] } },
  deadBug: { en: 'Dead bug', de: 'Dead Bug', garmin: { none: ['HIP_STABILITY', 'DEAD_BUG'], dumbbells: ['HIP_STABILITY', 'DEAD_BUG'], gym: ['HIP_STABILITY', 'DEAD_BUG'] } },
  rdl: { en: 'Romanian deadlift', de: 'Rumänisches Kreuzheben', garmin: { none: ['HYPEREXTENSION', 'SUPERMAN_FROM_FLOOR'], dumbbells: ['DEADLIFT', 'ROMANIAN_DEADLIFT'], gym: ['DEADLIFT', 'ROMANIAN_DEADLIFT'] }, noneName: L('Superman (floor)', 'Superman (Boden)') },
  pushUp: { en: 'Push-up', de: 'Liegestütz', garmin: { none: ['PUSH_UP', 'PUSH_UP'], dumbbells: ['PUSH_UP', 'PUSH_UP'], gym: ['PUSH_UP', 'PUSH_UP'] } },
  row: { en: 'Row', de: 'Rudern', garmin: { none: ['ROW', 'INVERTED_ROW'], dumbbells: ['ROW', 'DUMBBELL_ROW'], gym: ['ROW', 'DUMBBELL_ROW'] } },
  sidePlank: { en: 'Side plank (each side)', de: 'Seitstütz (je Seite)', timed: true, garmin: { none: ['PLANK', 'SIDE_PLANK'], dumbbells: ['PLANK', 'SIDE_PLANK'], gym: ['PLANK', 'SIDE_PLANK'] } },
  stepUp: { en: 'Step-up', de: 'Step-up', garmin: { none: ['SQUAT', 'STEP_UP'], dumbbells: ['SQUAT', 'STEP_UP'], gym: ['SQUAT', 'STEP_UP'] } },
};
const CIRCUIT_A = ['squat', 'lunge', 'hipRaise', 'calf', 'plank', 'deadBug'];
const CIRCUIT_B = ['rdl', 'stepUp', 'pushUp', 'row', 'sidePlank', 'deadBug'];

// ---------- weekly layout ----------
// Decides which session type goes on which weekday. Same layout every week.
// She picks the sports for each day herself (p.daySports). The planner only
// decides which session goes where within those choices.
function allocateChosen(p) {
  const ds = p.daySports;
  const slots = {};
  const warnings = [];
  const daysOf = (sp) => WEEKDAYS.filter((d) => (ds[d] || []).includes(sp));
  const swimD = daysOf('swim'); const bikeD = daysOf('bike'); const runD = daysOf('run'); const strD = daysOf('strength');
  if (WEEKDAYS.filter((d) => (ds[d] || []).length).length < 3) warnings.push('tooFewDays');
  if (!swimD.length) warnings.push('noSwim');
  if (!bikeD.length) warnings.push('noBike');
  if (!runD.length) warnings.push('noRun');
  const add = (d, t) => { (slots[d] ||= []).push(t); };
  swimD.forEach((d, i) => add(d, i % 2 === 0 ? 'swim' : 'swim2'));
  const longB = bikeD.includes(p.longBikeDay) ? p.longBikeDay : bikeD.at(-1);
  let k = 0;
  bikeD.forEach((d) => add(d, d === longB ? 'longBike' : (k++ === 0 ? 'bike' : 'bike2')));
  const longR = runD.includes(p.longRunDay) ? p.longRunDay : runD.at(-1);
  // Week: one long run, one quality run (tempo or intervals), the rest easy.
  // The quality run goes on the run day furthest from the long run.
  const gap = (a, b) => { const x = Math.abs(WEEKDAYS.indexOf(a) - WEEKDAYS.indexOf(b)); return Math.min(x, 7 - x); };
  const others = runD.filter((d) => d !== longR);
  const quality = [...others].sort((a, b) => gap(b, longR) - gap(a, longR) || WEEKDAYS.indexOf(a) - WEEKDAYS.indexOf(b))[0];
  runD.forEach((d) => add(d, d === longR ? 'longRun' : d === quality ? 'run' : 'run2'));
  strD.forEach((d, i) => add(d, i % 2 === 0 ? 'strengthA' : 'strengthB'));
  return { slots, warnings };
}

export function allocate(p) {
  if (p.daySports) return allocateChosen(p);
  const avail = WEEKDAYS.filter((d) => p.days?.[d]?.on);
  const slots = Object.fromEntries(avail.map((d) => [d, []]));
  const pool = new Set((p.poolDays || []).filter((d) => slots[d]));
  const warnings = [];
  if (avail.length < 3) warnings.push('tooFewDays');
  if (pool.size === 0) warnings.push('noPool');

  const minutes = (d) => Number(p.days[d].minutes) || 60;
  const isFree = (d) => slots[d].length === 0;
  const nearSame = (d, sport) => {
    const i = WEEKDAYS.indexOf(d);
    return [i - 1, i + 1].some((j) => (slots[WEEKDAYS[(j + 7) % 7]] || []).some((t) => sportOf(t) === sport)) ? 1 : 0;
  };
  const pick = (sport, filter = () => true, preferred) => {
    if (preferred && slots[preferred] && isFree(preferred) && filter(preferred)) return preferred;
    const c = avail.filter((d) => isFree(d) && filter(d));
    c.sort((a, b) => nearSame(a, sport) - nearSame(b, sport) || minutes(b) - minutes(a) || WEEKDAYS.indexOf(a) - WEEKDAYS.indexOf(b));
    return c[0];
  };

  const wanted = ['longBike', 'longRun', 'swim', 'run', 'swim2', 'bike', 'run2'];
  for (const type of wanted) {
    const sport = sportOf(type);
    const pref = type === 'longBike' ? p.longBikeDay : type === 'longRun' ? p.longRunDay : undefined;
    // Keep swims off the long-session days if possible.
    const filter = sport === 'swim' ? (d) => pool.has(d) : () => true;
    const d = pick(sport, filter, pref);
    if (d) slots[d].push(type);
  }

  const nStrength = Number(p.strength) || 0;
  for (let i = 0; i < nStrength; i++) {
    const type = i === 0 ? 'strengthA' : 'strengthB';
    let d = pick('strength');
    if (!d && p.doubles) {
      const c = avail
        .filter((x) => slots[x].length === 1 && !['longBike', 'longRun'].includes(slots[x][0]) && minutes(x) >= 60)
        .filter((x) => !slots[x].some((t) => t.startsWith('strength')));
      c.sort((a, b) => (sportOf(slots[a][0]) === 'swim' ? 0 : 1) - (sportOf(slots[b][0]) === 'swim' ? 0 : 1) || nearSame(a, 'strength') - nearSame(b, 'strength'));
      d = c[0];
    }
    if (d) slots[d].push(type);
    else warnings.push('noStrengthRoom');
  }
  return { slots, warnings };
}

// ---------- session builders ----------
function minutesFor(kind, level, w, cap, ctx) {
  const base = BASE[kind][level] ?? BASE[kind].some;
  const sport = kind.toLowerCase().includes('bike') ? 'bike' : kind === 'swim' ? 'swim' : 'run';
  const sportVol = Number(ctx.sportVol?.[sport]) || 1; // set when she applies a review suggestion
  const focus = ctx.focus?.[sport];
  const focusVol = (kind === 'longRun' || kind === 'longBike')
    ? (focus === 'endurance' ? 1.15 : focus === 'speed' ? 0.9 : 1)
    : kind === 'swim' && focus === 'endurance' ? 1.1 : 1;
  return Math.max(15, Math.min(round5(base * weekMult(w, ctx.n) * ctx.int.volume * ctx.adj * sportVol * focusVol), MAX_MIN[kind], cap));
}

const RUN_WALK = [[60, 90], [60, 90], [90, 90], [60, 90], [120, 60], [150, 60], [180, 60], [120, 60], [240, 60], [300, 60], [360, 60], [240, 60], [480, 60], [600, 60], [720, 60], [480, 60]];

function runWalkSteps(dur, w, bare = false, n = WEEKS) {
  let [r, k] = RUN_WALK[eq16(w, n) - 1];
  if (bare) {
    // Brick: no warm-up needed, she is already warm from the bike.
    const reps = Math.max(1, Math.floor((dur * 60) / (r + k)));
    return [S.rep(reps, [S.work(r, 2, L('run easy', 'locker laufen')), S.easy(k, 1, L('walk', 'gehen'))])];
  }
  const avail = (dur - 10) * 60;
  if (2 * (r + k) > avail) r = Math.max(60, Math.floor(avail / 2) - k); // short session: shorter run blocks
  const reps = Math.max(2, Math.floor(avail / (r + k)));
  const leftover = dur * 60 - 600 - reps * (r + k);
  const steps = [
    S.warm(300, 1, L('brisk walk', 'zügig gehen')),
    S.rep(reps, [S.work(r, 2, L('run easy', 'locker laufen')), S.easy(k, 1, L('walk', 'gehen'))]),
  ];
  if (leftover >= 60) steps.push(S.work(Math.min(leftover, r), 2, L('run easy', 'locker laufen')));
  steps.push(S.cool(300 + Math.max(0, leftover - r), 1, L('walk', 'gehen')));
  return steps;
}

function intervalSteps(dur, { on, off, reps, zone, onLabel }) {
  const cd = 300;
  let n = reps;
  while (n > 2 && n * (on + off) + 600 + cd > dur * 60) n--;
  const wu = Math.max(600, dur * 60 - n * (on + off) - cd);
  return [S.warm(wu, 2), S.rep(n, [S.work(on, zone, onLabel), S.easy(off, 1)]), S.cool(cd, 1)];
}

function steadySteps(dur, zone = 2, finishZ3 = 0) {
  const total = dur * 60;
  const steps = [S.warm(300, 1)];
  const main = total - 600 - finishZ3;
  steps.push(S.work(main, zone));
  if (finishZ3) steps.push(S.work(finishZ3, 3, L('finish a bit stronger', 'zum Schluss etwas zügiger')));
  steps.push(S.cool(300, 1));
  return steps;
}

function buildRun(type, w, cap, p, ctx) {
  const level = p.runLevel || 'some';
  const { n } = ctx;
  const ph = phaseOf(w, n);
  const rec = isRecoveryWeek(w, n);
  const kind = type === 'longRun' ? 'longRun' : 'run';
  let dur = type === 'brickRun' ? ({ new: 10, some: 15, good: 20 }[level] || 15) : minutesFor(kind, level, w, cap, ctx);
  let name; let desc; let steps; let timeBased = false;
  // The quality run needs room for warm-up, the set and cool-down.
  if (type === 'run' && !rec && level !== 'new' && !isTestWeek(w, n)) dur = Math.min(cap, dur + 10);

  if (type === 'brickRun') {
    name = L('Brick run', 'Koppellauf');
    desc = L('Start running straight after the ride, within 5 minutes. Legs will feel heavy at first: that is the point.',
      'Direkt nach dem Radfahren loslaufen, innerhalb von 5 Minuten. Die Beine fühlen sich anfangs schwer an: genau darum geht es.');
    steps = level === 'new' ? runWalkSteps(dur, w, true, n) : [S.work(dur * 60, 2, L('straight off the bike', 'direkt vom Rad'))];
    timeBased = level === 'new';
  } else if (isTestWeek(w, n) && type === 'run') {
    if (level === 'new') {
      dur = Math.min(Math.max(dur, 35), cap);
      name = L('Run test: 30 min', 'Lauftest: 30 Min');
      desc = L('Goal: run 30 minutes without walking, at an easy pace. Short walk breaks are fine if needed.',
        'Ziel: 30 Minuten ohne Gehpause in lockerem Tempo laufen. Kurze Gehpausen sind okay, wenn nötig.');
      steps = [S.warm(300, 1, L('brisk walk', 'zügig gehen')), S.work(1800, 2, L('run continuously', 'durchlaufen')), S.cool(300, 1, L('walk', 'gehen'))];
      timeBased = true;
    } else {
      dur = Math.min(Math.max(dur, 50), Math.max(cap, 45));
      name = L('Run test: 5 km', 'Lauftest: 5 km');
      desc = L('Warm up, then run 5 km as fast as you can hold evenly. Write down the time: it sets your next block.',
        'Aufwärmen, dann 5 km so schnell, wie du es gleichmäßig halten kannst. Zeit notieren: Sie bestimmt den nächsten Block.');
      steps = [S.warm(600, 2), { t: 'interval', m: 5000, zone: null, label: L('time trial: even, hard', 'Zeitlauf: gleichmäßig, hart') }, S.cool(600, 1)];
    }
  } else if (level === 'new' && !(ph >= 3 && RUN_WALK[eq16(w, n) - 1][0] >= 600)) {
    name = type === 'longRun' ? L('Long run/walk', 'Lange Lauf/Geh-Einheit') : L('Run/walk', 'Lauf/Geh-Intervalle');
    const [r, k] = RUN_WALK[eq16(w, n) - 1];
    desc = L(`Alternate ${fmtSec(r, 'en')} easy running with ${fmtSec(k, 'en')} walking. Running should feel easy enough to talk.`,
      `Abwechselnd ${fmtSec(r, 'de')} locker laufen und ${fmtSec(k, 'de')} gehen. Laufen sollte so locker sein, dass du reden kannst.`);
    steps = runWalkSteps(dur, w, false, n);
    timeBased = true;
  } else if (type === 'longRun') {
    name = L('Long run', 'Langer Lauf');
    desc = L('Steady and easy the whole way. This builds the engine for everything else.',
      'Gleichmäßig und locker. Das baut die Ausdauer für alles andere auf.');
    const finish = !rec && ((ph >= 2 && level === 'good') || (ctx.intensity === 'ambitious' && ph >= 1 && level !== 'new'));
    steps = steadySteps(dur, 2, finish ? 600 : 0);
  } else if (type === 'run2' || rec || level === 'new') {
    // Easy run (and every run in a lighter week).
    const strides = !rec && (ctx.intensity === 'ambitious' || ctx.focus.run === 'speed') && ph >= 1 && level !== 'new';
    if (strides) {
      name = L('Easy run + strides', 'Lockerer Lauf + Steigerungen');
      desc = L('Easy run, then 6 relaxed 20-second pick-ups to quick, light feet. Not a sprint.',
        'Lockerer Lauf, dann 6 lockere 20-Sekunden-Steigerungen mit schnellen, leichten Schritten. Kein Sprint.');
      const main = Math.max(300, dur * 60 - 600 - 6 * 80);
      steps = [S.warm(300, 1), S.work(main, 2), S.rep(6, [S.work(20, null, L('quick, light strides', 'schnelle, leichte Schritte')), S.easy(60, 1, L('walk or jog', 'gehen oder traben'))]), S.cool(300, 1)];
    } else {
      name = L('Easy run', 'Lockerer Lauf');
      desc = L('Relaxed running in zone 2. If in doubt, go slower.', 'Entspannt in Zone 2 laufen. Im Zweifel langsamer.');
      steps = steadySteps(dur, 2);
    }
  } else if (ctx.focus.run === 'endurance' ? true : ctx.focus.run === 'speed' ? w % 3 === 0 : w % 2 === 1) {
    // Quality run: tempo (every week for endurance focus, every 3rd week for speed
    // focus, otherwise alternating with intervals). Blocks get longer through the plan.
    const on = [300, 360, 480, 600][ph] + (level === 'good' ? 120 : 0);
    name = L('Tempo run', 'Tempolauf');
    desc = L('Blocks at a comfortably hard pace you could hold for about an hour, with easy jogging between.',
      'Abschnitte in angenehm hartem Tempo, das du etwa eine Stunde halten könntest, dazwischen locker traben.');
    steps = intervalSteps(dur, { on, off: 120, reps: 3, zone: 3, onLabel: L('tempo', 'Tempo') });
  } else {
    // Quality run, even weeks: intervals (kept at zone 3 on Gentle).
    const on = [150, 210, 240, 300][ph]; // ≈ 400 m, 600 m, 600–700 m, 800 m at her pace
    const reps = [6, 5, 5, 5][ph];
    const z = ctx.int.maxZone < 4 ? 3 : 4;
    name = L('Interval run', 'Intervall-Lauf');
    desc = z === 4
      ? L('Short hard efforts with easy jogging between. Strong but controlled, never all-out.',
        'Kurze harte Abschnitte mit lockerem Traben dazwischen. Kräftig, aber kontrolliert, nie voll.')
      : L('Short, brisk efforts with easy jogging between. Comfortably hard, not all-out.',
        'Kurze, zügige Abschnitte mit lockerem Traben dazwischen. Angenehm hart, nicht voll.');
    steps = intervalSteps(dur, { on, off: on >= 180 ? 120 : 90, reps, zone: z, onLabel: z === 4 ? L('hard', 'hart') : L('brisk', 'zügig') });
  }
  return { sport: 'run', type, name, desc, minutes: dur, steps, timeBased };
}

function buildBike(type, w, cap, p, ctx) {
  const level = p.bikeLevel || 'some';
  const { n } = ctx;
  const ph = phaseOf(w, n);
  const rec = isRecoveryWeek(w, n);
  const kind = type === 'longBike' ? 'longBike' : 'bike';
  let dur = minutesFor(kind, level, w, cap, ctx);
  const indoor = p.bikeSetup === 'indoor';
  let name; let desc; let steps; let timeBased = false;

  if (isTestWeek(w, n) && type === 'bike') {
    const long = cap >= 45;
    dur = long ? 45 : Math.max(30, cap);
    const t = long ? 1200 : 600;
    name = long ? L('Bike test: 20 min', 'Rad-Test: 20 Min') : L('Bike test: 10 min', 'Rad-Test: 10 Min');
    desc = L('Warm up well, then ride as hard as you can hold evenly. Note average heart rate (and power if you have it).',
      'Gut aufwärmen, dann so hart fahren, wie du es gleichmäßig halten kannst. Durchschnittspuls (und Watt, falls vorhanden) notieren.');
    steps = [S.warm(dur * 60 - t - 300 - 180, 2), S.rep(3, [S.work(30, 4, L('short build', 'kurze Steigerung')), S.easy(30, 1)]), { t: 'interval', sec: t, zone: null, label: L('test: even, hard', 'Test: gleichmäßig, hart') }, S.cool(300, 1)];
    timeBased = true;
  } else if (type === 'longBike') {
    name = L('Long ride', 'Lange Ausfahrt');
    desc = L('Steady endurance riding. Eat and drink something every 30 minutes on rides over an hour.',
      'Gleichmäßige Grundlagenfahrt. Bei Fahrten über eine Stunde alle 30 Minuten etwas essen und trinken.');
    steps = steadySteps(dur, 2, !rec && (ph >= 2 || (ctx.intensity === 'ambitious' && ph >= 1)) ? 900 : 0);
  } else if (rec || ph === 0 || type === 'bike2') {
    name = L('Endurance ride', 'Grundlagenfahrt');
    desc = L('Easy spinning in zone 2. Smooth pedalling, relaxed upper body.', 'Lockeres Fahren in Zone 2. Runder Tritt, entspannter Oberkörper.');
    steps = steadySteps(dur, 2);
  } else if (ph === 1 && ctx.focus.bike === 'speed') {
    name = L('Speed intervals', 'Tempo-Intervalle');
    desc = L('Short hard efforts with easy spinning between, to build speed.',
      'Kurze harte Abschnitte mit lockerem Kurbeln dazwischen, für mehr Tempo.');
    steps = intervalSteps(dur, { on: 180, off: 180, reps: 5, zone: ctx.int.maxZone < 4 ? 3 : 4, onLabel: L('hard', 'hart') });
  } else if (ph === 1) {
    name = L('Cadence ride', 'Trittfrequenz-Fahrt');
    desc = L('Endurance ride with 1-minute spells of fast pedalling (about 100 rpm) on an easy gear.',
      'Grundlagenfahrt mit 1-Minuten-Abschnitten mit schnellem Treten (ca. 100 U/min) im leichten Gang.');
    steps = intervalSteps(dur, { on: 60, off: 120, reps: 6, zone: 2, onLabel: L('fast cadence ~100 rpm', 'hohe Trittfrequenz ~100 U/min') });
  } else if ((ph === 2 && ctx.focus.bike !== 'speed') || ctx.int.maxZone < 4 || ctx.focus.bike === 'endurance') {
    name = L('Tempo ride', 'Tempofahrt');
    desc = L('Longer blocks at a steady, moderate effort. Breathing deeper but under control.',
      'Längere Abschnitte mit gleichmäßiger, mittlerer Anstrengung. Tiefer atmen, aber kontrolliert.');
    steps = intervalSteps(dur, { on: level === 'good' ? 600 : 480, off: 180, reps: 3, zone: 3, onLabel: L('tempo', 'Tempo') });
  } else {
    name = L('Threshold ride', 'Schwellenfahrt');
    desc = L('Hard 5-minute efforts with easy spinning between. Strong and even.',
      'Harte 5-Minuten-Abschnitte mit lockerem Kurbeln dazwischen. Kräftig und gleichmäßig.');
    steps = intervalSteps(dur, { on: 300, off: 180, reps: 4, zone: 4, onLabel: L('hard', 'hart') });
  }
  if (indoor) {
    desc = { en: `${desc.en} Indoor trainer is fine.`, de: `${desc.de} Rollentrainer ist okay.` };
  }
  return { sport: 'bike', type, name, desc, minutes: dur, steps, timeBased };
}

const SWIM = {
  pace: { new: 240, some: 165, good: 125 }, // seconds per 100 m, rest included
  range: { new: [400, 1000], some: [600, 1600], good: [1000, 2800] },
  techRep: { new: 50, some: 100, good: 100 },
  warm: { new: 100, some: 200, good: 300 },
  rep: { new: [25, 50, 75, 100], some: [100, 200, 100, 100], good: [200, 300, 100, 200] },
  repEndurance: { new: [50, 75, 100, 150], some: [200, 300, 300, 400], good: [300, 400, 500, 400] },
  repSpeed: { new: [25, 25, 50, 50], some: [50, 100, 50, 100], good: [100, 100, 50, 100] },
  rest: { new: [30, 30, 30, 30], some: [20, 20, 15, 20], good: [20, 20, 10, 20] },
};
// Swim drills, rotated week by week. Each has a one-line cue.
export const DRILLS = [
  { k: 'catchup', en: 'Catch-up', de: 'Abschlagschwimmen', cue: L('one hand waits in front until the other arrives', 'eine Hand wartet vorne, bis die andere ankommt') },
  { k: 'sixkick', en: '6-kick switch', de: '6-Kick-Wechsel', cue: L('6 kicks on your side, one arm forward, then stroke to the other side', '6 Beinschläge in Seitenlage, ein Arm vorne, dann Zug zur anderen Seite') },
  { k: 'fingertip', en: 'Fingertip drag', de: 'Fingerspitzen ziehen', cue: L('high elbow; fingertips trail along the water as the arm comes forward', 'hoher Ellbogen; Fingerspitzen gleiten beim Vorbringen übers Wasser') },
  { k: 'singlearm', en: 'Single-arm freestyle', de: 'Einarmiges Kraulen', cue: L('one arm pulls, the other stays in front; breathe to the pulling side; switch arms each length', 'ein Arm zieht, der andere bleibt vorne; zur ziehenden Seite atmen; pro Bahn wechseln') },
  { k: 'fist', en: 'Fist swimming', de: 'Faustschwimmen', cue: L('closed fists, so you feel the forearm doing the pulling', 'geschlossene Fäuste, damit du den Unterarmzug spürst') },
  { k: 'zipper', en: 'Zipper', de: 'Reißverschluss', cue: L('thumb slides up along your side as the arm comes forward', 'Daumen gleitet beim Vorbringen an der Körperseite hoch') },
  { k: 'scull', en: 'Front sculling', de: 'Wriggen vorne', cue: L('arms in front, small sweeping figure-8s with the hands; light flutter kick', 'Arme vorne, kleine Achter-Bewegungen mit den Händen; leichter Beinschlag') },
  { k: 'bilateral', en: 'Bilateral breathing', de: 'Beidseitiges Atmen', cue: L('breathe every 3 strokes; breathe out fully under water', 'jeden 3. Zug atmen; unter Wasser vollständig ausatmen') },
];
export const KICK = { cue: L('small, quick kicks from the hips, relaxed ankles', 'kleine, schnelle Beinschläge aus der Hüfte, lockere Fußgelenke') };

const SWIM_EFFORT = [
  L('easy, long strokes', 'locker, lange Züge'),
  L('steady', 'gleichmäßig'),
  L('moderately hard', 'mittelschwer'),
  L('hard but even', 'hart, aber gleichmäßig'),
];

function buildSwim(type, w, cap, p, ctx) {
  const level = p.swimLevel || 'some';
  const { n } = ctx;
  const ph = phaseOf(w, n);
  const rec = isRecoveryWeek(w, n);
  const dur = minutesFor('swim', level, w, cap, ctx);
  const pace = Number(p.swim100) ? Math.round(Number(p.swim100) * 1.3) : SWIM.pace[level];
  const [lo, hi] = SWIM.range[level];
  let total = clamp(round50((dur * 60 * 100) / pace), lo, hi);
  const wu = SWIM.warm[level];
  const cd = 100;
  let name; let desc; let steps;

  if (isTestWeek(w, n) && type === 'swim') {
    name = L('Swim test: 400 m', 'Schwimmtest: 400 m');
    desc = level === 'new'
      ? L('Goal: swim 400 m without stopping, at any pace. Short rests at the wall are fine if needed.',
        'Ziel: 400 m ohne Pause schwimmen, egal wie schnell. Kurze Pausen am Beckenrand sind okay, wenn nötig.')
      : L('Warm up, then 400 m freestyle as fast as you can hold evenly. Note the time: it sets your swim pace.',
        'Aufwärmen, dann 400 m Kraul so schnell, wie du es gleichmäßig halten kannst. Zeit notieren: Sie bestimmt dein Schwimmtempo.');
    steps = [S.swimWarm(wu), S.swimRest(60), S.swim(400, L('400 m test', '400-m-Test')), S.swimRest(60), S.swimCool(cd)];
    total = wu + 400 + cd;
  } else {
    const technique = type === 'swim2';
    const r = level === 'new' ? 25 : 50; // length of one drill rep
    const base100 = Number(p.swim100) || DEFAULT_SWIM_100[level];
    if (technique) {
      // Mostly drills: kick set, 2–3 drills that rotate weekly, then easy swimming using them.
      const picks = [0, 1, 2].map((i) => DRILLS[(w * 3 + i) % DRILLS.length]);
      const nDrills = level === 'new' ? 2 : 3;
      const drills = picks.slice(0, nDrills);
      const dReps = level === 'new' ? 4 : 4;
      const kick = { t: 'interval', m: r, stroke: 'free', label: L(`kick with board — ${KICK.cue.en}`, `Beinschlag mit Brett — ${KICK.cue.de}`), drill: 'kick' };
      steps = [S.swimWarm(wu), S.rep(4, [kick, S.swimRest(20)])];
      for (const d of drills) {
        steps.push(S.rep(dReps, [{ t: 'interval', m: r, stroke: 'drill', label: L(`${d.en} — ${d.cue.en}`, `${d.de} — ${d.cue.de}`), drill: d.k }, S.swimRest(20)]));
      }
      const used = wu + 4 * r + drills.length * dReps * r + cd;
      const swimRep = level === 'new' ? 50 : 100;
      const n = Math.max(2, Math.min(6, Math.floor((total - used) / swimRep)));
      steps.push(S.rep(n, [{ ...S.swim(swimRep, L('easy, use what you just practised', 'locker, das Geübte anwenden')), pace100: Math.round((base100 * 1.05) / 5) * 5 }, S.swimRest(20)]));
      steps.push(S.swimCool(cd));
      total = used + n * swimRep;
      name = L('Technique swim', 'Technikschwimmen');
      desc = L(`Drills today: ${drills.map((d) => d.en).join(', ')} and kick with board. Slow and precise beats fast. Rest as much as you need between reps.`,
        `Technik heute: ${drills.map((d) => d.de).join(', ')} und Beinschlag mit Brett. Langsam und sauber ist besser als schnell. Zwischen den Wiederholungen so viel Pause wie nötig.`);
    } else {
      const drillN = ph <= 1 ? 4 : 0;
      const drill = DRILLS[(w + 4) % DRILLS.length];
      const focusSwim = ctx.focus.swim;
      const repTable = focusSwim === 'endurance' ? SWIM.repEndurance : focusSwim === 'speed' ? SWIM.repSpeed : SWIM.rep;
      const repM = rec ? repTable[level][0] : repTable[level][ph];
      const rest = SWIM.rest[level][ph] + (focusSwim === 'speed' ? 10 : 0);
      const main = Math.max(repM, total - wu - cd - drillN * r);
      const reps = Math.max(1, Math.floor(main / repM));
      const effortIdx = rec ? 0 : Math.min(ph + (focusSwim === 'speed' ? 1 : 0), ctx.int.maxZone < 4 ? 2 : 3);
      const effort = SWIM_EFFORT[effortIdx];
      const pace100 = Math.round((base100 * [1.05, 1, 0.95, 0.92][effortIdx]) / 5) * 5;
      steps = [S.swimWarm(wu)];
      if (drillN) steps.push(S.rep(drillN, [{ t: 'interval', m: r, stroke: 'drill', label: L(`${drill.en} — ${drill.cue.en}`, `${drill.de} — ${drill.cue.de}`), drill: drill.k }, S.swimRest(20)]));
      steps.push(S.rep(reps, [{ ...S.swim(repM, effort), pace100 }, S.swimRest(rest)]));
      steps.push(S.swimCool(cd));
      total = wu + drillN * r + reps * repM + cd;
      name = L('Endurance swim', 'Ausdauerschwimmen');
      desc = L(`${reps} × ${repM} m freestyle, ${effort.en}, about ${fmtPace(pace100)} per 100 m, ${rest} s rest between.`,
        `${reps} × ${repM} m Kraul, ${effort.de}, etwa ${fmtPace(pace100)} pro 100 m, ${rest} s Pause dazwischen.`);
    }
  }
  const minutes = round5((total * pace) / 100 / 60);
  return { sport: 'swim', type, name: { en: `${name.en} · ${total} m`, de: `${name.de} · ${total} m` }, desc, minutes, distance: total, steps };
}

function buildStrength(type, w, p, ctx) {
  const { n } = ctx;
  const ph = phaseOf(w, n);
  const rec = isRecoveryWeek(w, n) || isTestWeek(w, n);
  const sets = rec ? 2 : [2, 3, 3, 2][ph];
  const reps = [12, 10, 8, 10][ph];
  const hold = [30, 40, 45, 40][ph];
  const list = type === 'strengthA' ? CIRCUIT_A : CIRCUIT_B;
  const steps = list.map((ex) => (EXERCISES[ex].timed
    ? { t: 'exercise', ex, sets, sec: hold, rest: 45 }
    : { t: 'exercise', ex, sets, reps, rest: 60 }));
  const name = type === 'strengthA' ? L('Strength A: legs & core', 'Kraft A: Beine & Rumpf') : L('Strength B: hips, back & core', 'Kraft B: Hüfte, Rücken & Rumpf');
  const equip = p.strengthEquip || 'none';
  const desc = equip === 'none'
    ? L('Bodyweight only. Slow and controlled; stop 2 reps before failure.', 'Nur Körpergewicht. Langsam und kontrolliert; 2 Wiederholungen vor dem Muskelversagen aufhören.')
    : L('Pick a weight you could lift 2–3 more times than the reps asked. Slow and controlled.', 'Wähle ein Gewicht, mit dem du 2–3 Wiederholungen mehr schaffen könntest. Langsam und kontrolliert.');
  return { sport: 'strength', type, name, desc, minutes: STRENGTH_MIN, steps };
}

// Time available for each session of a day. She doesn't enter minutes:
// a normal day holds up to 75 min (100 with two sessions), a long-session day 3 h.
function dayCaps(types, p, day) {
  if (!p.daySports) {
    const dayMin = Number(p.days[day].minutes) || 60;
    return types.map((t, i) => (types.length > 1 && i === 0 ? Math.max(30, dayMin - STRENGTH_MIN) : dayMin));
  }
  const nStr = types.filter((t) => t.startsWith('strength')).length;
  const others = types.filter((t) => !t.startsWith('strength'));
  const long = others.find((t) => t === 'longBike' || t === 'longRun');
  const dayCap = long ? 180 : others.length >= 2 ? 100 : 75;
  return types.map((t) => {
    if (t.startsWith('strength')) return STRENGTH_MIN;
    if (long) return t === long ? Math.max(45, dayCap - STRENGTH_MIN * nStr - 45 * (others.length - 1)) : 45;
    return Math.max(30, Math.floor((dayCap - STRENGTH_MIN * nStr) / others.length));
  });
}

// ---------- distances for run and bike ----------
// Typical easy speed (m/s) by level; harder zones are a bit faster.
// Cautious defaults, used only when she didn't enter her own numbers.
export const DEFAULT_RUN_PACE = { new: 480, some: 435, good: 390 }; // easy pace, s/km: 8:00, 7:15, 6:30
export const DEFAULT_BIKE_KMH = { new: 18, some: 22, good: 26 };     // easy riding speed
export const DEFAULT_SWIM_100 = { new: 180, some: 150, good: 120 };  // easy 100 m, seconds

export function easySpeed(sport, p) {
  if (sport === 'run') {
    const pace = Number(p.runPace) || DEFAULT_RUN_PACE[p.runLevel || 'some'];
    return 1000 / pace;
  }
  return (Number(p.bikeKmh) || DEFAULT_BIKE_KMH[p.bikeLevel || 'some']) / 3.6;
}
const ZONE_SPEED = { 1: 0.9, 2: 1, 3: 1.1, 4: 1.18, 5: 1.25 };
const RECOVERY_SPEED = 0.8; // jogging between efforts

// Turns the steady, longer parts of a run or ride into kilometres; short
// efforts (strides, cadence spells) and recoveries stay timed.
function toDistance(s, p) {
  const level = (s.sport === 'run' ? p.runLevel : p.bikeLevel) || 'some';
  const v = easySpeed(s.sport, p);
  const speedText = (zone) => {
    const sp = v * (ZONE_SPEED[zone] || 1);
    return s.sport === 'run' ? { pace: Math.round(1000 / sp / 5) * 5 } : { kmh: Math.round(sp * 3.6) };
  };
  const RUN_REPS = [200, 300, 400, 500, 600, 800, 1000, 1200, 1500, 2000, 2500, 3000];
  const nearest = (list, x) => list.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a));
  const toTarget = (zoneOrRec, sec) => {
    const sp = v * (zoneOrRec === 'rec' ? RECOVERY_SPEED : ZONE_SPEED[zoneOrRec] || 1);
    return { sp, m: sec * sp, tgt: s.sport === 'run' ? { pace: Math.round(1000 / sp / 5) * 5 } : { kmh: Math.round(sp * 3.6) } };
  };
  const conv = (st, inRepeat, quality) => {
    if (st.t === 'repeat') {
      const q = st.steps.some((c) => c.t === 'interval' && c.zone >= 3);
      return { ...st, steps: st.steps.map((c) => conv(c, true, q)) };
    }
    if (!st.sec || st.t === 'rest' || st.zone == null) return st;
    // Recoveries between efforts stay timed and get no target.
    if (st.t === 'recovery') return st;
    // Warm-up and cool-down: distance only, no target.
    if (st.t === 'warmup' || st.t === 'cooldown') {
      const unit = s.sport === 'run' ? 500 : 1000;
      const m = st.sec * v * (ZONE_SPEED[st.zone] || 1);
      const { sec, ...rest } = st;
      return { ...rest, m: Math.max(unit, Math.round(m / unit) * unit) };
    }
    // Tempo and interval efforts go by distance, with a pace/speed target.
    if (inRepeat && quality) {
      const { m, tgt } = toTarget(st.zone, st.sec);
      const dist = s.sport === 'run' ? nearest(RUN_REPS, m) : Math.max(500, Math.round(m / 500) * 500);
      const { sec, ...rest } = st;
      return { ...rest, m: dist, ...tgt, estSec: Math.round(dist / (m / sec)) };
    }
    // Short efforts (strides, cadence spells) stay timed, with a target and rough distance.
    if (st.sec < (inRepeat ? 180 : 240)) {
      const sp = v * (ZONE_SPEED[st.zone] || 1);
      const approxM = Math.round((st.sec * sp) / 10) * 10;
      return { ...st, ...(s.sport === 'run' ? { pace: Math.round(1000 / sp / 5) * 5 } : { kmh: Math.round(sp * 3.6) }), approxM };
    }
    const m = st.sec * v * (ZONE_SPEED[st.zone] || 1);
    const unit = inRepeat ? (s.sport === 'run' ? 100 : 500) : (s.sport === 'run' ? 500 : 1000);
    const { sec, ...rest } = st;
    return { ...rest, m: Math.max(unit, Math.round(m / unit) * unit), ...speedText(st.zone) };
  };
  s.steps = s.steps.map((st) => conv(st, false, false));
  // Total distance, counting timed steps at their zone speed.
  const total = (steps) => steps.reduce((a, st) => a + (st.t === 'repeat' ? st.n * total(st.steps)
    : st.m ? st.m : (st.sec || 0) * v * (st.t === 'recovery' ? 0.8 : ZONE_SPEED[st.zone] || 1)), 0);
  s.km = Math.round(total(s.steps) / 500) / 2;
  void level;
  addHowTo(s);
  return s;
}

// One plain sentence on how to do the main set of a tempo or interval session.
function addHowTo(s) {
  const rep = s.steps.find((st) => st.t === 'repeat' && st.steps.some((c) => c.t === 'interval' && c.zone >= 3));
  if (!rep) return;
  const on = rep.steps.find((c) => c.t === 'interval');
  const off = rep.steps.find((c) => c.t === 'recovery');
  const each = on.estSec ? on.estSec : null;
  const amount = (lang) => (on.m ? fmtDist(on.m, lang) : fmtSec(on.sec, lang)) + (each ? (lang === 'de' ? ` (ca. ${fmtSec(Math.round(each / 5) * 5, lang)})` : ` (about ${fmtSec(Math.round(each / 5) * 5, lang)} each)`) : '');
  const offAmount = (lang) => (off?.m ? fmtDist(off.m, lang) : off ? fmtSec(off.sec, lang) : '');
  const target = on.pace ? `${fmtPace(on.pace - 10)}–${fmtPace(on.pace + 10)} /km` : on.kmh ? `${on.kmh - 1}–${on.kmh + 1} km/h` : '';
  const feel = { 3: L('comfortably hard, only short sentences', 'angenehm hart, nur kurze Sätze'), 4: L('breathing hard, only a few words', 'schwer atmen, nur ein paar Worte') }[on.zone] || L('', '');
  const between = off ? L(`Between: ${offAmount('en')} ${s.sport === 'run' ? 'very slow jog or walk' : 'easy spinning'}.`,
    `Dazwischen: ${offAmount('de')} ${s.sport === 'run' ? 'sehr langsam traben oder gehen' : 'locker kurbeln'}.`) : L('', '');
  const how = L(
    `How: ${rep.n} efforts of ${amount('en')}${target ? ` at ${target}` : ''} (${feel.en}). ${between.en} Aim for the same pace on every rep; the last should feel hard but doable.`,
    `So geht’s: ${rep.n} Abschnitte à ${amount('de')}${target ? ` mit ${target}` : ''} (${feel.de}). ${between.de} Jede Wiederholung gleich schnell; die letzte soll hart, aber machbar sein.`,
  );
  s.how = how;
}

// ---------- main entry ----------
export function generatePlan(profile, { today } = {}) {
  const p = profile;
  const start = p.startDate || nextMonday(today || new Date().toISOString().slice(0, 10));
  const n = LENGTHS.includes(Number(p.weeks)) ? Number(p.weeks) : WEEKS;
  const intensity = INTENSITY[p.intensity] ? p.intensity : 'balanced';
  // volumeAdj: lowered automatically when she misses sessions (see app adaptPlan).
  const ctx = { n, intensity, int: INTENSITY[intensity], adj: clamp(Number(p.volumeAdj) || 1, 0.7, 1.1), sportVol: p.sportVol || {}, focus: p.focus || {} };
  const { slots, warnings } = allocate(p);
  const sessions = [];

  for (let w = 1; w <= n; w++) {
    WEEKDAYS.forEach((day, di) => {
      const types = slots[day];
      if (!types || !types.length) return;
      const date = addDays(start, (w - 1) * 7 + di);
      const caps = dayCaps(types, p, day);
      types.forEach((type, i) => {
        const cap = caps[i];
        const sport = sportOf(type);
        let s;
        if (sport === 'swim') s = buildSwim(type, w, cap, p, ctx);
        else if (sport === 'strength') s = buildStrength(type, w, p, ctx);
        else if (sport === 'bike') {
          const brick = type === 'longBike' && isBrickWeek(w, n, ctx.int.bricks);
          const brickMin = brick ? ({ new: 10, some: 15, good: 20 }[p.runLevel] || 15) : 0;
          s = buildBike(type, w, Math.max(30, cap - brickMin), p, ctx);
          if (brick) {
            const r = buildRun('brickRun', w, brickMin, p, ctx);
            s.brick = true;
            sessions.push(finish(s, w, date, day, i, n, p));
            sessions.push(finish(r, w, date, day, i + 0.5, n, p));
            return;
          }
        } else s = buildRun(type, w, cap, p, ctx);
        sessions.push(finish(s, w, date, day, i, n, p));
      });
    });
  }
  return {
    version: 1,
    createdAt: new Date().toISOString(),
    startDate: start,
    endDate: addDays(start, n * 7 - 1),
    weeks: n,
    intensity,
    layout: slots,
    warnings,
    sessions,
  };
}

function finish(s, w, date, day, order, n, p) {
  if ((s.sport === 'run' || s.sport === 'bike') && !s.timeBased && p) toDistance(s, p);
  const id = `w${String(w).padStart(2, '0')}-${day}-${s.type}`;
  return {
    id,
    week: w,
    phase: PHASES[phaseOf(w, n)].key,
    recoveryWeek: isRecoveryWeek(w, n),
    date,
    day,
    order,
    ...s,
    name: { en: `W${w} ${s.name.en}`, de: `W${w} ${s.name.de}` },
  };
}

// ---------- text helpers (used by the app) ----------
export function fmtSec(sec, lang = 'en') {
  if (sec < 60) return `${sec} s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (!s) return lang === 'de' ? `${m} Min` : `${m} min`;
  return `${m}:${String(s).padStart(2, '0')} min`;
}

export const fmtPace = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;

// "7:15" or "7.15" or "7" -> seconds; returns null if it doesn't look like a time.
export function parseMinSec(text) {
  const m = String(text || '').trim().match(/^(\d{1,2})(?:[:.,](\d{1,2}))?$/);
  if (!m) return null;
  const sec = Number(m[1]) * 60 + Number(m[2] || 0);
  return Number(m[2] || 0) < 60 && sec > 0 ? sec : null;
}

export function fmtDist(m, lang = 'en') {
  if (m < 1000) return `${m} m`;
  const km = m / 1000;
  return `${lang === 'de' ? String(km).replace('.', ',') : km} km`;
}

export function stepText(st, lang = 'en', equip = 'none') {
  const lab = st.label ? st.label[lang] : '';
  if (st.t === 'exercise') {
    const ex = EXERCISES[st.ex];
    const exName = equip === 'none' && ex.noneName ? ex.noneName[lang] : ex[lang];
    const amount = st.sec ? fmtSec(st.sec, lang) : `${st.reps} ${lang === 'de' ? 'Wdh.' : 'reps'}`;
    return `${exName}: ${st.sets} × ${amount}`;
  }
  if (st.t === 'rest') return `${lang === 'de' ? 'Pause' : 'Rest'} ${fmtSec(st.sec, lang)}`;
  const amount = st.m ? fmtDist(st.m, lang) : fmtSec(st.sec, lang);
  const zone = st.zone ? ZONE_TEXT[st.zone][lang] : '';
  // Same ranges the watch uses: pace ± 10 s/km, speed ± 1 km/h (recoveries just show a guide).
  const speed = st.pace
    ? (st.t === 'recovery' ? `~${fmtPace(st.pace)} /km` : `${fmtPace(st.pace - 10)}–${fmtPace(st.pace + 10)} /km`)
    : st.kmh ? (st.t === 'recovery' ? `~${st.kmh} km/h` : `${st.kmh - 1}–${st.kmh + 1} km/h`)
      : st.pace100 ? `~${fmtPace(st.pace100)} /100 m` : '';
  const head = {
    warmup: lang === 'de' ? 'Aufwärmen' : 'Warm-up',
    cooldown: lang === 'de' ? 'Ausklang' : 'Cool-down',
    recovery: lang === 'de' ? 'Erholung' : 'Recover',
    interval: '',
  }[st.t];
  const approx = st.approxM ? `≈ ${fmtDist(st.approxM, lang)}` : '';
  // Label says what the step is ("hard", "tempo"); zone says how it should feel.
  const what = lab && zone ? (ZONE_TEXT[st.zone].en.startsWith(st.label.en) ? zone : `${lab}, ${zone}`) : (lab || zone);
  return [head, amount, what, [speed, approx].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
}

export function stepsToLines(steps, lang = 'en', equip = 'none') {
  const out = [];
  for (const st of steps) {
    if (st.t === 'repeat') {
      out.push({ text: `${st.n} ×`, children: st.steps.map((c) => stepText(c, lang, equip)) });
    } else out.push({ text: stepText(st, lang, equip) });
  }
  return out;
}

export function weekSummary(sessions, w) {
  const list = sessions.filter((s) => s.week === w);
  const by = { swim: 0, bike: 0, run: 0, strength: 0 };
  list.forEach((s) => { by[s.sport] += s.minutes; });
  return { minutes: list.reduce((a, s) => a + s.minutes, 0), by, count: list.length };
}
