'use strict';
(async () => {
  // Read the same results from the v1.3 globals or the shared state.
  const current = {
    get parsed() { return baseline ? parsed : state.document.parsed; },
    get events() { return baseline ? events : state.schedule.events; },
    get covered() { return baseline ? covered : state.document.parsed.dates; },
    get shown() { return baseline ? shown : visibleEvents(); }
  };
  const report = [];
  let failures = 0;
  let passed = 0;
  let reproduced = 0;
  function check(label, actual, expected, issue = '') {
    const pass = JSON.stringify(actual) === JSON.stringify(expected);
    if (!pass) failures++;
    else if (issue) reproduced++;
    else passed++;
    const status = !pass ? 'ERROR' : issue ? 'REPRODUCIDO ' + issue : 'OK';
    report.push(status + ' ' + label + ' ' + JSON.stringify(actual)
      + (pass ? '' : ' esperado ' + JSON.stringify(expected)));
  }
  function select(id, value) {
    $(id).value = value;
    $(id).onchange();
  }
  async function importSample(key) {
    const bytes = Uint8Array.from(atob(samples[key]), c => c.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], key + '.docx'));
    $('file').files = transfer.files;
    await $('file').onchange();
  }
  async function load(key, reject = false) {
    const previous = current.parsed;
    await importSample(key);
    if (reject) {
      check(key + ' no sustituye la hoja',
        [current.parsed === previous, $('export').disabled === !state.profile.selected, $('status').textContent.includes('confirmar')],
        [true, true, true]);
      return;
    }
    if (!current.parsed) throw Error(key + ' ' + $('status').textContent);
    select('name', 'TEST-01');
    select('period', 'all');
  }
  const metrics = () => [...$('stats').querySelectorAll('strong')].map(e => e.textContent);
  const unfold = data => data.replace(/\r\n /g, '');
  // Exercise the real export handler without writing a calendar to disk.
  function confirmAction(id, accept) {
    const original = window.confirm;
    let message = '';
    try {
      window.confirm = text => { message = text; return accept; };
      $(id).click();
      return message;
    } finally { window.confirm = original; }
  }
  let lastPrompt;
  function exportAttempt(accept, period = state.filters.period) {
    const prompts = [];
    let clicks = 0;
    const confirm = window.confirm, click = HTMLAnchorElement.prototype.click;
    try {
      window.confirm = message => { prompts.push(message); return accept; };
      HTMLAnchorElement.prototype.click = () => { clicks++; };
      $('export').click();
      select('exportPeriod', period);
      $('download').click();
      lastPrompt = prompts[0];
      return [prompts.length, prompts.some(s => s.includes('marcas distintas')), clicks];
    } finally {
      if ($('exportPanel').open) $('exportPanel').close();
      window.confirm = confirm;
      HTMLAnchorElement.prototype.click = click;
    }
  }
  try {
    if (!baseline) await ready;
    if (!baseline) {
      const expected = '01-01 01-06 03-19 03-25 03-26 05-01 05-15 08-16 10-12 11-01 11-09 12-06 12-08 12-25'
        .split(' ').map(value => '2027-' + value);
      const old = '01-01 01-06 04-02 04-03 05-01 05-02 05-15 08-15 10-12 11-02 11-09 12-07 12-08 12-25'
        .split(' ').map(value => '2026-' + value);
      check('calendario Madrid capital 2026 y 2027', $('holidays').value.split('\n'), [...old, ...expected]);
      const calendar = new Set(initialHolidays.split('\n'));
      const nightEnding = end => scheduleEvent({day: add(end, -1), label: 'CIP-HOSPIT NOCHE', mark: ''}, defaults, calendar);
      for (const end of expected) {
        const e = nightEnding(end);
        check('noche que finaliza en festivo ' + end, [e.start, e.endDay, e.end, e.hours], ['22:00', end, '09:00', 11]);
      }
      check('fin laborable tras la Almudena', nightEnding('2027-11-10').end, '08:30');
      check('fin en sábado, domingo y lunes ordinario', ['2027-05-22','2027-05-23','2027-05-24']
        .map(date => nightEnding(date).end), ['09:00','09:00','08:30']);
      const item = buildEvents([{name:'TEST-01',day:'2027-11-08',label:'CIP-HOSPIT NOCHE',mark:''}],
        'TEST-01', defaults, initialHolidays);
      check('aviso solo para calendario incompleto', [eventWarnings(item, [], initialHolidays),
        eventWarnings(item, [], previousHolidays)], [[], ['Revisa festivos del año 2027']]);
      localStorage.setItem(storageKeys.settings, JSON.stringify({holidays: previousHolidays}));
      check('actualizar lista antigua intacta', readPreferences().settings.holidays, initialHolidays);
      const custom = previousHolidays + '\n2027-02-11';
      localStorage.setItem(storageKeys.settings, JSON.stringify({holidays: custom}));
      check('respetar lista personalizada', readPreferences().settings.holidays, custom);
    }
    // Synthetic holiday list for the original regression cases.
    $('holidays').value = '2026-12-31';
    $('save').click();
    if (!baseline) {
      check('bienvenida sin navegación', [$('welcome').hidden, $('setup').hidden,
        document.querySelector('nav').hidden], [false, false, true]);
      let requests = 0;
      $('file').onclick = e => { e.preventDefault(); requests++; };
      $('importFirst').click();
      check('importación directa de bienvenida', requests, 1);
      localStorage.setItem('turnos-name', 'TEST-02');
      check('preferencia histórica sin confirmar', initialState().profile.preferred, '');
      await importSample('invalido');
      check('primera importación inválida', [current.parsed, $('export').disabled], [null, true]);
    }
    await load('cruce');
    if (!baseline) {
      confirmAction('remember', false);
      check('rechazar perfil', state.profile.preferred, '');
      check('selección inicial sin confirmar', [$('identity').hidden, $('begin').disabled,
        $('people').options.length], [false, true, 3]);
      $('search').value = 'test-01';
      $('search').oninput();
      check('buscar profesional', $('people').options.length, 2);
      select('people', 'TEST-01');
      $('begin').click();
      check('Inicio personalizado', [state.screen, $('setup').hidden, $('greeting').textContent,
        $('homeCoverage').textContent.includes('14 días')], ['inicio', true, 'Hola, TEST-01', true]);
      let opened = false;
      $('file').onclick = e => { e.preventDefault(); opened = true; };
      $('importNew').click();
      $('file').onclick = null;
      check('nueva importación desde Inicio', opened, true);
      check('confirmar perfil', [initialState().profile.preferred, $('scope').textContent], ['TEST-01', 'Mis turnos']);
      if (state.agenda.visibleMonth === '2026-12') $('next').click();
    }
    check('cobertura parcial', [current.covered.length, current.covered[0], current.covered.at(-1)],
      [14, '2026-12-28', '2027-01-10']);
    check('métricas', metrics(), ['8', '64,5 h', '7', '1']);
    check('horarios y marcas', current.events.map(e => [e.mark, e.start, e.end, e.hours]), [
      ['', '08:30', '15:00', 6.5], ['', '08:30', '15:00', 6.5],
      ['P', '15:00', '22:00', 7], ['', '22:00', '09:00', 11],
      ['', undefined, undefined, null], ['', '22:00', '09:00', 11],
      ['R', '09:00', '21:00', 12], ['', '22:00', '08:30', 10.5]
    ]);
    check('noches por fecha de fin', current.events.filter(e => e.type === 'Noche').map(e => e.endDay),
      ['2026-12-31', '2027-01-02', '2027-01-04']);
    const warnings = $('warnings').textContent;
    check('solapamiento y pendiente', [warnings.includes('Solapamiento: 2026-12-28'),
      warnings.includes('Horario pendiente: 2026-12-31')], [true, true]);
    check('donut horas', $('bars').querySelector('.chart-total').textContent, '64,5 h');
    select('chartMode', 'count');
    check('donut turnos y porcentaje', [$('bars').querySelector('.chart-total').textContent,
      $('bars').textContent.includes('37,5 %')], ['8', true]);
    check('desglose servicio', $('services').textContent.includes('CIP-HOSPIT NOCHE3 turnos · 32,5 h'), true);
    const raw = ics(current.shown), calendarText = unfold(raw);
    check('ICS eventos y líneas', [calendarText.match(/BEGIN:VEVENT/g).length,
      raw.split('\r\n').every(l => new TextEncoder().encode(l).length <= 75),
      raw.endsWith('END:VCALENDAR\r\n')], [8, true, true]);
    check('ICS pendiente v1.3', calendarText.includes('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101\r\nTRANSP:TRANSPARENT'), true);
    const uid = 'UID:TEST-01%7C2027-01-02%7CHOSPITAL%20TARDE%7CR@mis-turnos.local';
    check('UID refuerzo', calendarText.includes(uid), true);
    select('period', '2026-12');
    check('diciembre', metrics(), ['5', '31 h', '4', '1']);
    check('ICS diciembre', ics(current.shown).match(/BEGIN:VEVENT/g).length, 5);
    select('period', '2027-01');
    check('enero', metrics(), ['3', '33,5 h', '3', '0']);
    check('UID estable y UTC enero', [unfold(ics(current.shown)).includes(uid),
      ics(current.shown).includes('DTSTART:20270103T210000Z\r\nDTEND:20270104T073000Z')], [true, true]);
    for (const [day, expected] of [[4, 'Sin turno asignado'], [11, 'No cubierto por la hoja']]) {
      $('calendar').querySelectorAll('button')[day - 1].click();
      check('día ' + day, baseline ? $('daydetail').textContent.split(': ')[1] : $('daydetail').querySelector('p').textContent, expected);
    }
    select('name', 'TEST-02');
    check('cambio de profesional y filtro', [current.events.length, current.shown.length, current.shown[0].day,
      current.events.every(e => e.name === 'TEST-02')], [2, 1, '2027-01-04', true]);
    if (!baseline) {
      check('consulta temporal', [state.profile.preferred, $('temporary').hidden, $('back').hidden],
        ['TEST-01', false, false]);
      check('cancelar exportación ajena', exportAttempt(false), [1, false, 0]);
      check('identificación al exportar', lastPrompt.includes('TEST-02'), true);
      $('back').click();
      check('regreso al habitual', [state.profile.selected, $('temporary').hidden], ['TEST-01', true]);
      $('prev').click();
      $('calendar').querySelectorAll('button')[27].click();
      check('dos turnos en detalle', [$('daydetail').querySelectorAll('.shift').length,
        $('daydetail').textContent.includes('Solapamiento')], [2, true]);
      await importSample('combinadas');
      check('INC-003 limpia día al sustituir', [state.agenda.selectedDay, state.agenda.visibleMonth,
        $('daydetail').textContent.includes('2026')], ['', '2027-02', false]);
    }
    await load('combinadas');
    check('mes completo', [current.covered.length, current.covered[0], current.covered.at(-1)], [28, '2027-02-01', '2027-02-28']);
    check('vertical', current.events.map(e => e.label), ['PLANTA NEO', 'PLANTA NEO']);
    select('name', 'TEST-02');
    check('horizontal', current.events.map(e => e.day), ['2027-02-01', '2027-02-02']);
    for (const [key, start, end] of [['verano', '20260328T210000Z', '20260329T070000Z'],
                                      ['invierno', '20261024T200000Z', '20261025T080000Z']]) {
      await load(key);
      check(key + ' nominal y UTC', [current.events[0].hours,
        ics(current.events).includes('DTSTART:' + start + '\r\nDTEND:' + end)], [11, true]);
    }
    await load('ambiguo');
    if (baseline) check('marzo sin mes en cabecera', current.events[0].day, '2026-02-28', 'INC-001');
    else check('marzo sin mes en cabecera', [current.events[0].day, current.covered[0], current.covered.at(-1),
      ics(current.events).includes('DTSTART:20260328T210000Z')], ['2026-03-28', '2026-03-23', '2026-03-29', true]);
    await load('servicios');
    check('servicios y variante pendiente', current.events.map(e => e.start ? e.start + '-' + e.end : null),
      ['08:30-15:00', '15:00-22:00', '15:00-21:00', '08:00-15:00', '15:00-21:00', '16:00-23:00', null]);
    await load('duplicado');
    if (baseline) check('colisión sin aviso', [current.parsed.assignments.length, current.events.length,
      current.events[0].mark, $('warnings').textContent], [2, 1, 'P', ''], 'INC-002');
    if (!baseline) {
      const notices = () => $('warnings').textContent;
      const uids = () => unfold(ics(current.shown)).match(/^UID:.*$/gm) || [];
      check('colisión conserva última marca y UID', [current.events.length, current.events[0].mark,
        notices().includes('marcas distintas'), notices().includes('sin marca'), notices().includes('(P)'), uids()],
        [1, 'P', true, true, true, ['UID:TEST-01%7C2027-02-01%7CHOSPITAL%20TARDE%7C@mis-turnos.local']]);
      check('cancelar por colisión', exportAttempt(false), [1, true, 0]);
      check('aceptar tras aviso', exportAttempt(true), [1, true, 1]);
      await load('repetidos');
      check('dos y tres repeticiones exactas', [metrics(), uids().length, $('warnings').children.length,
        notices().includes('2 veces'), notices().includes('3 veces'), notices().includes('(P)')],
        [['2', '14 h', '2', '0'], 2, 2, true, true, true]);
      check('repeticiones sin colisión', exportAttempt(false), [0, false, 1]);
      await load('variantes');
      select('period', '2026-04');
      check('orden inverso y filtro abril', [current.shown[0].mark, notices().includes('marcas distintas'),
        notices().includes('2026-05-01'), uids().length], ['', true, false, 1]);
      select('name', 'TEST-02');
      check('aislamiento del profesional', [notices(), exportAttempt(false)], ['', [1, false, 0]]);
      select('name', 'TEST-01');
      select('period', '2026-05');
      check('mayo excluye la colisión de abril', [notices().includes('2026-05-01'),
        notices().includes('2026-04-27'), exportAttempt(false)], [true, false, [0, false, 1]]);
      await load('multiples');
      check('R separado, servicios consecutivos y solapamiento', [metrics(), new Set(uids()).size,
        $('warnings').children.length, notices().includes('Solapamiento: 2026-04-06')],
        [['4', '32,5 h', '2', '2'], 4, 1, true]);
      await load('mixto');
      check('repetición y marcas distintas en un turno sin horario', [notices().includes('sin marca × 2'),
        notices().includes('(P) × 1'), notices().includes('Horario pendiente'), exportAttempt(true)],
        [true, true, true, [2, true, 1]]);
      for (const [key, count, first, last, day] of [
        ['inicio', 7, '2026-03-30', '2026-04-05', '2026-03-30'],
        ['fin', 7, '2026-04-27', '2026-05-03', '2026-05-03'],
        ['bisiesto', 7, '2024-02-26', '2024-03-03', '2024-02-29'],
        ['parcial', 5, '2026-03-24', '2026-03-28', '2026-03-28'],
        ['continuas', 28, '2026-03-02', '2026-03-29', '2026-03-02'],
        ['salto', 14, '2026-04-06', '2026-04-26', '2026-04-06']
      ]) {
        await load(key);
        check(key, [current.covered.length, current.covered[0], current.covered.at(-1), current.events[0].day],
          [count, first, last, day]);
      }
      check('salto con aviso', $('warnings').textContent.includes('Salto de fechas'), true);
      for (const key of ['contradiccion', 'incierto', 'desorden']) {
        await load(key);
        check(key + ' excluido de cobertura, resumen e ICS', [current.covered.length, metrics()[0],
          (ics(current.shown).match(/BEGIN:VEVENT/g) || []).length, $('warnings').textContent.includes('confirmar')],
          [7, '1', 1, true]);
      }
      await load('invalido', true);
      await load('sinfecha', true);
      await load('columna', true);
      await load('otroano', true);
      await load('recuperar');
      check('semanas válidas antes y después de la excluida',
        [current.events.map(e => e.day), current.covered.length, $('status').textContent.includes('sin confirmar: 1')],
        [['2026-04-06', '2026-04-20'], 14, true]);

      // Independent inputs: the form still shows the previous document.
      const shift = (day, label, mark = '', name = 'TEST-03') =>
        Object.freeze({ day, label, mark, name });
      const assignments = Object.freeze([
        shift('2026-06-01', 'PENDIENTE'),
        shift('2026-05-31', 'CIP-HOSPIT NOCHE'),
        shift('2026-06-01', 'PRUEBA'),
        shift('2026-06-01', 'PRUEBA', 'P'),
        shift('2026-06-01', 'PRUEBA', '', 'TEST-04')
      ]);
      const config = Object.freeze({
        'NOCHE FESTIVA': Object.freeze(['22:00', '09:00']),
        PRUEBA: Object.freeze(['08:30', '10:00'])
      });
      const all = buildEvents(assignments, 'test-03', config, '2026-06-01');
      const june = eventsForPeriod(all, '2026-06');
      check('configuración independiente y noche festiva', [all.length, all[0].endDay, all[0].hours,
        eventsForDay(all, '2026-06-01').length, june.length], [3, '2026-06-01', 11, 2, 2]);
      check('última marca y recuentos locales', [june[1].mark, [...june[1].marks]],
        ['P', [['', 1], ['P', 1]]]);
      check('métricas con horario pendiente', eventMetrics(june),
        { count: 2, hours: 1.5, unknown: 1, days: 1, multiple: 1 });
      check('solapamiento entre meses', [findOverlaps(all).length, findOverlaps(june).length], [1, 0]);
      check('límites contiguos sin solapamiento',
        findOverlaps([all[0], { ...june[1], start: '09:00' }]).length, 0);
      check('avisos del documento y del filtro', eventWarnings(june, Object.freeze(['Aviso']), '')
        .map(w => w.split(' ')[0]), ['Aviso', 'Horario', '2026-06-01']);
      const chart = breakdownData(all, 'count');
      check('porcentajes y desglose', [chart.total, chart.data[2].percent, chart.unknown,
        chart.services.map(s => s.label)], [3, 33.3, 1, ['CIP-HOSPIT NOCHE', 'PENDIENTE', 'PRUEBA']]);
      check('sin horas conocidas', breakdownData([june[0]], 'hours').data.every(d => d.percent === null), true);
      check('preparación de exportación', prepareExport(june, 'TEST-03'),
        { conflicts: 1, hasPending: true, filename: 'Turnos_TEST_03_2026-06-01.ics' });
      const fixed = new Date('2026-01-01T12:00:00Z');
      check('ICS reproducible y sin cambios en el formulario',
        [ics(all, fixed) === ics(all, fixed), ics(all, fixed).includes('DTSTAMP:20260101T120000Z'),
          current.events.map(e => e.day)], [true, true, ['2026-04-06', '2026-04-20']]);
    }
    if (!baseline) {
      confirmAction('forget', true);
      const blank = initialState();
      check('inicio sin hoja ni selección', [blank.document.parsed, blank.profile.selected,
        blank.schedule.events.length, blank.filters.period], [null, '', 0, 'all']);
      select('name', '');
      check('deselección', [state.profile.selected, state.profile.preferred,
        visibleEvents().length, $('result').hidden], ['', '', 0, true]);
      await importSample('cruce');
      check('importación sin preferencia', [current.covered.length, state.profile.selected,
        $('name').disabled, $('result').hidden], [14, '', false, true]);
      select('name', 'TEST-01');
      confirmAction('remember', true);
      if (state.agenda.visibleMonth === '2027-01') $('prev').click();
      const full = current.events;
      select('period', '2026-12');
      check('filtrar conserva la colección completa', [current.events === full, full.length,
        current.shown.length, state.agenda.visibleMonth, $('next').disabled], [true, 8, 5, '2026-12', false]);
      select('period', 'all');
      $('calendar').querySelectorAll('button')[27].click();
      check('selección de día', [state.agenda.selectedDay, $('daydetail').textContent.includes('28 de diciembre')],
        ['2026-12-28', true]);
      $('next').click();
      check('avanzar al año siguiente', [state.agenda.visibleMonth, state.agenda.selectedDay,
        $('daydetail').querySelectorAll('.shift').length, state.filters.period], ['2027-01', '', 0, 'all']);
      $('prev').click();
      check('retroceder de enero a diciembre', state.agenda.visibleMonth, '2026-12');
      $('next').click();
      select('period', '2027-01');
      select('name', 'TEST-02');
      check('cambio de selección con filtro', [state.filters.period, state.profile.selected,
        current.events.length, current.shown.length, $('list').children.length], ['2027-01', 'TEST-02', 2, 1, 1]);
      // Capture the Blob passed to the browser without downloading it.
      const create = URL.createObjectURL;
      let exported;
      try {
        URL.createObjectURL = blob => { exported = blob; return create.call(URL, blob); };
        exportAttempt(true);
      } finally {
        URL.createObjectURL = create;
      }
      const text = unfold(await exported.text());
      check('ICS de la selección visible', [text.match(/BEGIN:VEVENT/g).length,
        text.includes('UID:TEST-02%7C2027-01-04%7CCONSULTA%20MANANA%7C@mis-turnos.local'),
        $('list').textContent.includes(shortDate.format(date('2027-01-04')))], [1, true, true]);
      check('consulta no modifica preferencia', initialState().profile.preferred, 'TEST-01');
      confirmAction('remember', true);
      await importSample('servicios');
      check('preferencia ausente en la hoja', [state.profile.preferred, state.profile.selected,
        current.events.length, $('result').hidden], ['TEST-02', '', 0, true]);
      await importSample('cruce');
      check('recuperación automática de selección', [state.profile.selected, $('name').value,
        $('result').hidden], ['TEST-02', 'TEST-02', false]);
      select('name', 'TEST-01');
      select('period', '2026-12');
      confirmAction('remember', true);
      const night = () => current.shown.find(e => e.day === '2026-12-30');
      const originalId = night().id;
      $('holidays').value = '';
      $('save').click();
      check('recalcular festivos', [night().end, night().hours, night().id === originalId,
        state.filters.period], ['08:30', 10.5, true, '2026-12']);
      const end = $('rules').querySelector('[data-key="CIP-HOSPIT NOCHE"][data-index="1"]');
      end.value = '08:00';
      $('save').click();
      check('cambiar horario sin cambiar UID', [night().end, night().hours, night().id === originalId,
        metrics()[1]], ['08:00', 10, true, '30 h']);
      const restored = initialState();
      check('recuperar preferencias sin activar perfil', [restored.profile.preferred, restored.profile.selected,
        restored.settings.holidays, restored.settings.rules['CIP-HOSPIT NOCHE'][1]],
        ['TEST-01', '', '', '08:00']);
      const old = current.parsed;
      await importSample('invalido');
      check('importación fallida mantiene agenda', [current.parsed === old, current.events.length,
        state.profile.selected, $('result').hidden, $('export').disabled], [true, 8, 'TEST-01', false, false]);
      await importSample('combinadas');
      check('recuperación tras error y periodo incompatible', [state.filters.period, state.agenda.visibleMonth,
        current.events.length, $('result').hidden], ['all', '2027-02', 2, false]);
      await importSample('cruce');
      if (state.agenda.visibleMonth === '2027-01') $('prev').click();
      $('calendar').querySelectorAll('button')[29].click();
      check('noche con final al día siguiente', $('daydetail').textContent.includes('día siguiente'), true);
      select('period', '2026-12');
      $('export').click();
      check('diálogo de exportación', [$('exportPanel').open, $('exportName').textContent,
        $('exportPeriod').value], [true, 'Profesional · TEST-01', '2026-12']);
      select('exportPeriod', '2027-01');
      check('resumen independiente de estadísticas', [$('exportSummary').textContent,
        state.filters.period, exportItems().length], ['3 turnos · 33 h conocidas', '2026-12', 3]);
      $('close').click();
      const before = JSON.stringify(state.agenda);
      for (const screen of ['agenda', 'estadisticas', 'ajustes', 'inicio', 'agenda']) {
        history.replaceState(null, '', '#' + screen);
        navigate(true);
        check('navegar a ' + screen, [$(screen).hidden, document.activeElement.tagName,
          document.querySelector('nav [aria-current]').hash, JSON.stringify(state.agenda) === before,
          state.filters.period], [false, 'H1', '#' + screen, true, '2026-12']);
      }
      $('today').click();
      check('hoy en Madrid', state.agenda.selectedDay, madridDay());
      check('sin cambio de perfil tras navegar', state.profile.selected, 'TEST-01');
      renderHome(new Date('2027-01-02T03:00:00Z'));
      check('Inicio incluye noche en curso y siguiente fuera del filtro',
        ['En curso', 'CIP-HOSPIT NOCHE', 'Próximo turno', 'HOSPITAL TARDE (R)']
          .every(t => $('upcoming').textContent.includes(t)), true);
      renderHome(new Date('2026-12-31T12:00:00Z'));
      check('próximo turno mañana en Madrid', $('upcoming').querySelector('.nextShift p').textContent, 'Mañana');
      renderHome(new Date('2026-12-31T23:30:00Z'));
      check('cambio de día en Madrid', $('upcoming').querySelector('.nextShift p').textContent, 'Hoy');
      check('periodos de Inicio y Estadísticas independientes', [$('homePeriod').textContent.includes('2027'),
        $('statsPeriod').textContent], [true, 'diciembre de 2026']);
      const outside = $('calendar').querySelector('.outside');
      check('día sin cobertura legible y accesible', [outside.getAttribute('aria-label').includes('Sin cobertura'),
        getComputedStyle(outside.querySelector('.number')).textDecorationLine, outside.getAttribute('aria-controls')],
        [true, 'none', 'daydetail']);
      check('indicador de sesión sin guardado', $('localState').textContent, 'Solo esta sesión');
      await importSample('perfiles');
      check('coincidencias ambiguas sin selección automática', [state.profile.selected, state.profile.preferred,
        $('status').textContent.includes('coincidencias'), $('export').disabled], ['', 'TEST-01', true, true]);
      select('name', 'TEST 01');
      check('elección explícita tras ambigüedad', [current.events.length, current.events[0].day,
        state.profile.preferred], [1, '2026-04-07', 'TEST-01']);
      check('sin persistencia al rechazar el guardado', [!!await agendaRecord('read'), $('consent').checked], [false, false]);
      await importSample('cruce');
      const fixedTime = new Date('2026-01-01T12:00:00Z');
      const beforeSave = ics(current.events, fixedTime);
      await $('toggleStorage').onclick();
      check('indicador y confirmación accesible de guardado local', [$('localState').textContent,
        $('status').getAttribute('role'), $('status').classList.contains('brief')], ['Guardado local', 'status', true]);
      const saved = await agendaRecord('read');
      check('activar desde Ajustes guarda solo originales propios', [saved.owner, saved.assignments.length,
        Object.keys(saved).sort(), Object.keys(saved.assignments[0]).sort(), JSON.stringify(saved).includes('TEST-02')],
        ['TEST-01', 8, ['assignments','dates','excluded','notes','owner','revision'], ['day','label','mark'], false]);
      select('name', 'TEST-02');
      await enableStorage();
      check('consulta temporal sin escrituras', [current.events.length, (await agendaRecord('read')).revision],
        [2, saved.revision]);
      await restoreAgenda();
      navigate(false);
      check('restaurar sin compañeros y con ICS idéntico', [state.screen, $('name').options.length,
        current.covered.length, ics(current.events, fixedTime) === beforeSave], ['inicio', 2, 14, true]);
      const previousSheet = current.parsed;
      const ask = window.confirm;
      try {
        window.confirm = () => false;
        await importSample('combinadas');
        check('cancelar sustitución', [previousSheet === current.parsed, (await agendaRecord('read')).revision],
          [true, saved.revision]);
        window.confirm = () => true;
        await importSample('invalido');
        check('importación inválida conserva datos guardados', [previousSheet === current.parsed,
          (await agendaRecord('read')).revision], [true, saved.revision]);
        const originalOpen = openAgendaDB;
        try {
          openAgendaDB = () => Promise.reject(new DOMException('test', 'QuotaExceededError'));
          await importSample('combinadas');
          check('error persistente de guardado', $('status').classList.contains('brief'), false);
          check('sin espacio mantiene la agenda y avisa', [previousSheet === current.parsed,
            $('status').textContent.includes('espacio')], [true, true]);
          await $('toggleStorage').onclick();
          check('fallo de borrado mantiene el guardado', storage.revision, saved.revision);
        } finally { openAgendaDB = originalOpen; }
        storage.revision = 'stale';
        await importSample('combinadas');
        check('otra pestaña impide sobrescribir', [previousSheet === current.parsed,
          (await agendaRecord('read')).revision, $('status').textContent.includes('recarga') ||
          $('status').textContent.includes('Recarga')], [true, saved.revision, true]);
        storage.revision = saved.revision;
        await importSample('perfiles');
        select('name', 'TEST 01');
        check('hoja ambigua temporal', [storage.temporarySheet, $('back').hidden,
          (await agendaRecord('read')).revision], [true, false, saved.revision]);
        await $('back').onclick();
        check('volver a la agenda guardada', [current.events.length, state.profile.selected], [8, 'TEST-01']);
        await importSample('combinadas');
        const replacement = await agendaRecord('read');
        check('sustitución transaccional', [current.events.length, replacement.dates.length,
          replacement.revision !== saved.revision], [2, 28, true]);
        window.confirm = () => false;
        await $('toggleStorage').onclick();
        check('cancelar desactivación', (await agendaRecord('read')).revision, replacement.revision);
        window.confirm = () => true;
        await $('toggleStorage').onclick();
        check('desactivar borra solo la agenda guardada', [!!await agendaRecord('read'), current.events.length,
          initialState().profile.preferred], [false, 2, 'TEST-01']);
        await $('forget').onclick();
        await importSample('variantes');
        select('people', 'TEST-01');
        $('consent').checked = true;
        check('marcar sin confirmar no escribe', !!await agendaRecord('read'), false);
        await $('begin').onclick();
        check('consentimiento inicial confirmado', (await agendaRecord('read')).owner, 'TEST-01');
        await restoreAgenda();
        check('conservar variantes INC-002', [current.events.length, prepareExport(current.events, 'TEST-01').conflicts], [2, 1]);
        await $('forget').onclick();
        check('olvidar perfil borra sus turnos', [!!await agendaRecord('read'), initialState().profile.preferred], [false, '']);
        await importSample('cruce');
        select('people', 'TEST-01');
        $('consent').checked = false;
        await $('begin').onclick();
        history.replaceState(null, '', '#agenda');
        navigate(false);
        const submit = () => $('shiftForm').onsubmit({ preventDefault() {} });
        const byId = id => current.events.find(e => e.id === id);
        const day = '2027-02-01';
        selectDay(day);
        $('daydetail').querySelector('button').click();
        check('alta inicial en día seleccionado', [$('editor').open, $('editDay').value,
          $('editStorage').textContent.includes('sesión')], [true, day, true]);
        $('editService').value = 'Servicio sin horario';
        $('editService').onchange();
        await submit();
        check('sin inventar horas', [$('editStart').value, $('editEnd').value, $('editError').hidden,
          current.events.length], ['', '', false, 8]);
        check('fechas y duración inválidas', [manualTiming('2027-02-29','09:00','12:00'),
          manualTiming(day,'09:00','09:00'), manualTiming(day,'24:00','00:01')], [null, null, null]);
        $('editService').value = 'CIP-HOSPIT NOCHE';
        $('editService').onchange();
        check('sugerencia nocturna según reglas editadas', [$('editStart').value, $('editEnd').value], ['22:00','08:00']);
        $('editDay').value = '2027-02-05';
        $('editDay').onchange();
        check('sugerencia de fin en sábado', [$('editEnd').value, $('duration').textContent.includes('día siguiente')], ['09:00', true]);
        $('editNote').value = 'Prueba privada';
        await submit();
        const manual = current.events.at(-1);
        check('alta fuera de cobertura', [manual.origin, manual.hours, manual.endDay, current.covered.length,
          $('monthStats').textContent.includes('11 h'), $('daydetail').textContent.includes('No cubierto'),
          metrics()[0], !!await agendaRecord('read')], ['Añadido', 11, '2027-02-06', 14, true, true, '9', false]);
        select('period', '2027-02');
        $('export').click();
        check('periodo manual y exportación sin notas', [current.shown.length, exportItems().length,
          ics(exportItems()).includes(manual.id), ics(exportItems()).includes('Prueba privada')], [1,1,true,false]);
        $('close').click();
        select('period', 'all');
        openEditor(manual);
        $('editDay').value = '2026-12-31';
        $('editStart').value = '23:30';
        $('editEnd').value = '07:00';
        $('editNote').value = 'Segunda nota';
        await submit();
        check('alta movida con mismo UID y nota nueva', [byId(manual.id).endDay, byId(manual.id).hours,
          $('daydetail').textContent.includes('Segunda nota')], ['2027-01-01',7.5,true]);
        renderHome(new Date('2027-01-01T02:00:00Z'));
        check('Inicio incluye alta en curso', $('upcoming').textContent.includes('23:30'), true);
        select('name','TEST-02');
        openEditor(current.events[0]);
        await deleteShift(current.events[0]);
        check('compañero de solo lectura y sin notas', [$('editor').open, !!$('daydetail').querySelector('button'),
          $('daydetail').textContent.includes('Segunda nota'), current.events.length, changeCount()], [false,false,false,2,1]);
        select('name','TEST-01');
        window.confirm = () => false;
        await deleteShift(byId(manual.id));
        check('cancelar eliminación', !!byId(manual.id), true);
        window.confirm = () => true;
        await deleteShift(byId(manual.id));
        check('eliminación definitiva de alta y nota', [changeCount(), current.events.length,
          ics(current.events).includes(manual.id)], [0,8,false]);
        const original = current.events.find(e => e.day === '2026-12-30');
        openEditor(original);
        $('editDay').value = '2026-12-28';
        $('editService').value = 'Servicio de prueba';
        $('editType').value = 'Tarde';
        $('editStart').value = '09:00';
        $('editEnd').value = '16:00';
        $('editNote').value = 'Nota original';
        let prompt = '';
        window.confirm = text => { prompt = text; return false; };
        await submit();
        check('advertir solapamiento y cancelar', [prompt.includes('solapamiento'), $('editor').open,
          byId(original.id).day], [true,true,original.day]);
        window.confirm = () => true;
        await submit();
        check('modificar original con UID estable', [byId(original.id).type, byId(original.id).label,
          byId(original.id).hours, state.schedule.originals.find(e => e.id === original.id).day,
          unfold(ics(current.events)).includes(encodeURIComponent(original.id))],
          ['Tarde','Servicio de prueba',7,original.day,true]);
        window.confirm = text => { prompt = text; return false; };
        await importSample('combinadas');
        check('proteger cambios en memoria', [prompt.includes('1 turno'), byId(original.id).day], [true,'2026-12-28']);
        await enableStorage();
        await restoreAgenda();
        check('recuperar edición y nota', [byId(original.id).day, state.changes.notes[original.id]], ['2026-12-28','Nota original']);
        await $('forget').onclick();
        check('cancelar olvido con ediciones', [prompt.includes('1 turno'), state.profile.preferred], [true,'TEST-01']);
        window.confirm = () => true;
        await restoreShift(original.id);
        check('restaurar edición', [byId(original.id).day, changeCount()], [original.day,0]);
        await deleteShift(byId(original.id));
        check('eliminar importado de agenda y exportación', [metrics()[0], !!byId(original.id),
          unfold(ics(current.events)).includes(encodeURIComponent(original.id)), $('deletedPanel').hidden],
          ['7',false,false,false]);
        await restoreAgenda();
        check('eliminación persistida', [current.events.length, state.changes.removed[0]], [7,original.id]);
        await restoreShift(original.id);
        check('restaurar eliminado', [byId(original.id).day, $('deletedPanel').hidden], [original.day,true]);
        openEditor(byId(original.id));
        $('editNote').value = 'No guardar';
        try {
          openAgendaDB = () => Promise.reject(new DOMException('test', 'QuotaExceededError'));
          await submit();
          check('error de escritura conserva original y formulario', [changeCount(), $('editor').open,
            $('editError').textContent.includes('espacio')], [0,true,true]);
        } finally { openAgendaDB = originalOpen; }
        await submit();
        window.confirm = text => { prompt = text; return false; };
        await importSample('combinadas');
        check('cancelar sustitución conserva cambios persistidos', [prompt.includes('1 turno'),
          (await agendaRecord('read')).changes.notes[original.id]], [true,'No guardar']);
        window.confirm = () => true;
        await importSample('combinadas');
        check('sustituir descarta cambios confirmados', [changeCount(), !!(await agendaRecord('read')).changes,
          current.events.length], [0,false,2]);
        selectDay('2027-02-10');
        openEditor();
        $('editService').value = 'Consulta de prueba';
        $('editStart').value = '12:00';
        $('editEnd').value = '15:00';
        await submit();
        await importSample('perfiles');
        select('name','TEST-01');
        check('hoja temporal aísla altas propias', [canEdit(), current.events.some(e => e.origin)], [false,false]);
        await $('toggleStorage').onclick();
        check('desactivar en hoja temporal no traslada las altas', [changeCount(), current.events.some(e => e.origin),
          !!await agendaRecord('read')], [0,false,false]);
      } finally { window.confirm = ask; }
    }
  } catch (error) {
    failures++;
    report.push('ERROR ' + error.message);
  }
  const output = document.createElement('pre');
  output.id = 'report';
  report.push(`${passed} funcionales superadas, ${reproduced} defectos reproducidos, ${failures} fallos inesperados`);
  output.textContent = report.concat(failures ? 'ERROR' : 'OK').join('\n');
  document.body.replaceChildren(output);
})();
