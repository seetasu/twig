'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// 只暴露白名单 IPC；凭证、文件系统、进程能力都不进入渲染进程。
const ALLOWED = [
  'api:call',
  'api:html',
  'api:streamAsk',
  'api:streamCancel',
  'desktop:login',
  'desktop:loginCancel',
  'desktop:loginStatus',
  'desktop:signout',
  'desktop:models',
  'desktop:exportRead'
];

contextBridge.exposeInMainWorld('chatbranchDesktop', {
  isDesktop: true,
  version: '1.1.0',
  invoke: (channel, payload) => {
    if (!ALLOWED.includes(channel)) return Promise.reject(new Error('不允许的本地调用'));
    return ipcRenderer.invoke(channel, payload);
  },
  onStream: (id, callback) => {
    if (typeof callback !== 'function') return () => {};
    const eventChannel = 'stream:' + id + ':event';
    const endChannel = 'stream:' + id + ':end';
    const onEvent = (_event, name, payload) => callback(name, payload);
    const onEnd = () => callback('__end__', {});
    ipcRenderer.on(eventChannel, onEvent);
    ipcRenderer.on(endChannel, onEnd);
    return () => {
      ipcRenderer.removeListener(eventChannel, onEvent);
      ipcRenderer.removeListener(endChannel, onEnd);
    };
  }
});
