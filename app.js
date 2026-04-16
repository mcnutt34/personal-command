// Personal Command PWA — client-side only, IndexedDB persistence.

const DB_NAME = 'personal-command';
const DB_VERSION = 1;
const STORE_META = 'meta';      // baseline + stats
const STORE_ENTRIES = 'entries';

const DEFAULT_BASELINE = {
  sleepFloor: 5.5,
  sleepCeiling: 10,
  caffeineCeiling: 3,
  spendThreshold: 100,
  decisionThreshold: 500,
  hypomaniaTells: 'Rapid speech, flight of thought, everything "lining up", hyperfixation on one project',
  depressionTells: 'Sleeping too much, isolation, feeling hopeless, disinterest in usual activities',
  prescriberContact: 'Deborah MacKee, Lifestance Dublin, (614) 376-1430',
  crisisResources: '988 (Suicide & Crisis Lifeline), Prescriber: Deborah MacKee (614) 376-1430',
  selfBreachStandards: 'Lying to Michelle, neglecting hygiene for more than 2 days, overspending',
};

// ---------- IndexedDB wrapper ----------
function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_META)) db.createObjectStore(STORE_META);
      if (!db.objectStoreNames.contains(STORE_ENTRIES)) db.createObjectStore(STORE_ENTRIES, { keyPath: 'date' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function metaGet(key) {
  try {
    const db = await openDB();
    return await new Promise((res, rej) => {
      const tx = db.transaction(STORE_META, 'readonly');
      const r = tx.objectStore(STORE_META).get(key);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  } catch (e) { console.error('metaGet', e); return undefined; }
}
async function metaPut(key, value) {
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE_META, 'readwrite');
    tx.objectStore(STORE_META).put(value, key);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}
async function entriesAll() {
  try {
    const db = await openDB();
    return await new Promise((res, rej) => {
      const tx = db.transaction(STORE_ENTRIES, 'readonly');
      const r = tx.objectStore(STORE_ENTRIES).getAll();
      r.onsuccess = () => res(r.result || []);
      r.onerror = () => rej(r.error);
    });
  } catch (e) { console.error('entriesAll', e); return []; }
}
async function entryGet(date) {
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE_ENTRIES, 'readonly');
    const r = tx.objectStore(STORE_ENTRIES).get(date);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function entryPut(entry) {
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE_ENTRIES, 'readwrite');
    tx.objectStore(STORE_ENTRIES).put(entry);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}
async function wipeAll() {
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction([STORE_META, STORE_ENTRIES], 'readwrite');
    tx.objectStore(STORE_META).clear();
    tx.objectStore(STORE_ENTRIES).clear();
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

// ---------- Date helpers ----------
function todayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function prettyDate(str) {
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}
function shortDate(str) {
  const [, m, d] = str.split('-').map(Number);
  return `${m}/${d}`;
}
function addDays(str, n) {
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + n);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

// ---------- Scoring ----------
function computeScore(entry, submittedAt, streakBefore) {
  const breakdown = { completion: 0, timeliness: 0, completeness: 0, notes: 0, honesty: 0, streak: 0 };

  // Completion: 30 all-or-nothing
  breakdown.completion = 30;

  // Timeliness: 8pm-11:59pm local = 10, otherwise same-day = 5
  const dt = new Date(submittedAt);
  const hour = dt.getHours();
  breakdown.timeliness = (hour >= 20 && hour <= 23) ? 10 : 5;

  // Completeness: 14 questions + crisis = 15 fields. 20 points distributed.
  const fields = [
    'sleepHours', 'sleepOnset', 'meds', 'caffeine', 'substances',
    'unplannedSpend', 'newProjects', 'michelle',
    'mood', 'energy', 'racing', 'irritability', 'anhedonia', 'selfBreach',
  ];
  let answered = 0;
  for (const f of fields) {
    const v = entry[f];
    if (v !== null && v !== undefined && v !== '' && !Number.isNaN(v)) answered++;
  }
  // crisis is always answered to get here (required before form)
  answered += 1;
  breakdown.completeness = Math.round((answered / 15) * 20 * 10) / 10;

  // Notes: >20 chars meaningful
  const notes = (entry.notes || '').trim();
  breakdown.notes = notes.length > 20 ? 10 : 0;

  // Honesty: 5pts each for logging hard things, cap 15
  let honesty = 0;
  if (entry.substances === 'yes') honesty += 5;
  if (entry.selfBreach === 'yes') honesty += 5;
  if (typeof entry.mood === 'number' && (entry.mood <= 3 || entry.mood >= 8)) honesty += 5;
  if (entry.michelle === 'strained' || entry.michelle === 'avoided') honesty += 5;
  breakdown.honesty = Math.min(15, honesty);

  // Streak: 1pt/day, cap 15. streakBefore is the streak *including today*.
  breakdown.streak = Math.min(15, streakBefore);

  const total = Object.values(breakdown).reduce((a, b) => a + b, 0);
  return { total: Math.round(total), breakdown };
}

// ---------- Streak ----------
async function computeStreakIncluding(dateStr) {
  // Streak = consecutive days with entries up through dateStr.
  let streak = 0;
  let cursor = dateStr;
  while (true) {
    const e = await entryGet(cursor);
    if (!e) break;
    streak++;
    cursor = addDays(cursor, -1);
  }
  return streak;
}
async function recomputeStats() {
  const entries = await entriesAll();
  const dates = entries.map(e => e.date).sort();
  const lastDate = dates[dates.length - 1] || null;
  const currentStreak = lastDate && (lastDate === todayStr() || lastDate === addDays(todayStr(), -1))
    ? await computeStreakIncluding(lastDate) : 0;

  // Longest streak via linear scan
  let longest = 0, run = 0, prev = null;
  for (const d of dates) {
    if (prev && addDays(prev, 1) === d) run++;
    else run = 1;
    if (run > longest) longest = run;
    prev = d;
  }

  const stats = { currentStreak, longestStreak: longest, lastCheckInDate: lastDate };
  await metaPut('stats', stats);
  return stats;
}

// ---------- Averages ----------
async function rollingAverage(nDays) {
  const end = todayStr();
  let sum = 0;
  for (let i = 0; i < nDays; i++) {
    const d = addDays(end, -i);
    const e = await entryGet(d);
    sum += e ? (e.score || 0) : 0;
  }
  return Math.round(sum / nDays);
}

// ---------- Router ----------
const appEl = document.getElementById('app');
const tabbar = document.getElementById('tabbar');
let currentView = null;

async function render(view) {
  currentView = view;
  for (const t of tabbar.querySelectorAll('.tab')) {
    t.classList.toggle('active', t.dataset.view === view || (view === 'checkin-result' && t.dataset.view === 'checkin'));
  }
  appEl.innerHTML = '';
  if (view === 'checkin') return renderCheckin();
  if (view === 'checkin-result') return renderResult();
  if (view === 'dashboard') return renderDashboard();
  if (view === 'settings') return renderSettings();
  if (view === 'crisis') return renderCrisis();
}
function mount(tplId) {
  const tpl = document.getElementById(tplId);
  const node = tpl.content.cloneNode(true);
  appEl.appendChild(node);
}

// ---------- Checkin view ----------
let pendingEntry = null;

async function renderCheckin() {
  // If today already submitted, send to dashboard
  const existing = await entryGet(todayStr());
  if (existing && !window.__forceCheckin) {
    return render('dashboard');
  }
  window.__forceCheckin = false;
  mount('tpl-checkin');
  document.getElementById('checkin-date').textContent = prettyDate(todayStr());

  const form = document.getElementById('checkin-form');
  const crisisSel = document.querySelector('select[name="crisis"]');
  const substancesSel = form.querySelector('select[name="substances"]');
  const substanceDetailsWrap = document.getElementById('substance-details-wrap');

  crisisSel.addEventListener('change', () => {
    if (crisisSel.value === 'yes') render('crisis');
  });

  substancesSel.addEventListener('change', () => {
    substanceDetailsWrap.hidden = substancesSel.value !== 'yes';
  });

  // Range outputs
  for (const out of form.querySelectorAll('.range-out')) {
    const name = out.dataset.for;
    const input = form.querySelector(`input[name="${name}"]`);
    out.textContent = input.value;
    input.addEventListener('input', () => { out.textContent = input.value; });
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (crisisSel.value !== 'no') {
      if (crisisSel.value === 'yes') return render('crisis');
      alert('Answer the crisis check first.');
      return;
    }
    const fd = new FormData(form);
    const entry = {
      date: todayStr(),
      sleepHours: numOrNull(fd.get('sleepHours')),
      sleepOnset: numOrNull(fd.get('sleepOnset')),
      meds: strOrNull(fd.get('meds')),
      caffeine: numOrNull(fd.get('caffeine')),
      substances: strOrNull(fd.get('substances')),
      substanceDetails: (fd.get('substanceDetails') || '').toString().trim(),
      unplannedSpend: strOrNull(fd.get('unplannedSpend')),
      newProjects: numOrNull(fd.get('newProjects')),
      michelle: strOrNull(fd.get('michelle')),
      mood: numOrNull(fd.get('mood')),
      energy: numOrNull(fd.get('energy')),
      racing: strOrNull(fd.get('racing')),
      irritability: strOrNull(fd.get('irritability')),
      anhedonia: strOrNull(fd.get('anhedonia')),
      selfBreach: strOrNull(fd.get('selfBreach')),
      notes: (fd.get('notes') || '').toString().trim(),
      crisis: false,
      submittedAt: new Date().toISOString(),
    };

    // Streak including today
    const yesterdayEntry = await entryGet(addDays(todayStr(), -1));
    const priorStreak = yesterdayEntry ? await computeStreakIncluding(yesterdayEntry.date) : 0;
    const streakIncludingToday = priorStreak + 1;

    const { total, breakdown } = computeScore(entry, entry.submittedAt, streakIncludingToday);
    entry.score = total;
    entry.scoreBreakdown = breakdown;

    await entryPut(entry);
    await recomputeStats();
    pendingEntry = entry;
    render('checkin-result');
  });
}

function numOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function strOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  return v.toString();
}

// ---------- Crisis view ----------
function renderCrisis() {
  mount('tpl-crisis');
  document.getElementById('crisis-ack').addEventListener('click', () => {
    window.__forceCheckin = true;
    render('checkin');
  });
}

// ---------- Result view ----------
async function renderResult() {
  if (!pendingEntry) pendingEntry = await entryGet(todayStr());
  mount('tpl-result');
  document.getElementById('result-date').textContent = prettyDate(pendingEntry.date);
  document.getElementById('result-score').textContent = pendingEntry.score;

  const b = pendingEntry.scoreBreakdown;
  const labels = [
    ['Check-in', b.completion, 30],
    ['Timeliness', b.timeliness, 10],
    ['Completeness', b.completeness, 20],
    ['Notes', b.notes, 10],
    ['Honesty', b.honesty, 15],
    ['Streak', b.streak, 15],
  ];
  const bdEl = document.getElementById('result-breakdown');
  bdEl.innerHTML = labels.map(([k, v, max]) => `<span>${k}</span><span>${v}/${max}</span>`).join('');

  document.getElementById('copy-checkin').addEventListener('click', async () => {
    const text = await formatCheckinText(pendingEntry);
    await copyToClipboard(text);
    const c = document.getElementById('copy-confirm');
    c.hidden = false;
    setTimeout(() => { c.hidden = true; }, 2500);
  });
  document.getElementById('goto-dashboard').addEventListener('click', () => render('dashboard'));
}

async function formatCheckinText(e) {
  const stats = (await metaGet('stats')) || { currentStreak: 1 };
  const weekAvg = await rollingAverage(7);
  const monthAvg = await rollingAverage(30);
  const substancesLine = e.substances === 'yes'
    ? `Yes${e.substanceDetails ? ' — ' + e.substanceDetails : ''}`
    : (e.substances === 'no' ? 'No' : '—');

  return `Personal Command check-in for ${e.date}:

Objective:
1. Sleep hours last night: ${fmt(e.sleepHours)}
2. Minutes to fall asleep: ${fmt(e.sleepOnset)}
3. Meds yesterday: ${fmt(e.meds)}
4. Caffeine drinks yesterday: ${fmt(e.caffeine)}
5. Alcohol/substances: ${substancesLine}
6. Unplanned spend over $100: ${fmt(e.unplannedSpend)}
7. New projects/commitments in last 48h: ${fmt(e.newProjects)}
8. Michelle contact today: ${fmt(e.michelle)}

Subjective:
9. Mood (1–10, 5=baseline): ${fmt(e.mood)}
10. Energy (1–10): ${fmt(e.energy)}
11. Racing thoughts: ${fmt(e.racing)}
12. Irritability spikes: ${fmt(e.irritability)}
13. Did anything feel good today: ${fmt(e.anhedonia)}
14. Self-breach of standards: ${fmt(e.selfBreach)}

Crisis check: ${e.crisis ? 'Yes' : 'No'}

Governance score: ${e.score}/100 (streak: ${stats.currentStreak} days)
Weekly average: ${weekAvg}/100 | Monthly average: ${monthAvg}/100

Notes: ${e.notes || 'none'}

Reflect on this honestly as Personal Command — am I seeing this clearly, is there anything in the pattern I should name, and what is the one corrective action for the next 24 hours?`;
}
function fmt(v) {
  if (v === null || v === undefined || v === '') return '—';
  return String(v);
}

async function copyToClipboard(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }
  } catch (e) { /* fall through */ }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  document.body.removeChild(ta);
}

// ---------- Dashboard ----------
async function renderDashboard() {
  mount('tpl-dashboard');
  document.getElementById('dash-date').textContent = prettyDate(todayStr());

  const today = await entryGet(todayStr());
  if (today) {
    document.getElementById('today-score').textContent = today.score;
    document.getElementById('today-score-label').textContent = 'today / 100';
  } else {
    document.getElementById('today-score').textContent = '—';
    document.getElementById('today-score-label').textContent = 'not checked in yet';
  }

  const stats = (await metaGet('stats')) || { currentStreak: 0, longestStreak: 0 };
  document.getElementById('week-avg').textContent = await rollingAverage(7);
  document.getElementById('month-avg').textContent = await rollingAverage(30);
  document.getElementById('current-streak').textContent = stats.currentStreak;
  document.getElementById('longest-streak').textContent = stats.longestStreak;

  // 14-day trend grid
  const grid = document.getElementById('trend-grid');
  const cells = [];
  for (let i = 13; i >= 0; i--) {
    const d = addDays(todayStr(), -i);
    const e = await entryGet(d);
    const cell = document.createElement('div');
    cell.className = 'trend-cell';
    const tier = !e ? 'empty' : (e.score >= 80 ? 'green' : e.score >= 60 ? 'yellow' : e.score >= 40 ? 'orange' : 'red');
    cell.dataset.tier = tier;
    cell.textContent = e ? e.score : '';
    const sub = document.createElement('span');
    sub.className = 'date-sub';
    sub.textContent = shortDate(d);
    cell.appendChild(sub);
    cell.title = `${d}${e ? ` — ${e.score}/100` : ' — missed'}`;
    cells.push(cell);
  }
  cells.forEach(c => grid.appendChild(c));

  document.getElementById('export-week').addEventListener('click', async () => {
    await copyToClipboard(await formatRangeSummary(7, 'Weekly'));
    flashExportConfirm();
  });
  document.getElementById('export-month').addEventListener('click', async () => {
    await copyToClipboard(await formatRangeSummary(30, 'Monthly'));
    flashExportConfirm();
  });
  document.getElementById('new-checkin').addEventListener('click', () => {
    window.__forceCheckin = true;
    render('checkin');
  });
}
function flashExportConfirm() {
  const c = document.getElementById('export-confirm');
  c.hidden = false;
  setTimeout(() => { c.hidden = true; }, 2500);
}

async function formatRangeSummary(nDays, label) {
  const baseline = (await metaGet('baseline')) || DEFAULT_BASELINE;
  const end = todayStr();
  const start = addDays(end, -(nDays - 1));
  const lines = [];
  const flagCounts = {};
  let sum = 0, checkedIn = 0;

  for (let i = 0; i < nDays; i++) {
    const d = addDays(start, i);
    const e = await entryGet(d);
    if (!e) {
      lines.push(`${d}: MISSED`);
      continue;
    }
    checkedIn++;
    sum += e.score;
    const flags = entryFlags(e, baseline);
    for (const f of flags) flagCounts[f] = (flagCounts[f] || 0) + 1;
    lines.push(`${d}: Score ${e.score}/100 | Sleep ${fmt(e.sleepHours)}h | Mood ${fmt(e.mood)} | Flags: ${flags.length ? flags.join(', ') : 'clean'}`);
  }

  const avg = Math.round(sum / nDays);
  const stats = (await metaGet('stats')) || { currentStreak: 0, longestStreak: 0 };
  const recurringThreshold = nDays <= 7 ? 2 : 3;
  const recurring = Object.entries(flagCounts)
    .filter(([, c]) => c >= recurringThreshold)
    .map(([f, c]) => `${f} (×${c})`);

  const closing = nDays <= 7
    ? 'Review this as Personal Command — what patterns do you see across the week, and what is the one structural adjustment for the coming week?'
    : 'Review this as Personal Command — what patterns do you see across the month, and what is the one structural adjustment for the coming month?';

  if (nDays > 7) {
    // compressed: daily scores on one line
    const scoreLine = [];
    for (let i = 0; i < nDays; i++) {
      const d = addDays(start, i);
      const e = await entryGet(d);
      scoreLine.push(e ? e.score : '—');
    }
    return `Personal Command — ${label} Summary (${start} to ${end})

Daily scores: ${scoreLine.join(', ')}

Day-by-day:
${lines.join('\n')}

${label} average: ${avg}/100
Streak: ${stats.currentStreak} days (longest: ${stats.longestStreak})
Check-in rate: ${checkedIn}/${nDays} days

Recurring flags (≥${recurringThreshold}x): ${recurring.length ? recurring.join(', ') : 'none'}

${closing}`;
  }

  return `Personal Command — ${label} Summary (${start} to ${end})

Day-by-day:
${lines.join('\n')}

${label} average: ${avg}/100
Streak: ${stats.currentStreak} days (longest: ${stats.longestStreak})
Check-in rate: ${checkedIn}/${nDays} days

Recurring flags this ${nDays <= 7 ? 'week' : 'month'}: ${recurring.length ? recurring.join(', ') : 'none'}

${closing}`;
}

function entryFlags(e, b) {
  const flags = [];
  if (typeof e.sleepHours === 'number') {
    if (e.sleepHours < b.sleepFloor) flags.push('sleep under floor');
    if (e.sleepHours > b.sleepCeiling) flags.push('sleep over ceiling');
  }
  if (e.meds === 'no') flags.push('meds missed');
  if (e.meds === 'partial') flags.push('meds partial');
  if (typeof e.caffeine === 'number' && e.caffeine > b.caffeineCeiling) flags.push('caffeine over ceiling');
  if (e.substances === 'yes') flags.push('substances');
  if (e.unplannedSpend === 'yes') flags.push('unplanned spend');
  if (typeof e.newProjects === 'number' && e.newProjects >= 2) flags.push('new projects');
  if (e.michelle === 'strained' || e.michelle === 'avoided') flags.push(`Michelle ${e.michelle}`);
  if (typeof e.mood === 'number' && (e.mood <= 3 || e.mood >= 8)) flags.push('mood extreme');
  if (e.racing === 'constant') flags.push('racing thoughts constant');
  if (e.irritability === 'multiple') flags.push('irritability multiple');
  if (e.anhedonia === 'no') flags.push('anhedonia');
  if (e.selfBreach === 'yes') flags.push('self-breach');
  return flags;
}

// ---------- Settings ----------
async function renderSettings() {
  mount('tpl-settings');
  const form = document.getElementById('baseline-form');
  const baseline = (await metaGet('baseline')) || DEFAULT_BASELINE;
  for (const [k, v] of Object.entries(baseline)) {
    const el = form.elements.namedItem(k);
    if (el) el.value = v;
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const next = { ...baseline };
    for (const [k] of Object.entries(DEFAULT_BASELINE)) {
      const v = fd.get(k);
      if (v !== null) {
        next[k] = (typeof DEFAULT_BASELINE[k] === 'number') ? Number(v) : v.toString();
      }
    }
    next.updatedAt = todayStr();
    if (!next.createdAt) next.createdAt = todayStr();
    await metaPut('baseline', next);
    alert('Baseline saved.');
  });

  // Notifications
  const notifStatus = document.getElementById('notif-status');
  const notifBtn = document.getElementById('enable-notifs');
  function refreshNotifUI() {
    if (!('Notification' in window)) {
      notifStatus.textContent = 'Notifications not supported in this browser.';
      notifBtn.disabled = true;
      return;
    }
    const p = Notification.permission;
    if (p === 'granted') {
      notifStatus.textContent = 'Enabled. Reminder scheduled for 9:00 PM daily.';
      notifBtn.textContent = 'Re-schedule';
    } else if (p === 'denied') {
      notifStatus.textContent = 'Blocked. Enable notifications in browser/app settings.';
    } else {
      notifStatus.textContent = 'Not enabled yet.';
    }
  }
  refreshNotifUI();
  notifBtn.addEventListener('click', async () => {
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      scheduleDailyReminder();
    }
    refreshNotifUI();
  });

  // Data management
  document.getElementById('export-all').addEventListener('click', async () => {
    const data = {
      baseline: await metaGet('baseline'),
      stats: await metaGet('stats'),
      entries: await entriesAll(),
      exportedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `personal-command-${todayStr()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  const fileInput = document.getElementById('import-file');
  document.getElementById('import-data').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (data.baseline) await metaPut('baseline', data.baseline);
      if (Array.isArray(data.entries)) {
        for (const e of data.entries) await entryPut(e);
      }
      await recomputeStats();
      alert('Import complete.');
      render('settings');
    } catch (e) {
      alert('Import failed: ' + e.message);
    }
  });

  document.getElementById('reset-data').addEventListener('click', async () => {
    if (!confirm('Erase all baseline, entries, and stats? This cannot be undone.')) return;
    await wipeAll();
    alert('Reset complete.');
    await ensureBaseline();
    render('settings');
  });
}

// ---------- Notifications ----------
let reminderTimerId = null;

function msUntilNext9pm() {
  const now = new Date();
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 21, 0, 0, 0);
  if (target.getTime() <= now.getTime()) target.setDate(target.getDate() + 1);
  return target.getTime() - now.getTime();
}

function scheduleDailyReminder() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  if (reminderTimerId) clearTimeout(reminderTimerId);
  const delay = msUntilNext9pm();
  reminderTimerId = setTimeout(async () => {
    const today = await entryGet(todayStr());
    if (!today) fireReminder();
    scheduleDailyReminder();
  }, delay);
}

function fireReminder() {
  try {
    if (navigator.serviceWorker && navigator.serviceWorker.controller) {
      navigator.serviceWorker.ready.then(reg => {
        reg.showNotification('Personal Command', {
          body: 'Personal Command — time to check in.',
          icon: 'icons/icon-192.png',
          badge: 'icons/icon-192.png',
          tag: 'pc-daily',
        });
      });
    } else {
      new Notification('Personal Command', { body: 'Personal Command — time to check in.' });
    }
  } catch (e) { console.error('reminder', e); }
}

// ---------- Init ----------
async function ensureBaseline() {
  const existing = await metaGet('baseline');
  if (!existing) {
    const b = { ...DEFAULT_BASELINE, createdAt: todayStr(), updatedAt: todayStr() };
    await metaPut('baseline', b);
  }
}

tabbar.addEventListener('click', (e) => {
  const btn = e.target.closest('.tab');
  if (!btn) return;
  const v = btn.dataset.view;
  if (v === 'checkin') window.__forceCheckin = true;
  render(v);
});

(async () => {
  await ensureBaseline();
  await recomputeStats();

  // Default view
  const today = await entryGet(todayStr());
  render(today ? 'dashboard' : 'checkin');

  // Service worker
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(e => console.warn('sw reg failed', e));
  }

  // Schedule reminder if permission already granted
  if ('Notification' in window && Notification.permission === 'granted') {
    scheduleDailyReminder();
  }
})();
