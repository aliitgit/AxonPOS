// تم توحيد تسجيل الدخول في authService.js (يمر عبر client.js).
// هذا الملف أصبح مجرد اسم بديل للتوافق، ويمكن حذفه بعد التأكد أنه لا يُستورد من أي مكان.
export { login as loginApi } from './authService';