"""Run with ICU_WEBKIT=/path/to/pw_run.sh python test-startup.py."""
import os
import subprocess
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright,expect
root=Path(__file__).parent
files=['index.html','sw.js','manifest.webmanifest','assets/icon-192.png','assets/icon-512.png','assets/apple-touch-icon.png']
old={p:subprocess.check_output(['git','show','71438c3:'+p],cwd=root) for p in files}
new={p:(root/p).read_bytes() for p in files}
current=old
class Local(BaseHTTPRequestHandler):
    def do_GET(self):
        p=self.path.split('?')[0].removeprefix('/TIVA-GAS/').lstrip('/') or 'index.html'
        if p not in current: return self.send_error(404)
        self.send_response(200)
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Type',{'index.html':'text/html','sw.js':'text/javascript','manifest.webmanifest':'application/manifest+json'}.get(p,'image/png'))
        self.end_headers();self.wfile.write(current[p])
    def log_message(self,*_): pass
server=ThreadingHTTPServer(('127.0.0.1',0),Local)
Thread(target=server.serve_forever,daemon=True).start()
try:
 with sync_playwright() as pw:
    b=pw.webkit.launch(executable_path=os.getenv('ICU_WEBKIT'))
    ctx=b.new_context(**pw.devices['iPhone 13'])
    p=ctx.new_page();p.set_default_timeout(10000);errors=[];p.on('pageerror',lambda err:errors.append(str(err)))
    url=f'http://127.0.0.1:{server.server_port}/TIVA-GAS/index.html'
    p.goto(url);p.wait_for_function('navigator.serviceWorker.controller && window.__tiva')
    valid=p.evaluate('JSON.stringify(window.__tiva.S)')
    broken=p.evaluate("""() => {
      const s=window.__tiva.S; s.clock=null; s.marks=null;
      const raw=JSON.stringify(s); localStorage.setItem('tivasim_v2',raw);return raw;
    }""")
    p.evaluate("caches.open('other-app-cache').then(c=>c.put('/unrelated',new Response('keep')))")
    p.reload();p.wait_for_function('document.readyState==="complete"');assert not p.evaluate('Boolean(window.__tiva)')
    assert errors, 'old boot should fail'
    current=new
    p.reload();errors.clear();p.wait_for_function('window.__tiva && !document.getElementById("bootStatus").hidden')
    p.wait_for_function("caches.keys().then(keys=>keys.includes('tiva-sim-v11-startup1')&&!keys.includes('tiva-sim-v11'))")
    expect(p.locator('#bootStatus')).to_contain_text('Исходная запись не изменена')
    p.locator('[data-tab=gas]').tap();expect(p.locator('#p-gas')).to_have_class('panel active')
    p.locator('[data-tab=tiva]').tap();p.locator('#tAdd2').tap();expect(p.locator('#sheetBg')).to_have_class('sheet-bg open')
    assert p.evaluate("localStorage.getItem('tivasim_v2')")==broken
    assert p.evaluate("caches.open('other-app-cache').then(c=>c.match('/unrelated')).then(r=>r.text())")=='keep'
    p.locator('#sheetBg').tap(position={'x':8,'y':8})
    archive='[{"id":"test","patient":{"age":42},"date":"1900-01-01","label":"Synthetic"}]'
    p.evaluate("(raw)=>localStorage.setItem('tivasim_cases_v1',raw)",archive)
    p.once('dialog',lambda d:d.dismiss())
    p.locator('#recoverReset').click()
    assert p.evaluate("localStorage.getItem('tivasim_v2')")==broken
    assert not p.evaluate("Object.keys(localStorage).some(k=>k.startsWith('tivasim_v2:recovery:'))")
    p.evaluate("""() => {
      const set = Storage.prototype.setItem;
      window.restoreStorage = () => { Storage.prototype.setItem = set; };
      Storage.prototype.setItem = function(k,v) {
        if (k.startsWith('tivasim_v2:recovery:')) throw new DOMException('test', 'QuotaExceededError');
        return set.call(this,k,v);
      };
    }""")
    p.once('dialog',lambda d:d.accept())
    p.locator('#recoverReset').click()
    expect(p.locator('#recoverMessage')).to_contain_text('Не удалось надёжно сохранить')
    assert p.evaluate("localStorage.getItem('tivasim_v2')")==broken
    p.evaluate('window.restoreStorage()')
    p.locator('#recoverCopy').click()
    expect(p.locator('#recoverMessage')).to_contain_text('Копия сохранена локально')
    assert p.evaluate("Object.entries(localStorage).filter(([k])=>k.startsWith('tivasim_v2:recovery:')).map(([,v])=>v)")==[broken]
    # Simulate another tab writing between the recovery screen and confirmation.
    p.evaluate("(raw)=>localStorage.setItem('tivasim_v2',raw)",valid)
    p.once('dialog',lambda d:d.accept())
    p.locator('#recoverReset').click()
    expect(p.locator('#recoverMessage')).to_contain_text('Запись изменилась')
    assert p.evaluate("localStorage.getItem('tivasim_v2')")==valid
    p.evaluate("(raw)=>localStorage.setItem('tivasim_v2',raw)",broken)
    p.once('dialog',lambda d:d.accept())
    p.locator('#recoverReset').click()
    p.wait_for_function('window.__tiva && document.getElementById("recoverActions").hidden')
    assert p.evaluate("localStorage.getItem('tivasim_cases_v1')")==archive
    assert p.evaluate("Object.entries(localStorage).filter(([k])=>k.startsWith('tivasim_v2:recovery:')).map(([,v])=>v)")==[broken]
    p.locator('#tSound').click()
    valid=p.evaluate("localStorage.getItem('tivasim_v2')")
    assert '"sound":true' in valid
    server.shutdown(); server.server_close()
    p=ctx.new_page();p.on('pageerror',lambda err:errors.append(str(err)));p.goto(url);p.wait_for_function('window.__tiva && document.getElementById("bootStatus").hidden')
    p.locator('[data-tab=gas]').tap();expect(p.locator('#p-gas')).to_have_class('panel active')
    assert p.evaluate("localStorage.getItem('tivasim_v2')")==valid
    assert not errors,errors
    print('TIVA cold/legacy boot, isolated worker upgrade, persisted session and offline controls OK')
finally:
 server.shutdown()
