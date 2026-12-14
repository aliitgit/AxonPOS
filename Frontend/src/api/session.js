const SESSION_KEY = 'casher-user';
const TOKEN_KEY = 'casher-token';

// ---------- التوكن (JWT) ----------
export function getToken() {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token) {
  try {
    sessionStorage.setItem(TOKEN_KEY, token);
  } catch {
    // sessionStorage غير متاح (نادر)
  }
}

// ---------- المستخدم ----------
export function getStoredUser() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setStoredUser(user) {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(user));
  } catch {
    // sessionStorage غير متاح (نادر)، الجلسة تبقى بالذاكرة فقط بهالحالة
  }
}

// مسح الجلسة كاملة (المستخدم + التوكن) عند تسجيل الخروج أو انتهاء الجلسة
export function clearStoredUser() {
  try {
    sessionStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // تجاهل
  }
}