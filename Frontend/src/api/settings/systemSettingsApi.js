import { apiRequest } from '../client';

const SETTINGS_ENDPOINT = '/api/settings';

export async function getSystemSettings() {
  return apiRequest(SETTINGS_ENDPOINT, { method: 'GET' });
}

export async function updateSystemSettings(payload) {
  return apiRequest(SETTINGS_ENDPOINT, {
    method: 'PUT',
    body: payload,
  });
}

export async function updateSystemAppearance(appearance) {
  return apiRequest(`${SETTINGS_ENDPOINT}/appearance`, {
    method: 'PUT',
    body: appearance,
  });
}

export async function pickBackupFolder(initialPath = '') {
  const qs = initialPath
    ? `?initial_path=${encodeURIComponent(String(initialPath))}`
    : '';
  return apiRequest(`${SETTINGS_ENDPOINT}/pick-folder${qs}`, { method: 'GET' });
}

// نسخة احتياطية فورية لقاعدة البيانات (تُحفظ في المسار المحفوظ في الإعدادات)
export async function runBackupNow() {
  return apiRequest(`${SETTINGS_ENDPOINT}/backup-now`, {
    method: 'POST',
    body: {},
  });
}

// فحص خفيف لحالة الاتصال بقاعدة البيانات (يرجع أيضاً اسم المشروع)
export async function getSystemHealth() {
  return apiRequest('/api/health', { method: 'GET' });
}