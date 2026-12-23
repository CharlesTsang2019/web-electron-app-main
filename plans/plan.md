# 计划：从 C:\Metrolic\iscs.ini 读取登录页配置

## 背景
[`index.js`](index.js:68) 第 68 行登录 URL 为硬编码：
```
http://10.140.100.1:31800/web/metro/login?projectId=29c3abf1-d585-4731-b92f-46f8fed67f75
```
需要改为从外部配置文件 `C:\Metrolic\iscs.ini` 读取。

## 决策（已与用户确认）
- 解析方式：**无依赖手写轻量 INI 解析器**，不修改 package.json
- 配置结构：**拆分 protocol / host / port / path / projectId 等字段**，代码中拼接成完整 URL

## 一、配置文件结构（生成模板 `iscs.ini`）

部署机器实际路径：`C:\Metrolic\iscs.ini`
项目根目录提供模板 `iscs.ini`，部署时复制到上述路径。

```ini
# 天津地铁 ISCS 客户端配置
# 部署时将本文件复制到 C:\Metrolic\iscs.ini

[App]
# 协议：http 或 https
protocol=http
# 服务器地址
host=10.140.100.1
# 端口
port=31800
# 登录页路径
path=/web/metro/login
# 项目ID
projectId=29c3abf1-d585-4731-b92f-46f8fed67f75
```

## 二、index.js 改动点

1. 引入 `fs` 模块。
2. 新增轻量 INI 解析函数 `parseIni(content)`：
   - 支持注释行（`#` 或 `;` 开头）
   - 支持 section（如 `[App]`）
   - 支持 `key=value`，自动去除首尾空格
   - 返回扁平对象（本项目只需 key/value，section 可忽略或保留前缀）
3. 新增配置读取函数 `getAppConfig()`：
   - 读取 `C:\Metrolic\iscs.ini`（用常量 `CONFIG_PATH` 定义，便于维护）
   - 调用 `parseIni` 解析
   - 校验 host/port/path/projectId 等必要字段是否齐全
   - **容错**：文件不存在或字段缺失时，回退到当前默认 URL 并 `console.warn` 提示
   - 字段齐全时拼接：`protocol://host:port/path?projectId=xxx`
4. 替换第 68 行硬编码 URL 为读取得到的配置 URL。

## 三、读取流程

```mermaid
flowchart TD
    A[应用启动 whenReady] --> B[createWindow 调用 getAppConfig]
    B --> C{iscs.ini 是否存在}
    C -->|存在| D[parseIni 解析键值对]
    C -->|不存在| E[回退默认 URL 并打印警告]
    D --> F{必要字段是否齐全}
    F -->|齐全| G[拼接完整 URL]
    F -->|缺失| E
    G --> H[loadURL 加载页面]
    E --> H
```

## 四、待执行步骤（见 todo list）
