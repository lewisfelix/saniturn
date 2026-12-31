'use strict';

const $ = id => document.getElementById(id),
  norm = s => s.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/\s+/g, ' ').trim(),
  months = 'ENERO FEBRERO MARZO ABRIL MAYO JUNIO JULIO AGOSTO SEPTIEMBRE OCTUBRE NOVIEMBRE DICIEMBRE'.split(' '),
  weekdays = 'LUNES MARTES MIERCOLES JUEVES VIERNES SABADO DOMINGO'.split(' '),
  iso = d => d.toISOString().slice(0, 10),
  date = s => new Date(s + 'T00:00:00Z'),
  add = (s, n) => iso(new Date(+date(s) + n * 86400000));

// Los horarios son nominales. Las noches se clasifican según el día de finalización.
const defaults = {
  'CIP-CIN MANANA': ['08:30', '15:00'],
  'HOSPITAL TARDE': ['15:00', '22:00'],
  'CIP-HOSPIT NOCHE': ['22:00', '08:30'],
  'NOCHE FESTIVA': ['22:00', '09:00'],
  'PLANTA NEO': ['08:30', '15:00'],
  'CONSULTA MANANA': ['08:30', '15:00'],
  'CONSULTA TARDE': ['15:00', '22:00'],
  'COSTA RICA TARDE': ['15:00', '21:00'],
  'REFUERZO R': ['09:00', '21:00'],
  'MONTECARMELO MANANA': ['08:00', '15:00'],
  'MONTECARMELO TARDE': ['15:00', '21:00'],
  'URGENCIA TARDE (16-23)': ['16:00', '23:00']
};

// Madrid capital. Fuentes oficiales y alcance en README.md.
const holidays2026 = '2026-01-01 2026-01-06 2026-04-02 2026-04-03 2026-05-01 2026-05-02 2026-05-15 2026-08-15 2026-10-12 2026-11-02 2026-11-09 2026-12-07 2026-12-08 2026-12-25';
const holidays2027 = '2027-01-01 2027-01-06 2027-03-19 2027-03-25 2027-03-26 2027-05-01 2027-05-15 2027-08-16 2027-10-12 2027-11-01 2027-11-09 2027-12-06 2027-12-08 2027-12-25';
const previousHolidays = (holidays2026 + ' 2027-01-01 2027-01-06').replaceAll(' ', '\n');
const initialHolidays = (holidays2026 + ' ' + holidays2027).replaceAll(' ', '\n');

// Claves de producción separadas de las versiones anteriores y de la candidata.
const storageKeys = {
  settings: 'saniturn-v2:settings',
  profile: 'saniturn-v2:profile',
  database: 'saniturn-v2'
};

// Solo se recupera una preferencia confirmada explícitamente.
function readPreferences() {
  const settings = { rules: structuredClone(defaults), holidays: initialHolidays };
  let preferred = '';
  try {
    const saved = JSON.parse(localStorage.getItem(storageKeys.settings) || 'null');
    if (saved) {
      settings.rules = { ...settings.rules, ...saved.rules };
      // Actualizar únicamente la lista anterior intacta, sin escribir preferencias al abrir.
      if (typeof saved.holidays === 'string' && saved.holidays !== previousHolidays)
        settings.holidays = saved.holidays;
    }
  } catch { }
  try {
    preferred = localStorage.getItem(storageKeys.profile) || '';
  } catch { }
  return { settings, preferred };
}

function initialState() {
  const { settings, preferred } = readPreferences();
  return {
    screen: 'inicio',
    document: { parsed: null },
    profile: { preferred, selected: '' },
    schedule: { originals: [], events: [] },
    changes: emptyChanges(),
    filters: { period: 'all', chartMode: 'hours' },
    agenda: { visibleMonth: '', selectedDay: '' },
    settings
  };
}

const state = initialState();

function visibleEvents() {
  return eventsForPeriod(state.schedule.events, state.filters.period);
}

function el(tag, txt, cls) {
  const e = document.createElement(tag);
  if (txt !== undefined) e.textContent = txt;
  if (cls) e.className = cls;
  return e
}

function line(a, b) {
  const e = el('div', undefined, 'line');
  e.append(el('span', a), el('strong', b));
  return e
}

let statusTimer;
function status(message, brief = false) {
  clearTimeout(statusTimer);
  $('status').classList.toggle('brief', brief);
  $('setupStatus').textContent = $('status').textContent = message;
  if (brief) statusTimer = setTimeout(() => status(''), 4000);
}

for (const [k, v] of Object.entries(state.settings.rules)) {
  const l = el('label');
  l.append(el('span', k));
  for (let i = 0; i < 2; i++) {
    const x = el('input');
    x.type = 'time';
    x.setAttribute('aria-label', k + (i ? ' fin' : ' inicio'));
    x.value = v[i];
    x.dataset.key = k;
    x.dataset.index = i;
    l.append(x)
  }
  $('rules').append(l)
}
$('holidays').value = state.settings.holidays;

$('save').onclick = () => {
  for (const x of $('rules').querySelectorAll('input')) {
    if (!x.value) return alert('Completa todos los horarios.');
    state.settings.rules[x.dataset.key][+x.dataset.index] = x.value
  }
  state.settings.holidays = $('holidays').value;
  try {
    localStorage.setItem(storageKeys.settings, JSON.stringify(state.settings));
    $('configStatus').textContent = '';
    status('Configuración guardada en este dispositivo.', true);
  } catch {
    $('configStatus').textContent = 'Configuración aplicada, pero no se pudo guardar.';
  }
  if (state.document.parsed && state.profile.selected) calculate()
};

// Del contenedor DOCX solo se extrae word/document.xml.
async function unzipDoc(buf) {
  const v = new DataView(buf), b = new Uint8Array(buf);
  if (v.byteLength < 22 || v.getUint32(0, true) !== 0x04034b50)
    throw Error('Formato no compatible. Abre el .doc en Word o LibreOffice y guárdalo como .docx.');
  let e = v.byteLength - 22;
  while (e >= Math.max(0, v.byteLength - 65557) && v.getUint32(e, true) !== 0x06054b50)
    e--;
  if (e < 0 || v.getUint32(e, true) !== 0x06054b50) throw Error('ZIP inválido');
  let p = v.getUint32(e + 16, true);
  for (let i = 0; i < v.getUint16(e + 10, true); i++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw Error('ZIP inválido');
    const n = v.getUint16(p + 28, true),
      x = v.getUint16(p + 30, true),
      c = v.getUint16(p + 32, true),
      name = new TextDecoder().decode(b.slice(p + 46, p + 46 + n));
    if (name === 'word/document.xml') {
      const size = v.getUint32(p + 20, true),
        raw = v.getUint32(p + 24, true),
        off = v.getUint32(p + 42, true),
        method = v.getUint16(p + 10, true);
      if (raw > 20000000) throw Error('Documento demasiado grande');
      const start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true);
      let bytes = b.slice(start, start + size);
      if (method === 8) {
        bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer())
      } else if (method !== 0) throw Error('Compresión no compatible');
      return new TextDecoder().decode(bytes)
    }
    p += 46 + n + x + c
  }
  throw Error('No se encuentra el contenido Word')
}

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  kids = (e, n) => Array.from(e.children).filter(x => x.namespaceURI === W && x.localName === n),
  attr = (e, n) => e?.getAttributeNS(W, n),
  celltext = e => kids(e, 'p').map(p => Array.from(p.getElementsByTagNameNS(W, 't')).map(t => t.textContent).join('')).join('\n');

// Expandir columnas combinadas y recuperar el valor anterior en continuaciones verticales.
function rows(t) {
  let prev = [];
  return kids(t, 'tr').map(r => {
    let a = [], col = 0;
    for (const c of kids(r, 'tc')) {
      const pr = kids(c, 'tcPr')[0],
        span = +(attr(pr && kids(pr, 'gridSpan')[0], 'val') || 1),
        vm = pr && kids(pr, 'vMerge')[0],
        txt = vm && attr(vm, 'val') !== 'restart' ? prev[col] || '' : celltext(c);
      for (let i = 0; i < span; i++)
        a[col++] = txt
    }
    prev = a;
    return a
  })
}

// Contrastar toda la cabecera con una misma semana de lunes a domingo.
// Las columnas sin número ayudan a situar la semana, pero no aportan cobertura.
function resolveWeekDates(header, anchor, last) {
  const numbers = header.slice(1).map(cell => cell.match(/\b(\d{1,2})\b/)?.[1]);
  const first = numbers.findIndex(n => n !== undefined);
  if (first < 0) return null;

  const explicit = months.filter(m => header[0].includes(m));
  const years = header[0].match(/\b20\d{2}\b/g) || [];
  const dayMonths = header.slice(1).map(cell => months.findIndex(m => cell.includes(m)));
  const titleMonth = new Date(anchor).toISOString().slice(0, 7);
  const candidates = [];
  // Conservar el horizonte de búsqueda de v1.3 y su límite entre tablas.
  for (let offset = -1; offset < 15; offset++) {
    const d = new Date(anchor);
    d.setUTCMonth(d.getUTCMonth() + offset, Number(numbers[first]));
    if (d.getUTCDate() !== Number(numbers[first]) || (d.getUTCDay() + 6) % 7 !== first) continue;
    if (last && (iso(d) <= last || d - date(last) > 62 * 86400000)) continue;

    const week = numbers.map((_, i) => add(iso(d), i - first));
    if (numbers.some((n, i) => n !== undefined && Number(n) !== Number(week[i].slice(-2)))) continue;
    if (explicit.some(m => !week.some(day => months[Number(day.slice(5, 7)) - 1] === m))) continue;
    if (years.some(year => !week.some(day => day.startsWith(year)))) continue;
    if (dayMonths.some((m, i) => m >= 0 && Number(week[i].slice(5, 7)) !== m + 1)) continue;
    const inTitle = week.some((day, i) => numbers[i] !== undefined && day.startsWith(titleMonth));
    if (!last && !inTitle && !week.some(day => day.startsWith(titleMonth))
      && (!explicit.length || offset > 1)) continue;
    candidates.push({ week, inTitle })
  }

  // El mes del documento identifica las semanas de ese mes incluso cuando
  // febrero y marzo comparten días de la semana. No elegir por orden de búsqueda.
  const primary = candidates.filter(c => c.inTitle);
  const matches = primary.length ? primary : candidates;
  if (matches.length !== 1) return null;
  return matches[0].week.map((day, i) => numbers[i] === undefined ? null : day)
}

function parse(xml, filename) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) throw Error('XML inválido');
  const body = doc.getElementsByTagNameNS(W, 'body')[0],
    title = norm(kids(body, 'p').map(p => p.textContent).join(' ') + ' ' + filename),
    match = title.match(new RegExp('(' + months.join('|') + ')\\s+(20\\d{2})'));
  if (!match) throw Error('No se identifica mes y año');
  const anchor = Date.UTC(+match[2], months.indexOf(match[1]), 1);
  let last = null, weekNumber = 0, excluded = 0, assignments = [], dates = new Set(), notes = [];
  for (const t of kids(body, 'tbl')) {
    const rr = rows(t);
    let fs = null;
    for (const r of rr) {
      const h = r.map(norm);
      if (h.length === 8 && weekdays.every((d, i) => h[i + 1].startsWith(d))) {
        weekNumber++;
        fs = resolveWeekDates(h, anchor, last);
        if (!fs) {
          excluded++;
          notes.push('No se pudo confirmar la fecha de la semana ' + weekNumber
            + '. Se ha excluido de la cobertura, los totales y el calendario.');
          continue
        }
        for (const f of fs) {
          if (!f) continue;
          if (last && (+date(f) - +date(last)) / 86400000 > 7)
            notes.push('Salto de fechas: ' + last + ' → ' + f);
          dates.add(f);
          last = f
        }
        continue
      }
      if (!fs) continue;
      if (r.length !== 8) {
        notes.push('Fila con estructura no reconocida');
        continue
      }
      for (let i = 1; i < 8; i++) {
        if (!fs[i - 1]) continue;
        let label = h[0], parts = r[i].split(/[\n/]+/).map(norm).filter(Boolean);
        const special = parts.find(x => /^(PLANTA|COSTA RICA|REFUERZO(?:\s*\(?\d+\)?)?)$/.test(x));
        if (special) label = special;
        for (const part of parts) {
          if (part === special || /^[-\s]+$/.test(part)) continue;
          const m = part.match(/^(.*?)(?:\s*\(([^()]*)\))?$/);
          if (m[1])
            assignments.push({ day: fs[i - 1], label: label || 'SIN ETIQUETA', name: m[1].trim(), mark: m[2] || '' })
        }
      }
    }
  }
  if (!dates.size) throw Error(weekNumber
    ? 'No se pudo confirmar ninguna fecha. Revisa los meses y días de las cabeceras.'
    : 'No se encontraron tablas semanales');
  return { assignments, dates: [...dates].sort(), notes, excluded }
}

// Cálculos independientes de la interfaz. Cada grupo conserva el UID de v1.3.
function groupAssignments(assignments, professional) {
  const name = norm(professional);
  const groups = new Map();
  for (const a of assignments) {
    if (a.name !== name) continue;
    const id = [name, a.day, a.label, a.mark === 'R' ? 'R' : ''].join('|');
    const marks = groups.get(id)?.marks ?? new Map();
    marks.set(a.mark, (marks.get(a.mark) ?? 0) + 1);
    // La última variante es provisional hasta que se pueda revisar el conflicto.
    groups.set(id, { ...a, id, marks });
  }
  return [...groups.values()];
}

function assignmentType(a) {
  return a.mark === 'R' ? 'Refuerzo'
    : a.label.includes('NOCHE') ? 'Noche'
    : a.label.includes('TARDE') ? 'Tarde'
    : a.label.includes('MANANA') || a.label === 'PLANTA NEO' ? 'Mañana'
    : 'Sin clasificar';
}

function scheduleEvent(a, rules, holidaySet) {
  let key = a.mark === 'R' ? 'REFUERZO R' : a.label;
  const tomorrow = add(a.day, 1);
  const weekend = [0, 6].includes(date(tomorrow).getUTCDay());
  if (key === 'CIP-HOSPIT NOCHE' && (weekend || holidaySet.has(tomorrow))) key = 'NOCHE FESTIVA';
  const h = rules[key];
  const type = assignmentType(a);
  const start = h?.[0], end = h?.[1];
  return { ...a, type, start, end, ...shiftTiming(a.day, start, end) };
}

function shiftTiming(day, start, end) {
  const endDay = start && end <= start ? add(day, 1) : day;
  // Duración nominal de reloj, independiente de los cambios de hora en Madrid.
  const hours = start ? (+new Date(endDay + 'T' + end + 'Z') - +new Date(day + 'T' + start + 'Z')) / 3600000 : null;
  return { endDay, hours };
}

function buildEvents(assignments, professional, rules, holidays) {
  const holidaySet = new Set(holidays.split(/\s+/));
  return groupAssignments(assignments, professional)
    .map(a => scheduleEvent(a, rules, holidaySet))
    .sort((a, b) => (a.day + (a.start || '')).localeCompare(b.day + (b.start || '')));
}

// Tanto el filtro como las métricas se basan en la fecha de inicio del turno.
function eventsForPeriod(items, period) {
  return items.filter(e => period === 'all' || e.day.startsWith(period));
}

function eventsForDay(items, day) {
  return items.filter(e => e.day === day);
}

function totals(items) {
  return {
    count: items.length,
    hours: items.reduce((sum, e) => sum + (e.hours ?? 0), 0),
    unknown: items.filter(e => e.hours == null).length
  };
}

function eventMetrics(items) {
  const starts = new Map();
  for (const e of items) starts.set(e.day, (starts.get(e.day) ?? 0) + 1);
  return {
    ...totals(items),
    days: starts.size,
    multiple: [...starts.values()].filter(count => count > 1).length
  };
}

const types = ['Mañana', 'Tarde', 'Noche', 'Refuerzo', 'Sin clasificar'];

function breakdownData(items, mode) {
  const data = types.map(type => ({ type, ...totals(items.filter(e => e.type === type)) }));
  const total = data.reduce((sum, d) => sum + d[mode], 0);
  const services = [...new Set(items.map(e => e.label))].map(label => ({
    label, ...totals(items.filter(e => e.label === label))
  }));
  return {
    data: data.map(d => ({ ...d, percent: total ? Math.round(d[mode] / total * 1000) / 10 : null })),
    total, services, unknown: data.reduce((sum, d) => sum + d.unknown, 0)
  };
}

function repetitionWarning(event) {
  const { day, label, mark, marks } = event;
  const describe = value => value ? '(' + value + ')' : 'sin marca';
  if (marks.size > 1) {
    const variants = [...marks].map(([value, n]) => describe(value) + ' × ' + n);
    return day + ' · ' + label + ' aparece con marcas distintas: ' + variants.join(', ')
      + '. Se cuenta y se exporta solo la última asignación (' + (mark || 'sin marca') + '). Revisa la hoja original.';
  }
  const count = marks.get(mark);
  if (count > 1)
    return 'Posible duplicado: ' + day + ' · ' + label + ' ' + describe(mark)
      + ' aparece ' + count + ' veces. Se contabiliza una sola vez.';
}

function findOverlaps(items) {
  const pairs = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i], b = items[j];
      if (a.start && b.start && a.day + a.start < b.endDay + b.end && b.day + b.start < a.endDay + a.end)
        pairs.push([a, b]);
    }
  }
  return pairs;
}

function eventWarnings(items, notes, holidays) {
  const warn = [...notes];
  const check2027 = !holidays2027.split(' ').every(day => holidays.includes(day));
  for (const e of items) {
    const repetition = repetitionWarning(e);
    if (repetition) warn.push(repetition);
    if (!e.start) warn.push('Horario pendiente: ' + e.day + ' ' + e.label);
    if (e.type === 'Noche' && (e.endDay > '2027-12-31' || (e.endDay.startsWith('2027-') && check2027)
        || !holidays.includes(e.endDay.slice(0, 4))))
      warn.push('Revisa festivos del año ' + e.endDay.slice(0, 4))
  }
  for (const [a, b] of findOverlaps(items))
    warn.push('Solapamiento: ' + a.day + ' ' + a.label + ' / ' + b.label);
  return [...new Set(warn)];
}

// Un único selector gobierna todas las vistas. Las consultas no escriben preferencias.
function fillPeriods(select, period) {
  const dates = state.document.parsed.dates;
  const months = [...new Set([...dates, ...state.schedule.events.map(e => e.day)].map(d => d.slice(0, 7)))].sort();
  select.replaceChildren(new Option('Toda la agenda', 'all'),
    ...months.map(m => new Option(monthLabel(m), m)));
  select.value = months.includes(period) ? period : 'all';
}

function emptyChanges() {
  return { edited: {}, added: {}, removed: [], notes: {} };
}

function canEdit() {
  return !!state.profile.selected && state.profile.selected === state.profile.preferred && !storage.temporarySheet;
}

function changeCount(changes = state.changes) {
  return new Set([...Object.keys(changes.edited), ...Object.keys(changes.added),
    ...changes.removed, ...Object.keys(changes.notes)]).size;
}

function lossWarning() {
  const count = changeCount();
  return count ? ' Se perderán los cambios personales de ' + count + (count === 1 ? ' turno.' : ' turnos.') : '';
}

function validDay(day) {
  return /^[1-9]\d{3}-\d{2}-\d{2}$/.test(day) && Number.isFinite(+date(day)) && iso(date(day)) === day;
}

function manualTiming(day, start, end) {
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!validDay(day) || !time.test(start) || !time.test(end) || start === end) return null;
  const timing = shiftTiming(day, start, end);
  return validDay(timing.endDay) ? timing : null;
}

function validChanges(changes, originals) {
  const { edited, added, removed, notes } = changes;
  const ids = new Set(originals.map(e => e.id));
  const valid = e => e && typeof e.label === 'string' && e.label.trim() && types.includes(e.type)
    && manualTiming(e.day, e.start, e.end);
  return Array.isArray(removed) && removed.every(id => ids.has(id))
    && Object.entries(edited).every(([id, e]) => ids.has(id) && valid(e))
    && Object.entries(added).every(([id, e]) => /^manual-[0-9-]+$/.test(id) && valid(e))
    && Object.entries(notes).every(([id, note]) => (ids.has(id) || Object.hasOwn(added, id)) && typeof note === 'string');
}

// El ID importado permanece ligado al original aunque cambie la fecha o el servicio.
function effectiveEvents(originals, changes) {
  const items = originals.filter(e => !changes.removed.includes(e.id)).map(e => {
    const edit = changes.edited[e.id];
    if (!edit) return e;
    return { ...e, ...edit, id: e.id, ...manualTiming(edit.day, edit.start, edit.end),
      mark: edit.type === 'Refuerzo' ? 'R' : e.mark === 'R' ? '' : e.mark, origin: 'Modificado' };
  });
  for (const [id, e] of Object.entries(changes.added))
    items.push({ ...e, id, ...manualTiming(e.day, e.start, e.end), mark: '', marks: new Map(), origin: 'Añadido' });
  return items.sort((a, b) => (a.day + (a.start || '')).localeCompare(b.day + (b.start || '')));
}

function calculate() {
  const { assignments } = state.document.parsed;
  const { rules, holidays } = state.settings;
  const originals = buildEvents(assignments, state.profile.selected, rules, holidays);
  state.schedule.originals = originals;
  state.schedule.events = canEdit() ? effectiveEvents(originals, state.changes) : originals;
  fillPeriods($('period'), state.filters.period);
  state.filters.period = $('period').value;
  render();
  calendar();
  renderHome();
}

const fmt = n => n.toLocaleString('es-ES');
const dayLabel = day => date(day).toLocaleDateString('es-ES', {
  weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'
});
const monthLabel = month => date(month + '-01').toLocaleDateString('es-ES', {
  month: 'long', year: 'numeric', timeZone: 'UTC'
});

const shortDate = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'
});

function planningPeriod() {
  const dates = state.document.parsed.dates;
  const events = state.schedule.events;
  const first = events.length && events[0].day < dates[0] ? events[0].day : dates[0];
  const last = events.length && events.at(-1).day > dates.at(-1) ? events.at(-1).day : dates.at(-1);
  return shortDate.formatRange(date(first), date(last));
}

function madridDay(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Europe/Madrid'
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(p => [p.type, p.value]));
  return [values.year, values.month, values.day].join('-');
}

function warningsFor(items) {
  return eventWarnings(items, state.document.parsed.notes, state.settings.holidays)
    .map(w => el('p', w, 'warning'));
}

function render() {
  const shown = visibleEvents();
  $('statsPeriod').textContent = state.filters.period === 'all' ? planningPeriod() : monthLabel(state.filters.period);
  const metrics = eventMetrics(shown);
  $('stats').replaceChildren(...[
    [metrics.count, 'Turnos'],
    [fmt(metrics.hours) + ' h', 'Horas conocidas'],
    [metrics.days, 'Días con inicio de turno'],
    [metrics.multiple, 'Días con varios turnos']
  ].map(([n, l]) => {
    const e = el('div', undefined, 'metric');
    e.append(el('strong', n), el('span', l));
    return e
  }));
  renderBreakdown(shown);
  $('warnings').replaceChildren(...warningsFor(shown));
}

const shiftCount = count => count === 1 ? '1 turno' : count + ' turnos';

function renderBreakdown(shown) {
  const colors = ['#007ca8', '#bd751c', '#7955b5', '#16836c', '#687680'];
  const mode = state.filters.chartMode;
  const { data, total, services, unknown } = breakdownData(shown, mode);
  const ns = 'http://www.w3.org/2000/svg',
    svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 160 160');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Distribución: ${fmt(total)} ${mode === 'hours' ? 'horas conocidas' : 'turnos'}`);
  function node(tag, attrs, txt) {
    const n = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs))
      n.setAttribute(k, v);
    if (txt !== undefined) n.textContent = txt;
    svg.append(n);
    return n
  }
  const circumference = 2 * Math.PI * 59;
  node('circle', { cx: 80, cy: 80, r: 59, fill: 'none', stroke: '#e6eef3', 'stroke-width': 19 });
  let offset = 0;
  for (const [i, d] of data.entries()) {
    if (!total || !d[mode]) continue;
    const length = circumference * d[mode] / total;
    node('circle', {
      cx: 80,
      cy: 80,
      r: 59,
      fill: 'none',
      stroke: colors[i],
      'stroke-width': 19,
      'stroke-dasharray': `${length} ${circumference}`,
      'stroke-dashoffset': -offset,
      transform: 'rotate(-90 80 80)'
    });
    offset += length
  }
  node('text', { x: 80, y: 78, 'text-anchor': 'middle', class: 'chart-total' }, fmt(total) + (mode === 'hours' ? ' h' : ''));
  node('text', { x: 80, y: 95, 'text-anchor': 'middle', class: 'chart-caption' }, mode === 'hours' ? 'Horas conocidas' : 'Turnos');
  const legend = el('div', undefined, 'chart-legend');
  for (const [i, d] of data.entries()) {
    const row = el('div', undefined, 'chart-row'), dot = el('span', undefined, 'chart-dot');
    dot.style.backgroundColor = colors[i];
    const info = el('div');
    info.append(
      el('strong', d.type),
      el('small', `${shiftCount(d.count)} · ${fmt(d.hours)} h${d.unknown ? ' · ' + d.unknown + ' sin horario' : ''}`)
    );
    row.append(dot, info, el('strong', d.percent !== null ? fmt(d.percent) + ' %' : '—'));
    legend.append(row)
  }
  $('bars').replaceChildren(svg, legend);
  if (unknown)
    $('bars').append(el('p', `${shiftCount(unknown)} sin horario. El total de horas solo incluye los horarios conocidos.`, 'chart-note'));
  $('services').replaceChildren(...services.map(({ label, count, hours, unknown }) =>
    line(label.replace(/\bMANANA\b/g, 'MAÑANA'), `${shiftCount(count)} · ${fmt(hours)} h${unknown ? ' · ' + unknown + ' sin horario' : ''}`)
  ));
}
$('chartMode').onchange = () => {
  state.filters.chartMode = $('chartMode').value;
  renderBreakdown(visibleEvents());
};

// Agenda usa el mes visible, independientemente del periodo estadístico.
const typeIndex = e => e.start ? types.indexOf(e.type) : 4;
const service = e => e.label.replace(/\bMANANA\b/g, 'MAÑANA') + (e.mark ? ' (' + e.mark + ')' : '');
const timeRange = e => e.start ? e.start + '–' + e.end + (e.endDay !== e.day ? ' (+1)' : '') : 'Sin horario';

for (const [i, label] of ['Mañana', 'Tarde', 'Noche', 'Refuerzo', 'Desconocido', 'Sin cobertura'].entries()) {
  const item = el('span', label);
  item.prepend(el('i', '', 'tone' + i));
  $('legend').append(item);
}

function shiftCard(e) {
  const card = el('div', undefined, 'shift tone' + typeIndex(e));
  card.append(el('span', e.type, 'badge'), el('h3', service(e)), el('strong', timeRange(e)));
  if (e.start) card.append(el('small', fmt(e.hours) + ' h' + (e.endDay !== e.day ? ' · Termina al día siguiente' : '')));
  if (e.origin) card.append(el('small', e.origin + ' manualmente', 'origin'));
  return card;
}

function summary(node, items) {
  const m = eventMetrics(items);
  node.replaceChildren(line('Turnos', m.count), line('Horas conocidas', fmt(m.hours) + ' h'));
  if (m.unknown) node.append(line('Sin horario', m.unknown));
}

function renderHome(now = new Date()) {
  if (!state.profile.selected) return;
  const today = madridDay(now);
  const stamp = now.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const events = state.schedule.events;
  const active = events.filter(e => e.start && e.day <= today && e.endDay >= today
    && utc(e.day, e.start) <= stamp && utc(e.endDay, e.end) > stamp);
  const next = events.find(e => e.start && (e.day > today || (e.day === today && utc(e.day, e.start) > stamp)));
  $('todayLabel').textContent = dayLabel(today);
  const box = $('upcoming');
  box.replaceChildren();
  for (const e of active) box.append(el('h2', 'En curso'), shiftCard(e));
  if (next) {
    const when = next.day === today ? 'Hoy' : next.day === add(today, 1) ? 'Mañana' : dayLabel(next.day);
    const block = el('div', undefined, 'nextShift');
    block.append(el('h2', 'Próximo turno'), el('p', when), shiftCard(next));
    box.append(block);
  }
  else box.append(el('h2', 'Sin próximo turno conocido'));
  if (!state.document.parsed.dates.includes(today)) box.append(el('p', 'Hoy no está cubierto por la hoja.'));
  else if (!active.length && !events.some(e => e.day === today)) box.append(el('p', 'Hoy no tienes turnos asignados.'));
  if (events.some(e => !e.start && e.day >= today)) box.append(el('p', 'Hay turnos pendientes de horario.'));
  $('homePeriod').textContent = planningPeriod();
  summary($('homeStats'), events);
}

function showDay(day) {
  const detail = $('daydetail');
  detail.replaceChildren(el('div', 'Detalle del día', 'eyebrow'));
  if (!day) {
    detail.append(el('p', 'Selecciona un día para consultar sus turnos.'));
    return;
  }
  const items = eventsForDay(state.schedule.events, day);
  detail.append(el('h2', dayLabel(day)));
  if (!state.document.parsed.dates.includes(day)) detail.append(el('p', 'No cubierto por la hoja'));
  else if (!items.length) detail.append(el('p', 'Sin turno asignado'));
  const tomorrow = add(day, 1);
  const nearby = state.schedule.events.filter(e => e.day === day || e.endDay === day || e.day === tomorrow);
  const warnings = eventWarnings(items, [], state.settings.holidays);
  for (const [a, b] of findOverlaps(nearby)) {
    if (a.day !== b.day && (a.day === day || b.day === day))
      warnings.push('Solapamiento: ' + a.day + ' ' + service(a) + ' / ' + service(b));
  }
  for (const e of items) {
    const card = shiftCard(e);
    if (canEdit()) {
      if (state.changes.notes[e.id]) card.append(el('p', state.changes.notes[e.id], 'personal'));
      const actions = el('div', undefined, 'shiftActions');
      actions.append(action('Editar', () => openEditor(e)), action('Eliminar', () => deleteShift(e), 'secondary remove'));
      if (state.changes.edited[e.id] || (!state.changes.added[e.id] && state.changes.notes[e.id]))
        actions.append(action('Restaurar original', () => restoreShift(e.id)));
      card.append(actions);
    }
    detail.append(card);
  }
  detail.append(...warnings.map(w => el('p', w, 'warning')));
  if (canEdit()) {
    detail.append(action('Añadir turno', () => openEditor(), ''));
    if (!storage.revision) detail.append(el('p', 'Solo esta sesión. Activa el guardado en Ajustes para conservar los cambios.', 'hint'));
  }
}

function action(label, handler, cls = 'secondary') {
  const button = el('button', label, cls);
  button.onclick = handler;
  return button;
}

function renderDeleted() {
  const hidden = canEdit() ? state.schedule.originals.filter(e => state.changes.removed.includes(e.id)) : [];
  $('deletedPanel').hidden = !hidden.length;
  $('deletedTitle').textContent = 'Turnos eliminados (' + hidden.length + ')';
  $('deletedList').replaceChildren();
  for (const e of hidden)
    $('deletedList').append(el('p', e.day + ' · ' + service(e) + ' · ' + timeRange(e)),
      action('Restaurar original', () => restoreShift(e.id)));
}

let editing = null, customTime = false;
for (const type of types) $('editType').add(new Option(type, type));

function showDuration() {
  const day = $('editDay').value;
  const timing = manualTiming(day, $('editStart').value, $('editEnd').value);
  $('duration').textContent = timing ? fmt(timing.hours) + ' h · Termina el ' + dayLabel(timing.endDay)
    + (timing.endDay !== day ? ' (día siguiente)' : '') : 'Indica dos horas distintas. Si el fin es anterior, termina al día siguiente.';
}

function suggestTimes() {
  const day = $('editDay').value;
  if (!validDay(day)) return showDuration();
  const label = norm($('editService').value);
  if (customTime) return showDuration();
  const mark = $('editType').value === 'Refuerzo' ? 'R' : '';
  const { rules, holidays } = state.settings;
  const suggested = scheduleEvent({ day, label, mark }, rules, new Set(holidays.split(/\s+/)));
  $('editStart').value = suggested.start || '';
  $('editEnd').value = suggested.end || '';
  showDuration();
}

$('editService').onchange = () => {
  const label = norm($('editService').value);
  const type = assignmentType({ label, mark: label === 'REFUERZO R' ? 'R' : '' });
  if (type !== 'Sin clasificar') $('editType').value = type;
  customTime = false;
  suggestTimes();
};
$('editType').onchange = () => {
  if (!customTime) suggestTimes();
};
$('editDay').onchange = suggestTimes;
$('editStart').oninput = $('editEnd').oninput = () => { customTime = true; showDuration(); };

function openEditor(event = null) {
  if (!canEdit() || (event && !state.schedule.events.includes(event))) return;
  editing = event;
  customTime = !!event?.origin;
  $('editTitle').textContent = event ? 'Editar turno' : 'Añadir turno';
  $('editDay').value = event?.day || state.agenda.selectedDay;
  const labels = new Set([...Object.keys(defaults).filter(k => k !== 'NOCHE FESTIVA'),
    ...state.schedule.events.map(e => e.label)]);
  $('serviceOptions').replaceChildren(...[...labels].map(label => new Option(label, label.replace(/MANANA/g, 'MAÑANA'))));
  $('editService').value = event?.label.replace(/MANANA/g, 'MAÑANA') || '';
  $('editType').value = event?.type || 'Sin clasificar';
  $('editStart').value = event?.start || '';
  $('editEnd').value = event?.end || '';
  $('editNote').value = event ? state.changes.notes[event.id] || '' : '';
  $('editStorage').textContent = storage.revision ? 'Guardado local en este dispositivo.' : 'Solo esta sesión. Los cambios se perderán al cerrar o recargar.';
  $('editError').hidden = true;
  showDuration();
  $('editor').showModal();
}

$('cancelEdit').onclick = () => $('editor').close();
$('editor').onclose = () => {
  if ($('editor').open) return;
  editing = null;
  $('shiftForm').reset();
};

function editError(message) {
  if (!$('editor').open) return alert(message);
  $('editError').hidden = false;
  $('editError').textContent = message;
  $('editError').scrollIntoView({ block: 'nearest' });
}

// Publicar los cambios solo después de confirmar la transacción completa.
async function applyChanges(next, day, id) {
  if (!canEdit() || $('saveEdit').disabled) return;
  const events = effectiveEvents(state.schedule.originals, next);
  const overlaps = findOverlaps(events).filter(pair => pair.some(e => e.id === id));
  if (overlaps.length) {
    const others = overlaps.map(pair => pair.find(e => e.id !== id));
    if (!confirm('Posible solapamiento con ' + others.map(e => service(e) + ' · ' + timeRange(e)).join(', ')
      + '. ¿Continuar de todos modos?')) return;
  }
  $('saveEdit').disabled = $('cancelEdit').disabled = true;
  document.body.inert = true;
  try {
    if (storage.revision) await persist(state.document.parsed, next);
  } catch (error) {
    editError(error.message + ' No se ha aplicado el cambio.');
    return;
  } finally {
    document.body.inert = false;
    $('saveEdit').disabled = $('cancelEdit').disabled = false;
  }
  state.changes = next;
  if ($('editor').open) $('editor').close();
  state.agenda = { visibleMonth: day.slice(0, 7), selectedDay: day };
  calculate();
  status(storage.revision ? 'Agenda actualizada en este dispositivo.' : 'Cambios aplicados solo durante esta sesión.', true);
  $('daydetail').scrollIntoView({ block: 'nearest' });
}

$('editor').oncancel = event => { if ($('saveEdit').disabled) event.preventDefault(); };
$('shiftForm').onsubmit = async event => {
  event.preventDefault();
  if (!canEdit() || !$('editor').open || (editing && !state.schedule.events.includes(editing))) return;
  const day = $('editDay').value, type = $('editType').value;
  const serviceText = $('editService').value.trim();
  const key = norm(serviceText);
  const label = Object.hasOwn(defaults, key) || key === editing?.label ? key : serviceText;
  const start = $('editStart').value, end = $('editEnd').value, note = $('editNote').value.trim();
  if (!validDay(day) || !label || !types.includes(type)) return editError('Revisa la fecha, el servicio y el tipo de turno.');
  const id = editing?.id || 'manual-' + crypto.getRandomValues(new Uint32Array(4)).join('-');
  const next = structuredClone(state.changes);
  const original = state.schedule.originals.find(e => e.id === id);
  const unchanged = original && day === original.day && label === original.label && type === original.type
    && start === (original.start || '') && end === (original.end || '');
  if (unchanged) delete next.edited[id];
  else {
    if (!manualTiming(day, start, end)) return editError('Indica las horas de inicio y fin. Deben ser distintas.');
    const target = original ? next.edited : next.added;
    target[id] = { day, label, type, start, end };
  }
  if (note) next.notes[id] = note;
  else delete next.notes[id];
  await applyChanges(next, day, unchanged && !state.changes.edited[id] ? null : id);
};

async function deleteShift(e) {
  if (!canEdit() || !state.schedule.events.includes(e)) return;
  const next = structuredClone(state.changes);
  const manual = !!next.added[e.id];
  if (!confirm('¿Eliminar turno del ' + dayLabel(e.day) + ' · ' + service(e) + '? '
    + (manual ? 'Se eliminará definitivamente.' : 'Podrás restaurar el original. Se perderán las ediciones y la nota.'))) return;
  if (manual) delete next.added[e.id];
  else next.removed.push(e.id);
  delete next.edited[e.id];
  delete next.notes[e.id];
  await applyChanges(next, e.day, null);
}

async function restoreShift(id) {
  const original = state.schedule.originals.find(e => e.id === id);
  if (!canEdit() || !original || !confirm('¿Restaurar el turno original del ' + dayLabel(original.day)
    + '? Se descartarán los cambios y la nota de este turno.')) return;
  const next = structuredClone(state.changes);
  delete next.edited[id];
  delete next.notes[id];
  next.removed = next.removed.filter(value => value !== id);
  await applyChanges(next, original.day, id);
}

function selectDay(day) {
  state.agenda.selectedDay = day;
  for (const b of $('calendar').querySelectorAll('button'))
    b.setAttribute('aria-pressed', String(b.dataset.day === day));
  showDay(day);
}

function calendar() {
  const month = state.agenda.visibleMonth;
  const first = date(month + '-01');
  const n = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const offset = (first.getUTCDay() + 6) % 7;
  const today = madridDay();
  const items = eventsForPeriod(state.schedule.events, month);
  const grid = $('calendar');
  $('month').textContent = monthLabel(month);
  grid.replaceChildren(...['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map(d => el('strong', d)));
  for (let i = 0; i < offset; i++) grid.append(el('span'));
  for (let i = 1; i <= n; i++) {
    const day = month + '-' + String(i).padStart(2, '0');
    const shifts = eventsForDay(items, day);
    const covered = state.document.parsed.dates.includes(day);
    const b = el('button', undefined, covered ? '' : 'outside');
    b.dataset.day = day;
    if (day === today) b.setAttribute('aria-current', 'date');
    const label = shifts.length ? shifts.map(e => service(e) + ' ' + e.type + ' ' + timeRange(e)).join(', ')
      : covered ? 'Sin turno asignado' : 'Sin cobertura';
    b.setAttribute('aria-label', dayLabel(day) + ', ' + label + (!covered && shifts.length ? ', Sin cobertura' : ''));
    b.setAttribute('aria-controls', 'daydetail');
    b.append(el('span', i, 'number'));
    const marks = el('span', undefined, 'marks');
    for (const e of shifts) {
      const index = typeIndex(e);
      const mark = el('span', undefined, 'mark tone' + index);
      mark.append(el('b', ['M', 'T', 'N', 'R', '?'][index]), el('span', timeRange(e)), el('small', service(e)));
      marks.append(mark);
    }
    b.append(marks);
    b.onclick = () => {
      selectDay(day);
      if (matchMedia('(max-width: 767px)').matches) {
        const rect = $('daydetail').getBoundingClientRect();
        const bottom = document.querySelector('nav').getBoundingClientRect().top - 12;
        const delta = Math.min(rect.top - 12, rect.bottom - bottom);
        if (delta > 0) window.scrollBy(0, delta);
      }
    };
    grid.append(b);
  }
  selectDay(state.agenda.selectedDay);
  renderDeleted();
  if (items.length || state.document.parsed.dates.some(d => d.startsWith(month))) summary($('monthStats'), items);
  else $('monthStats').textContent = 'Mes sin cobertura documental.';
  $('list').replaceChildren(...items.map(e => line(shortDate.format(date(e.day)) + ' · ' + service(e) + (e.origin ? ' · ' + e.origin : ''), timeRange(e))));
  if (!items.length) $('list').textContent = 'Sin turnos conocidos en este mes.';
}

function move(n) {
  const d = date(state.agenda.visibleMonth + '-01');
  d.setUTCMonth(d.getUTCMonth() + n);
  state.agenda.visibleMonth = iso(d).slice(0, 7);
  state.agenda.selectedDay = '';
  calendar();
}
$('prev').onclick = () => move(-1);
$('next').onclick = () => move(1);
$('today').onclick = () => {
  const day = madridDay();
  state.agenda = { visibleMonth: day.slice(0, 7), selectedDay: day };
  calendar();
};
$('period').onchange = () => {
  state.filters.period = $('period').value;
  render();
};

// Un solo registro. La existencia de la agenda implica consentimiento para ese perfil.
const storage = { revision: '', offered: false, temporarySheet: false, issue: '' };

function openAgendaDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(storageKeys.database, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('agenda');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
    request.onblocked = () => {
      request.onsuccess = () => request.result.close();
      reject(Error('blocked'));
    };
  });
}

// Comprobar la revisión y sustituir dentro de la misma transacción protege otras pestañas.
async function agendaRecord(operation, record) {
  const db = await openAgendaDB();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('agenda', operation === 'read' ? 'readonly' : 'readwrite');
      const table = tx.objectStore('agenda');
      const request = table.get('active');
      tx.onabort = () => reject(tx.error || Error('changed'));
      tx.oncomplete = () => resolve(request.result);
      request.onsuccess = () => {
        if (operation === 'read') return;
        if (!(operation === 'erase' && storage.issue) && (request.result?.revision || '') !== storage.revision) {
          tx.abort();
          return;
        }
        if (operation === 'save') table.put(record, 'active');
        else table.delete('active');
      };
    });
  } finally { db.close(); }
}

function storageError(error) {
  if (error.message === 'changed') return 'La agenda local ha cambiado. Recarga antes de continuar.';
  if (error.name === 'QuotaExceededError') return 'No hay espacio suficiente para guardar la agenda.';
  return 'No se pudo acceder a la agenda local. Revisa el almacenamiento y los permisos del navegador.';
}

function ownRecord(parsed) {
  const owner = state.profile.preferred;
  const assignments = parsed.assignments.filter(a => a.name === owner)
    .map(({ day, label, mark }) => ({ day, label, mark }));
  if (!owner || !assignments.length || readPreferences().preferred !== owner)
    throw Error('Confirma primero tu perfil habitual en este dispositivo.');
  // Las notas del parser son avisos de cobertura generados por la aplicación.
  return { owner, revision: crypto.getRandomValues(new Uint32Array(4)).join('-'),
    assignments, dates: parsed.dates, notes: parsed.notes, excluded: parsed.excluded };
}

async function persist(parsed, changes = state.changes) {
  const record = ownRecord(parsed);
  if (changeCount(changes)) record.changes = changes;
  try {
    await agendaRecord('save', record);
  } catch (error) { throw Error(storageError(error)); }
  storage.revision = record.revision;
  storage.issue = '';
}

async function restoreAgenda() {
  try {
    const record = await agendaRecord('read');
    if (!record) {
      if (storage.revision) {
        storage.revision = '';
        state.changes = emptyChanges();
        storage.temporarySheet = false;
        status('La agenda guardada ya no está disponible. Importa tu hoja de nuevo.');
      }
      return;
    }
    const { owner, revision, dates, notes, excluded, assignments } = record;
    if (!owner || owner !== state.profile.preferred || typeof revision !== 'string' || !revision || !Array.isArray(dates) || !dates.length
        || !dates.every(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && iso(date(d)) === d)
        || !Array.isArray(notes) || !Array.isArray(assignments) || !assignments.length
        || !assignments.every(a => dates.includes(a.day) && typeof a.label === 'string' && typeof a.mark === 'string'))
      throw Error('invalid');
    const parsed = { dates, notes, excluded,
      assignments: assignments.map(({ day, label, mark }) => ({ day, label, mark, name: owner })) };
    const changes = record.changes ?? emptyChanges();
    if (!validChanges(changes, groupAssignments(parsed.assignments, owner))) throw Error('invalid');
    state.changes = changes;
    storage.revision = revision;
    storage.issue = '';
    activateSheet(parsed, [owner], owner);
    history.replaceState(null, '', '#inicio');
    status('');
  } catch (error) {
    storage.issue = error.message === 'invalid'
      ? 'La agenda guardada no es válida o no corresponde al perfil. Revisa los datos locales en Ajustes.'
      : storageError(error);
    status(storage.issue);
  }
}

function updateStorage() {
  const saved = !!storage.revision;
  const own = canEdit();
  $('offer').hidden = !own || saved || storage.offered || !!storage.issue;
  const indicator = $('localState');
  indicator.textContent = storage.issue ? 'Revisar guardado' : !own && state.profile.selected
    ? 'Consulta temporal' : saved ? 'Guardado local' : 'Solo esta sesión';
  indicator.classList.toggle('saved', !!own && saved && !storage.issue);
  $('storageState').textContent = storage.issue || (saved ? 'Tus turnos están guardados en este dispositivo.'
    : 'Guardado desactivado. Los turnos solo están disponibles durante esta sesión.');
  $('toggleStorage').textContent = saved ? 'Desactivar y borrar turnos guardados' : 'Recordar mis turnos en este dispositivo';
  $('toggleStorage').disabled = !saved && !own;
}

async function enableStorage() {
  if (storage.revision || storage.temporarySheet || state.profile.selected !== state.profile.preferred) return;
  document.body.inert = true;
  try {
    await persist(state.document.parsed);
    if (state.profile.selected) calculate();
    status('Tus turnos se han guardado en este dispositivo.', true);
  } catch (error) {
    status(error.message + ' Los turnos actuales solo están en memoria.');
  } finally {
    document.body.inert = false;
    updateStorage();
    window.scrollTo(0, 0);
  }
}

async function removeAgenda(all = false) {
  document.body.inert = true;
  try {
    await agendaRecord(all ? 'erase' : 'delete');
    storage.revision = '';
    storage.issue = '';
    storage.offered = true;
    if (storage.temporarySheet) state.changes = emptyChanges();
    storage.temporarySheet = false;
    updateProfile();
    return true;
  } catch (error) {
    status(storageError(error) + ' No se completó el borrado.');
    window.scrollTo(0, 0);
    return false;
  } finally { document.body.inert = false; }
}

$('enable').onclick = enableStorage;
$('decline').onclick = () => { storage.offered = true; updateStorage(); };
$('toggleStorage').onclick = async () => {
  if (!storage.revision) return enableStorage();
  const warning = storage.temporarySheet ? lossWarning() : changeCount()
    ? ' Los cambios seguirán en esta sesión y se perderán al cerrar o recargar.' : '';
  if (!confirm('¿Desactivar el guardado y borrar los turnos guardados? Para recuperar los originales tendrás que importar el Word de nuevo.' + warning)) return;
  if (await removeAgenda()) {
    if (state.profile.selected) calculate();
    status('Guardado desactivado. Se han borrado los turnos guardados.', true);
    window.scrollTo(0, 0);
  }
};
$('erase').onclick = async () => {
  if (!confirm('¿Borrar la agenda local, el perfil, los horarios personalizados y los festivos? Tendrás que configurar Saniturn de nuevo.' + lossWarning())) return;
  if (!await removeAgenda(true)) return;
  try {
    for (const key of [storageKeys.profile, storageKeys.settings]) localStorage.removeItem(key);
    location.reload();
  } catch {
    status('Agenda borrada. No se pudieron eliminar las preferencias del navegador.');
    window.scrollTo(0, 0);
  }
};

function updateProfile() {
  const { selected, preferred } = state.profile;
  const setup = !preferred;
  $('setup').hidden = !setup;
  for (const node of document.querySelectorAll('header, nav, main')) node.hidden = setup;
  $('welcome').hidden = !!state.document.parsed;
  $('identity').hidden = !state.document.parsed;
  const temporary = storage.temporarySheet || (selected && selected !== preferred);
  $('greeting').textContent = temporary ? (selected ? 'Turnos de ' + selected : 'Consulta temporal') : 'Hola, ' + preferred;
  updateStorage();
  const available = preferred && [...$('name').options].some(o => o.value === preferred);
  $('habitual').textContent = preferred || 'Sin confirmar';
  $('remember').disabled = !selected || selected === preferred;
  $('forget').hidden = !preferred;
  $('temporary').hidden = !temporary;
  $('temporaryText').textContent = 'Consulta temporal · ' + selected + ' · Solo lectura';
  if (!selected) $('temporaryText').textContent = 'Hoja temporal · Tu agenda guardada sigue intacta';
  $('back').hidden = !available && !storage.temporarySheet;
  $('scope').textContent = !selected ? 'Sin selección' : temporary ? 'Consulta temporal · ' + selected : 'Mis turnos';
  $('export').disabled = !selected;
  for (const id of ['result', 'agendaContent', 'homeContent', 'openAgenda', 'importNew']) $(id).hidden = !selected;
  $('empty').hidden = !!selected || state.screen === 'ajustes';
  if (state.document.parsed) {
    $('emptyTitle').textContent = 'Elige un profesional';
    $('emptyText').textContent = 'Selecciona un nombre en la cabecera para consultar la hoja activa.';
    $('start').textContent = 'Importar nueva hoja';
  }
}

function consult(name) {
  state.profile.selected = name;
  $('name').value = name;
  if (name) calculate();
  else {
    state.schedule = { originals: [], events: [] };
    $('daydetail').replaceChildren();
    renderDeleted();
  }
  updateProfile();
}

async function setPreferred(name) {
  const warning = storage.revision ? ' Se borrará la agenda guardada y se desactivará el guardado.' : '';
  if (!confirm((name ? '¿Confirmas a ' + name + ' como tu profesional habitual en este dispositivo?'
    : '¿Olvidar el profesional habitual en este dispositivo?') + warning + lossWarning())) return;
  if (storage.revision && !await removeAgenda()) return;
  state.changes = emptyChanges();
  storage.offered = false;
  $('consent').checked = false;
  savePreferred(name);
  if (state.profile.selected) calculate();
}

function savePreferred(name) {
  try {
    if (name) localStorage.setItem(storageKeys.profile, name);
    else localStorage.removeItem(storageKeys.profile);
    status(name ? 'Profesional habitual guardado.' : 'Preferencia eliminada.', true);
  } catch {
    status('No se pudo guardar la preferencia. Solo se aplica a esta sesión.');
  }
  state.profile.preferred = name;
  $('search').value = '';
  if (!name) filterPeople();
  else $('people').replaceChildren();
  updateProfile();
}

$('name').onchange = () => consult($('name').value);
$('remember').onclick = () => setPreferred(state.profile.selected);
$('forget').onclick = () => setPreferred('');
$('back').onclick = async () => {
  if (!storage.temporarySheet) return consult(state.profile.preferred);
  document.body.inert = true;
  await restoreAgenda();
  document.body.inert = false;
  navigate(true);
};

function filterPeople() {
  const query = norm($('search').value);
  const names = [...$('name').options].map(o => o.value).filter(n => n && n.includes(query));
  $('people').replaceChildren(new Option(names.length ? 'Selecciona tu nombre' : 'Sin coincidencias', ''),
    ...names.map(n => new Option(n, n)));
  $('begin').disabled = true;
}

$('search').oninput = filterPeople;
$('people').onchange = () => { $('begin').disabled = !$('people').value; };
$('begin').onclick = async () => {
  const name = $('people').value;
  if (!name) return;
  storage.offered = true;
  savePreferred(name);
  consult(name);
  if ($('consent').checked) await enableStorage();
  history.replaceState(null, '', '#inicio');
  navigate(true);
};
for (const id of ['start', 'importNew', 'importSettings', 'importFirst', 'another'])
  $(id).onclick = () => $('file').click();

function coverageText(parsed) {
  return shortDate.formatRange(date(parsed.dates[0]), date(parsed.dates.at(-1))) + ' · '
    + (parsed.dates.length === 1 ? '1 día cubierto' : parsed.dates.length + ' días cubiertos');
}

function activateSheet(parsed, names, selected, temporary = false) {
  storage.temporarySheet = temporary;
  state.document.parsed = parsed;
  const today = madridDay();
  state.agenda = { visibleMonth: (parsed.dates.includes(today) ? today : parsed.dates[0]).slice(0, 7), selectedDay: '' };
  state.filters.period = 'all';
  $('name').replaceChildren(new Option('Selecciona profesional', ''), ...names.map(n => new Option(n, n)));
  $('name').disabled = false;
  $('coverage').textContent = coverageText(parsed);
  $('homeCoverage').textContent = $('coverage').textContent;
  $('search').value = '';
  if (!state.profile.preferred) filterPeople();
  else $('people').replaceChildren();
  consult(selected);
}

// Una lectura fallida no debe invalidar la hoja que sigue visible.
$('file').onchange = async () => {
  const f = $('file').files[0];
  if (!f) return;
  document.body.inert = true;
  $('file').disabled = true;
  try {
    if (f.size > 15000000) throw Error('Archivo demasiado grande');
    status('Leyendo documento…');
    const parsed = parse(await unzipDoc(await f.arrayBuffer()), f.name);
    const names = [...new Set(parsed.assignments.map(a => a.name))].sort();
    if (!names.length) throw Error('No se encontraron profesionales en esta hoja.');
    const { preferred } = state.profile;
    // Evitar autoselección si varias grafías difieren solo en espacios o puntuación.
    const compact = n => n.replace(/[^\p{L}\p{N}]/gu, '');
    const key = compact(preferred);
    const matches = key ? names.filter(n => compact(n) === key) : [];
    const selected = matches.length === 1 && matches[0] === preferred ? preferred : '';
    const reason = !preferred || selected ? '' : matches.length > 1
      ? 'Hay varias coincidencias posibles. ' : 'No se encontró el habitual exacto. ';
    const warning = parsed.excluded ? 'Semanas excluidas por fechas sin confirmar: ' + parsed.excluded + '. ' : '';
    let message = reason + (!preferred ? '' : selected ? 'Hoja cargada.' : 'Selecciona un profesional en la cabecera.');
    const temporary = !!storage.revision && !selected;
    if (storage.revision || changeCount()) {
      const action = !temporary ? 'La nueva planificación sustituirá a tu agenda.' + lossWarning() + ' ¿Continuar?'
        : reason + '¿Consultar la hoja temporalmente sin sustituir la agenda guardada?';
      const issues = parsed.notes.length ? 'Avisos de la hoja: ' + parsed.notes.length + '. ' : '';
      if (!confirm(coverageText(parsed) + '\n' + warning + issues + action)) {
        status('Importación cancelada. Se conserva la hoja anterior.', true);
        return;
      }
      if (selected && storage.revision) {
        await persist(parsed, emptyChanges());
        message = 'Nueva agenda guardada en este dispositivo.';
      }
    }
    if (!temporary) state.changes = emptyChanges();
    activateSheet(parsed, names, selected, temporary);
    status(warning + message, !warning && !reason);
    window.scrollTo(0, 0);
  } catch (e) {
    window.scrollTo(0, 0);
    status(e.message + (state.document.parsed ? ' Se conserva la hoja anterior.' : ''));
  } finally {
    $('file').value = '';
    $('file').disabled = false;
    document.body.inert = false;
    if (!$('setup').hidden && !$('identity').hidden) $('search').focus();
  }
};

// Convertir la hora de Madrid a UTC únicamente para la exportación ICS.
function utc(day, time) {
  const target = Date.parse(day + 'T' + time + 'Z');
  let guess = target;
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  });
  for (let i = 0; i < 3; i++) {
    const p = Object.fromEntries(f.formatToParts(new Date(guess)).map(x => [x.type, x.value]));
    guess += target - Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}Z`)
  }
  return new Date(guess).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z/, 'Z')
}

const esc = s => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, '\\$&');

// El límite de 75 octetos incluye el espacio inicial de las líneas de continuación.
function fold(s) {
  let out = '', part = '';
  for (const c of s) {
    if (new TextEncoder().encode(part + c).length > 75) {
      out += part + '\r\n';
      part = ' '
    }
    part += c
  }
  return out + part
}

function ics(es, now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z/, 'Z'),
    a = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Mis turnos//ES', 'CALSCALE:GREGORIAN'];
  for (const e of es) {
    a.push(
      'BEGIN:VEVENT',
      'UID:' + encodeURIComponent(e.id) + '@mis-turnos.local',
      'DTSTAMP:' + stamp,
      'SUMMARY:' + esc(e.label + (e.mark ? ' (' + e.mark + ')' : '')),
      'LOCATION:' + esc(e.label)
    );
    if (e.start)
      a.push('DTSTART:' + utc(e.day, e.start), 'DTEND:' + utc(e.endDay, e.end));
    else
      a.push(
        'DTSTART;VALUE=DATE:' + e.day.replaceAll('-', ''),
        'DTEND;VALUE=DATE:' + add(e.day, 1).replaceAll('-', ''),
        'TRANSP:TRANSPARENT',
        'DESCRIPTION:Horario pendiente de confirmar'
      );
    a.push('END:VEVENT')
  }
  return a.concat('END:VCALENDAR').map(fold).join('\r\n') + '\r\n'
}

function prepareExport(items, professional) {
  return {
    conflicts: items.filter(e => e.marks.size > 1).length,
    hasPending: items.some(e => !e.start),
    filename: items.length
      ? 'Turnos_' + professional.replace(/[^\p{L}\p{N}]+/gu, '_') + '_' + items[0].day + '.ics'
      : null
  };
}

function exportItems() {
  return eventsForPeriod(state.schedule.events, $('exportPeriod').value);
}

function previewExport() {
  const items = exportItems();
  const metrics = eventMetrics(items);
  $('exportSummary').textContent = metrics.count + ' turnos · ' + fmt(metrics.hours) + ' h conocidas';
  $('exportWarnings').replaceChildren(...warningsFor(items));
  $('download').disabled = !items.length;
}

$('export').onclick = () => {
  $('exportName').textContent = 'Profesional · ' + state.profile.selected;
  fillPeriods($('exportPeriod'), state.agenda.visibleMonth);
  previewExport();
  $('exportPanel').showModal();
};
$('close').onclick = () => $('exportPanel').close();
$('exportPeriod').onchange = previewExport;
$('download').onclick = () => {
  const shown = exportItems();
  const { selected, preferred } = state.profile;
  const { conflicts, hasPending, filename } = prepareExport(shown, selected);
  if (!filename) return;
  if ((storage.temporarySheet || selected !== preferred) && !confirm('¿Exportar los turnos de ' + selected + '? Es una consulta temporal.')) return;
  if (conflicts && !confirm('Turnos con marcas distintas: ' + conflicts
    + '. Solo se exportará la última asignación de cada turno afectado. ¿Continuar?'))
    return;
  if (hasPending && !confirm('Hay turnos sin horario. Se exportarán como eventos de día completo. ¿Continuar?'))
    return;
  const url = URL.createObjectURL(new Blob([ics(shown)], { type: 'text/calendar;charset=utf-8' })),
    a = el('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000)
};

function navigate(focus) {
  const target = location.hash.slice(1);
  const links = [...document.querySelectorAll('nav a')];
  state.screen = links.some(a => a.hash === location.hash) ? target : 'inicio';
  if ($('editor').open) $('editor').close();
  if ($('exportPanel').open) $('exportPanel').close();
  for (const a of links) {
    const id = a.hash.slice(1);
    $(id).hidden = id !== state.screen;
    if (id === state.screen) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  updateProfile();
  if (state.screen === 'inicio') renderHome();
  if (focus) {
    $(state.screen).querySelector('h1').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}
window.addEventListener('hashchange', () => navigate(true));
const ready = restoreAgenda().then(() => {
  if (!state.document.parsed && state.profile.preferred) history.replaceState(null, '', '#inicio');
  navigate(false);
});
setInterval(() => {
  if (!document.hidden && state.screen === 'inicio') renderHome();
}, 60000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && state.screen === 'inicio') renderHome();
});

// Registro de la PWA cuando se sirve desde un origen compatible.
if ('serviceWorker' in navigator && location.protocol !== 'file:')
  navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(() => {
    $('offline').textContent = 'Recursos disponibles sin conexión'
  }).catch(() => {
    $('offline').textContent = 'No se pudo preparar el modo sin conexión'
  });
