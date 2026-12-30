"""Run Saniturn against generated Word files in an isolated Chrome profile."""
import argparse
import base64
import datetime as dt
import io
import json
from pathlib import Path
import re
import subprocess
import tempfile
from xml.etree import ElementTree as ET
import zipfile

ROOT = Path(__file__).resolve().parents[1]
BASE = '9814e393a2c2949903cb288ad502d74fd91ef822'
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
PKG = 'http://schemas.openxmlformats.org/package/2006'
DAYS = 'LUNES MARTES MIERCOLES JUEVES VIERNES SABADO DOMINGO'.split()
A, B = 'TEST-01', 'TEST-02'
NIGHT = 'CIP-HOSPIT NOCHE'


def row(*values):
    cells = []
    for value in values:
        text, props = value if isinstance(value, tuple) else (value, '')
        cells.append(f'<w:tc><w:tcPr>{props}</w:tcPr><w:p><w:r><w:t>{text}</w:t>'
                     '</w:r></w:p></w:tc>')
    return '<w:tr>' + ''.join(cells) + '</w:tr>'


def week(monday, *entries):
    start = dt.date.fromisoformat(monday)
    header = row('', *(f'{name} {(start + dt.timedelta(i)).day}'
                       for i, name in enumerate(DAYS)))
    body = ''.join(row(label, *(cells.get(i, '') for i in range(7)))
                   for label, cells in entries)
    grid = '<w:gridCol w:w="1000"/>' * 8
    return f'<w:tbl><w:tblGrid>{grid}</w:tblGrid>{header}{body}</w:tbl>'


def word(title, tables):
    parts = {
        '[Content_Types].xml': f'<Types xmlns="{PKG}/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
        '_rels/.rels': f'<Relationships xmlns="{PKG}/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
        'word/document.xml': f'<w:document xmlns:w="{W}"><w:body><w:p><w:r><w:t>{title}</w:t></w:r></w:p>'
        f'{tables}<w:sectPr/></w:body></w:document>'
    }
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w') as archive:
        for path, xml in parts.items():
            ET.fromstring(xml)
            archive.writestr(zipfile.ZipInfo(path), xml, zipfile.ZIP_DEFLATED)
    with zipfile.ZipFile(buf) as archive:
        assert archive.testzip() is None
    return buf.getvalue()


def fixtures(baseline=False):
    yield 'cruce', word('DICIEMBRE 2026', week('2026-12-28',
        ('CIP-CIN MANANA', {0: A + '/' + B}), ('PLANTA NEO', {0: A}),
        ('HOSPITAL TARDE', {1: A + ' (P)', 5: A + ' (R)'}),
        (NIGHT, {2: A, 4: A, 6: A}), ('PENDIENTE', {3: A}))
        + week('2027-01-04', ('CONSULTA MANANA', {0: B})))
    yield 'combinadas', word('FEBRERO 2027', week('2027-02-01',
        (('PLANTA NEO', '<w:vMerge w:val="restart"/>'), {0: A}),
        (('', '<w:vMerge/>'), {1: A})).replace('</w:tbl>',
        row('HOSPITAL TARDE', (B, '<w:gridSpan w:val="2"/>'), '', '', '', '', '')
        + '</w:tbl>') + ''.join(week(f'2027-02-{d:02}') for d in (8, 15, 22)))
    for month, start, key in [('MARZO', '2026-03-23', 'verano'), ('OCTUBRE', '2026-10-19', 'invierno')]:
        table = week(start, (NIGHT, {5: A}))
        if key == 'verano':
            yield 'ambiguo', word('MARZO 2026', table)
        yield key, word(month + ' 2026', table.replace('<w:t></w:t>', f'<w:t>{month}</w:t>', 1))
    yield 'duplicado', word('FEBRERO 2027', week('2027-02-01',
        ('HOSPITAL TARDE', {0: A + '/' + A + ' (P)'})))
    labels = ['CONSULTA MANANA', 'CONSULTA TARDE', 'COSTA RICA TARDE',
              'MONTECARMELO MANANA', 'MONTECARMELO TARDE', 'URGENCIA TARDE (16-23)',
              'COSTA RICA MANANA']
    yield 'servicios', word('FEBRERO 2027', week('2027-02-01',
        *((label, {i: A}) for i, label in enumerate(labels))))
    if baseline:
        return

    yield 'perfiles', word('ABRIL 2026', week('2026-04-06',
        ('HOSPITAL TARDE', {0: A, 1: 'TEST 01'})))

    yield 'repetidos', word('ABRIL 2026', week('2026-04-06',
        ('HOSPITAL TARDE', {0: A + '/' + A, 1: '/'.join([A + ' (P)'] * 3)})))
    yield 'variantes', word('ABRIL 2026', week('2026-04-27',
        ('HOSPITAL TARDE', {0: A + ' (P)/' + A + '/' + B, 4: A + '/' + A})))
    yield 'multiples', word('ABRIL 2026', week('2026-04-06',
        ('HOSPITAL TARDE', {0: A + '/' + A + ' (R)', 1: A}),
        ('CONSULTA MANANA', {1: A})))
    yield 'mixto', word('ABRIL 2026', week('2026-04-06',
        ('PENDIENTE', {0: A + '/' + A + '/' + A + ' (P)'})))

    def shift(start, month='', day=0):
        table = week(start, ('HOSPITAL TARDE', {day: A}))
        return table.replace('<w:t></w:t>', f'<w:t>{month}</w:t>', 1)

    yield 'inicio', word('ABRIL 2026', shift('2026-03-30', 'ABRIL'))
    yield 'fin', word('ABRIL 2026', shift('2026-04-27', day=6))
    yield 'bisiesto', word('FEBRERO 2024', shift('2024-02-26', 'FEBRERO', 3))
    yield 'invalido', word('FEBRERO 2026', shift('2026-03-23', 'FEBRERO', 6))
    yield 'parcial', word('MARZO 2026', shift('2026-03-23', day=5)
                           .replace('LUNES 23', 'LUNES').replace('DOMINGO 29', 'DOMINGO'))
    yield 'continuas', word('MARZO 2026', ''.join(shift(f'2026-03-{d:02}') for d in (2, 9, 16, 23)))
    yield 'salto', word('ABRIL 2026', shift('2026-04-06') + shift('2026-04-20'))
    yield 'contradiccion', word('ABRIL 2026', shift('2026-04-06') + shift('2026-04-13', 'MAYO'))
    yield 'incierto', word('ENERO 2026', shift('2026-01-26') + shift('2026-02-02'))
    yield 'desorden', word('ABRIL 2026', shift('2026-04-13') + shift('2026-04-06'))
    yield 'sinfecha', word('ABRIL 2026', shift('2026-04-06').replace('JUEVES 9', 'JUEVES 31'))
    yield 'columna', word('ABRIL 2026', shift('2026-04-06').replace('LUNES 6', 'LUNES 6 MAYO'))
    yield 'otroano', word('ABRIL 2026', shift('2026-04-06', 'ABRIL 2025'))
    yield 'recuperar', word('ABRIL 2026', shift('2026-04-06') + shift('2026-04-13', 'MAYO')
                            + shift('2026-04-20'))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--baseline', action='store_true', help='Use the pinned v1.3 commit')
    parser.add_argument('--chrome', default=CHROME)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix='saniturn-test-') as tmp:
        folder = Path(tmp)
        for name in ['index.html', 'app.js', 'sw.js', 'style.css', 'manifest.json', 'icon.png', 'icon-512.png']:
            data = (subprocess.check_output(['git', 'show', f'{BASE}:{name}'], cwd=ROOT)
                    if args.baseline else (ROOT / name).read_bytes())
            (folder / name).write_bytes(data)
        json.loads((folder / 'manifest.json').read_text())
        files = {}
        for key, doc in fixtures(args.baseline):
            (folder / (key + '.docx')).write_bytes(doc)
            files[key] = base64.b64encode(doc).decode()
        page = folder / 'index.html'
        page.write_text(page.read_text().replace('</body>', '<script src="checks.js"></script></body>'))
        checks = Path(__file__).with_name('checks.js').read_text()
        (folder / 'checks.js').write_text('const baseline=' + json.dumps(args.baseline)
                                          + ', samples=' + json.dumps(files) + ';\n' + checks)
        result = subprocess.run([args.chrome, '--headless', '--no-first-run', '--no-default-browser-check',
            '--disable-background-networking', '--disable-sync', '--disable-extensions',
            '--host-resolver-rules=MAP * ~NOTFOUND', '--user-data-dir=' + str(folder / 'profile'),
            '--virtual-time-budget=15000', '--dump-dom', page.as_uri()],
            text=True, capture_output=True, timeout=120)
        match = re.search(r'<pre id="report">([^<]*)</pre>', result.stdout)
        if result.returncode or not match:
            raise SystemExit(f'Chrome {result.returncode}: no se obtuvo informe')
        print('v1.3' if args.baseline else 'Workspace', len(files), 'DOCX')
        print(match[1])
        if not match[1].endswith('OK'):
            raise SystemExit(1)


if __name__ == '__main__':
    main()
