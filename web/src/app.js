// FamilyGuard Web Dashboard - Main Application Controller
// Fully Connected to Backend REST APIs & Real-time WebSocket Protocol

import { ApiClient, API_BASE } from './api.js';
import { wsClient } from './websocket.js';

// Application State
const state = {
  user: null,
  families: [],
  activeFamilyId: null,
  children: [],
  activeChildId: null,
  devices: [],
  activeDeviceId: null,
  currentPage: 'dashboard',
};

// UI Notification Toast System
export function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.innerText = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateX(100%)';
    toast.style.transition = 'all 0.3s ease';
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

// Modal Dialog Controller
export function openModal(title, contentHtml, onConfirm = null, confirmText = 'Confirm') {
  const container = document.getElementById('modal-container');
  if (!container) return;
  container.innerHTML = `
    <div class="modal-overlay" id="active-modal-overlay">
      <div class="modal-content">
        <div class="modal-header">
          <h3>${title}</h3>
          <button class="modal-close" id="modal-close-btn">&times;</button>
        </div>
        <div class="modal-body">${contentHtml}</div>
        <div style="display: flex; justify-content: flex-end; gap: 0.75rem; margin-top: 1.5rem;">
          <button class="btn btn-outline" id="modal-cancel-btn">Cancel</button>
          ${onConfirm ? `<button class="btn btn-primary" id="modal-confirm-btn">${confirmText}</button>` : ''}
        </div>
      </div>
    </div>
  `;

  document.getElementById('modal-close-btn')?.addEventListener('click', closeModal);
  document.getElementById('modal-cancel-btn')?.addEventListener('click', closeModal);
  if (onConfirm) {
    document.getElementById('modal-confirm-btn')?.addEventListener('click', () => {
      onConfirm();
    });
  }
}

export function closeModal() {
  const container = document.getElementById('modal-container');
  if (container) container.innerHTML = '';
}

// UI State Rendering Helpers
function renderLoading(message = 'Loading data from FamilyGuard server...') {
  return `
    <div class="card">
      <div class="loading-state">
        <div class="spinner"></div>
        <p>${message}</p>
      </div>
    </div>
  `;
}

function renderError(message, retryFnName = null) {
  return `
    <div class="card">
      <div class="error-banner">
        <span>⚠️ ${escapeHtml(message)}</span>
        ${retryFnName ? `<button class="btn btn-outline" style="padding: 0.25rem 0.5rem; font-size: 0.75rem;" onclick="${retryFnName}()">Retry</button>` : ''}
      </div>
    </div>
  `;
}

function renderEmpty(icon, title, message, actionBtnHtml = '') {
  return `
    <div class="card">
      <div class="empty-state">
        <div class="empty-state-icon">${icon}</div>
        <div class="empty-state-title">${title}</div>
        <div class="empty-state-text">${message}</div>
        ${actionBtnHtml}
      </div>
    </div>
  `;
}

function escapeHtml(str) {
  if (typeof str !== 'string') return String(str ?? '');
  return str.replace(/[&<>'"]/g, 
    tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag)
  );
}

// Global Actions Exposure for Inline HTML Event Listeners
window.__FG = {
  async approveRequest(reqId) {
    try {
      await ApiClient.put(`/families/${state.activeFamilyId}/approval-requests/${reqId}`, { decision: 'APPROVED' });
      showToast('App request approved successfully', 'success');
      navigateTo('app-approvals');
    } catch (e) {
      showToast('Failed to approve request: ' + e.message, 'danger');
    }
  },

  async rejectRequest(reqId) {
    try {
      await ApiClient.put(`/families/${state.activeFamilyId}/approval-requests/${reqId}`, { decision: 'REJECTED' });
      showToast('App request rejected', 'info');
      navigateTo('app-approvals');
    } catch (e) {
      showToast('Failed to reject request: ' + e.message, 'danger');
    }
  },

  async openCreateFamilyModal() {
    openModal(
      'Create Family Space',
      `
        <div class="form-group">
          <label class="form-label">Family Name</label>
          <input type="text" id="modal-family-name" class="form-input" placeholder="e.g. Mahto Family" required>
        </div>
      `,
      async () => {
        const name = document.getElementById('modal-family-name')?.value.trim();
        if (!name) {
          showToast('Please enter a family name', 'danger');
          return;
        }
        try {
          await ApiClient.post('/families', { name });
          closeModal();
          showToast(`Family "${name}" created`, 'success');
          await loadFamilyMetadata();
          navigateTo('dashboard');
        } catch (e) {
          showToast('Failed to create family: ' + e.message, 'danger');
        }
      },
      'Create Family'
    );
  },

  async openAddChildModal() {
    openModal(
      'Add Supervised Child Profile',
      `
        <div class="form-group">
          <label class="form-label">Child Name</label>
          <input type="text" id="modal-child-name" class="form-input" placeholder="e.g. Leo Jenkins" required>
        </div>
        <div class="form-group">
          <label class="form-label">Age</label>
          <input type="number" id="modal-child-age" class="form-input" placeholder="e.g. 11" min="1" max="17" required>
        </div>
      `,
      async () => {
        const name = document.getElementById('modal-child-name')?.value.trim();
        const age = parseInt(document.getElementById('modal-child-age')?.value, 10);
        if (!name || isNaN(age)) {
          showToast('Please provide valid child name and age', 'danger');
          return;
        }
        try {
          await ApiClient.post(`/families/${state.activeFamilyId}/children`, { name, age });
          closeModal();
          showToast(`Child profile "${name}" created`, 'success');
          await loadFamilyMetadata();
          navigateTo('children');
        } catch (e) {
          showToast('Failed to create child: ' + e.message, 'danger');
        }
      },
      'Create Child Profile'
    );
  },

  async openPairDeviceModal(childId, childName) {
    try {
      const pairing = await ApiClient.post(`/families/${state.activeFamilyId}/children/${childId}/pair`, {});
      const code = pairing.session?.pairingCode || pairing.pairingCode || pairing.code || '------';
      const pairLink = `${window.location.origin}/?pair=${encodeURIComponent(code)}&family=${encodeURIComponent(state.activeFamilyId)}`;
      const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(pairLink)}`;
      openModal(
        `Pair Device for ${escapeHtml(childName)}`,
        `
          <div style="text-align: center; padding: 0.75rem 0;">
            <p style="font-size: 0.9rem; color: var(--text-muted); margin-bottom: 0.75rem;">
              Enter this 6-digit numerical pairing code into the <strong>FamilyGuard Child App</strong> on the child's Android phone:
            </p>
            <div style="font-size: 2.5rem; font-weight: 800; letter-spacing: 0.45rem; color: var(--primary); margin: 1rem 0; font-family: monospace;">
              ${escapeHtml(code)}
            </div>
            <div style="margin: 1rem 0;">
              <img src="${qrUrl}" alt="Pairing QR Code" style="width: 160px; height: 160px; border: 1px solid var(--border); border-radius: 8px; padding: 6px; background: #fff;" />
            </div>
            <div style="display: flex; gap: 0.5rem; margin: 0.75rem 0;">
              <input type="text" id="pair-link-input" class="form-input" value="${escapeHtml(pairLink)}" readonly style="font-size: 0.8rem;">
              <button type="button" class="btn btn-outline" style="white-space: nowrap;" onclick="navigator.clipboard.writeText(document.getElementById('pair-link-input').value); window.showToast ? showToast('Pairing link copied!', 'success') : null;">Copy Link</button>
            </div>
            <span class="status-pill status-warning">⏳ Valid for 5 minutes</span>
            <p style="font-size: 0.8rem; color: var(--text-muted); margin-top: 0.75rem;">
              Pairing uses a single-use cryptographic nonce. Once entered, the device receives an encrypted device JWT.
            </p>
          </div>
        `,
        null
      );
    } catch (e) {
      showToast('Failed to generate pairing code: ' + e.message, 'danger');
    }
  },

  async openAddGeofenceModal() {
    if (!state.activeChildId) {
      showToast('Select a child profile first', 'warning');
      return;
    }
    openModal(
      'Create Safe Geofence',
      `
        <div class="form-group">
          <label class="form-label">Geofence Name</label>
          <input type="text" id="modal-gf-name" class="form-input" placeholder="e.g. Home Safe Zone" required>
        </div>
        <div class="form-group">
          <label class="form-label">Latitude</label>
          <input type="number" step="0.0001" id="modal-gf-lat" class="form-input" placeholder="e.g. 28.6139" required>
        </div>
        <div class="form-group">
          <label class="form-label">Longitude</label>
          <input type="number" step="0.0001" id="modal-gf-lng" class="form-input" placeholder="e.g. 77.2090" required>
        </div>
        <div class="form-group">
          <label class="form-label">Radius (meters)</label>
          <input type="number" id="modal-gf-radius" class="form-input" value="200" min="50" max="5000" required>
        </div>
      `,
      async () => {
        const name = document.getElementById('modal-gf-name')?.value.trim();
        const latitude = parseFloat(document.getElementById('modal-gf-lat')?.value);
        const longitude = parseFloat(document.getElementById('modal-gf-lng')?.value);
        const radiusMeters = parseInt(document.getElementById('modal-gf-radius')?.value, 10);
        if (!name || isNaN(latitude) || isNaN(longitude) || isNaN(radiusMeters)) {
          showToast('Please provide valid geofence coordinates and radius', 'danger');
          return;
        }
        try {
          await ApiClient.post(`/families/${state.activeFamilyId}/children/${state.activeChildId}/geofences`, {
            name, latitude, longitude, radiusMeters
          });
          closeModal();
          showToast(`Geofence "${name}" created`, 'success');
          navigateTo('location');
        } catch (e) {
          showToast('Failed to create geofence: ' + e.message, 'danger');
        }
      },
      'Create Geofence'
    );
  },

  async deleteGeofence(fenceId) {
    if (!confirm('Delete this geofence safe zone?')) return;
    try {
      await ApiClient.delete(`/families/${state.activeFamilyId}/geofences/${fenceId}`);
      showToast('Geofence removed', 'info');
      navigateTo('location');
    } catch (e) {
      showToast('Failed to delete geofence: ' + e.message, 'danger');
    }
  },

  async toggleAppBlock(packageName, appName, currentBlocked) {
    try {
      await ApiClient.post(`/families/${state.activeFamilyId}/children/${state.activeChildId}/apps`, {
        packageName,
        appName,
        isBlocked: !currentBlocked,
        dailyLimitMinutes: 0
      });
      showToast(`${appName} is now ${!currentBlocked ? 'BLOCKED' : 'ALLOWED'}`, 'success');
      navigateTo('app-usage');
    } catch (e) {
      showToast('Failed to update app rule: ' + e.message, 'danger');
    }
  },

  async savePolicy() {
    const limitInput = document.getElementById('daily-limit-input');
    const startInput = document.getElementById('curfew-start-input');
    const endInput = document.getElementById('curfew-end-input');
    const enforceInput = document.getElementById('curfew-enforce-input');

    if (!limitInput || !state.activeChildId) return;

    try {
      await ApiClient.put(`/families/${state.activeFamilyId}/children/${state.activeChildId}/policy`, {
        dailyScreenTimeMinutes: parseInt(limitInput.value, 10),
        bedtimeStart: startInput ? startInput.value : '21:30',
        bedtimeEnd: endInput ? endInput.value : '07:00',
        isBedtimeEnforced: enforceInput ? enforceInput.checked : true,
      });
      showToast('Screen time policy synced successfully', 'success');
      navigateTo('screen-time');
    } catch (e) {
      showToast('Failed to save policy: ' + e.message, 'danger');
    }
  },

  async dispatchDeviceCommand(action, payload = {}) {
    if (!state.activeDeviceId) {
      showToast('No active supervised device available', 'warning');
      return;
    }
    try {
      const cmdId = wsClient.sendCommand(state.activeDeviceId, action, payload);
      showToast(`Command ${action} sent to device (ID: ${cmdId})`, 'success');
    } catch (e) {
      showToast('Command dispatch failed: ' + e.message, 'danger');
    }
  },

  async requestLiveSession(sessionType) {
    if (!state.activeChildId || !state.activeDeviceId) {
      showToast('A registered child profile and device are required for sessions', 'warning');
      return;
    }
    try {
      const session = await ApiClient.post(`/families/${state.activeFamilyId}/sessions/request`, {
        childProfileId: state.activeChildId,
        deviceId: state.activeDeviceId,
        sessionType,
      });
      showToast(`Requested ${sessionType} session. Awaiting child on-device consent.`, 'info');
      navigateTo('sessions');
    } catch (e) {
      showToast('Session request failed: ' + e.message, 'danger');
    }
  },

  async unpairDevice(deviceId) {
    if (!confirm('Are you sure you want to unpair this device? Child supervision will end immediately.')) return;
    try {
      await ApiClient.delete(`/families/${state.activeFamilyId}/devices/${deviceId}`);
      showToast('Device unpaired and authorization revoked', 'info');
      await loadFamilyMetadata();
      navigateTo('devices');
    } catch (e) {
      showToast('Failed to unpair device: ' + e.message, 'danger');
    }
  },

  async revokeMedia(mediaId) {
    if (!confirm('Remove this photo from the shared vault?')) return;
    try {
      await ApiClient.delete(`/families/${state.activeFamilyId}/media/${mediaId}`);
      showToast('Media revoked', 'info');
      navigateTo('gallery');
    } catch (e) {
      showToast('Failed to revoke media: ' + e.message, 'danger');
    }
  },

  async exportData() {
    try {
      const token = ApiClient.getAccessToken();
      const res = await fetch(`${API_BASE}/families/${state.activeFamilyId}/export`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!res.ok) throw new Error(`Export failed with HTTP ${res.status}`);
      const blob = await res.blob();
      const downloadUrl = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = downloadUrl;
      a.download = `familyguard_export_${state.activeFamilyId}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(downloadUrl);
      showToast('Family data export downloaded', 'success');
    } catch (e) {
      showToast('Export error: ' + e.message, 'danger');
    }
  },

  async deleteAccount() {
    const confirmation = prompt('TYPE "DELETE" to permanently erase your family account and all associated telemetry under GDPR / DPDP:');
    if (confirmation !== 'DELETE') {
      showToast('Account deletion cancelled', 'info');
      return;
    }
    try {
      await ApiClient.delete(`/families/${state.activeFamilyId}/account`);
      showToast('Family account erased permanently', 'info');
      ApiClient.clearSession();
      wsClient.disconnect();
      updateHeaderUser();
      navigateTo('auth');
    } catch (e) {
      showToast('Failed to delete account: ' + e.message, 'danger');
    }
  },

  selectChild(childId) {
    state.activeChildId = childId;
    navigateTo(state.currentPage);
  },

  selectDevice(deviceId) {
    state.activeDeviceId = deviceId;
    navigateTo('device-details');
  },

  async handleLogin(event) {
    event.preventDefault();
    const email = document.getElementById('login-email')?.value.trim();
    const password = document.getElementById('login-password')?.value;

    if (!email || !password) {
      showToast('Please enter both email and password', 'danger');
      return;
    }

    try {
      const result = await ApiClient.post('/auth/login', { email, password });
      ApiClient.setSession(result.user, result.accessToken, result.refreshToken);
      state.user = result.user;
      showToast(`Welcome back, ${result.user.name}!`, 'success');
      await initializeAuthenticatedSession();
      navigateTo('dashboard');
    } catch (e) {
      showToast('Sign in failed: ' + e.message, 'danger');
    }
  },

  async handleRegister(event) {
    event.preventDefault();
    const name = document.getElementById('reg-name')?.value.trim();
    const email = document.getElementById('reg-email')?.value.trim();
    const otp = document.getElementById('reg-otp')?.value.trim();
    const password = document.getElementById('reg-password')?.value;

    if (!name || !email || !password) {
      showToast('All registration fields are required', 'danger');
      return;
    }

    try {
      const result = await ApiClient.post('/auth/register', { name, email, password, role: 'PARENT' });
      ApiClient.setSession(result.user, result.accessToken, result.refreshToken);
      state.user = result.user;

      // Auto-create initial family for the parent
      const newFam = await ApiClient.post('/families', { name: `${name}'s Family` });
      showToast('Account registered and family space created!', 'success');
      await initializeAuthenticatedSession();
      navigateTo('dashboard');
    } catch (e) {
      showToast('Registration failed: ' + e.message, 'danger');
    }
  },

  async signOut() {
    if (this._isLoggingOut) return;
    this._isLoggingOut = true;
    try {
      const refreshToken = ApiClient.getRefreshToken();
      if (refreshToken) {
        await ApiClient.post('/auth/logout', { refreshToken }).catch(() => {});
      }
    } catch (_) {
      // Network failure must not leave a usable local session
    } finally {
      ApiClient.clearSession();
      wsClient.disconnect();
      state.user = null;
      state.families = [];
      state.activeFamilyId = null;
      state.children = [];
      state.activeChildId = null;
      state.devices = [];
      state.activeDeviceId = null;
      updateHeaderUser();
      this._isLoggingOut = false;
      showToast('Signed out successfully', 'info');
      navigateTo('auth');
    }
  }
};

// 17 Real Page Renderers
const pages = {
  // 1. Family Dashboard Overview
  dashboard: async () => {
    if (!state.activeFamilyId) {
      return `
        <div class="card" style="text-align: center; padding: 3rem 1.5rem;">
          <div style="font-size: 3rem; margin-bottom: 0.75rem;">🏠</div>
          <h3 style="margin-bottom: 0.5rem;">No Family Space</h3>
          <p style="color: var(--text-muted); margin-bottom: 1.5rem;">Please create a family space to begin supervising devices.</p>
          <button class="btn btn-primary" onclick="window.__FG.openCreateFamilyModal()">+ Create Family Space</button>
        </div>
      `;
    }

    try {
      const [devices, children, requests] = await Promise.all([
        ApiClient.get(`/families/${state.activeFamilyId}/devices`),
        ApiClient.get(`/families/${state.activeFamilyId}/children`),
        ApiClient.get(`/families/${state.activeFamilyId}/approval-requests`),
      ]);

      state.devices = devices;
      state.children = children;
      if (!state.activeChildId && children.length > 0) state.activeChildId = children[0].id;
      if (!state.activeDeviceId && devices.length > 0) state.activeDeviceId = devices[0].id;

      let usageData = { totalScreenTimeMinutes: 0 };
      let locationData = null;
      if (state.activeChildId) {
        usageData = await ApiClient.get(`/families/${state.activeFamilyId}/children/${state.activeChildId}/usage`).catch(() => ({ totalScreenTimeMinutes: 0 }));
        locationData = await ApiClient.get(`/families/${state.activeFamilyId}/children/${state.activeChildId}/location`).catch(() => null);
      }

      const activeDev = devices.find(d => d.id === state.activeDeviceId) || devices[0];
      const hours = Math.floor((usageData.totalScreenTimeMinutes || 0) / 60);
      const mins = (usageData.totalScreenTimeMinutes || 0) % 60;
      const screenTimeStr = `${hours}h ${mins}m`;

      return `
        <div class="grid-cols-4">
          <div class="card">
            <h3>Supervised Devices</h3>
            <div class="stat-value">${devices.length} Registered</div>
            <div class="stat-sub">${activeDev ? `${escapeHtml(activeDev.deviceName)} (${escapeHtml(activeDev.model)})` : 'No devices paired yet'}</div>
          </div>
          <div class="card">
            <h3>Screen Time Today</h3>
            <div class="stat-value">${screenTimeStr}</div>
            <div class="stat-sub">${state.activeChildId ? 'Live Telemetry Ingested' : 'No child profile'}</div>
          </div>
          <div class="card">
            <h3>Location Freshness</h3>
            <div class="stat-value" style="color: ${locationData ? 'var(--success)' : 'var(--text-muted)'};">
              ${locationData ? (locationData.freshnessMinutes < 15 ? 'Fresh' : `${locationData.freshnessMinutes}m ago`) : 'Unavailable'}
            </div>
            <div class="stat-sub">${locationData ? `Accuracy: ±${locationData.accuracy}m` : 'Awaiting device GPS ping'}</div>
          </div>
          <div class="card">
            <h3>Battery Status</h3>
            <div class="stat-value" style="color: ${activeDev && activeDev.batteryLevel < 20 ? 'var(--danger)' : 'var(--success)'};">
              ${activeDev ? `${activeDev.batteryLevel}%` : 'N/A'}
            </div>
            <div class="stat-sub">${activeDev ? (activeDev.isCharging ? '⚡ Charging on AC Power' : 'Discharging on Battery') : 'Device offline'}</div>
          </div>
        </div>

        <div class="grid-cols-2">
          <div class="card">
            <h3>Quick Remote Safety Controls</h3>
            <p style="font-size: 0.9rem; color: var(--text-muted); margin-bottom: 1rem;">
              All remote commands are dispatched via WebSocket with child-device verification.
            </p>
            <div style="display: flex; gap: 0.75rem; flex-wrap: wrap;">
              <button class="btn btn-danger" onclick="window.__FG.dispatchDeviceCommand('LOCK_DEVICE')">🔒 Instant Remote Lock</button>
              <button class="btn btn-primary" onclick="navigateTo('screen-time')">⏳ Adjust Daily Limit</button>
              <button class="btn btn-success" onclick="window.__FG.dispatchDeviceCommand('PING_LOCATION')">📍 Ping Fresh Location</button>
            </div>
          </div>

          <div class="card">
            <h3>Pending Child Approval Requests</h3>
            ${requests && requests.length > 0 ? `
              <table>
                <thead>
                  <tr><th>App Name</th><th>Requested</th><th>Action</th></tr>
                </thead>
                <tbody>
                  ${requests.map(r => `
                    <tr>
                      <td><strong>${escapeHtml(r.appName)}</strong> (${escapeHtml(r.packageName)})</td>
                      <td>${new Date(r.requestedAt).toLocaleTimeString()}</td>
                      <td>
                        <button class="btn btn-success" style="padding: 0.25rem 0.5rem; font-size: 0.75rem;" onclick="window.__FG.approveRequest('${r.id}')">Approve</button>
                        <button class="btn btn-danger" style="padding: 0.25rem 0.5rem; font-size: 0.75rem;" onclick="window.__FG.rejectRequest('${r.id}')">Reject</button>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            ` : `
              <div style="padding: 1.5rem 0; text-align: center; color: var(--text-muted); font-size: 0.9rem;">
                ✓ No pending approval requests from supervised devices.
              </div>
            `}
          </div>
        </div>
      `;
    } catch (e) {
      return renderError('Failed to load dashboard telemetry: ' + e.message, 'window.reloadCurrentPage');
    }
  },

  // 2. Child Profiles
  children: async () => {
    try {
      const children = await ApiClient.get(`/families/${state.activeFamilyId}/children`);
      state.children = children;

      return `
        <div class="card">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;">
            <div>
              <h3>Supervised Child Profiles</h3>
              <p style="font-size: 0.85rem; color: var(--text-muted);">Manage family members and generate single-use device pairing codes.</p>
            </div>
            <button class="btn btn-primary" onclick="window.__FG.openAddChildModal()">+ Add Child Profile</button>
          </div>

          ${children.length === 0 ? renderEmpty('👶', 'No Child Profiles', 'Add your child profile to generate device pairing keys.') : `
            <table>
              <thead>
                <tr><th>Child Name</th><th>Age</th><th>Created Date</th><th>Action</th></tr>
              </thead>
              <tbody>
                ${children.map(c => `
                  <tr>
                    <td><strong>${escapeHtml(c.name)}</strong></td>
                    <td>${c.age} Years</td>
                    <td>${new Date(c.createdAt).toLocaleDateString()}</td>
                    <td>
                      <button class="btn btn-outline" style="padding: 0.35rem 0.7rem; font-size: 0.8rem;" onclick="window.__FG.openPairDeviceModal('${c.id}', '${escapeHtml(c.name)}')">
                        📱 Pair Child Device
                      </button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `}
        </div>
      `;
    } catch (e) {
      return renderError('Failed to load child profiles: ' + e.message);
    }
  },

  // 3. Registered Devices
  devices: async () => {
    try {
      const devices = await ApiClient.get(`/families/${state.activeFamilyId}/devices`);
      state.devices = devices;

      return `
        <div class="card">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;">
            <div>
              <h3>Registered Child Devices</h3>
              <p style="font-size: 0.85rem; color: var(--text-muted);">Real-time device inventory and battery telemetry.</p>
            </div>
            <button class="btn btn-outline" onclick="window.__FG.navigateTo('children')">Pair New Device</button>
          </div>

          ${devices.length === 0 ? renderEmpty('📱', 'No Devices Paired', 'Pair a child device from the Child Profiles page to view hardware and status.') : `
            <table>
              <thead>
                <tr><th>Device Name</th><th>Model</th><th>OS & App Version</th><th>Battery</th><th>Network</th><th>Status</th><th>Action</th></tr>
              </thead>
              <tbody>
                ${devices.map(d => `
                  <tr>
                    <td><strong>${escapeHtml(d.deviceName)}</strong></td>
                    <td>${escapeHtml(d.model)}</td>
                    <td>${escapeHtml(d.osVersion)} / ${escapeHtml(d.appVersion)}</td>
                    <td>${d.batteryLevel}% ${d.isCharging ? '⚡ (Charging)' : ''}</td>
                    <td>${escapeHtml(d.networkType || 'WiFi')}</td>
                    <td>
                      <span class="status-pill ${d.isOnline ? 'status-online' : 'status-danger'}">
                        ${d.isOnline ? '● Online' : '○ Offline'}
                      </span>
                    </td>
                    <td>
                      <button class="btn btn-outline" style="padding: 0.25rem 0.5rem; font-size: 0.75rem;" onclick="window.__FG.selectDevice('${d.id}')">
                        Inspect
                      </button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `}
        </div>
      `;
    } catch (e) {
      return renderError('Failed to load registered devices: ' + e.message);
    }
  },

  // 4. Device Details
  'device-details': async () => {
    if (!state.devices || state.devices.length === 0) {
      try {
        state.devices = await ApiClient.get(`/families/${state.activeFamilyId}/devices`);
      } catch (_) {}
    }

    const deviceId = state.activeDeviceId || (state.devices[0] ? state.devices[0].id : null);
    if (!deviceId) {
      return renderEmpty('🔍', 'No Device Selected', 'Please register and select a device to inspect.');
    }

    try {
      const dev = await ApiClient.get(`/families/${state.activeFamilyId}/devices/${deviceId}`);

      return `
        <div class="grid-cols-2">
          <div class="card">
            <h3>Hardware & Management Telemetry</h3>
            <table>
              <tr><th>Device Name</th><td><strong>${escapeHtml(dev.deviceName)}</strong></td></tr>
              <tr><th>Model</th><td>${escapeHtml(dev.model)}</td></tr>
              <tr><th>Android OS</th><td>${escapeHtml(dev.osVersion)}</td></tr>
              <tr><th>FamilyGuard App</th><td>${escapeHtml(dev.appVersion)}</td></tr>
              <tr><th>Battery</th><td>${dev.batteryLevel}% ${dev.isCharging ? '⚡ (Charging)' : ''}</td></tr>
              <tr><th>Network</th><td>${escapeHtml(dev.networkType || 'WiFi')}</td></tr>
              <tr><th>Management Mode</th><td>Device Administrator & Foreground Service</td></tr>
              <tr><th>Last Seen</th><td>${new Date(dev.lastSeenAt).toLocaleString()}</td></tr>
            </table>
          </div>

          <div class="card">
            <h3>Device Management & Revocation</h3>
            <p style="font-size: 0.9rem; color: var(--text-muted); margin-bottom: 1rem;">
              Unpairing instantly revokes the device JWT, drops the active WebSocket connection, and purges device policies.
            </p>
            <div style="background: #fee2e2; border: 1px solid #fca5a5; padding: 1rem; border-radius: 8px; margin-bottom: 1.5rem;">
              <strong style="color: #991b1b;">⚠️ Irreversible Security Action</strong>
              <p style="font-size: 0.85rem; color: #991b1b; margin-top: 0.25rem;">
                Once unpaired, the child device will cease supervision and cannot authenticate with old credentials.
              </p>
            </div>
            <button class="btn btn-danger" onclick="window.__FG.unpairDevice('${dev.id}')">🗑️ Unpair Device</button>
          </div>
        </div>
      `;
    } catch (e) {
      return renderError('Failed to load device details: ' + e.message);
    }
  },

  // 5. App Usage Breakdown
  'app-usage': async () => {
    if (!state.activeChildId) return renderEmpty('📈', 'No Child Profile', 'Select a child profile to inspect app usage.');

    try {
      const usage = await ApiClient.get(`/families/${state.activeFamilyId}/children/${state.activeChildId}/usage`);
      const breakdown = usage.appBreakdown || [];

      return `
        <div class="card">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;">
            <div>
              <h3>Today's Application Usage Breakdown</h3>
              <p style="font-size: 0.85rem; color: var(--text-muted);">
                Total Active Screen Time Today: <strong>${Math.floor(usage.totalScreenTimeMinutes / 60)}h ${usage.totalScreenTimeMinutes % 60}m</strong>
              </p>
            </div>
          </div>

          ${breakdown.length === 0 ? renderEmpty('📱', 'No Usage Ingested', 'The child device has not reported any application usage yet today.') : `
            <table>
              <thead>
                <tr><th>Application</th><th>Package Name</th><th>Usage Duration</th><th>Status</th><th>Control</th></tr>
              </thead>
              <tbody>
                ${breakdown.map(app => `
                  <tr>
                    <td><strong>${escapeHtml(app.appName)}</strong></td>
                    <td style="font-family: monospace; font-size: 0.8rem; color: var(--text-muted);">${escapeHtml(app.packageName)}</td>
                    <td>${app.durationMinutes} Minutes</td>
                    <td>
                      <span class="status-pill ${app.isBlocked ? 'status-danger' : 'status-online'}">
                        ${app.isBlocked ? 'Blocked' : 'Allowed'}
                      </span>
                    </td>
                    <td>
                      <button class="btn ${app.isBlocked ? 'btn-success' : 'btn-danger'}" style="padding: 0.25rem 0.5rem; font-size: 0.75rem;" onclick="window.__FG.toggleAppBlock('${escapeHtml(app.packageName)}', '${escapeHtml(app.appName)}', ${Boolean(app.isBlocked)})">
                        ${app.isBlocked ? 'Unblock' : 'Block'}
                      </button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `}
        </div>
      `;
    } catch (e) {
      return renderError('Failed to load application usage: ' + e.message);
    }
  },

  // 6. Screen Time & Bedtime
  'screen-time': async () => {
    if (!state.activeChildId) return renderEmpty('⏳', 'No Child Profile', 'Select a child profile to manage screen time policies.');

    try {
      const policy = await ApiClient.get(`/families/${state.activeFamilyId}/children/${state.activeChildId}/policy`);

      return `
        <div class="grid-cols-2">
          <div class="card">
            <h3>Daily Screen Time Allowance</h3>
            <p style="font-size: 0.85rem; color: var(--text-muted); margin-bottom: 1rem;">
              Set the maximum daily limit. When reached, entertainment apps are restricted until the next morning.
            </p>
            <div class="stat-value" id="limit-display">${policy.dailyScreenTimeMinutes} Minutes</div>
            <input type="range" id="daily-limit-input" min="15" max="480" step="15" value="${policy.dailyScreenTimeMinutes}" style="width: 100%; margin: 1rem 0;" oninput="document.getElementById('limit-display').innerText = this.value + ' Minutes'">
            <div style="display: flex; justify-content: space-between; font-size: 0.8rem; color: var(--text-muted);">
              <span>15m</span>
              <span>2 Hours</span>
              <span>4 Hours</span>
              <span>8 Hours</span>
            </div>
          </div>

          <div class="card">
            <h3>Bedtime Curfew Enforcement</h3>
            <p style="font-size: 0.85rem; color: var(--text-muted); margin-bottom: 1rem;">
              Device enters bedtime lockout mode every night during these hours.
            </p>
            <div class="form-group">
              <label class="form-label">Bedtime Start</label>
              <input type="time" id="curfew-start-input" class="form-input" value="${policy.bedtimeStart || '21:30'}">
            </div>
            <div class="form-group">
              <label class="form-label">Bedtime End (Wake Up)</label>
              <input type="time" id="curfew-end-input" class="form-input" value="${policy.bedtimeEnd || '07:00'}">
            </div>
            <div style="display: flex; align-items: center; gap: 0.5rem; margin-top: 1rem;">
              <input type="checkbox" id="curfew-enforce-input" ${policy.isBedtimeEnforced ? 'checked' : ''}>
              <label for="curfew-enforce-input" style="font-weight: 600; font-size: 0.9rem;">Enforce Bedtime Lock Every Night</label>
            </div>
          </div>
        </div>

        <div class="card">
          <button class="btn btn-primary" onclick="window.__FG.savePolicy()">💾 Save & Synchronize Policy to Device</button>
        </div>
      `;
    } catch (e) {
      return renderError('Failed to load screen time policy: ' + e.message);
    }
  },

  // 7. App Approvals Queue
  'app-approvals': async () => {
    try {
      const requests = await ApiClient.get(`/families/${state.activeFamilyId}/approval-requests`);

      return `
        <div class="card">
          <div style="margin-bottom: 1rem;">
            <h3>App Installation Approval Queue</h3>
            <p style="font-size: 0.85rem; color: var(--text-muted);">
              Review and decide install requests initiated on the child device.
            </p>
          </div>

          ${requests.length === 0 ? renderEmpty('✅', 'Queue Empty', 'No pending or historical app installation requests.') : `
            <table>
              <thead>
                <tr><th>Application</th><th>Package Name</th><th>Requested At</th><th>Status</th><th>Decision</th></tr>
              </thead>
              <tbody>
                ${requests.map(r => `
                  <tr>
                    <td><strong>${escapeHtml(r.appName)}</strong></td>
                    <td style="font-family: monospace; font-size: 0.8rem; color: var(--text-muted);">${escapeHtml(r.packageName)}</td>
                    <td>${new Date(r.requestedAt).toLocaleString()}</td>
                    <td>
                      <span class="status-pill ${r.status === 'APPROVED' ? 'status-online' : r.status === 'REJECTED' ? 'status-danger' : 'status-warning'}">
                        ${r.status}
                      </span>
                    </td>
                    <td>
                      ${r.status === 'PENDING' ? `
                        <button class="btn btn-success" style="padding: 0.25rem 0.5rem; font-size: 0.75rem;" onclick="window.__FG.approveRequest('${r.id}')">Approve</button>
                        <button class="btn btn-danger" style="padding: 0.25rem 0.5rem; font-size: 0.75rem;" onclick="window.__FG.rejectRequest('${r.id}')">Reject</button>
                      ` : `<em>Decided</em>`}
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `}
        </div>
      `;
    } catch (e) {
      return renderError('Failed to load approval requests: ' + e.message);
    }
  },

  // 8. Live Location & Geofencing
  location: async () => {
    if (!state.activeChildId) return renderEmpty('📍', 'No Child Profile', 'Select a child profile to view live location.');

    try {
      const [loc, geofences] = await Promise.all([
        ApiClient.get(`/families/${state.activeFamilyId}/children/${state.activeChildId}/location`).catch(() => null),
        ApiClient.get(`/families/${state.activeFamilyId}/children/${state.activeChildId}/geofences`).catch(() => []),
      ]);

      const coords = loc?.location || loc;
      const hasCoords = coords && typeof coords.latitude === 'number' && typeof coords.longitude === 'number';
      return `
        <div class="card">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <h3>Live GPS Location & Geofence Boundaries</h3>
            <button class="btn btn-primary" onclick="window.__FG.openAddGeofenceModal()">+ Add Safe Geofence</button>
          </div>

          <div style="background: #f1f5f9; border: 1px solid var(--border); border-radius: 8px; padding: 2rem; margin: 1.5rem 0; text-align: center;">
            <div style="font-size: 3rem; margin-bottom: 0.5rem;">📍</div>
            <div style="font-size: 1.5rem; font-weight: 700;" id="live-coords">
              ${hasCoords ? `${coords.latitude.toFixed(4)}° N, ${coords.longitude.toFixed(4)}° E` : 'No Coordinates Ingested'}
            </div>
            <p style="font-size: 0.85rem; color: var(--text-muted); margin-top: 0.5rem;" id="live-freshness">
              ${hasCoords ? `Accuracy: ±${coords.accuracy ?? 0}m • Freshness: ${loc?.freshnessMinutes ?? 0} mins ago` : 'Awaiting device GPS fix'}
            </p>
          </div>

          <h4>Configured Safe Geofences</h4>
          ${geofences.length === 0 ? renderEmpty('🛡️', 'No Geofences Configured', 'Define safe locations (e.g. Home, School) to receive arrival alerts.') : `
            <table>
              <thead>
                <tr><th>Geofence Name</th><th>Coordinates</th><th>Radius</th><th>Action</th></tr>
              </thead>
              <tbody>
                ${geofences.map(gf => `
                  <tr>
                    <td><strong>${escapeHtml(gf.name)}</strong></td>
                    <td>${Number(gf.latitude || 0).toFixed(4)}°, ${Number(gf.longitude || 0).toFixed(4)}°</td>
                    <td>${gf.radiusMeters} meters</td>
                    <td>
                      <button class="btn btn-danger" style="padding: 0.25rem 0.5rem; font-size: 0.75rem;" onclick="window.__FG.deleteGeofence('${gf.id}')">Delete</button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `}
        </div>
      `;
    } catch (e) {
      return renderError('Failed to load location data: ' + e.message);
    }
  },

  // 9. Gallery Vault
  gallery: async () => {
    if (!state.activeChildId) return renderEmpty('🖼️', 'No Child Profile', 'Select a child profile to view shared media.');

    try {
      const items = await ApiClient.get(`/families/${state.activeFamilyId}/children/${state.activeChildId}/media`);

      return `
        <div class="card">
          <div style="margin-bottom: 1rem;">
            <h3>Child-Approved Shared Gallery Vault</h3>
            <p style="font-size: 0.85rem; color: var(--text-muted);">
              FamilyGuard integrates with the standard Android Photo Picker. Only media explicitly picked by the child is encrypted and uploaded at rest with AES-256-GCM. Unselected private photos are NEVER scanned or accessed.
            </p>
          </div>

          ${items.length === 0 ? renderEmpty('🎨', 'Vault Empty', 'The child has not shared any photos or drawings through the Android Photo Picker yet.') : `
            <div style="display: flex; gap: 1rem; flex-wrap: wrap;">
              ${items.map(item => `
                <div style="border: 1px solid var(--border); border-radius: 8px; padding: 1rem; width: 220px; text-align: center;">
                  <div style="background: #f8fafc; height: 120px; border-radius: 6px; display: flex; align-items: center; justify-content: center; font-size: 2.5rem;">
                    🖼️
                  </div>
                  <strong style="font-size: 0.9rem; display: block; margin-top: 0.5rem;">${escapeHtml(item.title)}</strong>
                  <span style="font-size: 0.75rem; color: var(--text-muted); display: block;">Expires: ${new Date(item.expiresAt).toLocaleDateString()}</span>
                  <button class="btn btn-danger" style="margin-top: 0.75rem; padding: 0.25rem 0.5rem; font-size: 0.75rem; width: 100%;" onclick="window.__FG.revokeMedia('${item.id}')">Revoke</button>
                </div>
              `).join('')}
            </div>
          `}
        </div>
      `;
    } catch (e) {
      return renderError('Failed to load shared media: ' + e.message);
    }
  },

  // 10. Interactive Sessions
  sessions: async () => {
    try {
      const activeSessions = await ApiClient.get(`/families/${state.activeFamilyId}/sessions/active`).catch(() => []);

      return `
        <div class="card">
          <h3>Interactive Live Sessions (Screen Share, Video, Voice)</h3>
          <p style="font-size: 0.85rem; color: var(--text-muted); margin-bottom: 1rem;">
            In full compliance with child safety policies, all interactive sessions require explicit on-device consent from the child. Covert or silent activation is architecturally impossible.
          </p>

          <div style="background: #f0f9ff; border: 1px solid #bae6fd; border-radius: 8px; padding: 1rem; margin-bottom: 1.5rem;">
            <strong style="color: #0369a1;">ℹ️ Protocol State vs. Media Streaming Notice</strong>
            <p style="font-size: 0.85rem; color: #0284c7; margin-top: 0.25rem;">
              The backend session request and child-consent state machine (PENDING → AWAITING_CHILD_APPROVAL → AUTHORIZED) is fully operational. However, real-time WebRTC media streaming infrastructure (TURN/STUN peer media relay) is not provisioned in this milestone. Live audio/video feeds are not currently streamed to the dashboard.
            </p>
          </div>

          <div style="display: flex; gap: 1rem; flex-wrap: wrap; margin-bottom: 2rem;">
            <button class="btn btn-primary" onclick="window.__FG.requestLiveSession('SCREEN_SHARE')">🎥 Request Screen Sharing</button>
            <button class="btn btn-success" onclick="window.__FG.requestLiveSession('VIDEO')">📹 Request Video Session</button>
            <button class="btn btn-outline" onclick="window.__FG.requestLiveSession('AUDIO')">🎙️ Request Voice Call</button>
          </div>

          <h4>Active & In-Progress Sessions</h4>
          ${activeSessions.length === 0 ? renderEmpty('📡', 'No Active Sessions', 'No active interactive sessions currently running.') : `
            <table>
              <thead>
                <tr><th>Session Type</th><th>Initiator</th><th>Status</th><th>Started At</th></tr>
              </thead>
              <tbody>
                ${activeSessions.map(s => `
                  <tr>
                    <td><strong>${s.sessionType}</strong></td>
                    <td>${s.initiator}</td>
                    <td><span class="status-pill status-warning">${s.status}</span></td>
                    <td>${new Date(s.startedAt).toLocaleTimeString()}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `}
        </div>
      `;
    } catch (e) {
      return renderError('Failed to load session states: ' + e.message);
    }
  },

  // 11. WhatsApp Safety
  whatsapp: async () => {
    if (!state.activeChildId) return renderEmpty('💬', 'No Child Profile', 'Select a child profile to inspect communication safety metrics.');

    try {
      const wa = await ApiClient.get(`/families/${state.activeFamilyId}/children/${state.activeChildId}/whatsapp-safety`);

      return `
        <div class="card">
          <div style="background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 8px; padding: 1rem; margin-bottom: 1.5rem;">
            <h4 style="color: #065f46; margin-bottom: 0.25rem;">WhatsApp Safety & Platform Compliance</h4>
            <p style="font-size: 0.85rem; color: #047857;">
              FamilyGuard strictly respects end-to-end encryption. In full compliance with Android policies, Google Play rules, and data privacy laws, FamilyGuard never intercepts, reads, or records private WhatsApp messages, chats, or calls.
            </p>
          </div>

          <h3>WhatsApp Platform Metrics</h3>
          <table>
            <tr><th>Installation Status</th><td><span class="status-pill ${wa.isInstalled ? 'status-online' : 'status-danger'}">${wa.isInstalled ? 'Installed' : 'Not Installed'}</span></td></tr>
            <tr><th>Today Duration</th><td><strong>${wa.dailyUsageMinutes} Minutes</strong></td></tr>
            <tr><th>7-Day Daily Average</th><td>${wa.weeklyAvgMinutes} Minutes</td></tr>
          </table>

          <h4 style="margin-top: 1.5rem; margin-bottom: 0.5rem;">Parental Guidance Recommendations</h4>
          <ul style="padding-left: 1.25rem; font-size: 0.9rem; color: var(--text-main); line-height: 1.6;">
            ${(wa.safetyRecommendations || []).map(r => `<li>${escapeHtml(r)}</li>`).join('')}
          </ul>
        </div>
      `;
    } catch (e) {
      return renderError('Failed to load WhatsApp safety metadata: ' + e.message);
    }
  },

  // 12. Activity Timeline & Audit Trail
  timeline: async () => {
    try {
      const logs = await ApiClient.get(`/families/${state.activeFamilyId}/audit-logs?limit=50`);

      return `
        <div class="card">
          <div style="margin-bottom: 1rem;">
            <h3>Activity & Security Audit Timeline</h3>
            <p style="font-size: 0.85rem; color: var(--text-muted);">
              Immutable cryptographically hashed audit trail. Records administrative actions and security events.
            </p>
          </div>

          ${logs.length === 0 ? renderEmpty('📜', 'No Audit Logs', 'No security actions recorded yet.') : `
            <table>
              <thead>
                <tr><th>Time</th><th>Actor</th><th>Action</th><th>Details</th><th>IP Hash</th></tr>
              </thead>
              <tbody>
                ${logs.map(log => `
                  <tr>
                    <td>${new Date(log.timestamp).toLocaleString()}</td>
                    <td><strong>${log.actorRole}</strong></td>
                    <td><span class="status-pill status-online" style="font-size: 0.7rem;">${escapeHtml(log.action)}</span></td>
                    <td>${escapeHtml(log.details)}</td>
                    <td style="font-family: monospace; font-size: 0.75rem; color: var(--text-muted);">${log.ipHash}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `}
        </div>
      `;
    } catch (e) {
      return renderError('Failed to load audit logs: ' + e.message);
    }
  },

  // 13. Permissions & Privacy
  permissions: async () => {
    return `
      <div class="card">
        <h3>Permissions & Privacy Disclosures</h3>
        <p style="font-size: 0.85rem; color: var(--text-muted); margin-bottom: 1rem;">
          FamilyGuard is engineered for full compliance with Google Play Developer Policies and global privacy regulations.
        </p>

        <div style="background: #f8fafc; border: 1px solid var(--border); border-radius: 8px; padding: 1rem; margin-bottom: 1.5rem;">
          <strong style="color: var(--text-main);">Android Platform Permission Specifications</strong>
          <p style="font-size: 0.85rem; color: var(--text-muted); margin-top: 0.25rem;">
            The table below details standard Android OS APIs, capabilities, and required user consent models. Runtime permissions granted or denied on individual child devices are determined by device OS policies and child authorization prompts during device onboarding.
          </p>
        </div>

        <table>
          <thead><tr><th>Permission</th><th>Android API</th><th>Purpose</th><th>Consent Model</th></tr></thead>
          <tbody>
            <tr><td>App Usage Duration</td><td>UsageStatsManager</td><td>Screen time balancing</td><td>Explicit OS Authorization</td></tr>
            <tr><td>GPS Location</td><td>FusedLocationProvider</td><td>Safe arrival alerts</td><td>Location Permission Dialog</td></tr>
            <tr><td>Screen Projection</td><td>MediaProjection</td><td>Assistance & viewing</td><td>Child Dialog On-Demand</td></tr>
            <tr><td>Shared Photos</td><td>Android Photo Picker</td><td>Child-selected media</td><td>Child Selection Only</td></tr>
          </tbody>
        </table>
      </div>
    `;
  },

  // 14. Subscription & Billing
  billing: async () => {
    const fam = state.families.find(f => f.id === state.activeFamilyId) || { name: 'Family Plan' };
    return `
      <div class="card">
        <h3>Subscription & Billing Status</h3>
        <div style="background: #f8fafc; border: 1px solid var(--border); border-radius: 8px; padding: 1.5rem; margin-bottom: 1rem;">
          <span class="status-pill status-warning">Self-Hosted / Community Mode</span>
          <h2 style="margin: 0.5rem 0; font-size: 1.25rem;">Commercial Billing Not Configured</h2>
          <p style="color: var(--text-muted); font-size: 0.85rem; line-height: 1.5;">
            Active Family Space: <strong>${escapeHtml(fam.name)}</strong><br>
            Commercial billing providers, subscription plans, and payment gateways (Stripe / Razorpay) are not provisioned in this deployment milestone. All parental control features are currently accessible without subscription restrictions.
          </p>
        </div>
      </div>
    `;
  },

  // 15. Account Security
  security: async () => {
    const user = state.user || ApiClient.getCurrentUser();
    return `
      <div class="card">
        <h3>Parent Account Security</h3>
        <p style="font-size: 0.9rem; color: var(--text-muted); margin-bottom: 1rem;">
          Manage master parental credentials and active session authentication.
        </p>
        <table>
          <tr><th>Parent Name</th><td><strong>${escapeHtml(user ? user.name : 'Unknown')}</strong></td></tr>
          <tr><th>Email Address</th><td>${escapeHtml(user ? user.email : 'Unknown')}</td></tr>
          <tr><th>Role</th><td><span class="status-pill status-online">${user ? user.role : 'PARENT'}</span></td></tr>
          <tr><th>Session Status</th><td>Authenticated (In-Memory Access Token + Session Refresh Token)</td></tr>
        </table>

        <div style="background: #f8fafc; border: 1px solid var(--border); border-radius: 8px; padding: 1rem; margin-top: 1.25rem; margin-bottom: 1.25rem;">
          <strong style="color: var(--text-main);">Change Password</strong>
          <form onsubmit="window.__FG.handleChangePassword(event)" style="margin-top: 0.75rem; max-width: 380px;">
            <div class="form-group">
              <label class="form-label">Current Password</label>
              <input type="password" id="sec-current-password" class="form-input" required>
            </div>
            <div class="form-group">
              <label class="form-label">New Password (min 8 chars)</label>
              <input type="password" id="sec-new-password" class="form-input" minlength="8" required>
            </div>
            <button type="submit" class="btn btn-primary">Update Password</button>
          </form>
          <p style="font-size: 0.8rem; color: var(--text-muted); margin-top: 0.75rem;">
            Credential Management Policy: Parent authentication uses scrypt-hashed credentials.
          </p>
        </div>

        <div>
          <button class="btn btn-danger" onclick="window.__FG.signOut()">Sign Out of Dashboard</button>
        </div>
      </div>
    `;
  },

  // 16. Data Export & Deletion
  'export-deletion': async () => {
    return `
      <div class="card">
        <h3>DPDP & GDPR Compliance: Data Export & Account Deletion</h3>
        <p style="font-size: 0.9rem; color: var(--text-muted); margin-bottom: 1rem;">
          Under India's Digital Personal Data Protection Act (DPDP) and GDPR, you have the full legal right to export all family telemetry or permanently erase your entire account.
        </p>
        <div style="display: flex; gap: 1rem; flex-wrap: wrap;">
          <button class="btn btn-primary" onclick="window.__FG.exportData()">📥 Export Family Data (JSON)</button>
          <button class="btn btn-danger" onclick="window.__FG.deleteAccount()">🗑️ Permanently Delete Family Account</button>
        </div>
      </div>
    `;
  },

  // 17. Authentication
  auth: () => `
    <div class="card" style="max-width: 440px; margin: 3rem auto; padding: 2rem;">
      <h3 style="text-align: center; margin-bottom: 0.5rem;">FamilyGuard Parent Portal</h3>
      <p style="text-align: center; font-size: 0.85rem; color: var(--text-muted); margin-bottom: 2rem;">
        Secure commercial parental safety & device supervision
      </p>

      <div style="display: flex; border-bottom: 1px solid var(--border); margin-bottom: 1.5rem;">
        <button id="tab-login-btn" class="btn btn-outline" style="flex: 1; border: none; border-bottom: 2px solid var(--primary); border-radius: 0;" onclick="document.getElementById('login-form').style.display='block'; document.getElementById('reg-form').style.display='none'; this.style.borderBottom='2px solid var(--primary)'; document.getElementById('tab-reg-btn').style.borderBottom='none';">Sign In</button>
        <button id="tab-reg-btn" class="btn btn-outline" style="flex: 1; border: none; border-radius: 0;" onclick="document.getElementById('login-form').style.display='none'; document.getElementById('reg-form').style.display='block'; this.style.borderBottom='2px solid var(--primary)'; document.getElementById('tab-login-btn').style.borderBottom='none';">Register</button>
      </div>

      <form id="login-form" onsubmit="window.__FG.handleLogin(event)">
        <div class="form-group">
          <label class="form-label">Parent Email Address</label>
          <input type="email" id="login-email" class="form-input" placeholder="parent@familyguard.io" required>
        </div>
        <div class="form-group">
          <label class="form-label">Password</label>
          <input type="password" id="login-password" class="form-input" placeholder="Enter secure password" required>
        </div>
        <div style="text-align: right; margin-bottom: 0.75rem;">
          <a href="#" style="font-size: 0.8rem; color: var(--primary); text-decoration: none;" onclick="event.preventDefault(); document.getElementById('login-form').style.display='none'; document.getElementById('forgot-form').style.display='block';">Forgot Password?</a>
        </div>
        <button type="submit" class="btn btn-primary" style="width: 100%; margin-top: 0.25rem;">Sign In</button>
      </form>

      <form id="forgot-form" style="display: none;" onsubmit="window.__FG.handleForgotPassword(event)">
        <div class="form-group">
          <label class="form-label">CAPTCHA Verification</label>
          <div style="display: flex; gap: 0.5rem; align-items: center;">
            <span id="forgot-captcha-question" style="font-weight: 600; padding: 0.45rem 0.75rem; background: #f1f5f9; border-radius: 6px; white-space: nowrap;">Loading...</span>
            <input type="text" id="forgot-captcha-answer" class="form-input" placeholder="Answer" required>
            <button type="button" class="btn btn-outline" onclick="window.__FG.loadCaptcha()" title="Refresh CAPTCHA">↻</button>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Registered Email Address</label>
          <div style="display: flex; gap: 0.5rem;">
            <input type="email" id="forgot-email" class="form-input" placeholder="parent@familyguard.io" required>
            <button type="button" class="btn btn-outline" style="white-space: nowrap;" onclick="window.__FG.sendAuthOtp('RESET')">Send OTP</button>
          </div>
          <small id="forgot-otp-timer" style="color: var(--primary); font-weight: 500; display: none;"></small>
        </div>
        <div class="form-group">
          <label class="form-label">6-Digit Email OTP</label>
          <input type="text" id="forgot-otp" class="form-input" placeholder="123456" maxlength="6" required>
        </div>
        <div class="form-group">
          <label class="form-label">New Password</label>
          <input type="password" id="forgot-new-password" class="form-input" placeholder="Min 8 chars" minlength="8" required>
        </div>
        <button type="submit" class="btn btn-primary" style="width: 100%; margin-top: 0.5rem;">Reset Password</button>
        <div style="text-align: center; margin-top: 0.75rem;">
          <a href="#" style="font-size: 0.8rem; color: var(--text-muted); text-decoration: none;" onclick="event.preventDefault(); document.getElementById('forgot-form').style.display='none'; document.getElementById('login-form').style.display='block';">Back to Sign In</a>
        </div>
      </form>

      <form id="reg-form" style="display: none;" onsubmit="window.__FG.handleRegister(event)">
        <div class="form-group">
          <label class="form-label">Parent Full Name</label>
          <input type="text" id="reg-name" class="form-input" placeholder="e.g. Sarah Jenkins" required>
        </div>
        <div class="form-group">
          <label class="form-label">CAPTCHA Verification</label>
          <div style="display: flex; gap: 0.5rem; align-items: center;">
            <span id="reg-captcha-question" style="font-weight: 600; padding: 0.45rem 0.75rem; background: #f1f5f9; border-radius: 6px; white-space: nowrap;">Loading...</span>
            <input type="text" id="reg-captcha-answer" class="form-input" placeholder="Answer" required>
            <button type="button" class="btn btn-outline" onclick="window.__FG.loadCaptcha()" title="Refresh CAPTCHA">↻</button>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Email Address</label>
          <div style="display: flex; gap: 0.5rem;">
            <input type="email" id="reg-email" class="form-input" placeholder="sarah@familyguard.io" required>
            <button type="button" class="btn btn-outline" style="white-space: nowrap;" onclick="window.__FG.sendAuthOtp('REGISTER')">Send OTP</button>
          </div>
          <small id="reg-otp-timer" style="color: var(--primary); font-weight: 500; display: none;"></small>
        </div>
        <div class="form-group">
          <label class="form-label">Email Verification OTP</label>
          <input type="text" id="reg-otp" class="form-input" placeholder="6-digit OTP from email" maxlength="6">
        </div>
        <div class="form-group">
          <label class="form-label">Password</label>
          <input type="password" id="reg-password" class="form-input" placeholder="Min 8 chars" minlength="8" required>
        </div>
        <button type="submit" class="btn btn-success" style="width: 100%; margin-top: 0.5rem;">Verify & Create Account</button>
      </form>

      <div style="display: flex; align-items: center; margin: 1.25rem 0; gap: 0.75rem;">
        <div style="flex: 1; height: 1px; background: var(--border);"></div>
        <span style="font-size: 0.75rem; color: var(--text-muted); text-transform: uppercase;">or</span>
        <div style="flex: 1; height: 1px; background: var(--border);"></div>
      </div>

      <div id="google-signin-container" style="display: flex; flex-direction: column; align-items: center; gap: 0.5rem;">
        <button type="button" id="google-fallback-btn" class="btn btn-outline" style="width: 100%; display: flex; align-items: center; justify-content: center; gap: 0.5rem;" onclick="window.__FG.triggerGoogleSignIn()">
          <span>🔵</span> Continue with Google
        </button>
      </div>
    </div>
  `
};

// Navigation Controller
export async function navigateTo(pageKey) {
  state.currentPage = pageKey;
  const container = document.getElementById('page-container');
  const title = document.getElementById('page-title');
  const navItems = document.querySelectorAll('.nav-item');

  navItems.forEach(item => {
    if (item.getAttribute('data-page') === pageKey) {
      item.classList.add('active');
    } else {
      item.classList.remove('active');
    }
  });

  if (!ApiClient.isAuthenticated() && pageKey !== 'auth') {
    navigateTo('auth');
    return;
  }

  title.innerText = pageKey.replace('-', ' ').replace(/\b\w/g, l => l.toUpperCase());

  container.innerHTML = renderLoading();
  const renderer = pages[pageKey] || pages.dashboard;
  try {
    const renderedHtml = await renderer();
    container.innerHTML = renderedHtml;
    if (pageKey === 'auth') {
      window.__FG.initGoogleAuth();
      window.__FG.loadCaptcha();
    }
  } catch (err) {
    container.innerHTML = renderError(err.message, 'window.reloadCurrentPage');
  }
}

window.reloadCurrentPage = () => navigateTo(state.currentPage);
window.navigateTo = navigateTo;
window.__FG = window.__FG || {};
window.__FG.navigateTo = navigateTo;

// Session & Family Metadata Loader
async function loadFamilyMetadata() {
  if (!ApiClient.isAuthenticated()) return;
  try {
    const families = await ApiClient.get('/families');
    state.families = families;
    if (families.length > 0) {
      let savedFamilyId = null;
      try { savedFamilyId = sessionStorage.getItem('fg_active_family_id'); } catch (_) {}
      const matched = savedFamilyId && families.find(f => f.id === savedFamilyId);
      state.activeFamilyId = matched ? matched.id : families[0].id;
      try { sessionStorage.setItem('fg_active_family_id', state.activeFamilyId); } catch (_) {}

      const selector = document.getElementById('family-selector');
      if (selector) {
        selector.style.display = 'inline-block';
        selector.innerHTML = families.map(f => `<option value="${f.id}">${escapeHtml(f.name)}</option>`).join('');
        selector.value = state.activeFamilyId;
      }

      // Connect WebSocket for active family
      wsClient.connect(state.activeFamilyId);
    } else {
      state.activeFamilyId = null;
      try { sessionStorage.removeItem('fg_active_family_id'); } catch (_) {}
    }
  } catch (e) {
    console.error('Failed to load families:', e);
    showToast('Could not load family data: ' + e.message, 'danger');
  }
}

function updateHeaderUser() {
  const display = document.getElementById('user-display');
  const authNav = document.getElementById('nav-auth-item');
  const sidebar = document.getElementById('sidebar-nav');
  const user = state.user || ApiClient.getCurrentUser();

  if (sidebar) {
    sidebar.style.display = user ? '' : 'none';
  }
  if (display) {
    display.innerText = user ? user.name : 'Not Signed In';
  }
  if (authNav) {
    authNav.innerText = user ? '🚪 Parent Sign Out' : '🔑 Parent Sign In';
  }
}

async function initializeAuthenticatedSession() {
  state.user = ApiClient.getCurrentUser();
  updateHeaderUser();
  let savedFamilyId = null;
  try { savedFamilyId = sessionStorage.getItem('fg_active_family_id'); } catch (_) {}
  if (savedFamilyId && ApiClient.getAccessToken()) {
    state.activeFamilyId = savedFamilyId;
    wsClient.connect(savedFamilyId);
  }
  await loadFamilyMetadata();
}

// Attach Event Listeners
document.querySelectorAll('.nav-item').forEach(item => {
  item.addEventListener('click', () => {
    const page = item.getAttribute('data-page');
    if (page === 'auth' && ApiClient.isAuthenticated()) {
      window.__FG.signOut();
    } else {
      navigateTo(page);
    }
  });
});

document.getElementById('family-selector')?.addEventListener('change', (e) => {
  state.activeFamilyId = e.target.value;
  wsClient.connect(state.activeFamilyId);
  navigateTo(state.currentPage);
});

// Realtime WebSocket telemetry handler
wsClient.on('location_update', (msg) => {
  const coordsElem = document.getElementById('live-coords');
  const freshElem = document.getElementById('live-freshness');
  if (coordsElem && freshElem) {
    coordsElem.innerText = `${Number(msg.latitude || 0).toFixed(4)}° N, ${Number(msg.longitude || 0).toFixed(4)}° E`;
    freshElem.innerText = `Accuracy: ±${msg.accuracy}m • Real-time WebSocket Stream`;
    showToast('Real-time location updated via WebSocket', 'info');
  }
});

wsClient.on('command_status', (msg) => {
  showToast(`Device command ${msg.commandId}: ${msg.status}`, 'info');
});

wsClient.on('device_revoked', (msg) => {
  showToast(`Device ${msg.deviceId} has been revoked`, 'warning');
  if (state.currentPage === 'devices' || state.currentPage === 'device-details') {
    navigateTo(state.currentPage);
  }
});

wsClient.on('account_deleted', () => {
  showToast('Account has been wiped', 'danger');
  window.__FG.signOut();
});

window.addEventListener('fg:auth-required', () => {
  showToast('Your session has expired. Please sign in.', 'warning');
  updateHeaderUser();
  navigateTo('auth');
});

window.__FG = {
  ...window.__FG,
  async initGoogleAuth() {
    try {
      const cfg = await ApiClient.get('/auth/google/config');
      if (cfg && cfg.enabled && cfg.clientId && window.google?.accounts?.id) {
        window.google.accounts.id.initialize({
          client_id: cfg.clientId,
          callback: (response) => window.__FG.handleGoogleCredential(response),
        });
        const container = document.getElementById('google-signin-container');
        if (container) {
          container.innerHTML = '';
          window.google.accounts.id.renderButton(container, {
            theme: 'outline',
            size: 'large',
            width: 360,
            text: 'continue_with',
          });
        }
      }
    } catch (_) {
      // Fallback button remains visible
    }
  },

  async triggerGoogleSignIn() {
    try {
      const cfg = await ApiClient.get('/auth/google/config');
      if (!cfg || !cfg.enabled || !cfg.clientId) {
        showToast('Google Sign-In requires GOOGLE_CLIENT_ID to be set on the backend.', 'warning');
        return;
      }
      if (window.google?.accounts?.id) {
        window.google.accounts.id.prompt();
      } else {
        showToast('Google Identity Services script is still loading. Try again in a moment.', 'info');
      }
    } catch (e) {
      showToast('Failed to initialize Google Sign-In: ' + e.message, 'danger');
    }
  },

  captchaToken: null,
  otpTimerInterval: null,

  async loadCaptcha() {
    try {
      const data = await ApiClient.get('/auth/captcha');
      this.captchaToken = data.captchaToken;
      const regQ = document.getElementById('reg-captcha-question');
      const forgotQ = document.getElementById('forgot-captcha-question');
      if (regQ) regQ.innerText = data.question;
      if (forgotQ) forgotQ.innerText = data.question;
    } catch (_) {}
  },

  startOtpCountdown(elementId, seconds) {
    if (this.otpTimerInterval) clearInterval(this.otpTimerInterval);
    const el = document.getElementById(elementId);
    if (!el) return;
    let remaining = seconds;
    el.style.display = 'block';
    const updateText = () => {
      const mins = String(Math.floor(remaining / 60)).padStart(2, '0');
      const secs = String(remaining % 60).padStart(2, '0');
      el.innerText = remaining > 0 ? `OTP expires in ${mins}:${secs}` : 'OTP expired. Click Send OTP again.';
    };
    updateText();
    this.otpTimerInterval = setInterval(() => {
      remaining -= 1;
      updateText();
      if (remaining <= 0) {
        clearInterval(this.otpTimerInterval);
        this.otpTimerInterval = null;
      }
    }, 1000);
  },

  async sendAuthOtp(purpose) {
    const emailInput = document.getElementById(purpose === 'RESET' ? 'forgot-email' : 'reg-email');
    const captchaInput = document.getElementById(purpose === 'RESET' ? 'forgot-captcha-answer' : 'reg-captcha-answer');
    const email = emailInput?.value.trim();
    const captchaAnswer = captchaInput?.value.trim();
    if (!email) {
      showToast('Please enter your email address first', 'warning');
      return;
    }
    if (!captchaAnswer) {
      showToast('Please solve the CAPTCHA first', 'warning');
      return;
    }
    try {
      const res = await ApiClient.post('/auth/send-otp', {
        email,
        purpose,
        captchaToken: this.captchaToken,
        captchaAnswer,
      });
      showToast(res.message || 'OTP sent to your email', 'success');
      this.startOtpCountdown(purpose === 'RESET' ? 'forgot-otp-timer' : 'reg-otp-timer', res.expiresInSeconds || 180);
    } catch (e) {
      showToast('Failed to send OTP: ' + e.message, 'danger');
      this.loadCaptcha();
    }
  },

  async handleForgotPassword(e) {
    e.preventDefault();
    const email = document.getElementById('forgot-email')?.value.trim();
    const otp = document.getElementById('forgot-otp')?.value.trim();
    const newPassword = document.getElementById('forgot-new-password')?.value;
    try {
      const res = await ApiClient.post('/auth/forgot-password', { email, otp, newPassword });
      showToast(res.message || 'Password reset successfully', 'success');
      document.getElementById('forgot-form').style.display = 'none';
      document.getElementById('login-form').style.display = 'block';
    } catch (err) {
      showToast('Password reset failed: ' + err.message, 'danger');
    }
  },

  async handleChangePassword(e) {
    e.preventDefault();
    const currentPassword = document.getElementById('sec-current-password')?.value;
    const newPassword = document.getElementById('sec-new-password')?.value;
    try {
      const res = await ApiClient.post('/auth/change-password', { currentPassword, newPassword });
      showToast(res.message || 'Password updated! Please sign in again.', 'success');
      window.__FG.signOut();
    } catch (err) {
      showToast('Failed to update password: ' + err.message, 'danger');
    }
  },

  async handleGoogleCredential(response) {
    if (!response || !response.credential) {
      showToast('Google sign-in did not return a credential', 'danger');
      return;
    }
    try {
      const data = await ApiClient.post('/auth/google', { idToken: response.credential });
      ApiClient.setSession(data.user, data.accessToken, data.refreshToken);
      showToast(`Signed in as ${data.user.name} via Google`, 'success');
      await initializeAuthenticatedSession();
      navigateTo('dashboard');
    } catch (e) {
      showToast('Google sign-in failed: ' + e.message, 'danger');
    }
  },
};

// Application Boot
(async function boot() {
  if (ApiClient.isAuthenticated()) {
    await initializeAuthenticatedSession();
    navigateTo('dashboard');
  } else {
    updateHeaderUser();
    navigateTo('auth');
  }
})();
