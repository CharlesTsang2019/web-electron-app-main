const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  closeApp: () => ipcRenderer.send('close-app'),
  // 添加清空缓存的方法
  clearCache: () => {
    return new Promise((resolve, reject) => {
      ipcRenderer.send('clear-cache');

      // 监听成功响应
      ipcRenderer.once('clear-cache-success', () => {
        resolve();
      });

      // 监听错误响应
      ipcRenderer.once('clear-cache-error', () => {
        reject(new Error('缓存清理失败'));
      });
    });
  }
});