/** @fileoverview Các tiện ích xử lý dữ liệu. */

function normalizeText_(value) {
  return String(value === undefined || value === null ? '' : value).trim();
}

function normalizeKey_(value) {
  return normalizeText_(value).toUpperCase();
}

function now_() {
  return new Date();
}

function formatDate_(value) {
  if (!value) return '';
  return Utilities.formatDate(new Date(value), Session.getScriptTimeZone(), APP.DATE_FORMAT);
}

function parseDateMs_(value) {
  if (value === undefined || value === null || value === '') return null;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  const text = normalizeText_(value);
  // Hỗ trợ chuỗi dd/MM/yyyy HH:mm hoặc dd/MM/yyyy từ Sheet/Form.
  const vnMatch = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (vnMatch) {
    const day = Number(vnMatch[1]);
    const month = Number(vnMatch[2]);
    const year = Number(vnMatch[3]);
    const hour = Number(vnMatch[4] || 0);
    const minute = Number(vnMatch[5] || 0);
    const second = Number(vnMatch[6] || 0);
    const parsed = new Date(year, month - 1, day, hour, minute, second);
    if (
      parsed.getFullYear() !== year ||
      parsed.getMonth() !== month - 1 ||
      parsed.getDate() !== day ||
      parsed.getHours() !== hour ||
      parsed.getMinutes() !== minute ||
      parsed.getSeconds() !== second
    ) {
      return null;
    }
    return parsed.getTime();
  }
  const ms = new Date(text).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function createId_(prefix) {
  const timestamp = Utilities.formatDate(now_(), Session.getScriptTimeZone(), 'yyyyMMddHHmmss');
  const random = Math.floor(Math.random() * 900 + 100);
  return `${prefix}_${timestamp}_${random}`;
}

function getCurrentUserEmail_() {
  return Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail() || 'Khong_xac_dinh';
}

function toBoolean_(value) {
  return ['true', '1', 'co', 'có', 'yes', 'x'].includes(normalizeText_(value).toLowerCase());
}

function toNumber_(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function escapeHtml_(value) {
  return normalizeText_(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function safeJsonParse_(raw) {
  const text = normalizeText_(raw)
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '');
  return JSON.parse(text);
}