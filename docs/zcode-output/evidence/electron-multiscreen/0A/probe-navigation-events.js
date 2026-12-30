// Throwaway read-only probe for /survey (electron-multiscreen V1.2 §2.1 / §2.2 / §2.5).
// Lives outside the repo; uses an isolated --user-data-dir; exits by itself.
const { app, BrowserWindow } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');

const LOG = path.join(__dirname, 'probe.log');
fs.writeFileSync(LOG, '');
const t0 = Date.now();
const log = (...a) => {
  const line = `[+${String(Date.now() - t0).padStart(5)}ms] ${a.join(' ')}`;
  fs.appendFileSync(LOG, line + '\n');
};
// safety net: never hang the session
setTimeout(() => { log('SAFACY TIMEOUT -> exit'); app.exit(3); }, 40000);
process.on('uncaughtException', (e) => log('UNCAUGHT', e && e.stack || e));

const LOGIN_PATH = '/web/metro/login';
const pathOf = (u) => { try { return new URL(u).pathname; } catch (e) { return u; } };
const fmt = (args) => args.map((a) => (a && typeof a === 'object') ? '[obj]' : String(a)).join(' ');
const getURL = (wc) => { try { return wc.getURL(); } catch (e) { return 'ERR ' + e.message; } };

const EVS = ['did-start-loading', 'did-start-navigation', 'did-navigate', 'did-frame-navigate',
  'did-navigate-in-page', 'dom-ready', 'did-finish-load', 'did-fail-load',
  'did-fail-provisional-load', 'did-stop-loading'];

function trace(wc, tag) {
  for (const ev of EVS) {
    wc.on(ev, (...args) => {
      log(`[${tag}] ${ev} ${fmt(args)}| getURL()=${getURL(wc)} | appPath=${pathOf(getURL(wc))}`);
    });
  }
}

// Mirrors index.js bindNavigation/onNavigated (:1062-1078) + did-finish-load fallback (:1082-1090)
function emulateApp(wc, tag) {
  let expanded = false;
  const onNavigated = (navUrl) => {
    let p = pathOf(navUrl);
    if (!p) return;
    if (p === LOGIN_PATH) log(`[${tag}]   >> APP-DECISION: handleLogout()`);
    else if (!expanded) { expanded = true; log(`[${tag}]   >> APP-DECISION: expandOtherDisplays("${navUrl}")  <== secondary screens load THIS`); }
  };
  wc.on('did-navigate', (e, navUrl) => onNavigated(navUrl));
  wc.on('did-navigate-in-page', (e, navUrl) => onNavigated(navUrl));
  wc.on('did-finish-load', () => {
    const cur = getURL(wc);
    const p = pathOf(cur);
    if (p && p !== LOGIN_PATH && !expanded) { expanded = true; log(`[${tag}]   >> APP-DECISION(fallback): expandOtherDisplays("${cur}")  <== secondary screens load THIS`); }
  });
}

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.url.startsWith('/web/metro/login')) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<!doctype html><html><head><title>login</title></head><body>login<script>' +
          'setTimeout(function(){history.replaceState(null,"","/screen/index/metroMain/abc");},300);' +
          '</script></body></html>');
      } else if (req.url.startsWith('/screen/index/metroMain')) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<!doctype html><html><body>metroMain</body></html>');
      } else { res.writeHead(404); res.end('nf'); }
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  log('electron', process.versions.electron, 'chromium', process.versions.chrome);
  const server = await startServer();
  const port = server.address().port;
  log('probe server port', port);

  // ---------- Test B: SPA in-page login transition (history.replaceState) ----------
  const win = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  const wc = win.webContents;
  trace(wc, 'B');
  emulateApp(wc, 'B');
  const p = wc.loadURL(`http://127.0.0.1:${port}/web/metro/login?projectId=abc`);
  // §2.5: listener registered AFTER loadURL() in the same synchronous tick
  wc.on('did-finish-load', () => log('[B]   >> late-same-tick did-finish-load listener FIRED'));
  wc.on('did-navigate-in-page', () => log('[B]   >> late-same-tick did-navigate-in-page listener FIRED'));
  try { await p; log('[B] loadURL promise resolved'); } catch (e) { log('[B] loadURL promise rejected', e && e.message); }
  await sleep(1200);

  // ---------- Test C: later navigation to an unreachable origin (window already has a page) ----------
  log('[C] --- loadURL to closed port on a window that already has a committed page ---');
  const c = wc.loadURL('http://127.0.0.1:1/web/metro/login?projectId=abc');
  wc.on('did-finish-load', () => log('[C]   >> late-same-tick did-finish-load listener FIRED'));
  try { await c; log('[C] loadURL promise resolved'); } catch (e) { log('[C] loadURL promise rejected', e && (e.code + ' ' + e.message)); }
  await sleep(1500);

  // ---------- Test A: startup with server unreachable (fresh window, like app start) ----------
  log('[A] --- fresh window, loadURL to closed port (app start with server down) ---');
  const winA = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  const wcA = winA.webContents;
  trace(wcA, 'A');
  emulateApp(wcA, 'A');
  const a = wcA.loadURL('http://127.0.0.1:1/web/metro/login?projectId=abc');
  try { await a; log('[A] loadURL promise resolved'); } catch (e) { log('[A] loadURL promise rejected', e && (e.code + ' ' + e.message)); }
  await sleep(1500);
  log('[A] final getURL()=', getURL(wcA), 'isLoading=', wcA.isLoading());

  // ---------- Test D: unreachable hostname (DNS failure) ----------
  log('[D] --- fresh window, unresolvable host ---');
  const winD = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  const wcD = winD.webContents;
  trace(wcD, 'D');
  emulateApp(wcD, 'D');
  const d = wcD.loadURL('http://no-such-host.invalid/web/metro/login?projectId=abc');
  try { await d; log('[D] loadURL promise resolved'); } catch (e) { log('[D] loadURL promise rejected', e && (e.code + ' ' + e.message)); }
  await sleep(1500);
  log('[D] final getURL()=', getURL(wcD));

  // ---------- Test E: the injectClientData script (index.js:878-907) executed on an error page ----------
  log('[E] --- injectClientData-style script on the error pages of A and D ---');
  const script = "(() => { try { return { ok: true, href: location.href, ls: typeof localStorage, v: localStorage.getItem('mac') }; } catch (e) { return { ok: false, href: location.href, name: e && e.name, message: e && e.message }; } })();";
  for (const [tag, w] of [['A', wcA], ['D', wcD]]) {
    try { const r = await w.executeJavaScript(script, true); log(`[E-${tag}] result`, JSON.stringify(r)); } catch (e) { log(`[E-${tag}] executeJavaScript threw`, e && e.message); }
  }

  // ---------- Test F: ERR_CONNECTION_REFUSED on a BUSINESS url (fallback decision on a failing non-login page) ----------
  const net = require('net');
  const refusedPort = await new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
  log('[F] --- fresh window, business url on closed port', refusedPort, '---');
  const winF = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  const wcF = winF.webContents;
  trace(wcF, 'F');
  emulateApp(wcF, 'F');
  const f = wcF.loadURL(`http://127.0.0.1:${refusedPort}/screen/index/metroMain/abc`);
  try { await f; log('[F] loadURL promise resolved'); } catch (e) { log('[F] loadURL promise rejected', e && (e.code + ' ' + e.message)); }
  await sleep(1500);
  log('[F] final getURL()=', getURL(wcF));

  server.close();
  log('DONE');
  app.exit(0);
});
