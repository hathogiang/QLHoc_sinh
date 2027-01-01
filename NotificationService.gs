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
    cleanupOldReminderKeys_();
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

/**
 * Khóa chống gửi trùng chỉ cần cho ngày hiện tại; xóa khóa cũ để Script Properties không vượt hạn mức.
 */
function cleanupOldReminderKeys_() {
  const properties = getScriptProperties_();
  const todayPrefix = `REMINDER_${Utilities.formatDate(now_(), Session.getScriptTimeZone(), 'yyyyMMdd')}_`;
  Object.keys(properties.getProperties())
    .filter((key) => key.indexOf('REMINDER_') === 0 && key.indexOf(todayPrefix) !== 0)
    .forEach((key) => properties.deleteProperty(key));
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

/** Gửi email báo điểm khi bật NOTIFY_ON_PUBLISH. Không làm hỏng thao tác duyệt nếu gửi lỗi. */
function notifyGradePublished_(gradeData, assignment) {
  try {
    const config = getAppConfig_();
    if (!config.notifyOnPublish) return false;
    const student = findStudent_(gradeData.MaHS);
    const email = student ? normalizeText_(student.data.Email) : '';
    if (!email) return false;
    const maxScore = assignment ? toNumber_(assignment.data.DiemToiDa, 10) : 10;
    const title = assignment ? assignment.data.TenBai : gradeData.MaBai;
    const body = buildGradeEmailBody_(student.data.HoTen, title, gradeData, maxScore, config.schoolName);
    GmailApp.sendEmail(email, `[EduGroup AI] Kết quả bài: ${title}`, body);
    return true;
  } catch (error) {
    logEvent_('WARN', 'notifyGradePublished', `Không gửi được email báo điểm ${gradeData.MaDanhGia}: ${error.message}`);
    return false;
  }
}

function buildGradeEmailBody_(studentName, assignmentTitle, gradeData, maxScore, schoolName) {
  return [
    `Chào em ${normalizeText_(studentName)},`,
    '',
    `Bài tập: ${normalizeText_(assignmentTitle)}`,
    `Điểm: ${gradeData.DiemChinhThuc}/${maxScore}`,
    normalizeText_(gradeData.NhanXetGiaoVien) ? `Nhận xét của thầy/cô: ${normalizeText_(gradeData.NhanXetGiaoVien)}` : '',
    normalizeText_(gradeData.GoiYCaiThien) ? `Gợi ý cải thiện:\n${normalizeText_(gradeData.GoiYCaiThien)}` : '',
    '',
    `${normalizeText_(schoolName) || 'EduGroup AI'} — email tự động, vui lòng không trả lời.`,
  ].filter((line, index, list) => line !== '' || (index > 0 && list[index - 1] !== '')).join('\n');
}