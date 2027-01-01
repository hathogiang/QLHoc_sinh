/** @fileoverview Đọc cấu hình. API key chỉ được lưu trong Script Properties. */

function getScriptProperties_() {
  return PropertiesService.getScriptProperties();
}

function getSpreadsheet_() {
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;

  const id = getScriptProperties_().getProperty(CONFIG_KEYS.SPREADSHEET_ID);
  if (!id) {
    throw new Error('Chưa có SPREADSHEET_ID. Hãy mở file Sheet rồi chạy “Khởi tạo hệ thống”.');
  }
  return SpreadsheetApp.openById(id);
}

function getAppConfig_() {
  const properties = getScriptProperties_();
  const sheetConfig = getSheetConfig_();
  const reminderDays = toNumber_(sheetConfig[CONFIG_KEYS.REMINDER_DAYS] ||
    properties.getProperty(CONFIG_KEYS.REMINDER_DAYS), 2);
  return {
    spreadsheetId: properties.getProperty(CONFIG_KEYS.SPREADSHEET_ID),
    geminiApiKey: properties.getProperty(CONFIG_KEYS.GEMINI_API_KEY),
    geminiModel: sheetConfig[CONFIG_KEYS.GEMINI_MODEL] || properties.getProperty(CONFIG_KEYS.GEMINI_MODEL) || APP.DEFAULT_GEMINI_MODEL,
    geminiFallbackModel: sheetConfig[CONFIG_KEYS.GEMINI_FALLBACK_MODEL] ||
      properties.getProperty(CONFIG_KEYS.GEMINI_FALLBACK_MODEL) || APP.DEFAULT_GEMINI_FALLBACK_MODEL,
    notifyOnPublish: toBoolean_(sheetConfig[CONFIG_KEYS.NOTIFY_ON_PUBLISH] ||
      properties.getProperty(CONFIG_KEYS.NOTIFY_ON_PUBLISH)),
    geminiEndpoint: properties.getProperty(CONFIG_KEYS.GEMINI_ENDPOINT) ||
      'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent',
    reminderDays: Math.max(0, reminderDays),
    formUrl: sheetConfig[CONFIG_KEYS.FORM_URL] || properties.getProperty(CONFIG_KEYS.FORM_URL) || '',
    schoolName: sheetConfig[CONFIG_KEYS.SCHOOL_NAME] || properties.getProperty(CONFIG_KEYS.SCHOOL_NAME) || '',
    teacherEmails: sheetConfig[CONFIG_KEYS.TEACHER_EMAILS] || properties.getProperty(CONFIG_KEYS.TEACHER_EMAILS) || '',
  };
}

function getSheetConfig_() {
  try {
    const sheet = getSpreadsheet_().getSheetByName(SHEET.CONFIG);
    if (!sheet || sheet.getLastRow() < 2) return {};
    return sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues().reduce((config, row) => {
      const key = normalizeText_(row[0]);
      if (key) config[key] = normalizeText_(row[1]);
      return config;
    }, {});
  } catch (error) {
    // Cho phép kiểm tra cấu hình tối thiểu trong lần khởi tạo đầu tiên.
    return {};
  }
}

function setConfigValue_(key, value) {
  getScriptProperties_().setProperty(key, String(value));
}

function assertGeminiConfigured_() {
  const config = getAppConfig_();
  if (!config.geminiApiKey) {
    throw new Error('Chưa cấu hình GEMINI_API_KEY trong Project Settings > Script properties.');
  }
  return config;
}