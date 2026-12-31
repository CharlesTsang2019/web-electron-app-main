const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  closeApp: () => ipcRenderer.send('close-app'),
  // 打印预览：将当前窗口页面生成 PDF 并在独立窗口中预览。
  // 无入参——打印参数由主进程固定，不接收页面传入的路径/URL/打印机等任何参数；
  // 返回 Promise，成功 resolve，失败 reject（调用方用 try/catch 或 .catch 感知）
  printPreview: () => ipcRenderer.invoke('print:preview')
});