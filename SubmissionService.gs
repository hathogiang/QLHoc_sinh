/** @fileoverview Đồng bộ và xác thực bài nộp từ Google Form. */

function handleFormSubmit(event) {
  try {
    const lock = LockService.getScriptLock();
    lock.waitLock(APP.LOCK_WAIT_MS);
    try {
      const responseSheet = event && event.range ? event.range.getSheet() : null;
      const row = event && event.range ? event.range.getRow() : null;
      if (responseSheet && responseSheet.getName() === SHEET.FORM_RESPONSES) {
        importFormResponse_(event.namedValues || getNamedValuesFromResponseRow_(responseSheet, row));
        markFormResponseImported_(responseSheet, row);
      } else if (row) processSubmissionRow_(row);
      else synchronizeSubmissions_(false);
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    logEvent_('ERROR', 'handleFormSubmit', error.message, { stack: error.stack });
    throw error;
  }
}

function synchronizeSubmissions() {
  return withErrorHandling_('synchronizeSubmissions', () => {
    const result = runFullSynchronization_();
    SpreadsheetApp.getUi().alert(`Đã nhập ${result.imported} phản hồi Form và kiểm tra ${result.checked} bài nộp.`);
  });
}

function runFullSynchronization_() {
  const imported = importPendingFormResponses_();
  const checked = synchronizeSubmissions_(true);
  return { imported, checked };
}

function importPendingFormResponses_() {
  const sheet = getSheet_(SHEET.FORM_RESPONSES);
  if (sheet.getLastRow() < 2) return 0;
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  let importedColumn = headers.indexOf('_EduGroupImported') + 1;
  if (!importedColumn) {
    importedColumn = headers.length + 1;
    sheet.getRange(1, importedColumn).setValue('_EduGroupImported');
  }
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, importedColumn).getValues();
  let count = 0;
  values.forEach((row, index) => {
    if (row[importedColumn - 1]) return;
    const namedValues = {};
    headers.forEach((header, headerIndex) => { namedValues[header] = [row[headerIndex]]; });
    importFormResponse_(namedValues);
    sheet.getRange(index + 2, importedColumn).setValue(now_());
    count += 1;
  });
  return count;
}

function markFormResponseImported_(sheet, rowNumber) {
  if (!rowNumber || rowNumber < 2) return;
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  let importedColumn = headers.indexOf('_EduGroupImported') + 1;
  if (!importedColumn) {
    importedColumn = headers.length + 1;
    sheet.getRange(1, importedColumn).setValue('_EduGroupImported');
  }
  sheet.getRange(rowNumber, importedColumn).setValue(now_());
}

function getNamedValuesFromResponseRow_(sheet, rowNumber) {
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const row = sheet.getRange(rowNumber, 1, 1, headers.length).getValues()[0];
  return headers.reduce((result, header, index) => {
    result[header] = [row[index]];
    return result;
  }, {});
}

function importFormResponse_(namedValues) {
  const read = (aliases) => {
    const key = Object.keys(namedValues).find((header) => aliases.some((alias) => normalizeKey_(header) === normalizeKey_(alias)));
    const value = key ? namedValues[key] : '';
    return Array.isArray(value) ? value.join(', ') : value;
  };
  const readMany = (aliases) => aliases.map((alias) => {
    const key = Object.keys(namedValues).find((header) => normalizeKey_(header) === normalizeKey_(alias));
    const value = key ? namedValues[key] : '';
    return Array.isArray(value) ? value.join(', ') : value;
  }).filter((value) => normalizeText_(value)).join(', ');
  const timestamp = read(FORM_FIELD_ALIASES.timestamp) || now_();
  const studentId = read(FORM_FIELD_ALIASES.studentId);
  const assignmentId = read(FORM_FIELD_ALIASES.assignmentId);
  const incomingTimeMs = parseDateMs_(timestamp);
  const duplicates = getRecords_(SHEET.SUBMISSIONS).some((submission) => {
    if (normalizeKey_(submission.data.MaHS) !== normalizeKey_(studentId) ||
        normalizeKey_(submission.data.MaBai) !== normalizeKey_(assignmentId)) {
      return false;
    }
    const existingTimeMs = parseDateMs_(submission.data.ThoiGianNop);
    if (incomingTimeMs !== null && existingTimeMs !== null) {
      return Math.abs(existingTimeMs - incomingTimeMs) < 1000;
    }
    return normalizeText_(submission.data.ThoiGianNop) === normalizeText_(timestamp);
  });
  if (duplicates) return false;
  const row = appendRecord_(SHEET.SUBMISSIONS, {
    MaNop: createId_('NOP'),
    ThoiGianNop: timestamp,
    MaHS: studentId,
    HoTen: read(FORM_FIELD_ALIASES.fullName),
    Lop: read(FORM_FIELD_ALIASES.className),
    MaBai: assignmentId,
    LoaiNop: read(FORM_FIELD_ALIASES.submissionType),
    LinkFile: readMany(FORM_FIELD_ALIASES.fileLink),
    NoiDungNop: read(FORM_FIELD_ALIASES.content),
    MaNhom: read(FORM_FIELD_ALIASES.groupId),
    TenNhom: read(FORM_FIELD_ALIASES.groupName),
    NguoiNopDaiDien: studentId,
  });
  processSubmissionRow_(row);
  return true;
}

function synchronizeSubmissions_(showLog) {
  const submissions = getRecords_(SHEET.SUBMISSIONS);
  let count = 0;
  submissions.forEach((submission) => {
    if (!normalizeText_(submission.data.NgayDongBo) ||
        normalizeKey_(submission.data.TrangThaiNop) === STATUS.SUBMISSION_INVALID) {
      processSubmissionRecord_(submission, submissions);
      count += 1;
    }
  });
  if (showLog) logEvent_('INFO', 'synchronizeSubmissions', `Đã kiểm tra ${count} bài nộp.`);
  return count;
}

function processSubmissionRow_(rowNumber) {
  const allSubmissions = getRecords_(SHEET.SUBMISSIONS);
  const record = allSubmissions.find((item) => item.rowNumber === rowNumber);
  if (!record) throw new Error(`Không đọc được dòng bài nộp ${rowNumber}.`);
  processSubmissionRecord_(record, allSubmissions);
}

function processSubmissionRecord_(submission, allSubmissions) {
  const submissionsList = allSubmissions || getRecords_(SHEET.SUBMISSIONS);
  const data = submission.data;
  const student = findStudent_(data.MaHS);
  const assignment = findAssignment_(data.MaBai);
  const errors = [];
  if (!student) errors.push('Mã học sinh không tồn tại.');
  if (!assignment) errors.push('Mã bài tập không tồn tại.');

  const parsedSubmissionMs = parseDateMs_(data.ThoiGianNop);
  const submissionTime = parsedSubmissionMs !== null ? new Date(parsedSubmissionMs) : now_();

  if (student && assignment) {
    if (!isAssignmentApplicableToClass_(assignment, student.data.Lop)) errors.push('Bài tập không áp dụng cho lớp của học sinh.');
    if (!isAssignmentOpen_(assignment)) errors.push('Bài tập chưa được giao hoặc đã đóng.');
    const openMs = parseDateMs_(assignment.data.NgayMoNop);
    if (openMs !== null && submissionTime.getTime() < openMs) {
      errors.push('Chưa đến thời gian mở nộp bài.');
    }
    if (normalizeKey_(assignment.data.LoaiBai) === 'NHOM' && !normalizeText_(data.MaNhom || student.data.MaNhom)) {
      errors.push('Bài nhóm cần có Mã nhóm.');
    }
  }

  const hasContent = normalizeText_(data.LinkFile) || normalizeText_(data.NoiDungNop);
  if (!hasContent) errors.push('Thiếu file, link hoặc nội dung bài nộp.');

  const deadlineMs = assignment ? parseDateMs_(assignment.data.HanNop) : null;
  const isLate = Boolean(deadlineMs !== null && submissionTime.getTime() > deadlineMs);
  if (isLate && assignment && normalizeText_(assignment.data.ChoPhepNopMuon) !== '' && !toBoolean_(assignment.data.ChoPhepNopMuon)) {
    errors.push('Bài tập không cho phép nộp muộn.');
  }
  const maxAttempts = assignment ? toNumber_(assignment.data.SoLanNopToiDa, 0) : 0;
  const hasIds = Boolean(normalizeKey_(data.MaHS) && normalizeKey_(data.MaBai));
  const attemptCount = hasIds
    ? submissionsList.filter((item) =>
        item.rowNumber <= submission.rowNumber &&
        normalizeKey_(item.data.MaHS) === normalizeKey_(data.MaHS) &&
        normalizeKey_(item.data.MaBai) === normalizeKey_(data.MaBai)).length
    : 1;
  if (maxAttempts > 0 && attemptCount > maxAttempts) errors.push(`Vượt số lần nộp tối đa (${maxAttempts}).`);

  const updates = {
    MaNop: normalizeText_(data.MaNop) || createId_('NOP'),
    HoTen: student ? student.data.HoTen : data.HoTen,
    Lop: student ? student.data.Lop : data.Lop,
    MaNhom: student ? student.data.MaNhom : data.MaNhom,
    TenNhom: student ? student.data.Nhom : data.TenNhom,
    LanNop: attemptCount,
    LaNopMuon: isLate,
    TrangThaiNop: errors.length ? STATUS.SUBMISSION_INVALID : (isLate ? STATUS.SUBMISSION_LATE : STATUS.SUBMISSION_WAITING),
    GhiChuXuLy: errors.join(' '),
    NgayDongBo: now_(),
  };
  updateRecord_(submission, updates);
  logEvent_(errors.length ? 'WARN' : 'INFO', 'processSubmissionRecord',
    `Xử lý bài nộp ${updates.MaNop}: ${updates.TrangThaiNop}`, { errors });
  return submission;
}