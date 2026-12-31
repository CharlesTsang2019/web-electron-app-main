// ============================================================
// 主框架导航状态机（纯逻辑，不依赖 Electron，可单测）
// ------------------------------------------------------------
// 事件顺序（0A 探针实测，见 0B 方案 §4.3）：
//   失败路径：did-start-navigation → did-fail-load(主框架) → dom-ready → did-finish-load
//   成功路径：did-start-navigation → did-navigate → dom-ready → did-finish-load
//   同文档：  did-start-navigation(同文档) → did-navigate-in-page（无 did-navigate / did-finish-load）
// 状态：idle | loading | committed | failed
//   - did-navigate 仅主框架且真实提交后触发（错误页不触发）
//   - 子框架导航与同文档导航不改变状态
//   - ERR_ABORTED(-3) 是正常取消（如页面自行跳转被打断），不算失败，只记日志
// ============================================================

// 新建一份导航状态（每个 webContents 一份）
function createNavState () {
  return { seq: 0, status: 'idle', error: null };
}

// 新的主框架整页导航开始：seq + 1、进入 loading、复位旧失败标记（审查 P0-2 第 4 点：
// 新导航开始即复位，失败状态只对"本次"导航有效）。同文档导航与子框架导航原样返回。
function onStartNavigation (state, info) {
  info = info || {};
  if (info.isMainFrame !== true || info.isSameDocument === true) return state;
  state.seq += 1;
  state.status = 'loading';
  state.error = null;
  return state;
}

// 主框架导航真实提交（错误页不会触发该事件）
function onDidNavigate (state) {
  state.status = 'committed';
  return state;
}

// 加载失败：仅主框架且非 -3 记为 failed 并记录错误信息；子框架失败与 -3 原样返回
function onFailLoad (state, info) {
  info = info || {};
  if (info.isMainFrame !== true) return state;
  if (info.errorCode === -3) return state;
  state.status = 'failed';
  state.error = { code: info.errorCode, description: info.errorDescription };
  return state;
}

// 本次主框架导航是否处于失败状态（错误页）
function isPageFailed (state) {
  return !!state && state.status === 'failed';
}

// URL 判定收口（F5）：登录页 | 业务页 | 非法（错误页、非 http/https、跨源、不可解析）
// 沿用现有口径：只比 pathname，不做尾斜杠或编码归一化。已知局限：与登录 pathname
// 恰好相同的业务路径会被判成 login（如 /<tag>/user/login），见 0B 方案 U8。
// rawUrl / loginUrl 任一侧不可解析或非 http/https → invalid
function classifyUrl (rawUrl, loginUrl) {
  let url = null;
  let login = null;
  try { url = new URL(rawUrl); } catch (e) { url = null; }
  try { login = new URL(loginUrl); } catch (e) { login = null; }
  const nonHttp = (u) => !u || (u.protocol !== 'http:' && u.protocol !== 'https:');
  if (nonHttp(url)) return { kind: 'invalid', reason: 'non-http-origin' };
  if (nonHttp(login)) return { kind: 'invalid', reason: 'login-url-invalid' };
  if (url.origin !== login.origin) return { kind: 'invalid', reason: 'cross-origin' };
  if (url.pathname === login.pathname) return { kind: 'login' };
  return { kind: 'business' };
}

module.exports = { createNavState, onStartNavigation, onDidNavigate, onFailLoad, isPageFailed, classifyUrl };
