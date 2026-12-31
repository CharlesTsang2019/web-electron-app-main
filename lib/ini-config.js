// ============================================================
// INI 配置读取与缓存（0B F4）——纯逻辑，不依赖 Electron，可单测
// ------------------------------------------------------------
// 背景：getAppConfig / getStationIds / getScreenConfig 每次调用都同步读盘，
// 且 isTrustedPrintOrigin 每次打印请求也会触发 getAppConfig。改为按
// 「路径 + mtimeMs + size」缓存并冻结结果：文件未变时返回同一对象（loaded=false），
// 仅真正读盘时返回 loaded=true；调用方按「配置版本」只打印一次「已加载」日志（未变文件返回同一冻结对象）。
// 不缓存 stat 失败（文件之后出现仍可读到）；不加 TTL。
// 读取与 stat 之间文件被改的竞态：缓存里是旧 mtime，下次调用发现变化会重读，自愈。
// ============================================================
const fs = require('fs');

// 缓存项：{ configPath, mtimeMs, size, config }；仅保留最近一个路径的缓存
let cached = null;
let readCount = 0;
let hitCount = 0;

// 轻量 INI 解析器：支持注释行（# / ;）、section、key=value，无第三方依赖
function parseIni (content) {
  const result = {};
  const lines = content.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    // 跳过空行与注释
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    // 跳过 section 行（如 [App]），本项目只需 key/value
    if (line.startsWith('[') && line.endsWith(']')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex === -1) continue;
    const key = line.slice(0, eqIndex).trim();
    const value = line.slice(eqIndex + 1).trim();
    if (key) result[key] = value;
  }
  return result;
}

// 读取 INI 并缓存：返回 { config, loaded }
//   - 文件不存在 / stat 失败：{ config: null, loaded: false }（不缓存否定结果）
//   - 路径、mtimeMs、size 均未变：返回缓存 { config, loaded: false }
//   - 否则读盘解析：{ config: Object.freeze(...), loaded: true }
function loadIniConfig (configPath) {
  let stat;
  try {
    stat = fs.statSync(configPath);
  } catch (error) {
    return { config: null, loaded: false };
  }
  if (cached && cached.configPath === configPath &&
      cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    hitCount += 1;
    return { config: cached.config, loaded: false };
  }
  const content = fs.readFileSync(configPath, 'utf-8');
  const config = Object.freeze(parseIni(content));
  cached = { configPath, mtimeMs: stat.mtimeMs, size: stat.size, config };
  readCount += 1;
  return { config, loaded: true };
}

// 读取统计（单测与排查用）：reads = 实际读盘次数，hits = 命中缓存次数
function getIniStats () {
  return { reads: readCount, hits: hitCount };
}

module.exports = { parseIni, loadIniConfig, getIniStats };
