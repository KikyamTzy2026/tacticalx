import { io } from 'socket.io-client';
import { API_URL, getToken } from './api.js';

export const net = {
  socket: null,
  connect(handlers) {
    return new Promise((resolve, reject) => {
      this.disconnect();
      const s = io(API_URL || window.location.origin, { path: '/socket.io', transports: ['websocket'], auth: { token: getToken() }, reconnection: false });
      this.socket = s;
      s.on('connect', () => resolve(s));
      s.on('connect_error', (e) => reject(new Error(e.message === 'unauthorized' ? 'Session expired - please log in again' : 'Cannot connect to the multiplayer server')));
      s.on('disconnect', (reason) => handlers.onDisconnect?.(reason));
      s.on('kicked', (m) => handlers.onKicked?.(m));
      s.on('room:state', (st) => handlers.onState?.(st));
      s.on('snap', (p) => handlers.onSnap?.(p));
      s.on('ev', (e) => handlers.onEvent?.(e));
      s.on('p', (t) => s.emit('pp', t)); // server-side RTT measurement
    });
  },
  disconnect() { if (this.socket) { this.socket.removeAllListeners(); this.socket.close(); this.socket = null; } },
  emit(ev, ...a) { this.socket?.emit(ev, ...a); },
  request(ev, ...a) {
    return new Promise((resolve) => {
      if (!this.socket?.connected) return resolve({ ok: false, error: 'Not connected' });
      const t = setTimeout(() => resolve({ ok: false, error: 'Server did not respond' }), 8000);
      this.socket.emit(ev, ...a, (r) => { clearTimeout(t); resolve(r); });
    });
  },
};
