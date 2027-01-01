/** @fileoverview Điều phối AI chấm, giáo viên duyệt và công bố điểm. */

function gradeSelectedSubmissionWithAi() {
  return withErrorHandling_('gradeSelectedSubmissionWithAi', () => {
    const submission = getSelectionRecord_(SHEET.SUBMISSIONS);
    if (!submission) throw new Error('Không tìm thấy dòng bài nộp đang chọn.');
    const result = gradeSubmissionWithAi_(submission);
    SpreadsheetApp.getUi().alert(`Đã tạo đề xuất chấm AI (${result.diemDeXuat === '' ? 'chưa có điểm' : `${result.diemDeXuat} điểm`}). ` +
      'Hãy kiểm tra sheet Diem trước khi công bố.');
  });
}

function gradePendingSubmissionsWithAi() {
  return withErrorHandling_('gradePendingSubmissionsWithAi', () => {
    const result = gradePendingSubmissionsBatch_(APP.MAX_AI_BATCH_SIZE);
    SpreadsheetApp.getUi().alert(describeBatchResult_(result));
  });
}

function describeBatchResult_(result) {
  const notes = [];
  if (result.errors.length) notes.push(`${result.errors.length} bài lỗi: ${result.errors.map((e) => e.maNop).join(', ')}`);
  if (result.remaining) notes.push(`còn ${result.remaining} bài chờ, hãy chạy tiếp`);
  return `Đã xử lý ${result.processed}/${result.total} bài nộp bằng AI${notes.length ? ` (${notes.join('; ')})` : ''}.`;
}

function getPendingAiQueue_() {
  const aiAssignments = getRecords_(SHEET.ASSIGNMENTS).reduce((map, assignment) => {
    if (toBoolean_(assignment.data.CanAICham)) map[normalizeKey_(assignment.data.MaBai)] = true;
    return map;
  }, {});
  // Bỏ qua bài thuộc bài tập không bật AI để không báo lỗi lặp lại mỗi lần chạy.
  return getRecords_(SHEET.SUBMISSIONS).filter((submission) =>
    GRADABLE_SUBMISSION_STATUSES.includes(normalizeText_(submission.data.TrangThaiNop)) &&
    !toBoolean_(submission.data.DaXuLyAI) &&
    aiAssignments[normalizeKey_(submission.data.MaBai)]);
}

function gradePendingSubmissionsBatch_(limit) {
  const maxItems = toNumber_(limit, APP.MAX_AI_BATCH_SIZE);
  const fullQueue = getPendingAiQueue_();
  const queue = fullQueue.slice(0, maxItems);
  const startedAt = Date.now();
  const errors = [];
  let processed = 0;
  let attempted = 0;
  for (let i = 0; i < queue.length; i += 1) {
    if (Date.now() - startedAt > APP.AI_TIME_BUDGET_MS) break;
    attempted += 1;
    const submission = queue[i];
    try {
      gradeSubmissionWithAi_(submission);
      processed += 1;
    } catch (error) {
      errors.push({ maNop: submission.data.MaNop, message: error.message });
      logEvent_('ERROR', 'gradePendingSubmissionsBatch', `Lỗi chấm AI bài ${submission.data.MaNop}: ${error.message}`);
    }
  }
  return { total: queue.length, processed, errors, remaining: Math.max(0, fullQueue.length - attempted) };
}

function gradeSubmissionWithAi_(submission) {
  const assignment = findAssignment_(submission.data.MaBai);
  if (!assignment) throw new Error(`Không tìm thấy bài tập ${submission.data.MaBai}.`);
  if (!toBoolean_(assignment.data.CanAICham)) throw new Error('Bài tập này chưa bật CanAICham.');
  const submissionStatus = normalizeText_(submission.data.TrangThaiNop);
  if (!GRADABLE_SUBMISSION_STATUSES.includes(submissionStatus)) {
    throw new Error(`Bài nộp ${submission.data.MaNop} đang ở trạng thái "${submissionStatus || 'chưa kiểm tra'}". ` +
      'Hãy đồng bộ/sửa dữ liệu trước khi chấm.');
  }
  assertGradeNotLocked_(findGradeBySubmission_(submission.data.MaNop));

  // Chống chấm trùng khi giáo viên bấm nhiều lần hoặc trigger chạy song song.
  const cache = CacheService.getScriptCache();
  const guardKey = `AI_GRADING_${normalizeKey_(submission.data.MaNop)}`;
  if (cache.get(guardKey)) throw new Error(`Bài ${submission.data.MaNop} đang được AI chấm, vui lòng đợi.`);
  cache.put(guardKey, '1', APP.AI_GRADING_GUARD_SECONDS);

  try {
    const maxScore = toNumber_(assignment.data.DiemToiDa, 10);
    const material = collectSubmissionMaterial_(submission);
    let ai;
    let modelUsed = '';
    if (!material.text && !material.parts.length) {
      // Không có gì để AI đọc: không tốn lượt gọi API, gắn cờ cho giáo viên.
      ai = validateAiResult_({
        trangThai: material.notes.length ? STATUS.AI_CHECK_LINK : STATUS.AI_MISSING_DATA,
        diemDeXuat: null,
        canGiaoVienKiemTra: true,
        lyDoCanKiemTra: material.notes.join(' ') || 'Bài nộp không có nội dung đọc được.',
      }, maxScore);
    } else {
      const response = callGemini_(buildGradingRequest_(assignment, submission, material));
      ai = validateAiResult_(response.data, maxScore);
      modelUsed = response.model;
      if (material.notes.length) {
        ai.canGiaoVienKiemTra = true;
        ai.lyDoCanKiemTra = [ai.lyDoCanKiemTra, material.notes.join(' ')].filter(Boolean).join(' ');
      }
    }

    const student = findStudent_(submission.data.MaHS);
    const updates = {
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
      ChiTietTieuChi: ai.chiTietTieuChiText,
      MoHinhAI: modelUsed || '(không gọi AI)',
    };

    const lock = LockService.getScriptLock();
    lock.waitLock(APP.LOCK_WAIT_MS);
    try {
      // Đọc lại sau khi gọi AI (có thể mất vài chục giây) để tránh ghi đè điểm vừa được duyệt.
      const existing = findGradeBySubmission_(submission.data.MaNop);
      assertGradeNotLocked_(existing);
      updates.MaDanhGia = existing ? existing.data.MaDanhGia : createId_('DG');
      if (existing) updateRecord_(existing, updates); else appendRecord_(SHEET.GRADES, updates);
      updateRecord_(submission, { DaXuLyAI: true });
    } finally {
      lock.releaseLock();
    }
    logEvent_('INFO', 'gradeSubmissionWithAi', `Đã tạo đề xuất AI cho ${submission.data.MaNop}.`,
      { aiStatus: ai.trangThai, model: modelUsed, attachments: material.attachments.length });
    return ai;
  } finally {
    cache.remove(guardKey);
  }
}

function findGradeBySubmission_(submissionId) {
  const key = normalizeKey_(submissionId);
  return getRecords_(SHEET.GRADES).find((grade) => normalizeKey_(grade.data.MaNop) === key &&
    !/^Kế thừa điểm nhóm/.test(normalizeText_(grade.data.LyDoDieuChinh))) || null;
}

function assertGradeNotLocked_(grade) {
  if (grade && [STATUS.GRADE_TEACHER_APPROVED, STATUS.GRADE_PUBLISHED].includes(normalizeText_(grade.data.TrangThaiCham))) {
    throw new Error('Bài này đã được duyệt hoặc công bố điểm, không thể ghi đè bằng AI.');
  }
}

function approveSelectedGrade() {
  return withErrorHandling_('approveSelectedGrade', () => {
    const grade = getSelectionRecord_(SHEET.GRADES);
    const result = approveGradeRecord_(grade, grade.data.DiemGiaoVien, grade.data.NhanXetGiaoVien, grade.data.LyDoDieuChinh);
    SpreadsheetApp.getUi().alert(`Đã duyệt và công bố điểm.${result.groupCreated ? ` Đã tạo ${result.groupCreated} dòng điểm cho thành viên nhóm.` : ''}`);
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
  const teacherValue = parseScore_(teacherScore);
  if (normalizeText_(teacherScore) !== '' && teacherValue === null) {
    throw new Error(`Điểm giáo viên "${teacherScore}" không phải là số hợp lệ.`);
  }
  const hasTeacherScore = teacherValue !== null;
  const officialScore = hasTeacherScore ? teacherValue : parseScore_(grade.data.DiemAIDeXuat);
  if (officialScore === null) {
    throw new Error('Hãy nhập Điểm giáo viên hoặc có Điểm AI đề xuất trước khi duyệt.');
  }
  const assignment = findAssignment_(grade.data.MaBai);
  const maxScore = assignment ? toNumber_(assignment.data.DiemToiDa, 10) : 10;
  if (officialScore < 0 || officialScore > maxScore) {
    throw new Error(`Điểm chính thức phải là số từ 0 đến ${maxScore}.`);
  }
  const aiScore = parseScore_(grade.data.DiemAIDeXuat);
  const reason = normalizeText_(adjustmentReason) || normalizeText_(grade.data.LyDoDieuChinh);
  const updates = {
    DiemGiaoVien: hasTeacherScore ? officialScore : grade.data.DiemGiaoVien,
    DiemChinhThuc: officialScore,
    NhanXetGiaoVien: normalizeText_(teacherComment) || grade.data.NhanXetAI,
    LyDoDieuChinh: reason || (aiScore !== null && Math.abs(aiScore - officialScore) > 0.001
      ? `GV điều chỉnh từ ${aiScore} thành ${officialScore}` : ''),
    TrangThaiCham: STATUS.GRADE_PUBLISHED,
    NguoiCham: getCurrentUserEmail_(),
    ThoiGianCham: now_(),
  };
  updateRecord_(grade, updates);
  logEvent_('INFO', 'approveGradeRecord', `Đã công bố điểm cho ${grade.data.MaDanhGia}.`);
  const groupCreated = assignment ? propagateGroupGrade_(grade, assignment) : 0;
  notifyGradePublished_(grade.data, assignment);
  return { data: grade.data, groupCreated };
}

/**
 * Bài nhóm: sau khi duyệt bài của người nộp đại diện, tạo dòng điểm cho các thành viên còn lại.
 * CheDoCham=Nhom -> công bố luôn; NhomCoDieuChinhCaNhan -> tạo bản nháp để GV điều chỉnh từng em.
 */
function propagateGroupGrade_(grade, assignment) {
  const mode = normalizeKey_(assignment.data.CheDoCham);
  if (normalizeKey_(assignment.data.LoaiBai) !== 'NHOM' || !['NHOM', 'NHOMCODIEUCHINHCANHAN'].includes(mode)) return 0;
  if (!normalizeText_(grade.data.MaNhom)) return 0;
  const isFinal = mode === 'NHOM';
  const assignmentKey = normalizeKey_(grade.data.MaBai);
  const existingGrades = getRecords_(SHEET.GRADES);
  const members = getGroupMembers_(grade.data.MaNhom, grade.data.Lop)
    .filter((member) => normalizeKey_(member.data.MaHS) !== normalizeKey_(grade.data.MaHS));
  let created = 0;
  members.forEach((member) => {
    const exists = existingGrades.some((item) => normalizeKey_(item.data.MaBai) === assignmentKey &&
      normalizeKey_(item.data.MaHS) === normalizeKey_(member.data.MaHS));
    if (exists) return;
    const record = {
      MaDanhGia: createId_('DG'),
      MaBai: grade.data.MaBai,
      MaNop: grade.data.MaNop,
      MaHS: member.data.MaHS,
      HoTen: member.data.HoTen,
      Lop: member.data.Lop,
      MaNhom: grade.data.MaNhom,
      Nhom: grade.data.Nhom || member.data.Nhom,
      DiemAIDeXuat: grade.data.DiemAIDeXuat,
      DiemGiaoVien: isFinal ? '' : grade.data.DiemChinhThuc,
      DiemChinhThuc: isFinal ? grade.data.DiemChinhThuc : '',
      MucDoTinCay: grade.data.MucDoTinCay,
      NhanXetAI: grade.data.NhanXetAI,
      NhanXetGiaoVien: grade.data.NhanXetGiaoVien,
      DiemManh: grade.data.DiemManh,
      DiemYeu: grade.data.DiemYeu,
      GoiYCaiThien: grade.data.GoiYCaiThien,
      TrangThaiCham: isFinal ? STATUS.GRADE_PUBLISHED : STATUS.GRADE_AI_PROPOSED,
      CanGiaoVienKiemTra: !isFinal,
      LyDoCanKiemTra: isFinal ? '' : 'Điểm nhóm — cần điều chỉnh theo đóng góp cá nhân.',
      LyDoDieuChinh: `Kế thừa điểm nhóm từ ${grade.data.MaDanhGia}`,
      NguoiCham: isFinal ? grade.data.NguoiCham : '',
      ThoiGianCham: isFinal ? now_() : '',
      ChiTietTieuChi: grade.data.ChiTietTieuChi,
      MoHinhAI: grade.data.MoHinhAI,
    };
    appendRecord_(SHEET.GRADES, record);
    if (isFinal) notifyGradePublished_(record, assignment);
    created += 1;
  });
  if (created) logEvent_('INFO', 'propagateGroupGrade', `Tạo ${created} dòng điểm nhóm từ ${grade.data.MaDanhGia}.`);
  return created;
}
