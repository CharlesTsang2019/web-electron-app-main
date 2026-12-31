// ============================================================
// 客户端数据注入（MAC / stationId）——纯逻辑部分
// ------------------------------------------------------------
// 从 index.js 迁出的两块纯逻辑，便于脱离 Electron 单测（node --test test/）：
//   - buildClientPayload：注入数据打包（mac 取不到时写空串，与 Cookie 侧口径一致）
//   - buildInjectScript：页面内执行的注入脚本文本（首行自检 location.protocol，
//     错误页直接返回 skipped，主进程据此跳过写入且不清理存储、不刷新）
//   - planCookieWrites：Cookie 值比对（0B F9：值未变的键跳过 cookies.set）
// Electron 侧的取值与读写（getMacAddress / cookies.set / executeJavaScript）仍在 index.js。
// 注意：buildInjectScript 返回的脚本串首字符必须是 "("，
// 便于单测用 new Function('return ' + script) 直接执行（return 后不能紧跟换行，会被 ASI 截断）。
// ============================================================

// localStorage 存储的键名，前端可用 localStorage.getItem('mac') 读取
const MAC_STORAGE_KEY = 'mac';
// stationId 在 localStorage 中的键名，前端可用 localStorage.getItem('stationId') 读取
const STATIONID_STORAGE_KEY = 'stationId';

// 打包注入数据：stationIdList 存原始数组 JSON；mac 取不到时统一写空串（0B F3：
// 旧实现经 String(v) 会把 null 存成字符串 "null"，Web 端读取处的 || 默认值对 "null" 不生效）
function buildClientPayload (mac, stationIds) {
  return {
    [MAC_STORAGE_KEY]: mac == null ? '' : mac,
    [STATIONID_STORAGE_KEY]: stationIds.join(','),
    [`${STATIONID_STORAGE_KEY}List`]: JSON.stringify(stationIds)
  };
}

// 页面内执行的注入脚本文本：逐项与现有值比对、缺啥补啥，幂等可重复调用；
// 返回 { ok, changed }，失败时附错误信息，错误页（非 http/https 源）返回 { ok:false, skipped:true }
function buildInjectScript (payload) {
  return `(() => {
    if (location.protocol !== 'http:' && location.protocol !== 'https:') {
      return { ok: false, skipped: true, reason: 'non-http-origin', href: location.href };
    }
    const data = ${JSON.stringify(payload)};
    let ok = true, errInfo = null, changed = [];
    try {
      for (const [k, v] of Object.entries(data)) {
        if (localStorage.getItem(k) !== String(v)) {
          localStorage.setItem(k, v);
          changed.push(k);
        }
      }
    } catch (e) {
      ok = false;
      errInfo = { name: e && e.name, message: e && e.message, stack: e && e.stack };
      // localStorage 被禁用：尝试从 cookie 读取并回填（若此时仍可用）
      try {
        document.cookie.split(';').forEach(pair => {
          const idx = pair.indexOf('=');
          if (idx === -1) return;
          const ck = pair.slice(0, idx).trim();
          const cv = decodeURIComponent(pair.slice(idx + 1).trim());
          if (Object.prototype.hasOwnProperty.call(data, ck)) {
            try { localStorage.setItem(ck, cv); } catch (_) {}
          }
        });
      } catch (_) {}
    }
    return Object.assign({ ok, changed }, errInfo || {});
  })()`;
}

// 规划本次需要写入的 Cookie（0B F9）：written 为进程级 Map（键 origin|name → 上次写入值）。
// 首次（或值变化时）返回待写项 { name, value } 并登记；值未变则跳过不返回。
function planCookieWrites (origin, payload, written) {
  const writes = [];
  for (const [key, rawValue] of Object.entries(payload)) {
    const value = String(rawValue == null ? '' : rawValue);
    const mapKey = `${origin}|${key}`;
    if (written.get(mapKey) === value) continue;
    written.set(mapKey, value);
    writes.push({ name: key, value });
  }
  return writes;
}

module.exports = { MAC_STORAGE_KEY, STATIONID_STORAGE_KEY, buildClientPayload, buildInjectScript, planCookieWrites };
