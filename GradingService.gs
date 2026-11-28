/** @fileoverview Điều phối AI chấm, giáo viên duyệt và công bố điểm. */

function gradeSelectedSubmissionWithAi() {
  return withErrorHandling_('gradeSelectedSubmissionWithAi', () => {
    const submission = getSelectionRecord_(SHEET.SUBMISSIONS);
    if (!submission) throw new Error('Không tìm thấy dòng bài nộp đang chọn.');
    gradeSubmissionWithAi_(submission);
    SpreadsheetApp.getUi().alert('Đã tạo đề xuất chấm AI. Hãy kiểm tra sheet Diem trước khi công bố.');
  });
}

function gradePendingSubmissionsWithAi() {
  return withErrorHandling_('gradePendingSubmissionsWithAi', () => {
    const result = gradePendingSubmissionsBatch_(APP.MAX_AI_BATCH_SIZE);
    const errorNote = result.errors.length
      ? `\nCó ${result.errors.length} bài lỗi: ${result.errors.map((e) => e.maNop).join(', ')}`
      : '';
    SpreadsheetApp.getUi().alert(`Đã xử lý ${result.processed}/${result.total} bài nộp bằng AI.${errorNote}`);
  });
}

function gradePendingSubmissionsBatch_(limit) {
  const maxItems = toNumber_(limit, APP.MAX_AI_BATCH_SIZE);
  const queue = getRecords_(SHEET.SUBMISSIONS).filter((submission) =>
    [STATUS.SUBMISSION_WAITING, STATUS.SUBMISSION_LATE].includes(normalizeText_(submission.data.TrangThaiNop)) &&
    !toBoolean_(submission.data.DaXuLyAI)).slice(0, maxItems);
  const errors = [];
  let processed = 0;
  queue.forEach((submission) => {
    try {
      gradeSubmissionWithAi_(submission);
      processed += 1;
    } catch (error) {
      errors.push({ maNop: submission.data.MaNop, message: error.message });
      logEvent_('ERROR', 'gradePendingSubmissionsBatch', `Lỗi chấm AI bài ${submission.data.MaNop}: ${error.message}`);
    }
  });
  return { total: queue.length, processed, errors };
}

function gradeSubmissionWithAi_(submission) {
  const assignment = findAssignment_(submission.data.MaBai);
  if (!assignment) throw new Error(`Không tìm thấy bài tập ${submission.data.MaBai}.`);
  if (!toBoolean_(assignment.data.CanAICham)) throw new Error('Bài tập này chưa bật CanAICham.');
  const existing = getRecords_(SHEET.GRADES).find((grade) => normalizeKey_(grade.data.MaNop) === normalizeKey_(submission.data.MaNop));
  if (existing && [
    STATUS.GRADE_TEACHER_APPROVED,
    STATUS.GRADE_PUBLISHED,
  ].includes(normalizeText_(existing.data.TrangThaiCham))) {
    throw new Error('Bài này đã được duyệt hoặc công bố điểm, không thể ghi đè bằng AI.');
  }

  const text = extractSubmissionText_(submission);
  const aiRaw = callGemini_(buildGradingPrompt_(assignment, submission, text));
  const ai = validateAiResult_(aiRaw, toNumber_(assignment.data.DiemToiDa, 10));
  const student = findStudent_(submission.data.MaHS);
  const updates = {
    MaDanhGia: existing ? existing.data.MaDanhGia : createId_('DG'),
    MaBai: assignment.data.MaBai,
    MaNop: submission.data.MaNop,
    MaHS: submission.data.MaHS,
    HoTen: student ? student.data.HoTen : submission.data.HoTen,
    Lop: student ? student.data.Lop : submission.data.Lop,
    MaNhom: submission.data.MaNhom,
    Nhom: submission.data.TenNhom,
    DiemAIDeXuat: ai.diemDeXuat,
    MucDoTinCay: ai.mucDoTinCay,
    NhanXetAI: ai.nhanXetTong,
    DiemManh: ai.diemManh,
    DiemYeu: ai.diemYeu,
    GoiYCaiThien: ai.goiYCaiThien,
    TrangThaiCham: STATUS.GRADE_AI_PROPOSED,
    CanGiaoVienKiemTra: ai.canGiaoVienKiemTra,
    LyDoCanKiemTra: [ai.trangThai, ai.lyDoCanKiemTra].filter(Boolean).join(': '),
  };
  if (existing) updateRecord_(existing, updates); else appendRecord_(SHEET.GRADES, updates);
  updateRecord_(submission, { DaXuLyAI: true });
  logEvent_('INFO', 'gradeSubmissionWithAi', `Đã tạo đề xuất AI cho ${submission.data.MaNop}.`, { aiStatus: ai.trangThai });
}

function approveSelectedGrade() {
  return withErrorHandling_('approveSelectedGrade', () => {
    const grade = getSelectionRecord_(SHEET.GRADES);
    approveGradeRecord_(grade, grade.data.DiemGiaoVien, grade.data.NhanXetGiaoVien, grade.data.LyDoDieuChinh);
    SpreadsheetApp.getUi().alert('Đã duyệt và công bố điểm.');
  });
}

function approveGradeById_(gradeId, teacherScore, teacherComment, adjustmentReason) {
  const grade = findRecordBy_(SHEET.GRADES, 'MaDanhGia', gradeId);
  if (!grade) throw new Error(`Không tìm thấy bản ghi điểm ${gradeId}.`);
  return approveGradeRecord_(grade, teacherScore, teacherComment, adjustmentReason);
}

function approveGradeRecord_(grade, teacherScore, teacherComment, adjustmentReason) {
  if (!grade) throw new Error('Không tìm thấy dòng điểm đang chọn.');
  if (normalizeText_(grade.data.TrangThaiCham) === STATUS.GRADE_PUBLISHED) {
    throw new Error('Điểm này đã công bố, không thể duyệt lại.');
  }
  const hasTeacherScore = teacherScore !== '' && teacherScore !== null && teacherScore !== undefined;
  const officialScore = hasTeacherScore ? teacherScore : grade.data.DiemAIDeXuat;
  if (officialScore === '' || officialScore === null || officialScore === undefined) {
    throw new Error('Hãy nhập Điểm giáo viên hoặc có Điểm AI đề xuất trước khi duyệt.');
  }
  const assignment = findAssignment_(grade.data.MaBai);
  const maxScore = assignment ? toNumber_(assignment.data.DiemToiDa, 10) : 10;
  const validatedScore = toNumber_(officialScore, NaN);
  if (!Number.isFinite(validatedScore) || validatedScore < 0 || validatedScore > maxScore) {
    throw new Error(`Điểm chính thức phải là số từ 0 đến ${maxScore}.`);
  }
  const updates = {
    DiemGiaoVien: hasTeacherScore ? validatedScore : grade.data.DiemGiaoVien,
    DiemChinhThuc: validatedScore,
    NhanXetGiaoVien: normalizeText_(teacherComment) || grade.data.NhanXetAI,
    LyDoDieuChinh: normalizeText_(adjustmentReason) || grade.data.LyDoDieuChinh,
    TrangThaiCham: STATUS.GRADE_PUBLISHED,
    NguoiCham: getCurrentUserEmail_(),
    ThoiGianCham: now_(),
  };
  updateRecord_(grade, updates);
  logEvent_('INFO', 'approveGradeRecord', `Đã công bố điểm cho ${grade.data.MaDanhGia}.`);
  return grade.data;
}