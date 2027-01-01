/** @fileoverview Menu thao tác cho giáo viên. */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu(APP.MENU_NAME)
    .addItem('1. Khởi tạo hệ thống', 'initializeSystem')
    .addSeparator()
    .addItem('2. Đồng bộ và kiểm tra bài nộp', 'synchronizeSubmissions')
    .addItem('3. Chấm AI bài đang chọn', 'gradeSelectedSubmissionWithAi')
    .addItem('4. Chấm AI các bài chờ xử lý', 'gradePendingSubmissionsWithAi')
    .addItem('5. Duyệt/công bố điểm đang chọn', 'approveSelectedGrade')
    .addSeparator()
    .addItem('6. Tạo bảng điểm theo lớp', 'createGradeReportForClass')
    .addItem('7. Cập nhật Dashboard', 'refreshDashboardFromMenu')
    .addItem('8. Gửi nhắc deadline', 'sendDeadlineRemindersFromMenu')
    .addItem('9. Kiểm tra cấu hình', 'checkConfiguration')
    .addToUi();
}

function checkConfiguration() {
  return withErrorHandling_('checkConfiguration', () => {
    const config = getAppConfig_();
    const messages = [
      `Spreadsheet: ${config.spreadsheetId ? 'Đã cấu hình' : 'Chưa cấu hình'}`,
      `Gemini API key: ${config.geminiApiKey ? 'Đã cấu hình (được ẩn)' : 'Chưa cấu hình'}`,
      `Gemini model: ${config.geminiModel} (dự phòng: ${config.geminiFallbackModel || 'không có'})`,
      `Email báo điểm khi công bố: ${config.notifyOnPublish ? 'Bật' : 'Tắt'}`,
      `Form URL: ${config.formUrl || 'Chưa cấu hình'}`,
    ];
    SpreadsheetApp.getUi().alert(`${APP.NAME}\n\n${messages.join('\n')}`);
  });
}