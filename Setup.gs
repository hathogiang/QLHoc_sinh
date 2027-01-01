/** @fileoverview Khởi tạo cấu trúc Spreadsheet, định dạng và trigger. */

function getSheet_(sheetName) {
  const sheet = getSpreadsheet_().getSheetByName(sheetName);
  if (!sheet) throw new Error(`Không tìm thấy sheet “${sheetName}”. Hãy chạy Khởi tạo hệ thống.`);
  return sheet;
}

function initializeSystem() {
  return withErrorHandling_('initializeSystem', () => {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    if (!spreadsheet) throw new Error('Hãy chạy hàm này từ Spreadsheet đích.');

    setConfigValue_(CONFIG_KEYS.SPREADSHEET_ID, spreadsheet.getId());
    Object.keys(HEADERS).forEach((sheetName) => ensureSheet_(spreadsheet, sheetName, HEADERS[sheetName]));
    ensureRawFormResponseSheet_(spreadsheet);
    seedConfig_(spreadsheet);
    applyDataValidations_(spreadsheet);
    formatWorkbook_(spreadsheet);
    buildDashboard_(spreadsheet);
    installTriggers_();
    logEvent_('INFO', 'initializeSystem', 'Khởi tạo hệ thống thành công.');
    SpreadsheetApp.getUi().alert(`${APP.NAME}: Đã khởi tạo các sheet và trigger cơ bản.`);
  });
}

function ensureSheet_(spreadsheet, sheetName, headers) {
  const sheet = spreadsheet.getSheetByName(sheetName) || spreadsheet.insertSheet(sheetName);
  const range = sheet.getRange(1, 1, 1, headers.length);
  range.setValues([headers]);
  range.setFontWeight('bold').setBackground('#1a73e8').setFontColor('#ffffff');
  sheet.setFrozenRows(1);
  if (sheet.getFilter()) sheet.getFilter().remove();
  sheet.getRange(1, 1, Math.max(sheet.getMaxRows(), 2), headers.length).createFilter();
  return sheet;
}

function ensureRawFormResponseSheet_(spreadsheet) {
  return spreadsheet.getSheetByName(SHEET.FORM_RESPONSES) || spreadsheet.insertSheet(SHEET.FORM_RESPONSES);
}

function seedConfig_(spreadsheet) {
  const configSheet = spreadsheet.getSheetByName(SHEET.CONFIG);
  const defaults = [
    [CONFIG_KEYS.REMINDER_DAYS, '2', 'Số ngày trước hạn nộp cần gửi email nhắc.'],
    [CONFIG_KEYS.FORM_URL, '', 'Link Google Form nộp bài.'],
    [CONFIG_KEYS.SCHOOL_NAME, '', 'Tên trường hoặc đơn vị.'],
    [CONFIG_KEYS.GEMINI_MODEL, APP.DEFAULT_GEMINI_MODEL, 'Tên model Gemini chính; có thể đổi theo model tài khoản hỗ trợ.'],
    [CONFIG_KEYS.GEMINI_FALLBACK_MODEL, APP.DEFAULT_GEMINI_FALLBACK_MODEL, 'Model dự phòng khi model chính không tồn tại hoặc quá tải.'],
    [CONFIG_KEYS.NOTIFY_ON_PUBLISH, 'Khong', 'Co = gửi email báo điểm cho học sinh khi giáo viên công bố.'],
    [CONFIG_KEYS.TEACHER_EMAILS, '', 'Danh sách email giáo viên được phép vào Web App (phân cách bằng dấu phẩy; để trống nếu dùng phân quyền theo Google Deploy).'],
  ];
  // Bổ sung các khóa còn thiếu (kể cả khi nâng cấp từ phiên bản cũ) mà không ghi đè giá trị giáo viên đã nhập.
  const lastRow = configSheet.getLastRow();
  const existingKeys = lastRow >= 2
    ? configSheet.getRange(2, 1, lastRow - 1, 1).getValues().map((row) => normalizeText_(row[0]))
    : [];
  const missing = defaults.filter((row) => !existingKeys.includes(row[0]));
  if (missing.length) configSheet.getRange(Math.max(lastRow, 1) + 1, 1, missing.length, 3).setValues(missing);

  const catalogSheet = spreadsheet.getSheetByName(SHEET.CATALOGS);
  if (catalogSheet.getLastRow() < 2) {
    const rows = [
      ['LoaiBai', 'CaNhan'], ['LoaiBai', 'Nhom'],
      ['LoaiNop', 'File'], ['LoaiNop', 'LinkGitHub'], ['LoaiNop', 'VanBan'],
      ['VaiTroNhom', 'TruongNhom'], ['VaiTroNhom', 'ThanhVien'],
      ['TrangThaiHocSinh', 'DangHoc'], ['TrangThaiHocSinh', 'NghiHoc'], ['TrangThaiHocSinh', 'ChuyenLop'],
      ['CheDoCham', 'CaNhan'], ['CheDoCham', 'Nhom'], ['CheDoCham', 'NhomCoDieuChinhCaNhan'],
    ];
    catalogSheet.getRange(2, 1, rows.length, 2).setValues(rows);
  }
}

function applyDataValidations_(spreadsheet) {
  const assignmentSheet = spreadsheet.getSheetByName(SHEET.ASSIGNMENTS);
  const studentSheet = spreadsheet.getSheetByName(SHEET.STUDENTS);
  const makeRule = (items) => SpreadsheetApp.newDataValidation()
    .requireValueInList(items, true).setAllowInvalid(true).build();
  assignmentSheet.getRange('D2:D1000').setDataValidation(makeRule(['CaNhan', 'Nhom']));
  assignmentSheet.getRange('L2:L1000').setDataValidation(makeRule(['Co', 'Khong']));
  assignmentSheet.getRange('P2:P1000').setDataValidation(makeRule(['NHAP', 'DA_GIAO', 'DA_DONG']));
  assignmentSheet.getRange('N2:N1000').setDataValidation(makeRule(['Co', 'Khong']));
  assignmentSheet.getRange('O2:O1000').setDataValidation(makeRule(['CaNhan', 'Nhom', 'NhomCoDieuChinhCaNhan']));
  studentSheet.getRange('F2:F1000').setDataValidation(makeRule(['TruongNhom', 'ThanhVien']));
  studentSheet.getRange('H2:H1000').setDataValidation(makeRule(['DangHoc', 'NghiHoc', 'ChuyenLop']));
  const configSheet = spreadsheet.getSheetByName(SHEET.CONFIG);
  const configKeys = configSheet.getRange(2, 1, Math.max(configSheet.getLastRow() - 1, 1), 1).getValues();
  configKeys.forEach((row, index) => {
    if (normalizeText_(row[0]) === CONFIG_KEYS.NOTIFY_ON_PUBLISH) {
      configSheet.getRange(index + 2, 2).setDataValidation(makeRule(['Co', 'Khong']));
    }
  });
}

function formatWorkbook_(spreadsheet) {
  Object.keys(HEADERS).forEach((sheetName) => {
    const sheet = spreadsheet.getSheetByName(sheetName);
    sheet.autoResizeColumns(1, HEADERS[sheetName].length);
    sheet.setRowHeights(1, 1, 28);
  });
  spreadsheet.getSheetByName(SHEET.STUDENTS).getRange('K:K').setNumberFormat('dd/MM/yyyy HH:mm');
  spreadsheet.getSheetByName(SHEET.ASSIGNMENTS).getRange('F:G').setNumberFormat('dd/MM/yyyy HH:mm');
  spreadsheet.getSheetByName(SHEET.ASSIGNMENTS).getRange('R:R').setNumberFormat('dd/MM/yyyy HH:mm');
  spreadsheet.getSheetByName(SHEET.SUBMISSIONS).getRange('B:B').setNumberFormat('dd/MM/yyyy HH:mm');
  spreadsheet.getSheetByName(SHEET.SUBMISSIONS).getRange('R:R').setNumberFormat('dd/MM/yyyy HH:mm');
  spreadsheet.getSheetByName(SHEET.GRADES).getRange('W:W').setNumberFormat('dd/MM/yyyy HH:mm');
  spreadsheet.getSheetByName(SHEET.PROFESSIONAL).getRange('C:C').setNumberFormat('dd/MM/yyyy HH:mm');
  // Các cột nhận xét dài: xuống dòng và giới hạn độ rộng để Sheet dễ đọc.
  const gradeSheet = spreadsheet.getSheetByName(SHEET.GRADES);
  ['NhanXetAI', 'NhanXetGiaoVien', 'DiemManh', 'DiemYeu', 'GoiYCaiThien', 'LyDoCanKiemTra', 'ChiTietTieuChi']
    .forEach((header) => {
      const column = HEADERS[SHEET.GRADES].indexOf(header) + 1;
      if (column) {
        gradeSheet.setColumnWidth(column, 280);
        gradeSheet.getRange(1, column, gradeSheet.getMaxRows(), 1).setWrap(true);
      }
    });
}

function installTriggers_() {
  const handlers = ['handleFormSubmit', 'sendDeadlineReminders', 'refreshDashboard'];
  ScriptApp.getProjectTriggers().forEach((trigger) => {
    if (handlers.includes(trigger.getHandlerFunction())) ScriptApp.deleteTrigger(trigger);
  });
  ScriptApp.newTrigger('handleFormSubmit').forSpreadsheet(getSpreadsheet_()).onFormSubmit().create();
  ScriptApp.newTrigger('sendDeadlineReminders').timeBased().everyDays(1).atHour(7).create();
  ScriptApp.newTrigger('refreshDashboard').timeBased().everyDays(1).atHour(6).create();
}