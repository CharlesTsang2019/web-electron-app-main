// ini-config 单测（0B 方案 §10.3 U16–U19）：node --test test/
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseIni, loadIniConfig, getIniStats } = require('../lib/ini-config');

function makeTempFile (content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ini-config-test-'));
  const file = path.join(dir, 'iscs.ini');
  fs.writeFileSync(file, content, 'utf-8');
  return file;
}

// U16 同一临时文件调用 50 次：reads 只增加 1；返回同一冻结对象
test('U16 同一文件 50 次调用只读盘 1 次且返回同一冻结对象', () => {
  const file = makeTempFile('[App]\nprotocol = http\nhost = 10.0.0.1\n');
  try {
    const before = getIniStats().reads;
    const first = loadIniConfig(file);
    assert.strictEqual(first.loaded, true);
    assert.strictEqual(first.config.protocol, 'http');
    assert.strictEqual(Object.isFrozen(first.config), true);
    let last = first;
    for (let i = 0; i < 49; i++) {
      last = loadIniConfig(file);
      assert.strictEqual(last.loaded, false);
      assert.strictEqual(last.config, first.config);
    }
    assert.strictEqual(getIniStats().reads - before, 1);
    assert.strictEqual(last.config, first.config);
  } finally {
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
  }
});

// U17 改文件内容并用 fs.utimesSync 前移 mtime 后再调用：reads 增加 1，取到新值
test('U17 文件变化后重新读取并取到新值', () => {
  const file = makeTempFile('stationId = 0\n');
  try {
    const first = loadIniConfig(file);
    assert.strictEqual(first.loaded, true);
    assert.strictEqual(first.config.stationId, '0');
    const before = getIniStats().reads;
    fs.writeFileSync(file, 'stationId = 1,2\n', 'utf-8');
    const future = new Date(Date.now() + 5000);
    fs.utimesSync(file, future, future);
    const second = loadIniConfig(file);
    assert.strictEqual(second.loaded, true);
    assert.strictEqual(second.config.stationId, '1,2');
    assert.strictEqual(getIniStats().reads - before, 1);
  } finally {
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
  }
});

// U18 不存在的路径：{ config:null, loaded:false } 且不缓存，随后创建文件即可读到
test('U18 不存在路径不缓存否定结果', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ini-config-test-'));
  const file = path.join(dir, 'missing.ini');
  try {
    const missing = loadIniConfig(file);
    assert.deepStrictEqual(missing, { config: null, loaded: false });
    fs.writeFileSync(file, 'multiScreen = false\n', 'utf-8');
    const created = loadIniConfig(file);
    assert.strictEqual(created.loaded, true);
    assert.strictEqual(created.config.multiScreen, 'false');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// U19 parseIni 与原实现一致：# / ; 注释、section 行、无 = 行跳过，键值去空格
test('U19 parseIni 解析规则与原实现一致', () => {
  const cfg = parseIni([
    '# 注释行',
    '; 分号注释',
    '[App]',
    'protocol = http',
    '  host=10.140.100.1  ',
    'noequals',
    '=emptyKey',
    'path = /web/metro/login',
    ''
  ].join('\r\n'));
  assert.deepStrictEqual(cfg, {
    protocol: 'http',
    host: '10.140.100.1',
    path: '/web/metro/login'
  });
});
