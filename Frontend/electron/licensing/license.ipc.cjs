'use strict';
const { ipcMain } = require('electron');
const unavailable = { valid: false, state: 'unavailable' };
const lockedStates = new Set([
  'checking',
  'missing_usb',
  'missing_license',
  'invalid_signature',
  'hardware_mismatch',
  'expired',
  'verification_error',
]);

async function query(getBackendUrl, recheck = false) {
  try {
    const raw = getBackendUrl();
    if (!raw) return { valid: false, state: 'checking' };
    const base = new URL(raw);
    if (
      base.protocol !== 'http:' ||
      base.hostname !== '127.0.0.1' ||
      !base.port ||
      base.username ||
      base.password
    )
      return unavailable;
    const response = await fetch(new URL(recheck ? '/license/recheck' : '/license/status', base), {
      method: recheck ? 'POST' : 'GET',
      headers: { 'X-Axon-Desktop': '1' },
      signal: AbortSignal.timeout(recheck ? 7000 : 1800),
      redirect: 'error',
      cache: 'no-store',
    });
    if (response.status === 404) return { valid: false, state: 'outdated' };
    if (!response.ok) return unavailable;
    const s = await response.json();
    if (getBackendUrl() !== raw) return unavailable;
    if (s.valid !== true || s.state !== 'active')
      return { valid: false, state: lockedStates.has(s.state) ? s.state : 'verification_error' };
    const result = { valid: true, state: 'active', usb_connected: s.usb_connected === true };
    for (const key of ['license_id', 'customer', 'issued_at', 'expires_at', 'key_type']) {
      if (typeof s[key] === 'string') result[key] = s[key].slice(0, 300);
    }
    return result;
  } catch {
    return unavailable;
  }
}

// One local status stream per trusted main frame. Renderer reload replaces the
// subscription. No URL, filename, shell command or key comes from the renderer.
function registerLicenseIpc({ authorize, getBackendUrl }) {
  let owner, timer, reading, rechecking;
  function snapshot() {
    if (!reading)
      reading = query(getBackendUrl).finally(() => {
        reading = null;
      });
    return reading;
  }
  async function poll(event) {
    if (owner !== event) return;
    const result = await snapshot();
    if (owner !== event) return;
    try {
      authorize(event);
      event.senderFrame.send('axon:license:state', result);
      timer = setTimeout(() => poll(event), 800);
    } catch {
      owner = null;
    }
  }
  ipcMain.handle('axon:license:status', async (event) => {
    authorize(event);
    clearTimeout(timer);
    owner = event;
    void poll(event);
    return snapshot();
  });
  ipcMain.handle('axon:license:recheck', (event) => {
    authorize(event);
    if (!rechecking)
      rechecking = query(getBackendUrl, true).finally(() => {
        rechecking = null;
      });
    return rechecking;
  });
  return () => {
    clearTimeout(timer);
    owner = null;
  };
}
module.exports = { registerLicenseIpc };
