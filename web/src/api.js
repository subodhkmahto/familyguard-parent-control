// FamilyGuard Web Dashboard - Centralized API Client
// Standard ES Module: Secure In-Memory Token Management, Interception, and Automatic Refresh

const isLocalhost = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
const DEFAULT_API_HOST = typeof window !== 'undefined' && window.location.port === '4000'
  ? window.location.origin
  : (isLocalhost ? 'http://localhost:4000' : 'https://familyguard-backend-hznm.onrender.com');

export const API_BASE = (typeof window !== 'undefined' && window.__FG_API_BASE__)
  ? window.__FG_API_BASE__
  : `${DEFAULT_API_HOST}/api/v1`;

export const WS_URL = (typeof window !== 'undefined' && window.__FG_WS_URL__)
  ? window.__FG_WS_URL__
  : `${DEFAULT_API_HOST.replace(/^http/, 'ws')}`;

// Session & In-Memory Token Management
// Access token is held in-memory; Refresh token is stored in sessionStorage (cleared on tab close)
let inMemoryAccessToken = null;
let isRefreshing = false;
let refreshSubscribers = [];

function onRefreshed(newToken) {
  refreshSubscribers.forEach((callback) => callback(newToken));
  refreshSubscribers = [];
}

function subscribeTokenRefresh(callback) {
  refreshSubscribers.push(callback);
}

export const ApiClient = {
  getAccessToken() {
    return inMemoryAccessToken;
  },

  setSession(user, accessToken, refreshToken) {
    inMemoryAccessToken = accessToken;
    try {
      sessionStorage.setItem('fg_user', JSON.stringify(user));
      sessionStorage.setItem('fg_refresh_token', refreshToken);
    } catch (_) {}
  },

  getRefreshToken() {
    try {
      return sessionStorage.getItem('fg_refresh_token');
    } catch (_) {
      return null;
    }
  },

  getCurrentUser() {
    try {
      const stored = sessionStorage.getItem('fg_user');
      return stored ? JSON.parse(stored) : null;
    } catch (_) {
      return null;
    }
  },

  clearSession() {
    inMemoryAccessToken = null;
    try {
      sessionStorage.removeItem('fg_user');
      sessionStorage.removeItem('fg_refresh_token');
      sessionStorage.removeItem('fg_active_family_id');
      sessionStorage.removeItem('fg_active_child_id');
      sessionStorage.removeItem('fg_active_device_id');
    } catch (_) {}
  },

  isAuthenticated() {
    return Boolean(inMemoryAccessToken || this.getRefreshToken());
  },

  async request(endpoint, options = {}, retryOn401 = true) {
    const url = endpoint.startsWith('http') ? endpoint : `${API_BASE}${endpoint}`;
    const headers = {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    };

    if (inMemoryAccessToken) {
      headers['Authorization'] = `Bearer ${inMemoryAccessToken}`;
    }

    try {
      const response = await fetch(url, {
        ...options,
        headers,
      });

      // Handle 401 Unauthorized with Automatic Refresh Token Rotation
      if (response.status === 401 && retryOn401 && this.getRefreshToken()) {
        if (!isRefreshing) {
          isRefreshing = true;
          try {
            const refreshRes = await fetch(`${API_BASE}/auth/refresh`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ refreshToken: this.getRefreshToken() }),
            });

            if (refreshRes.ok) {
              const refreshData = await refreshRes.json();
              inMemoryAccessToken = refreshData.accessToken;
              try {
                sessionStorage.setItem('fg_refresh_token', refreshData.refreshToken);
              } catch (_) {}
              isRefreshing = false;
              onRefreshed(refreshData.accessToken);
            } else {
              isRefreshing = false;
              this.clearSession();
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('fg:auth-required', { detail: { reason: 'SESSION_EXPIRED' } }));
              }
              throw new Error('Session expired. Please sign in again.');
            }
          } catch (err) {
            isRefreshing = false;
            this.clearSession();
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('fg:auth-required', { detail: { reason: 'REFRESH_FAILED' } }));
            }
            throw err;
          }
        }

        // Wait for active refresh to finish
        return new Promise((resolve, reject) => {
          subscribeTokenRefresh(async (newToken) => {
            headers['Authorization'] = `Bearer ${newToken}`;
            try {
              const retryRes = await fetch(url, { ...options, headers });
              const retryData = await retryRes.json();
              if (!retryRes.ok) {
                return reject(new Error(retryData.error || `HTTP ${retryRes.status}`));
              }
              resolve(retryData);
            } catch (retryErr) {
              reject(retryErr);
            }
          });
        });
      }

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        const errorMsg = data.error || `Request failed with status ${response.status}`;
        const err = new Error(errorMsg);
        err.status = response.status;
        err.data = data;
        throw err;
      }

      return data;
    } catch (err) {
      throw err;
    }
  },

  // REST Convenience Methods
  get(endpoint, options = {}) {
    return this.request(endpoint, { ...options, method: 'GET' });
  },

  post(endpoint, body = {}, options = {}) {
    return this.request(endpoint, {
      ...options,
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  put(endpoint, body = {}, options = {}) {
    return this.request(endpoint, {
      ...options,
      method: 'PUT',
      body: JSON.stringify(body),
    });
  },

  delete(endpoint, options = {}) {
    return this.request(endpoint, { ...options, method: 'DELETE' });
  },
};
