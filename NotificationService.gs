/** @fileoverview Gửi thông báo deadline với khóa chống gửi trùng theo ngày. */

function sendDeadlineReminders() {
  try {
    const config = getAppConfig_();
    const now = now_();
    const nowMs = now.getTime();
    const deadlineLimitMs = nowMs + config.reminderDays * 24 * 60 * 60 * 1000;
    const assignments = getRecords_(SHEET.ASSIGNMENTS).filter((assignment) => {
      const deadlineMs = parseDateMs_(assignment.data.HanNop);
      return isAssignmentOpen_(assignment) && deadlineMs !== null && deadlineMs >= nowMs && deadlineMs <= deadlineLimitMs;
    });
    const allSubmissions = getRecords_(SHEET.SUBMISSIONS);
    let sent = 0;
    assignments.forEach((assignment) => {
      getStudentsForAssignment_(assignment).forEach((student) => {
        if (hasStudentSubmittedAssignment_(student, assignment, allSubmissions) || !normalizeText_(student.data.Email)) return;
        if (sendReminderOnce_(student, assignment, config)) sent += 1;
      });
    });
    logEvent_('INFO', 'sendDeadlineReminders', `Đã gửi ${sent} email nhắc deadline.`);
    return sent;
  } catch (error) {
    logEvent_('ERROR', 'sendDeadlineReminders', error.message, { stack: error.stack });
    throw error;
  }
}

function hasStudentSubmittedAssignment_(student, assignment, submissions) {
  const assignmentId = normalizeKey_(assignment.data.MaBai);
  const studentId = normalizeKey_(student.data.MaHS);
  const groupId = normalizeKey_(student.data.MaNhom);
  const isGroupAssignment = normalizeKey_(assignment.data.LoaiBai) === 'NHOM';
  return submissions.some((submission) => {
    if (normalizeKey_(submission.data.MaBai) !== assignmentId ||
        normalizeText_(submission.data.TrangThaiNop) === STATUS.SUBMISSION_INVALID) {
      return false;
    }
    if (isGroupAssignment && groupId) {
      return normalizeKey_(submission.data.MaNhom) === groupId;
    }
    return normalizeKey_(submission.data.MaHS) === studentId;
  });
}

function sendDeadlineRemindersFromMenu() {
  return withErrorHandling_('sendDeadlineRemindersFromMenu', () => {
    const sent = sendDeadlineReminders();
    SpreadsheetApp.getUi().alert(`${APP.NAME}: Đã gửi ${sent} email nhắc deadline.`);
  });
}

function sendReminderOnce_(student, assignment, config) {
  const dateKey = Utilities.formatDate(now_(), Session.getScriptTimeZone(), 'yyyyMMdd');
  const propertyKey = `REMINDER_${dateKey}_${normalizeKey_(assignment.data.MaBai)}_${normalizeKey_(student.data.MaHS)}`;
  const properties = getScriptProperties_();
  if (properties.getProperty(propertyKey)) return false;

  const subject = `[EduGroup AI] Nhắc hạn nộp: ${assignment.data.TenBai}`;
  const body = [
    `Chào em ${student.data.HoTen},`,
    '',
    `Bài tập: ${assignment.data.TenBai}`,
    `Hạn nộp: ${formatDate_(assignment.data.HanNop)}`,
    `Hình thức: ${assignment.data.LoaiBai}`,
    assignment.data.LinkTaiLieu ? `Tài liệu: ${assignment.data.LinkTaiLieu}` : '',
    config.formUrl ? `Nộp bài tại: ${config.formUrl}` : '',
    '',
    'Đây là email nhắc tự động. Nếu em đã nộp bài nhưng chưa thấy được ghi nhận, hãy liên hệ giáo viên.',
  ].filter(Boolean).join('\n');
  GmailApp.sendEmail(student.data.Email, subject, body);
  properties.setProperty(propertyKey, String(now_()));
  return true;
}