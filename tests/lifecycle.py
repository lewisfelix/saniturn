"""Reopen the PWA with a temporary Chrome profile and a synthetic DOCX only."""
import base64
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import mimetypes
from pathlib import Path
import tempfile
from threading import Thread

from regression import CHROME, ROOT, fixtures, browser

ASSETS = ('index.html', 'app.js', 'sw.js', 'style.css', 'manifest.json', 'icon.png', 'icon-512.png')


class Assets(BaseHTTPRequestHandler):
    updated = False

    def log_message(self, *args):
        pass

    def do_GET(self):
        name = self.path.removeprefix('/saniturn/') or 'index.html'
        if not self.path.startswith('/saniturn/') or name not in ASSETS:
            self.send_error(404)
            return
        data = (ROOT / name).read_bytes()
        if self.updated and name == 'sw.js':
            data = data.replace(b'2.0.0', b'test-update', 1)
        self.send_response(200)
        self.send_header('Content-Type', mimetypes.guess_type(name)[0])
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(data)


def test(profile, url):
    data = base64.b64encode(dict(fixtures())['cruce']).decode()
    def check(label, expression):
        if not tab.evaluate(expression):
            raise AssertionError(label)
        print('OK', label)

    def opened():
        tab.wait("typeof ready !== 'undefined' && !document.querySelector('main').hidden")
        check('recovered home', """state.screen === 'inicio' && state.profile.selected === 'TEST-01'
            && $('homeCoverage').textContent.includes('14 días') && !$('homeContent').hidden
            && $('name').options.length === 2 && state.schedule.events.length === 8""")

    with browser(CHROME, profile) as tab:
        tab.send('Page.navigate', url=url)
        tab.wait("typeof ready !== 'undefined' && !$('setup').hidden && !!navigator.serviceWorker.controller")
        # Simulate the existing installations on the same origin before the production starts.
        tab.evaluate("""localStorage.setItem('saniturn-rc:profile', 'TEST-RC');
            localStorage.setItem('saniturn-rc:settings', '{"holidays":"2027-02-11"}');
            localStorage.setItem('turnos-name', 'TEST-OLD');
            localStorage.setItem('turnos-config', '{"holidays":"2026-02-11"}');
            localStorage.setItem('saniturn-habitual', 'TEST-STABLE');
            window.oldSetup = true""")
        tab.send('Page.reload')
        tab.wait("!window.oldSetup && typeof ready !== 'undefined' && !$('setup').hidden")
        check('production ignores stable preferences', """!state.profile.preferred && state.settings.holidays === initialHolidays
            && storageKeys.database === 'saniturn-v2'""")
        tab.evaluate("$('save').click()")
        def load_docx():
            tab.evaluate("""(async () => {
              const transfer = new DataTransfer();
              transfer.items.add(new File([Uint8Array.from(atob('%s'), c => c.charCodeAt(0))], 'demo.docx'));
              $('file').files = transfer.files;
              await $('file').onchange();
            })()""" % data)

        load_docx()
        tab.evaluate("""(async () => {
          $('people').value = 'TEST-01';
          $('people').onchange();
          await $('begin').onclick();
          window.beforeReload = true;
        })()""")
        check('declined saving', "agendaRecord('read').then(r => !r)")
        tab.send('Page.reload')
        tab.wait("!window.beforeReload && typeof ready !== 'undefined' && !document.querySelector('main').hidden")
        check('existing profile without agenda', "!$('empty').hidden && $('setup').hidden && !state.document.parsed")
        load_docx()
        check('existing profile requires consent', "agendaRecord('read').then(r => !r && !$('offer').hidden)")
        tab.evaluate("window.beforeReload = true; $('enable').onclick()")
        check('confirmed saving', '!!storage.revision')
        check('only production database created', "indexedDB.databases().then(dbs => dbs.length === 1 && dbs[0].name === 'saniturn-v2')")
        check('stable selection preserved after saving', "localStorage.getItem('turnos-name') === 'TEST-OLD'")
        tab.send('Page.reload')
        tab.wait('!window.beforeReload')
        opened()
        tab.evaluate("location.hash='agenda'")
        tab.wait("state.screen === 'agenda'")
        check('agenda', "$('calendar').children.length >= 28 && $('list').children.length > 0")
        check('export', """(() => {
          $('export').click();
          $('exportPeriod').value = 'all';
          $('exportPeriod').onchange();
          const result = $('exportPanel').open && ics(exportItems()).split('BEGIN:VEVENT').length === 9;
          $('close').click();
          return result;
        })()""")
        tab.evaluate("location.hash='estadisticas'")
        tab.wait("state.screen === 'estadisticas'")
        check('statistics', "$('stats').querySelector('strong').textContent === '8'")
        check('phase 3 layout without changes', "agendaRecord('read').then(r => !('changes' in r))")
        tab.evaluate("""(async () => {
          window.confirm = () => true;
          const original = state.schedule.events.find(e => e.day === '2026-12-30');
          openEditor(original);
          $('editNote').value = 'Nota sintética';
          $('editEnd').value = '07:45';
          await $('shiftForm').onsubmit({preventDefault() {}});
          await deleteShift(state.schedule.events.find(e => e.day === '2026-12-29'));
          selectDay('2027-01-08');
          openEditor();
          $('editService').value = 'CONSULTA MAÑANA';
          $('editService').onchange();
          $('saveEdit').click();
        })()""")
        tab.wait("!$('editor').open")
        manual_id = tab.evaluate("Object.keys(state.changes.added)[0]")
        check('changes persisted', "agendaRecord('read').then(r => changeCount(r.changes) === 3)")
        tab.evaluate("caches.open('saniturn-shell:other:1').then(() => true)")
        Assets.updated = True
        tab.evaluate("navigator.serviceWorker.ready.then(r => r.update()).then(() => true)")
        tab.wait("caches.keys().then(keys => keys.some(k => k.endsWith(':test-update')) && !keys.some(k => k.endsWith(':2.0.0')))")
        check('preserve other cache', "caches.has('saniturn-shell:other:1')")
        check('cache update preserves agenda', "agendaRecord('read').then(r => r.revision === storage.revision)")

    with browser(CHROME, profile) as tab:
        tab.send('Network.enable')
        tab.send('Network.emulateNetworkConditions', offline=True, latency=0, downloadThroughput=0, uploadThroughput=0)
        tab.send('Page.navigate', url=url)
        opened()
        check('new Chrome process offline', '!navigator.onLine && !!navigator.serviceWorker.controller')
        check('restored manual UID', "Object.keys(state.changes.added)[0] === '%s'" % manual_id)
        check('restored edit and note', """state.schedule.events.some(e => e.day === '2026-12-30'
          && e.end === '07:45' && state.changes.notes[e.id] === 'Nota sintética')""")
        check('restored deletion', "!state.schedule.events.some(e => e.day === '2026-12-29')")
        check('restored export', """ics(state.schedule.events).includes('%s')
          && !ics(state.schedule.events).includes('Nota sintética')""" % manual_id)
        tab.evaluate("window.confirm = () => true; $('erase').click()")
        tab.wait("typeof ready !== 'undefined' && !$('setup').hidden && !$('welcome').hidden")
        check('erase personal data', """agendaRecord('read').then(r => !r && !state.document.parsed
          && ['saniturn-v2:profile','saniturn-v2:settings'].every(k => !localStorage.getItem(k)))""")

        check('stable preferences preserved after production erase', """localStorage.getItem('turnos-name') === 'TEST-OLD'
            && localStorage.getItem('turnos-config') === '{"holidays":"2026-02-11"}'
            && localStorage.getItem('saniturn-rc:profile') === 'TEST-RC'
            && localStorage.getItem('saniturn-rc:settings') === '{"holidays":"2027-02-11"}'
            && localStorage.getItem('saniturn-habitual') === 'TEST-STABLE'""")

if __name__ == '__main__':
    with tempfile.TemporaryDirectory(prefix='saniturn-reopen-') as tmp, ThreadingHTTPServer(('127.0.0.1', 0), Assets) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            test(Path(tmp), f'http://127.0.0.1:{server.server_port}/saniturn/')
        finally:
            server.shutdown()
