// nav-state 单测（0B 方案 §10.3 U1–U9）：node --test test/
const { test } = require('node:test');
const assert = require('node:assert');
const {
  createNavState, onStartNavigation, onDidNavigate, onFailLoad, isPageFailed, classifyUrl
} = require('../lib/nav-state');

const LOGIN_URL = 'http://10.140.100.1:31800/web/metro/login?projectId=x';

// U1 回放探针 30–39 行：start(主框架, 非同文档) → fail(-102, 主框架)
test('U1 失败路径：主框架 did-fail-load 置 failed', () => {
  const s = createNavState();
  onStartNavigation(s, { isMainFrame: true, isSameDocument: false });
  assert.strictEqual(s.status, 'loading');
  assert.strictEqual(s.seq, 1);
  onFailLoad(s, { isMainFrame: true, errorCode: -102, errorDescription: 'ERR_CONNECTION_REFUSED' });
  assert.strictEqual(isPageFailed(s), true);
  assert.strictEqual(s.error.code, -102);
});

// U2 回放探针 3–12 行：start → didNavigate → committed，未失败
test('U2 成功路径：主框架提交为 committed', () => {
  const s = createNavState();
  onStartNavigation(s, { isMainFrame: true, isSameDocument: false });
  onDidNavigate(s);
  assert.strictEqual(s.status, 'committed');
  assert.strictEqual(isPageFailed(s), false);
  assert.strictEqual(s.seq, 1);
});

// U3 回放探针 13–18 行：committed 后 start(主框架, 同文档) → seq 不变、状态仍 committed
test('U3 同文档导航不改状态', () => {
  const s = createNavState();
  onStartNavigation(s, { isMainFrame: true, isSameDocument: false });
  onDidNavigate(s);
  const seqBefore = s.seq;
  onStartNavigation(s, { isMainFrame: true, isSameDocument: true });
  assert.strictEqual(s.seq, seqBefore);
  assert.strictEqual(s.status, 'committed');
});

// U4 失败后 reload：先 loading 且未失败、seq +1，再 committed
test('U4 失败后新导航复位失败标记', () => {
  const s = createNavState();
  onStartNavigation(s, { isMainFrame: true, isSameDocument: false });
  onFailLoad(s, { isMainFrame: true, errorCode: -102, errorDescription: 'ERR_CONNECTION_REFUSED' });
  assert.strictEqual(isPageFailed(s), true);
  const seqBefore = s.seq;
  onStartNavigation(s, { isMainFrame: true, isSameDocument: false });
  assert.strictEqual(s.status, 'loading');
  assert.strictEqual(isPageFailed(s), false);
  assert.strictEqual(s.seq, seqBefore + 1);
  onDidNavigate(s);
  assert.strictEqual(s.status, 'committed');
});

// U5 子框架失败：状态与 seq 都不变
test('U5 子框架失败不改状态', () => {
  const s = createNavState();
  onStartNavigation(s, { isMainFrame: true, isSameDocument: false });
  onFailLoad(s, { isMainFrame: false, errorCode: -102, errorDescription: 'ERR_CONNECTION_REFUSED' });
  assert.strictEqual(s.status, 'loading');
  assert.strictEqual(isPageFailed(s), false);
  assert.strictEqual(s.seq, 1);
});

// U6 主框架 ERR_ABORTED(-3) 是正常取消，状态不变
test('U6 ERR_ABORTED(-3) 不算失败', () => {
  const s = createNavState();
  onStartNavigation(s, { isMainFrame: true, isSameDocument: false });
  onFailLoad(s, { isMainFrame: true, errorCode: -3, errorDescription: 'ERR_ABORTED' });
  assert.strictEqual(s.status, 'loading');
  assert.strictEqual(isPageFailed(s), false);
});

// U7 classifyUrl 判定全表
test('U7 classifyUrl 判定全表', () => {
  // 登录地址（带查询串）→ login
  assert.deepStrictEqual(classifyUrl(LOGIN_URL, LOGIN_URL), { kind: 'login' });
  // 同源业务地址 → business
  assert.strictEqual(
    classifyUrl('http://10.140.100.1:31800/web/screen/index/metroMain/x', LOGIN_URL).kind, 'business');
  // chrome-error://、about:blank、空串、undefined、不可解析串 → invalid
  assert.strictEqual(classifyUrl('chrome-error://chromewebdata/', LOGIN_URL).kind, 'invalid');
  assert.strictEqual(classifyUrl('about:blank', LOGIN_URL).kind, 'invalid');
  assert.strictEqual(classifyUrl('', LOGIN_URL).kind, 'invalid');
  assert.strictEqual(classifyUrl(undefined, LOGIN_URL).kind, 'invalid');
  assert.strictEqual(classifyUrl('not a url', LOGIN_URL).kind, 'invalid');
  // 跨源同路径 → invalid + cross-origin
  const cross = classifyUrl('http://192.168.1.112:31800/web/metro/login', LOGIN_URL);
  assert.strictEqual(cross.kind, 'invalid');
  assert.strictEqual(cross.reason, 'cross-origin');
  // 登录地址不可解析 → 一律 invalid
  assert.strictEqual(classifyUrl('http://ok.example.com/x', 'bad url').kind, 'invalid');
  // 默认端口归一化：http://h:80/x 与 http://h/x 同源（取不同路径以避开 pathname 判定，
  // 若 origin 不等会因跨源返回 invalid，返回 business 即证明两者 origin 相等）
  assert.strictEqual(classifyUrl('http://h:80/a', 'http://h/b').kind, 'business');
  // http 与 https 不同源
  const mixed = classifyUrl('https://h/x', 'http://h/x');
  assert.strictEqual(mixed.kind, 'invalid');
  assert.strictEqual(mixed.reason, 'cross-origin');
});

// U8 已知局限（文档化）：同源、路径含 user/login 字样但 pathname 不同 → business
test('U8 与登录 pathname 不同的业务路径判为 business', () => {
  const v = classifyUrl('http://10.140.100.1:31800/tag/user/login', LOGIN_URL);
  assert.strictEqual(v.kind, 'business');
});

// U9 开发模式语义：开发地址本身被当作登录页；与 DEV 同源的其他路径 → business
test('U9 开发地址判为登录页', () => {
  const DEV = 'http://127.0.0.1:8001/web/screen/index/metroMain/x';
  assert.deepStrictEqual(classifyUrl(DEV, DEV), { kind: 'login' });
  assert.strictEqual(classifyUrl('http://127.0.0.1:8001/other/path', DEV).kind, 'business');
});
