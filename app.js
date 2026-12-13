/* ==========================================================================
   ParkSmart - mall parking booking
   --------------------------------------------------------------------------
   How it works
     1. The visitor picks a date, arrival time and duration.
     2. The mall map shows 4 garages around the mall with their free spots.
     3. Choosing a garage shows its levels; each spot is free or booked
        for that exact time window. VIP spots are gold and cost more.
     4. Clicking a free spot opens a form (name, phone, plate).
     5. Confirming saves the booking and shows a ticket with a code.
     6. "My bookings" lists the visitor's bookings and lets them cancel.

   Code layout
     CONFIG   -> mall, garages, opening hours, prices  (edit here)
     STATE    -> what the visitor chose + the saved bookings
     STORAGE  -> save / load bookings (LocalStorage)
     LOGIC    -> pure functions: spot type, price, overlap, availability
     RENDER   -> draw the screen from the state
     ACTIONS  -> book, cancel, find
     EVENTS   -> connect buttons and forms to the actions
   ========================================================================== */
'use strict';

/* ============================== CONFIG ============================== */
const CONFIG = {
  mallName: 'Orbit Mall',     // fictional mall for this demo
  open: 9,                    // 9:00
  close: 24,                  // midnight
  maxHours: 8,
  maxDaysAhead: 30,

  prices: {
    standard: { firstHour: 1.0, extraHour: 0.5, dailyCap: 5.0 },
    vip:      { firstHour: 3.0, extraHour: 1.5, dailyCap: 15.0 },
    evFee: 1.5,               // charging, added once
  },

  /*
   * Garages around the mall. Each has:
   *  code      short letter used in spot ids (N-B1-A05)
   *  side      where it sits on the map: north / east / south / west
   *  levels    level names
   *  rows      parking rows per level (A, B, C, D)
   *  perRow    spots in each row
   *  discount  price multiplier (open-air parking is cheaper)
   *  vipOnly   every spot is VIP
   *  vipSpots  how many spots at the end of row A on the first level are VIP
   */
  garages: [
    {
      code: 'N', name: 'North Garage', side: 'north', color: '#14b8a6',
      kind: 'Underground', gate: 'Gate 1 · Food court & cinema',
      levels: ['B1', 'B2'], rows: ['A', 'B', 'C', 'D'], perRow: 16,
      discount: 1, vipSpots: 4,
    },
    {
      code: 'E', name: 'East Garage', side: 'east', color: '#7c3aed',
      kind: 'Multi-storey', gate: 'Gate 2 · Fashion wing',
      levels: ['P1', 'P2', 'P3', 'P4'], rows: ['A', 'B', 'C', 'D'], perRow: 16,
      discount: 1, vipSpots: 4,
    },
    {
      code: 'S', name: 'South Garage', side: 'south', color: '#f97316',
      kind: 'Open-air · 20% cheaper', gate: 'Gate 3 · Hypermarket',
      levels: ['G'], rows: ['A', 'B', 'C', 'D', 'E', 'F'], perRow: 16,
      discount: 0.8, vipSpots: 0,
    },
    {
      code: 'W', name: 'VIP Garage', side: 'west', color: '#f59e0b',
      kind: 'Covered · VIP only', gate: 'Main entrance',
      levels: ['G'], rows: ['A', 'B'], perRow: 10,
      discount: 1, vipOnly: true,
    },
  ],
};

const STORAGE_KEY = 'parksmart:v2:bookings';
const MY_KEY = 'parksmart:v2:mine';

const ICONS = { vip: '👑', ev: '⚡', accessible: '♿', family: '👪', standard: '' };
const TYPE_NAMES = { vip: 'VIP', ev: 'EV charging', accessible: 'Accessible', family: 'Family', standard: 'Standard' };

/* ============================== STATE ============================== */
const state = {
  bookings: [],     // all bookings saved in this browser
  mine: [],         // codes of bookings made on this device
  date: '',
  start: CONFIG.open,
  hours: 2,
  garage: 'N',
  level: 'B1',
  selected: null,   // spot id being booked
};

/* ============================== STORAGE ============================== */
function load() {
  try {
    state.bookings = JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
    state.mine = JSON.parse(localStorage.getItem(MY_KEY)) || [];
  } catch {
    state.bookings = [];
    state.mine = [];
  }
}

function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.bookings));
  localStorage.setItem(MY_KEY, JSON.stringify(state.mine));
}

/* ============================== LOGIC ============================== */
const garageBy = (code) => CONFIG.garages.find((g) => g.code === code);

/** Spot id -> its parts.  "N-B1-A05" -> { garage, level, row: 'A', num: 5 } */
function parseSpot(id) {
  const [g, level, rest] = id.split('-');
  return { garage: garageBy(g), level, row: rest[0], num: Number(rest.slice(1)) };
}

/** All spot ids on one level of a garage */
function spotsOf(garage, level) {
  const list = [];
  garage.rows.forEach((row) => {
    for (let n = 1; n <= garage.perRow; n++) {
      list.push(`${garage.code}-${level}-${row}${String(n).padStart(2, '0')}`);
    }
  });
  return list;
}

function allSpots(garage) {
  return garage.levels.flatMap((level) => spotsOf(garage, level));
}

/**
 * Spot type from its position (no list to maintain):
 *  - VIP garage: every spot is VIP
 *  - First level, row A, last N spots: VIP (closest to the mall door)
 *  - Row A, spots 1-2: accessible, spots 3-4: family (next to the lifts)
 *  - Last row, last 2 spots: EV charging
 */
function typeOf(id) {
  const { garage, level, row, num } = parseSpot(id);
  const firstLevel = garage.levels[0] === level;
  const lastRow = garage.rows[garage.rows.length - 1];

  if (garage.vipOnly) return 'vip';
  if (firstLevel && row === 'A' && num > garage.perRow - (garage.vipSpots || 0)) return 'vip';
  if (row === 'A' && num <= 2) return 'accessible';
  if (row === 'A' && num <= 4) return 'family';
  if (row === lastRow && num > garage.perRow - 2) return 'ev';
  return 'standard';
}

/** Price = first hour + extra hours, capped per day, x garage discount, + EV fee */
function priceFor(hours, type = 'standard', garage = null) {
  const p = type === 'vip' ? CONFIG.prices.vip : CONFIG.prices.standard;
  let total = Math.min(p.firstHour + (hours - 1) * p.extraHour, p.dailyCap);
  if (garage && type !== 'vip') total *= garage.discount;
  if (type === 'ev') total += CONFIG.prices.evFee;
  return Math.round(total * 100) / 100;
}

/**
 * Two time windows overlap when each one starts before the other ends.
 *   [9 ---- 12)  and  [11 ---- 13)  -> overlap
 *   [9 ---- 12)  and  [12 ---- 14)  -> no overlap (one leaves, one arrives)
 */
function overlaps(startA, hoursA, startB, hoursB) {
  return startA < startB + hoursB && startB < startA + hoursA;
}

/**
 * Simulated bookings by "other customers", so the garages look real.
 * A small hash turns (date + spot + time) into a number from 0 to 1;
 * the same input always gives the same result. Weekends and evenings
 * are busier, VIP is quieter.
 */
function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

function simulatedTaken(id, date, start, hours) {
  const day = new Date(`${date}T00:00`).getDay();
  const weekend = day === 5 || day === 6;   // Friday, Saturday
  const vip = typeOf(id) === 'vip';
  for (let h = start; h < start + hours; h++) {
    let busy = (weekend ? 0.42 : 0.24) + (h >= 17 ? 0.2 : 0);
    if (vip) busy *= 0.5;
    const chunk = Math.floor(h / 3);       // each simulated car stays ~3 hours
    if (hash(`${date}|${id}|${chunk}`) < busy) return true;
  }
  return false;
}

function isTaken(id, date, start, hours) {
  const real = state.bookings.some((b) =>
    b.spot === id && b.date === date && overlaps(start, hours, b.start, b.hours));
  return real || simulatedTaken(id, date, start, hours);
}

const isFree = (id) => !isTaken(id, state.date, state.start, state.hours);

/** Short readable code like PK-7Q2X (no 0/O or 1/I, they look alike) */
function newCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = 'PK-';
    for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
  } while (state.bookings.some((b) => b.code === code));
  return code;
}

/* ---------- Formatting helpers ---------- */
const $ = (id) => document.getElementById(id);
const money = (n) => `${n.toFixed(2)} JOD`;
const hourText = (h) => `${String(h % 24).padStart(2, '0')}:00`;
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`); // XSS-safe text

/** Local date as YYYY-MM-DD (toISOString would use UTC and can be a day off) */
function isoOf(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const todayISO = () => isoOf(new Date());

function dateText(iso) {
  return new Date(`${iso}T00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

/* ============================== RENDER ============================== */

function renderHeroStats() {
  const spots = CONFIG.garages.flatMap(allSpots);
  const count = (t) => spots.filter((id) => typeOf(id) === t).length;
  const stats = [
    [CONFIG.garages.length, 'garages'],
    [spots.length, 'parking spots'],
    [count('vip'), 'VIP spots'],
    [count('ev'), 'EV chargers'],
  ];
  $('heroStats').innerHTML = stats.map(([n, t]) => `<li><b>${n}</b><span>${t}</span></li>`).join('');
}

/** Arrival times: from opening (or the next hour if today) to 1 hour before closing */
function renderTimeOptions() {
  const isToday = state.date === todayISO();
  const first = isToday ? Math.max(CONFIG.open, new Date().getHours() + 1) : CONFIG.open;

  if (first >= CONFIG.close) {
    // Too late to book today: move to tomorrow
    const d = new Date();
    d.setDate(d.getDate() + 1);
    state.date = isoOf(d);
    $('date').value = state.date;
    return renderTimeOptions();
  }

  const startSel = $('start');
  startSel.innerHTML = '';
  for (let h = first; h < CONFIG.close; h++) startSel.add(new Option(hourText(h), h));
  if (state.start < first) state.start = first;
  startSel.value = state.start;

  // Duration can't go past closing time
  const maxH = Math.min(CONFIG.maxHours, CONFIG.close - state.start);
  const hoursSel = $('hours');
  hoursSel.innerHTML = '';
  for (let h = 1; h <= maxH; h++) hoursSel.add(new Option(`${h} hour${h > 1 ? 's' : ''}`, h));
  state.hours = Math.min(state.hours, maxH);
  hoursSel.value = state.hours;
}

/** The 4 garages placed around the mall */
function renderSitePlan() {
  const plan = $('sitePlan');
  plan.querySelectorAll('.garage').forEach((el) => el.remove());

  CONFIG.garages.forEach((g) => {
    const spots = allSpots(g);
    const free = spots.filter(isFree).length;
    const fromPrice = priceFor(state.hours, g.vipOnly ? 'vip' : 'standard', g);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `garage garage--${g.side}`;
    btn.classList.toggle('is-active', g.code === state.garage);
    btn.style.setProperty('--c', g.color);
    btn.innerHTML = `
      <span class="garage__name"><span class="garage__icon">${g.vipOnly ? '👑' : g.code}</span>${g.name}</span>
      <span class="garage__meta">${g.kind} · ${g.levels.length} level${g.levels.length > 1 ? 's' : ''} · ${g.gate}</span>
      <span><span class="garage__free">${free}</span> <span class="garage__meta">of ${spots.length} free · from ${money(fromPrice)}</span></span>
      <span class="garage__bar"><i style="width:${(free / spots.length) * 100}%"></i></span>`;
    btn.addEventListener('click', () => {
      selectGarage(g.code);
      $('garageCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    plan.appendChild(btn);
  });
}

function renderLevelTabs() {
  const g = garageBy(state.garage);
  const tabs = $('levelTabs');
  tabs.innerHTML = '';
  g.levels.forEach((level) => {
    const free = spotsOf(g, level).filter(isFree).length;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(level === state.level));
    btn.innerHTML = `${level}<small>${free} free</small>`;
    btn.addEventListener('click', () => { state.level = level; renderGarage(); });
    tabs.appendChild(btn);
  });
}

/** Draw one level: rows of spots with drive lanes between them */
function renderLevel() {
  const g = garageBy(state.garage);
  const container = $('level');
  container.innerHTML = '';
  container.style.setProperty('--cols', g.perRow);

  const entry = document.createElement('div');
  entry.className = 'drive drive--entry';
  entry.textContent = `▲ ${g.gate}`;
  container.appendChild(entry);

  let free = 0;
  const spots = spotsOf(g, state.level);

  g.rows.forEach((row, i) => {
    // Lane after row A, and after every second row: A | lane | B C | lane | D
    const rowEl = document.createElement('div');
    rowEl.className = 'row';
    spots.filter((id) => parseSpot(id).row === row).forEach((id) => {
      const taken = !isFree(id);
      if (!taken) free++;
      const type = typeOf(id);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'spot';
      btn.classList.toggle('is-vip', type === 'vip' && !taken);
      btn.classList.toggle('is-taken', taken);
      btn.classList.toggle('is-selected', id === state.selected);
      btn.disabled = taken;
      btn.title = `${id} · ${TYPE_NAMES[type]}${taken ? ' · booked' : ''}`;
      btn.setAttribute('aria-label', btn.title);
      btn.innerHTML = `<span class="spot__icon">${taken ? '' : ICONS[type]}</span>${row}${id.slice(-2)}`;
      btn.addEventListener('click', () => openBooking(id));
      rowEl.appendChild(btn);
    });
    container.appendChild(rowEl);

    if (i % 2 === 0 && i < g.rows.length - 1) {
      const lane = document.createElement('div');
      lane.className = 'drive';
      lane.textContent = '⟵  DRIVE LANE  ⟶';
      container.appendChild(lane);
    }
  });

  const pct = Math.round((1 - free / spots.length) * 100);
  $('occupancy').textContent =
    `${g.name}, level ${state.level}: ${free} of ${spots.length} spots free on ${dateText(state.date)}, ` +
    `${hourText(state.start)} to ${hourText(state.start + state.hours)} (${pct}% full).`;
  $('meterFill').style.width = `${pct}%`;
  $('meterFill').style.backgroundPosition = `${pct}% 0`;
}

function renderGarage() {
  const g = garageBy(state.garage);
  $('garageTitle').textContent = g.name;
  $('garageInfo').textContent = `${g.kind} · ${g.gate}`;
  renderLevelTabs();
  renderLevel();
}

function render() {
  $('pricePreview').textContent = money(priceFor(state.hours));
  $('vipPreview').textContent = money(priceFor(state.hours, 'vip'));
  renderSitePlan();
  renderGarage();
  updateMineBadge();
}

function updateMineBadge() {
  const upcoming = state.bookings.filter((b) => state.mine.includes(b.code) && b.date >= todayISO()).length;
  $('mineCount').textContent = upcoming;
  $('mineCount').hidden = upcoming === 0;
}

/** One booking as a ticket card */
function ticketHTML(b, showCancel = true) {
  const past = b.date < todayISO();
  const type = typeOf(b.spot);
  const { garage, level } = parseSpot(b.spot);
  return `
    <article class="ticket ${type === 'vip' ? 'ticket--vip' : ''} ${past ? 'is-past' : ''}">
      <div class="ticket__top">
        <span class="ticket__code">${b.code}</span>
        <span class="ticket__spot">${ICONS[type]} ${b.spot}<small>${garage.name} · Level ${level}</small></span>
      </div>
      <div class="ticket__body">
        <div><span>Date</span>${dateText(b.date)}</div>
        <div><span>Time</span>${hourText(b.start)} to ${hourText(b.start + b.hours)}</div>
        <div><span>Name</span>${esc(b.name)}</div>
        <div><span>Plate</span>${esc(b.plate)}</div>
        <div><span>Spot type</span>${TYPE_NAMES[type]}</div>
        <div><span>Enter from</span>${garage.gate}</div>
      </div>
      <div class="ticket__foot">
        <span class="ticket__price">${money(b.price)}</span>
        ${past ? '<span class="muted">Completed</span>'
          : showCancel ? `<button class="btn btn--danger" data-cancel="${b.code}">Cancel</button>` : ''}
      </div>
    </article>`;
}

function renderMine() {
  const list = state.bookings
    .filter((b) => state.mine.includes(b.code))
    .sort((a, b) => (a.date + String(a.start).padStart(2, '0')).localeCompare(b.date + String(b.start).padStart(2, '0')));
  $('myList').innerHTML = list.map((b) => ticketHTML(b)).join('');
  $('myEmpty').hidden = list.length > 0;
}

/* ============================== ACTIONS ============================== */
function selectGarage(code) {
  state.garage = code;
  state.level = garageBy(code).levels[0];
  renderSitePlan();
  renderGarage();
}

function openBooking(id) {
  state.selected = id;
  renderLevel();
  const type = typeOf(id);
  const { garage, level } = parseSpot(id);

  $('dlgHead').classList.toggle('is-vip', type === 'vip');
  $('dlgType').textContent = `${ICONS[type]} ${TYPE_NAMES[type]}`.trim();
  $('dlgSpot').textContent = id;
  $('dlgWhere').textContent = `${garage.name} · Level ${level} · ${garage.gate}`;
  $('dlgWhen').textContent = `${dateText(state.date)}, ${hourText(state.start)} to ${hourText(state.start + state.hours)}`;

  const perks = {
    vip: ['Closest to the mall door', 'Wider spot', 'Valet on request'],
    ev: ['EV charging included'],
    accessible: ['Next to the lifts', 'Extra-wide spot'],
    family: ['Next to the lifts', 'Room for strollers'],
  }[type] || [];
  $('dlgPerks').innerHTML = perks.map((p) => `<li>✓ ${p}</li>`).join('');

  $('dlgPrice').textContent = money(priceFor(state.hours, type, garage));
  $('bookError').textContent = '';
  $('bookDialog').showModal();
  $('bookForm').elements.name.focus();
}

function closeBooking() {
  $('bookDialog').close();
  state.selected = null;
  renderLevel();
}

/** Returns [fieldName, message] for the first problem, or null if all good */
function validate(f) {
  if (f.name.value.trim().length < 3) return ['name', 'Please enter your full name.'];
  if (!/^07[789]\d{7}$/.test(f.phone.value.trim())) return ['phone', 'Enter a Jordanian mobile number, e.g. 0791234567.'];
  if (!/^\d{1,2}-?\d{3,6}$/.test(f.plate.value.trim())) return ['plate', 'Enter the plate like 12-34567.'];
  return null;
}

function confirmBooking(event) {
  event.preventDefault();
  const form = $('bookForm');
  const error = validate(form.elements);
  if (error) {
    $('bookError').textContent = error[1];
    form.elements[error[0]].focus();
    return;
  }

  // Check again: another tab could have booked this spot meanwhile
  load();
  if (!isFree(state.selected)) {
    $('bookError').textContent = 'Sorry, this spot was just booked. Please choose another one.';
    render();
    return;
  }

  const type = typeOf(state.selected);
  const booking = {
    code: newCode(),
    spot: state.selected,
    date: state.date,
    start: state.start,
    hours: state.hours,
    name: form.elements.name.value.trim(),
    phone: form.elements.phone.value.trim(),
    plate: form.elements.plate.value.trim().toUpperCase(),
    price: priceFor(state.hours, type, parseSpot(state.selected).garage),
    createdAt: new Date().toISOString(),
  };
  state.bookings.push(booking);
  state.mine.push(booking.code);
  save();
  form.reset();

  $('bookDialog').close();
  state.selected = null;
  render();

  $('ticketBody').innerHTML = `
    <div class="success"><div class="success__icon">✅</div><h2>Booking confirmed</h2>
    <p class="muted">Show this code at the garage gate.</p></div>${ticketHTML(booking, false)}`;
  $('ticketDialog').showModal();
}

function cancelBooking(code) {
  state.bookings = state.bookings.filter((b) => b.code !== code);
  state.mine = state.mine.filter((c) => c !== code);
  save();
  renderMine();
  render();
  toast(`Booking ${code} cancelled.`);
}

function findBooking(event) {
  event.preventDefault();
  const code = $('findCode').value.trim().toUpperCase();
  const found = state.bookings.some((b) => b.code === code);
  if (!found) {
    $('findMsg').textContent = 'No booking found with this code.';
    return;
  }
  if (!state.mine.includes(code)) state.mine.push(code);
  save();
  renderMine();
  updateMineBadge();
  $('findMsg').textContent = `Found booking ${code}.`;
}

function showView(name) {
  document.querySelectorAll('.tabs__btn').forEach((b) => b.classList.toggle('is-active', b.dataset.view === name));
  $('view-book').hidden = name !== 'book';
  $('view-mine').hidden = name !== 'mine';
  if (name === 'mine') renderMine();
  window.scrollTo({ top: 0 });
}

let toastTimer;
function toast(message) {
  const t = $('toast');
  t.textContent = message;
  t.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('is-visible'), 2500);
}

/* ============================== EVENTS ============================== */
function bindEvents() {
  $('date').addEventListener('change', (e) => {
    state.date = e.target.value || todayISO();
    renderTimeOptions();
    render();
  });
  $('start').addEventListener('change', (e) => {
    state.start = Number(e.target.value);
    renderTimeOptions();
    render();
  });
  $('hours').addEventListener('change', (e) => {
    state.hours = Number(e.target.value);
    render();
  });

  $('bookForm').addEventListener('submit', confirmBooking);
  $('cancelDialog').addEventListener('click', closeBooking);
  $('bookDialog').addEventListener('cancel', () => { state.selected = null; renderLevel(); }); // Esc key
  $('closeTicket').addEventListener('click', () => $('ticketDialog').close());
  $('findForm').addEventListener('submit', findBooking);

  document.querySelectorAll('.tabs__btn').forEach((b) =>
    b.addEventListener('click', () => showView(b.dataset.view)));
  $('brandLink').addEventListener('click', (e) => { e.preventDefault(); showView('book'); });

  // One listener for all "Cancel" and "Book a spot" links (event delegation)
  document.addEventListener('click', (e) => {
    const { cancel, goto } = e.target.dataset || {};
    if (cancel) cancelBooking(cancel);
    if (goto) { e.preventDefault(); showView(goto); }
  });

  // Keep several open tabs in sync
  window.addEventListener('storage', () => { load(); render(); renderMine(); });
}

/* ============================== START ============================== */
function init() {
  load();
  ['mallName', 'mallNameSmall', 'siteMallName'].forEach((id) => { $(id).textContent = CONFIG.mallName; });

  state.date = todayISO();
  const dateInput = $('date');
  dateInput.value = state.date;
  dateInput.min = state.date;
  const max = new Date();
  max.setDate(max.getDate() + CONFIG.maxDaysAhead);
  dateInput.max = isoOf(max);

  renderHeroStats();
  renderTimeOptions();
  bindEvents();
  render();
}

document.addEventListener('DOMContentLoaded', init);
