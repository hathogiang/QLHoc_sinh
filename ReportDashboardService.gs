/** @fileoverview Dashboard và xuất bảng điểm theo lớp. */

function buildDashboard_(spreadsheet) {
  const sheet = spreadsheet.getSheetByName(SHEET.DASHBOARD) || spreadsheet.insertSheet(SHEET.DASHBOARD);
  sheet.clear();
  sheet.getRange('A1:D1').merge().setValue('EDUGROUP AI — DASHBOARD GIÁO VIÊN')
    .setFontSize(16).setFontWeight('bold').setBackground('#1a73e8').setFontColor('#ffffff')
    .setHorizontalAlignment('center');
  sheet.getRange('A3:B8').setValues([
    ['Chỉ số', 'Giá trị'],
    ['Tổng học sinh', ''],
    ['Tổng bài tập đã giao', ''],
    ['Tổng bài nộp hợp lệ', ''],
    ['Bài nộp muộn', ''],
    ['Điểm đã công bố', ''],
  ]).setBorder(true, true, true, true, true, true);
  sheet.getRange('D3:E3').setValues([['Thống kê theo lớp', 'Số học sinh']]).setFontWeight('bold');
  refreshDashboard_();
}

function refreshDashboard() {
  try {
    refreshDashboard_();
  } catch (error) {
    logEvent_('ERROR', 'refreshDashboard', error.message, { stack: error.stack });
    throw error;
  }
}

function refreshDashboardFromMenu() {
  return withErrorHandling_('refreshDashboardFromMenu', () => {
    refreshDashboard_();
    SpreadsheetApp.getUi().alert(`${APP.NAME}: Đã cập nhật Dashboard.`);
  });
}

function getDashboardSummary_() {
  const students = getRecords_(SHEET.STUDENTS);
  const assignments = getRecords_(SHEET.ASSIGNMENTS);
  const submissions = getRecords_(SHEET.SUBMISSIONS);
  const grades = getRecords_(SHEET.GRADES);

  const activeStudents = students.filter((student) =>
    !student.data.TrangThai || normalizeKey_(student.data.TrangThai) === 'DANGHOC');
  const totalStudents = activeStudents.length;
  const openAssignments = assignments.filter((assignment) => isAssignmentOpen_(assignment)).length;
  const validSubmissions = submissions.filter((submission) =>
    ![STATUS.SUBMISSION_INVALID].includes(normalizeText_(submission.data.TrangThaiNop))).length;
  const lateSubmissions = submissions.filter((submission) => toBoolean_(submission.data.LaNopMuon)).length;
  const publishedGrades = grades.filter((grade) =>
    normalizeText_(grade.data.TrangThaiCham) === STATUS.GRADE_PUBLISHED).length;
  const pendingApprovalGrades = grades.filter((grade) =>
    normalizeText_(grade.data.TrangThaiCham) === STATUS.GRADE_AI_PROPOSED).length;
  const aiAssignmentMap = assignments.reduce((map, assignment) => {
    if (toBoolean_(assignment.data.CanAICham)) map[normalizeKey_(assignment.data.MaBai)] = true;
    return map;
  }, {});
  const pendingAiSubmissions = submissions.filter((submission) =>
    GRADABLE_SUBMISSION_STATUSES.includes(normalizeText_(submission.data.TrangThaiNop)) &&
    !toBoolean_(submission.data.DaXuLyAI) &&
    aiAssignmentMap[normalizeKey_(submission.data.MaBai)]).length;

  const classCount = activeStudents.reduce((map, student) => {
    const className = normalizeText_(student.data.Lop) || 'Chưa phân lớp';
    map[className] = (map[className] || 0) + 1;
    return map;
  }, {});
  const classRows = Object.keys(classCount).sort().map((className) => ({
    lop: className,
    soHocSinh: classCount[className],
  }));

  return {
    totalStudents,
    openAssignments,
    validSubmissions,
    lateSubmissions,
    publishedGrades,
    pendingApprovalGrades,
    pendingAiSubmissions,
    classRows,
    updatedAt: formatDate_(now_()),
  };
}

function refreshDashboard_() {
  const sheet = getSheet_(SHEET.DASHBOARD);
  const summary = getDashboardSummary_();
  const metrics = [
    [summary.totalStudents],
    [summary.openAssignments],
    [summary.validSubmissions],
    [summary.lateSubmissions],
    [summary.publishedGrades],
  ];
  sheet.getRange('B4:B8').setValues(metrics).setNumberFormat('0');
  sheet.getRange('D4:E1000').clearContent();
  const rows = summary.classRows.map((item) => [item.lop, item.soHocSinh]);
  if (rows.length) sheet.getRange(4, 4, rows.length, 2).setValues(rows);
  sheet.getRange('A10').setValue(`Cập nhật lúc: ${summary.updatedAt}`).setFontStyle('italic');
  return summary;
}

function createGradeReportForClass() {
  return withErrorHandling_('createGradeReportForClass', () => {
    const ui = SpreadsheetApp.getUi();
    const answer = ui.prompt('Tạo bảng điểm', 'Nhập tên lớp, ví dụ: 10A1', ui.ButtonSet.OK_CANCEL);
    if (answer.getSelectedButton() !== ui.Button.OK) return;
    const result = generateClassGradeReport_(answer.getResponseText());
    ui.alert(`Đã tạo ${result.reportName} với ${result.count} dòng điểm.`);
  });
}

function generateClassGradeReport_(rawClassName) {
  const className = normalizeText_(rawClassName);
  if (!className) throw new Error('Tên lớp không được để trống.');

  const spreadsheet = getSpreadsheet_();
  const reportName = `BangDiem_${className}`.replace(/[\\/?*\[\]]/g, '_').slice(0, 95);
  const old = spreadsheet.getSheetByName(reportName);
  if (old) spreadsheet.deleteSheet(old);
  const report = spreadsheet.insertSheet(reportName);
  const grades = getRecords_(SHEET.GRADES).filter((grade) => normalizeKey_(grade.data.Lop) === normalizeKey_(className));
  const rows = grades.map((grade) => [
    grade.data.MaHS, grade.data.HoTen, grade.data.MaBai, grade.data.Nhom,
    grade.data.DiemChinhThuc, grade.data.NhanXetGiaoVien || grade.data.NhanXetAI,
    grade.data.TrangThaiCham,
  ]);
  report.getRange(1, 1, 1, 7).setValues([['MaHS', 'HoTen', 'MaBai', 'Nhom', 'Diem', 'NhanXet', 'TrangThai']]);
  if (rows.length) report.getRange(2, 1, rows.length, 7).setValues(rows);
  report.getRange(1, 1, 1, 7).setFontWeight('bold').setBackground('#1a73e8').setFontColor('#ffffff');
  report.setFrozenRows(1);
  report.autoResizeColumns(1, 7);
  return { reportName, count: rows.length };
}