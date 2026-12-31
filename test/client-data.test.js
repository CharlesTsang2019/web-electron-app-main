// client-data 单测（0B 方案 §10.3 U10–U15）：node --test test/
const { test } = require('node:test');
const assert = require('node:assert');
const {
  MAC_STORAGE_KEY, STATIONID_STORAGE_KEY, buildClientPayload, buildInjectScript, planCookieWrites
} = require('../lib/client-data');

// 按 §10.3：new Function('location','localStorage','document','return ' + script) 传桩执行
function runScript (script, stubs) {
  return new Function('location', 'localStorage', 'document', 'return ' + script)(
    stubs.location, stubs.localStorage, stubs.document
  );
}

// 可写 localStorage 桩（普通对象作 backing store）
function makeStorage (init) {
  const store = Object.assign({}, init);
  return {
    store,
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); }
  };
}

// 一访问就抛错的 localStorage 桩（模拟错误页 / leveldb 损坏），并记录是否被触碰
function makeThrowingStorage () {
  const stor = {
    touched: false,
    getItem () { stor.touched = true; throw new Error('SecurityError'); },
    setItem () { stor.touched = true; throw new Error('SecurityError'); }
  };
  return stor;
}

const HTTP_LOCATION = { protocol: 'http:', href: 'http://h/web/metro/login' };

// U10 buildClientPayload：mac 取不到写空串、stationId 拼接、stationIdList 存数组 JSON
test('U10 buildClientPayload 打包', () => {
  const p = buildClientPayload(null, ['1', '2']);
  assert.strictEqual(p.mac, '');
  assert.strictEqual(p.stationId, '1,2');
  assert.strictEqual(p.stationIdList, '["1","2"]');
  const q = buildClientPayload('AA-BB', ['0']);
  assert.strictEqual(q.mac, 'AA-BB');
  assert.strictEqual(q.stationId, '0');
  assert.strictEqual(q.stationIdList, '["0"]');
  assert.strictEqual(MAC_STORAGE_KEY, 'mac');
  assert.strictEqual(STATIONID_STORAGE_KEY, 'stationId');
});

// U11 脚本在错误页桩上执行：{ ok:false, skipped:true }，且 localStorage 未被触碰
test('U11 错误页上脚本自检跳过', () => {
  const script = buildInjectScript(buildClientPayload('AA-BB', ['0']));
  const stor = makeThrowingStorage();
  const result = runScript(script, {
    location: { protocol: 'chrome-error:', href: 'chrome-error://chromewebdata/' },
    localStorage: stor,
    document: { cookie: '' }
  });
  assert.strictEqual(result.ok, false);
  assert.strictEqual(result.skipped, true);
  assert.strictEqual(result.reason, 'non-http-origin');
  assert.strictEqual(stor.touched, false);
});

// U12 脚本在 http 桩上：存储为空且可写 → ok:true、changed 含三键；再执行一次 changed 为 []
test('U12 http 桩上首次写三键、重复执行零改动', () => {
  const script = buildInjectScript(buildClientPayload('AA-BB', ['1', '2']));
  const stor = makeStorage();
  const first = runScript(script, { location: HTTP_LOCATION, localStorage: stor, document: { cookie: '' } });
  assert.strictEqual(first.ok, true);
  assert.strictEqual(first.skipped, undefined);
  assert.deepStrictEqual(first.changed.sort(), ['mac', 'stationId', 'stationIdList']);
  const second = runScript(script, { location: HTTP_LOCATION, localStorage: stor, document: { cookie: '' } });
  assert.strictEqual(second.ok, true);
  assert.deepStrictEqual(second.changed, []);
});

// U13 脚本在 http 桩上、localStorage 抛错：ok:false 且无 skipped（进入 F2 收窄分支的入口）
test('U13 http 桩上 localStorage 抛错报 ok:false', () => {
  const script = buildInjectScript(buildClientPayload('AA-BB', ['0']));
  const stor = makeThrowingStorage();
  const result = runScript(script, {
    location: HTTP_LOCATION, localStorage: stor, document: { cookie: '' }
  });
  assert.strictEqual(result.ok, false);
  assert.strictEqual(result.skipped, undefined);
  assert.ok(result.name);
  assert.strictEqual(stor.touched, true);
});

// U14 桩里已有旧值 mac = "null"：执行后 changed 含 mac，值为 ''
test('U14 旧值 "null" 被空串覆盖', () => {
  const script = buildInjectScript(buildClientPayload(null, ['0']));
  const stor = makeStorage({ mac: 'null' });
  const result = runScript(script, {
    location: HTTP_LOCATION, localStorage: stor, document: { cookie: '' }
  });
  assert.strictEqual(result.ok, true);
  assert.ok(result.changed.includes('mac'));
  assert.strictEqual(stor.store.mac, '');
});

// U15 planCookieWrites：首次全写；同值再调用全跳过；仅 mac 变化时只有它写
test('U15 planCookieWrites 值未变跳过', () => {
  const written = new Map();
  const origin = 'http://10.140.100.1:31800';
  const payload = buildClientPayload('AA-BB', ['1', '2']);
  const first = planCookieWrites(origin, payload, written);
  assert.strictEqual(first.length, 3);
  assert.deepStrictEqual(first.map(w => w.name).sort(), ['mac', 'stationId', 'stationIdList']);
  assert.strictEqual(first.find(w => w.name === 'mac').value, 'AA-BB');
  const second = planCookieWrites(origin, payload, written);
  assert.deepStrictEqual(second, []);
  const third = planCookieWrites(origin, buildClientPayload('CC-DD', ['1', '2']), written);
  assert.deepStrictEqual(third, [{ name: 'mac', value: 'CC-DD' }]);
});
