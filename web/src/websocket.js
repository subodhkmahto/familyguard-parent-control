// FamilyGuard Web Dashboard - Resilient WebSocket Client
// Standard ES Module: Real-time Telemetry, Command Dispatch, Family Switching & Heartbeat Management

import { WS_URL, ApiClient } from './api.js';

class WebSocketManager {
  constructor() {
    this.ws = null;
    this.reconnectTimer = null;
    this.reconnectDelay = 2000;
    this.maxReconnectDelay = 30000;
    this.listeners = new Map();
    this.status = 'DISCONNECTED'; // 'CONNECTING' | 'CONNECTED' | 'DISCONNECTED' | 'AUTH_FAILED'
    this.familyId = null;
    this.authenticatedFamilyId = null;
    this.connectionEpoch = 0;
  }

  connect(familyId) {
    if (!familyId) {
      this.disconnect();
      return;
    }

    // 1. If switching to a different family while a connection exists, dispose the previous connection first
    if (this.familyId && this.familyId !== familyId) {
      this.disconnect();
    }

    this.familyId = familyId;

    // 2. Prevent duplicate connection attempts if already connecting/connected to the same family
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      if (this.authenticatedFamilyId === familyId) {
        return; // Already authenticated for this family
      }
      // If connected but not authenticated for this family, disconnect and reconnect
      this.disconnect();
      this.familyId = familyId;
    }

    const token = ApiClient.getAccessToken();
    if (!token) {
      this.updateStatus('DISCONNECTED', 'No Access Token');
      return;
    }

    // Advance connection epoch to invalidate callbacks from previous connections
    this.connectionEpoch += 1;
    const currentEpoch = this.connectionEpoch;
    this.authenticatedFamilyId = null;

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.updateStatus('CONNECTING', 'Connecting...');
    try {
      this.ws = new WebSocket(WS_URL);

      this.ws.onopen = () => {
        if (this.connectionEpoch !== currentEpoch) return;
        // Send Parent Authentication Frame for the target family
        this.ws.send(JSON.stringify({
          type: 'AUTH',
          token,
          familyId: this.familyId,
        }));
      };

      this.ws.onmessage = (event) => {
        if (this.connectionEpoch !== currentEpoch) return;
        try {
          const msg = JSON.parse(event.data);
          this.handleIncomingMessage(msg, currentEpoch);
        } catch (e) {
          console.error('[WS Parse Error]', e);
        }
      };

      this.ws.onclose = (event) => {
        if (this.connectionEpoch !== currentEpoch) return;
        this.ws = null;
        this.authenticatedFamilyId = null;
        if (this.status !== 'AUTH_FAILED') {
          this.updateStatus('DISCONNECTED', 'Disconnected');
          this.scheduleReconnect(currentEpoch);
        }
      };

      this.ws.onerror = (err) => {
        if (this.connectionEpoch !== currentEpoch) return;
        console.warn('[WS Error]', err);
      };
    } catch (e) {
      console.error('[WS Init Error]', e);
      this.scheduleReconnect(currentEpoch);
    }
  }

  handleIncomingMessage(msg, epoch) {
    if (this.connectionEpoch !== epoch) return;

    if (msg.type === 'AUTH_SUCCESS') {
      this.reconnectDelay = 2000;
      this.authenticatedFamilyId = this.familyId;
      this.updateStatus('CONNECTED', '● WebSocket Connected');
      this.emit('auth_success', msg);
    } else if (msg.type === 'AUTH_FAILED') {
      this.authenticatedFamilyId = null;
      this.updateStatus('AUTH_FAILED', '○ Authentication Failed');
      this.emit('auth_failed', msg);
      if (this.ws) {
        try { this.ws.close(); } catch (_) {}
      }
    } else {
      // Ignore data frames if not authenticated for current family
      if (!this.authenticatedFamilyId || this.authenticatedFamilyId !== this.familyId) {
        return;
      }

      if (msg.type === 'LIVE_LOCATION_UPDATE') {
        this.emit('location_update', msg);
      } else if (msg.type === 'COMMAND_STATUS_CHANGED') {
        this.emit('command_status', msg);
      } else if (msg.type === 'DEVICE_REVOKED') {
        this.emit('device_revoked', msg);
      } else if (msg.type === 'ACCOUNT_DELETED') {
        this.emit('account_deleted', msg);
      }

      // Generic listener
      this.emit('message', msg);
    }
  }

  scheduleReconnect(epoch) {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (!ApiClient.isAuthenticated() || !this.familyId) return;

    this.reconnectTimer = setTimeout(() => {
      if (this.connectionEpoch !== epoch) return; // Stale reconnect
      this.reconnectDelay = Math.min(this.reconnectDelay * 1.5, this.maxReconnectDelay);
      this.connect(this.familyId);
    }, this.reconnectDelay);
  }

  disconnect() {
    this.connectionEpoch += 1; // Invalidate any in-flight socket callbacks
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onclose = null;
        this.ws.onerror = null;
        this.ws.close();
      } catch (_) {}
      this.ws = null;
    }
    this.authenticatedFamilyId = null;
    this.updateStatus('DISCONNECTED', '○ WebSocket Disconnected');
  }

  sendCommand(targetDeviceId, action, payload = {}) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error('WebSocket is not connected');
    }
    if (this.status !== 'CONNECTED' || !this.authenticatedFamilyId || this.authenticatedFamilyId !== this.familyId) {
      throw new Error('WebSocket is not authenticated for currently selected family');
    }

    const commandId = 'cmd_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
    this.ws.send(JSON.stringify({
      type: 'DEVICE_COMMAND',
      targetDeviceId,
      action,
      payload,
      commandId,
    }));
    return commandId;
  }

  updateStatus(status, text) {
    this.status = status;
    const indicator = document.getElementById('ws-indicator');
    if (indicator) {
      if (status === 'CONNECTED') {
        indicator.className = 'status-pill status-online';
        indicator.innerText = '● WebSocket Connected';
      } else if (status === 'CONNECTING') {
        indicator.className = 'status-pill status-warning';
        indicator.innerText = '◌ Connecting...';
      } else {
        indicator.className = 'status-pill status-danger';
        indicator.innerText = text || '○ WebSocket Disconnected';
      }
    }
    this.emit('status_change', { status, text });
  }

  on(event, callback) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, []);
    }
    this.listeners.get(event).push(callback);
    return () => this.off(event, callback);
  }

  off(event, callback) {
    if (!this.listeners.has(event)) return;
    const subs = this.listeners.get(event).filter((cb) => cb !== callback);
    this.listeners.set(event, subs);
  }

  emit(event, data) {
    if (!this.listeners.has(event)) return;
    this.listeners.get(event).forEach((cb) => {
      try {
        cb(data);
      } catch (e) {
        console.error('[WS Listener Error]', e);
      }
    });
  }
}

export const wsClient = new WebSocketManager();
