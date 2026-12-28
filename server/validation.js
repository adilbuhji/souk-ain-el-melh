function cleanText(value, maxLen = 500) {
  if (typeof value !== 'string') return '';
  return value.replace(/\u0000/g, '').trim().slice(0, maxLen);
}

function isValidEmail(val) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val);
}

function normalizePhone(val) {
  if (typeof val !== 'string') return '';
  const digits = val.replace(/[\s\-()]/g, '');
  if (digits.startsWith('+213')) return '0' + digits.slice(4);
  if (digits.startsWith('00213')) return '0' + digits.slice(5);
  return digits;
}

function isValidPhone(val) {
  const p = normalizePhone(val);
  // Algerian mobile (05/06/07) or landline (02/03/04) 9-10 digits
  return /^0[2-7]\d{8}$/.test(p);
}

function detectIdentifierType(raw) {
  const s = cleanText(raw, 120).toLowerCase();
  if (!s) return { type: null, value: '' };
  if (isValidEmail(s)) return { type: 'email', value: s };
  const phone = normalizePhone(s);
  if (isValidPhone(phone)) return { type: 'phone', value: phone };
  return { type: null, value: s };
}

function isValidPrice(val) {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 && n <= 1000000000;
}

const VALID_CONDITIONS = new Set(['new', 'good', 'used']);
const VALID_LISTING_STATUS = new Set(['active', 'reserved', 'sold', 'deleted']);
const VALID_REPORT_REASONS = new Set([
  'احتيال أو نصب',
  'محتوى غير لائق',
  'منتج ممنوع أو مخالف',
  'سعر أو معلومات مضللة',
  'رسائل مزعجة (سبام)',
  'سبب آخر'
]);

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

module.exports = {
  cleanText,
  isValidEmail,
  normalizePhone,
  isValidPhone,
  detectIdentifierType,
  isValidPrice,
  VALID_CONDITIONS,
  VALID_LISTING_STATUS,
  VALID_REPORT_REASONS,
  httpError
};
