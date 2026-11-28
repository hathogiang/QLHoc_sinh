/** @fileoverview Nhật ký có cấu trúc; không ghi API key hay bài làm đầy đủ. */

function logEvent_(level, action, message, details) {
  try {
    const sheet = getSheet_(SHEET.LOGS);
    sheet.appendRow([
      now_(), level, action, message,
      details ? JSON.stringify(details).slice(0, 45000) : '', getCurrentUserEmail_(),
    ]);
  } catch (error) {
    console.error(`Cannot write log: ${error.message}`);
  }
}

function withErrorHandling_(action, callback) {
  try {
    return callback();
  } catch (error) {
    logEvent_('ERROR', action, error.message, { stack: error.stack });
    SpreadsheetApp.getUi().alert(`${APP.NAME}: ${error.message}`);
    return null;
  }
}