"""Small Chrome DevTools pipe client for the isolated synthetic tests (macOS/Linux)."""
from contextlib import contextmanager
import json
import os
import select
import subprocess
import time


class Page:
    def __init__(self, reader, writer):
        self.reader = reader
        self.writer = writer
        self.seq = 0
        self.buffer = b''
        self.session = None
        targets = self.send('Target.getTargets')['targetInfos']
        target = next(t for t in targets if t['type'] == 'page')
        self.session = self.send('Target.attachToTarget', targetId=target['targetId'], flatten=True)['sessionId']

    def send(self, method, **params):
        self.seq += 1
        message = dict(id=self.seq, method=method, params=params)
        if self.session:
            message['sessionId'] = self.session
        self.writer.write(json.dumps(message).encode() + b'\0')
        self.writer.flush()
        deadline = time.monotonic() + 30
        while True:
            while b'\0' not in self.buffer:
                if not select.select([self.reader], [], [], max(0, deadline - time.monotonic()))[0]:
                    raise TimeoutError(method)
                chunk = os.read(self.reader.fileno(), 65536)
                if not chunk:
                    raise RuntimeError('Chrome closed')
                self.buffer += chunk
            raw, self.buffer = self.buffer.split(b'\0', 1)
            reply = json.loads(raw)
            if reply.get('id') == self.seq:
                if 'error' in reply:
                    raise RuntimeError(reply['error'])
                return reply['result']

    def evaluate(self, expression):
        reply = self.send('Runtime.evaluate', expression=expression, awaitPromise=True, returnByValue=True)
        if 'exceptionDetails' in reply:
            raise RuntimeError(reply['result'].get('description'))
        return reply['result'].get('value')

    def wait(self, expression):
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            if self.evaluate(expression):
                return
            time.sleep(.05)
        raise TimeoutError(expression)


@contextmanager
def browser(chrome, profile):
    incoming, writer = os.pipe()
    reader, outgoing = os.pipe()
    # Chrome expects its private debugging pipes on descriptors 3 and 4.
    command = ['sh', '-c', f'exec 3<&{incoming} 4>&{outgoing}; exec "$@"', 'chrome',
               chrome, '--headless', '--no-first-run', '--no-default-browser-check',
               '--disable-background-networking', '--disable-sync', '--disable-extensions',
               '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
               '--user-data-dir=' + str(profile), '--remote-debugging-pipe', 'about:blank']
    with os.fdopen(reader, 'rb') as src, os.fdopen(writer, 'wb') as dest:
        process = subprocess.Popen(command, pass_fds=(incoming, outgoing), stderr=subprocess.DEVNULL)
        os.close(incoming)
        os.close(outgoing)
        try:
            page = Page(src, dest)
            yield page
            page.send('Browser.close')
            process.wait(timeout=10)
        finally:
            if process.poll() is None:
                process.kill()
                process.wait()
