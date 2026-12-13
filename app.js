/* ==========================================================================
   ParkSmart - mall parking booking
   --------------------------------------------------------------------------
   How it works
     1. The visitor picks a date, arrival time and duration.
     2. The map shows every spot on the chosen floor as free or booked
        for that exact time window.
     3. Clicking a free spot opens a form (name, phone, plate).
     4. Confirming saves the booking and shows a ticket with a code.
     5. "My bookings" lists the visitor's bookings and lets them cancel.

   Code layout
     CONFIG   -> garage layout, opening hours, prices
     STORAGE  -> save / load bookings (LocalStorage)
     LOGIC    -> pure functions: price, overlap check, availability
     RENDER   -> draw the screen from the current state
     EVENTS   -> connect buttons and forms to the logic
   ========================================================================== */
'use strict';

/* ======================= CONFIG ======================= */
const CONFIG = {
  open: 9,               // 9:00
  close: 24,             // midnight
  maxHours: 8,
  floors: ['P1', 'P2', 'P3'],
  spotsPerRow: 12,
  rows: ['A', 'B'],      // two rows facing a drive lane
  price: {
    firstHour: 1.0,      // JOD
    extraHour: 0.5,
    dailyCap: 5.0,
    ev: 1.5,             // charging fee, added once
  },
};

// Special spots: key = "floor-row-number"
const SPECIAL = {
  accessible: ['P1-A01', 'P1-A02', 'P2-A01', 'P3-A01'],
  ev:         ['P1-B11', 'P1-B12', 'P2-B11', 'P2-B12', 'P3-B12'],
  family:     ['P1-A03', 'P1-A04', 'P2-A02', 'P2-A03'],
};

const STORAGE_KEY = 'parksmart:bookings';
const MY_KEY = 'parksmart:mine';

/* ======================= STATE ======================= */
const state = {
  bookings: [],      // all bookings saved in this browser
  mine: [],          // codes of bookings made on this device
  floor: 'P1',
  date: '',
  start: CONFIG.open,
  hours: 2,
  selected: null,    // spot id being booked
};

/* ======================= STORAGE ======================= */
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

/* ======================= LOGIC ======================= */

/** All spot ids of one floor, e.g. P1-A01 ... P1-B12 */
function spotsOf(floor) {
  const list = [];
  CONFIG.rows.forEach((row) => {
    for (let n = 1; n <= CONFIG.spotsPerRow; n++) {
      list.push(`${floor}-${row}${String(n).padStart(2, '0')}`);
    }
  });
  return list;
}

function typeOf(spotId) {
  if (SPECIAL.ev.includes(spotId)) return 'ev';
  if (SPECIAL.accessible.includes(spotId)) return 'accessible';
  if (SPECIAL.family.includes(spotId)) return 'family';
  return 'standard';
}

const ICONS = { ev: '⚡', accessible: '♿', family: '👪', standard: '' };

/** Price: first hour + extra hours, capped per day, + EV fee */
function priceFor(hours, spotType = 'standard') {
  const p = CONFIG.price;
  let total = p.firstHour + (hours - 1) * p.extraHour;
  total = Math.min(total, p.dailyCap);
  if (spotType === 'ev') total += p.ev;
  return total;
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
 * Simulated bookings by "other customers", so the garage looks real.
 * A small hash turns (date + spot) into a number; the same date always
 * gives the same busy spots. Weekends (Fri, Sat) and evenings are busier.
 */
function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295; // 0..1
}

function simulatedTaken(spotId, date, start, hours) {
  const day = new Date(`${date}T00:00`).getDay();
  const weekend = day === 5 || day === 6;
  for (let h = start; h < start + hours; h++) {
    const busy = (weekend ? 0.45 : 0.25) + (h >= 17 ? 0.2 : 0);
    // each spot is "blocked" in 3-hour chunks
    const chunk = Math.floor(h / 3);
    if (hash(`${date}|${spotId}|${chunk}`) < busy) return true;
  }
  return false;
}

function isTaken(spotId, date, start, hours) {
  const real = state.bookings.some((b) =>
    b.spot === spotId && b.date === date && overlaps(start, hours, b.start, b.hours));
  return real || simulatedTaken(spotId, date, start, hours);
}

/** Short readable code like PK-7Q2X (no 0/O or 1/I to avoid confusion) */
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
const money = (n) => `${n.toFixed(2)} JOD`;
const hourText = (h) => `${String(h % 24).padStart(2, '0')}:00`;

function dateText(iso) {
  return new Date(`${iso}T00:00`).toLocaleDateString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  });
}

/** Local date as YYYY-MM-DD (toISOString would use UTC and can be a day off) */
function isoOf(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function todayISO() {
  return isoOf(new Date());
}

const $ = (id) => document.getElementById(id);

/* ======================= RENDER ======================= */

/** Arrival times: from opening (or the next hour if today) to 1 hour before closing */
function renderTimeOptions() {
  const isToday = state.date === todayISO();
  const first = isToday ? Math.max(CONFIG.open, new Date().getHours() + 1) : CONFIG.open;

  const startSel = $('start');
  startSel.innerHTML = '';
  for (let h = first; h < CONFIG.close; h++) {
    startSel.add(new Option(hourText(h), h));
  }
  if (!startSel.options.length) {
    // Too late today: move to tomorrow
    const d = new Date();
    d.setDate(d.getDate() + 1);
    state.date = isoOf(d);
    $('date').value = state.date;
    return renderTimeOptions();
  }
  if (state.start < first || state.start >= CONFIG.close) state.start = first;
  startSel.value = state.start;

  // Duration can't go past closing time
  const maxH = Math.min(CONFIG.maxHours, CONFIG.close - state.start);
  const hoursSel = $('hours');
  hoursSel.innerHTML = '';
  for (let h = 1; h <= maxH; h++) {
    hoursSel.add(new Option(`${h} hour${h > 1 ? 's' : ''}`, h));
  }
  state.hours = Math.min(state.hours, maxH);
  hoursSel.value = state.hours;
}

function renderFloorTabs() {
  const tabs = $('floorTabs');
  tabs.innerHTML = '';
  CONFIG.floors.forEach((floor) => {
    const free = spotsOf(floor).filter((s) => !isTaken(s, state.date, state.start, state.hours)).length;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(floor === state.floor));
    btn.innerHTML = `${floor}<small>${free} free</small>`;
    btn.addEventListener('click', () => { state.floor = floor; render(); });
    tabs.appendChild(btn);
  });
}

function renderLot() {
  const spots = spotsOf(state.floor);
  const half = CONFIG.spotsPerRow;
  let free = 0;

  [$('lot'), $('lot2')].forEach((lot, rowIndex) => {
    lot.innerHTML = '';
    spots.slice(rowIndex * half, (rowIndex + 1) * half).forEach((id) => {
      const taken = isTaken(id, state.date, state.start, state.hours);
      if (!taken) free++;
      const type = typeOf(id);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'spot';
      btn.classList.toggle('is-taken', taken);
      btn.classList.toggle('is-selected', id === state.selected);
      btn.disabled = taken;
      btn.setAttribute('aria-label', `${id} ${type !== 'standard' ? type : ''} ${taken ? 'booked' : 'free'}`);
      btn.innerHTML = `<span class="spot__icon">${taken ? '' : ICONS[type]}</span>${id.slice(3)}`;
      btn.addEventListener('click', () => openBooking(id));
      lot.appendChild(btn);
    });
  });

  const total = spots.length;
  $('occupancy').textContent =
    `Floor ${state.floor}: ${free} of ${total} spots free on ${dateText(state.date)}, ` +
    `${hourText(state.start)} to ${hourText(state.start + state.hours)}.`;
}

function render() {
  $('pricePreview').textContent = money(priceFor(state.hours));
  renderFloorTabs();
  renderLot();
}

/** Build one ticket card (used in "My bookings" and after booking) */
function ticketHTML(b, showCancel = true) {
  const past = b.date < todayISO();
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`); // XSS-safe
  return `
    <article class="ticket ${past ? 'is-past' : ''}">
      <div class="ticket__top">
        <span class="ticket__code">${b.code}</span>
        <span class="ticket__spot">${ICONS[typeOf(b.spot)]} ${b.spot}</span>
      </div>
      <div class="ticket__body">
        <div><span>Date</span>${dateText(b.date)}</div>
        <div><span>Time</span>${hourText(b.start)} to ${hourText(b.start + b.hours)}</div>
        <div><span>Name</span>${esc(b.name)}</div>
        <div><span>Plate</span>${esc(b.plate)}</div>
      </div>
      <div class="ticket__foot">
        <span class="ticket__price">${money(b.price)}</span>
        ${past ? '<span class="muted">Completed</span>' : showCancel ? `<button class="btn btn--danger" data-cancel="${b.code}">Cancel</button>` : ''}
      </div>
    </article>`;
}

function renderMine() {
  const list = state.bookings
    .filter((b) => state.mine.includes(b.code))
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  $('myList').innerHTML = list.map((b) => ticketHTML(b)).join('');
  $('myEmpty').hidden = list.length > 0;
}

/* ======================= ACTIONS ======================= */
function openBooking(spotId) {
  state.selected = spotId;
  renderLot();
  const type = typeOf(spotId);
  $('dlgSpot').textContent = `${ICONS[type]} ${spotId}`;
  $('dlgWhen').textContent =
    `${dateText(state.date)}, ${hourText(state.start)} to ${hourText(state.start + state.hours)}` +
    (type === 'ev' ? ' · includes EV charging' : '');
  $('dlgPrice').textContent = money(priceFor(state.hours, type));
  $('bookError').textContent = '';
  $('bookDialog').showModal();
  $('bookForm').elements.name.focus();
}

function closeBooking() {
  $('bookDialog').close();
  state.selected = null;
  renderLot();
}

function validate(form) {
  const name = form.name.value.trim();
  const phone = form.phone.value.trim();
  const plate = form.plate.value.trim();
  if (name.length < 3) return ['name', 'Please enter your full name.'];
  if (!/^07[789]\d{7}$/.test(phone)) return ['phone', 'Enter a Jordanian mobile number, e.g. 0791234567.'];
  if (!/^\d{1,2}-?\d{3,6}$/.test(plate)) return ['plate', 'Enter the plate like 12-34567.'];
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

  // Check again: the spot could have been taken in another tab meanwhile
  load();
  if (isTaken(state.selected, state.date, state.start, state.hours)) {
    $('bookError').textContent = 'Sorry, this spot was just booked. Please choose another one.';
    render();
    return;
  }

  const booking = {
    code: newCode(),
    spot: state.selected,
    date: state.date,
    start: state.start,
    hours: state.hours,
    name: form.elements.name.value.trim(),
    phone: form.elements.phone.value.trim(),
    plate: form.elements.plate.value.trim().toUpperCase(),
    price: priceFor(state.hours, typeOf(state.selected)),
    createdAt: new Date().toISOString(),
  };
  state.bookings.push(booking);
  state.mine.push(booking.code);
  save();
  form.reset();

  $('bookDialog').close();
  state.selected = null;
  render();
  renderMine();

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
  const b = state.bookings.find((x) => x.code === code);
  if (!b) {
    $('findMsg').textContent = 'No booking found with this code.';
    return;
  }
  if (!state.mine.includes(code)) state.mine.push(code);
  save();
  renderMine();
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

/* ======================= EVENTS ======================= */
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
  $('bookDialog').addEventListener('cancel', () => { state.selected = null; renderLot(); }); // Esc key
  $('closeTicket').addEventListener('click', () => $('ticketDialog').close());

  document.querySelectorAll('.tabs__btn').forEach((b) =>
    b.addEventListener('click', () => showView(b.dataset.view)));

  $('findForm').addEventListener('submit', findBooking);

  // One listener for all cancel buttons (event delegation)
  document.addEventListener('click', (e) => {
    const code = e.target.dataset && e.target.dataset.cancel;
    if (code) cancelBooking(code);
  });

  // Keep several open tabs in sync
  window.addEventListener('storage', () => { load(); render(); renderMine(); });
}

/* ======================= START ======================= */
function init() {
  load();
  state.date = todayISO();
  const dateInput = $('date');
  dateInput.value = state.date;
  dateInput.min = state.date;
  const max = new Date();
  max.setDate(max.getDate() + 30);       // book up to 30 days ahead
  dateInput.max = isoOf(max);

  renderTimeOptions();
  bindEvents();
  render();
}

document.addEventListener('DOMContentLoaded', init);
