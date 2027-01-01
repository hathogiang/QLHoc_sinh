/** @fileoverview Backend Web App cho Google Apps Script (doGet + google.script.run). */

function doGet() {
  try {
    assertWebAccess_();
    const template = HtmlService.createTemplateFromFile('index');
    return template.evaluate()
      .setTitle('EduGroup AI — Quản lý Bài tập và Chấm điểm');
  } catch (error) {
    return HtmlService.createHtmlOutput(
      `<div style="font-family:sans-serif;max-width:560px;margin:40px auto;padding:24px;border:1px solid #dadce0;border-radius:8px;">
        <h2 style="color:#c5221f;margin-top:0;">Không có quyền truy cập EduGroup AI</h2>
        <p>${escapeHtml_(error.message)}</p>
      </div>`
    ).setTitle('EduGroup AI — Truy cập bị từ chối');
  }
}

function assertWebAccess_() {
  const config = getAppConfig_();
  const whitelist = normalizeText_(config.teacherEmails)
    .split(/[;,]/)
    .map((email) => normalizeText_(email).toLowerCase())
    .filter(Boolean);
  if (!whitelist.length) return;

  const activeEmail = normalizeText_(Session.getActiveUser().getEmail()).toLowerCase();
  if (!activeEmail || !whitelist.includes(activeEmail)) {
    throw new Error('Tài khoản của bạn chưa nằm trong danh sách TEACHER_EMAILS được phép truy cập.');
  }
}

function withWebErrorHandling_(action, callback) {
  try {
    assertWebAccess_();
    return callback();
  } catch (error) {
    logEvent_('ERROR', action, error.message, { stack: error.stack });
    throw new Error(error.message || 'Đã xảy ra lỗi khi xử lý yêu cầu.');
  }
}

function serializeRecordData_(data) {
  const result = {};
  Object.keys(data).forEach((key) => {
    const value = data[key];
    if (value instanceof Date) {
      result[key] = formatDate_(value);
    } else if (value === undefined || value === null) {
      result[key] = '';
    } else {
      result[key] = value;
    }
  });
  return result;
}

function buildWebSnapshot_() {
  const config = getAppConfig_();
  const students = getRecords_(SHEET.STUDENTS).map((r) => serializeRecordData_(r.data));
  const assignments = getRecords_(SHEET.ASSIGNMENTS).map((r) => serializeRecordData_(r.data));
  const submissions = getRecords_(SHEET.SUBMISSIONS).map((r) => serializeRecordData_(r.data)).reverse();
  const grades = getRecords_(SHEET.GRADES).map((r) => serializeRecordData_(r.data)).reverse();
  const professional = getRecords_(SHEET.PROFESSIONAL).map((r) => serializeRecordData_(r.data)).reverse();

  const classes = Array.from(new Set(students.map((s) => normalizeText_(s.Lop)).filter(Boolean))).sort();
  return {
    schoolName: config.schoolName || 'Tổ Toán — Tin',
    formUrl: config.formUrl,
    geminiModel: config.geminiModel,
    geminiFallbackModel: config.geminiFallbackModel,
    notifyOnPublish: config.notifyOnPublish,
    reminderDays: config.reminderDays,
    hasGeminiKey: Boolean(config.geminiApiKey),
    userEmail: getCurrentUserEmail_(),
    dashboard: getDashboardSummary_(),
    classes,
    students,
    assignments,
    submissions,
    grades,
    professional,
  };
}

function apiGetInitialData() {
  return withWebErrorHandling_('apiGetInitialData', () => buildWebSnapshot_());
}

function validateAssignmentPayload_(input) {
  const tenBai = normalizeText_(input.tenBai);
  if (!tenBai) throw new Error('Tên bài tập không được để trống.');

  const hanNopMs = parseDateMs_(input.hanNop);
  if (normalizeText_(input.hanNop) && hanNopMs === null) {
    throw new Error('Hạn nộp không đúng định dạng (ví dụ: 31/12/2026 23:59).');
  }
  const diemToiDa = parseScore_(input.diemToiDa);
  if (normalizeText_(input.diemToiDa) !== '' && (diemToiDa === null || diemToiDa <= 0)) {
    throw new Error('Điểm tối đa phải là số dương.');
  }
  const loaiBai = ASSIGNMENT_TYPES.includes(normalizeText_(input.loaiBai)) ? normalizeText_(input.loaiBai) : 'CaNhan';
  const cheDoCham = GRADING_MODES.includes(normalizeText_(input.cheDoCham)) ? normalizeText_(input.cheDoCham) : loaiBai;
  const linkTaiLieu = normalizeText_(input.linkTaiLieu);
  if (linkTaiLieu && !isSafeHttpUrl_(linkTaiLieu)) {
    throw new Error('Link tài liệu phải bắt đầu bằng http:// hoặc https://.');
  }

  return {
    TenBai: tenBai,
    MoTa: normalizeText_(input.moTa),
    LoaiBai: loaiBai,
    LopApDung: normalizeText_(input.lopApDung) || 'TatCa',
    HanNop: hanNopMs !== null ? new Date(hanNopMs) : '',
    LinkTaiLieu: linkTaiLieu,
    TieuChiDanhGia: normalizeText_(input.tieuChiDanhGia),
    MucTieuHocTap: normalizeText_(input.mucTieuHocTap),
    DapAnMau: normalizeText_(input.dapAnMau),
    DiemToiDa: diemToiDa !== null ? diemToiDa : 10,
    ChoPhepNopMuon: input.choPhepNopMuon === 'Khong' ? 'Khong' : 'Co',
    SoLanNopToiDa: Math.max(0, Math.floor(toNumber_(input.soLanNopToiDa, 0))),
    CanAICham: input.canAICham === 'Khong' ? 'Khong' : 'Co',
    CheDoCham: cheDoCham,
  };
}

function apiCreateAssignment(payload) {
  return withWebErrorHandling_('apiCreateAssignment', () => {
    const input = payload || {};
    const fields = validateAssignmentPayload_(input);

    let maBai = normalizeKey_(input.maBai);
    if (!maBai) {
      maBai = createId_('BT');
    } else if (findAssignment_(maBai)) {
      throw new Error(`Mã bài tập "${maBai}" đã tồn tại.`);
    }

    appendRecord_(SHEET.ASSIGNMENTS, Object.assign({
      MaBai: maBai,
      NgayMoNop: now_(),
      TrangThai: normalizeText_(input.trangThai) || STATUS.ASSIGNMENT_PUBLISHED,
      NguoiTao: getCurrentUserEmail_(),
      NgayTao: now_(),
    }, fields));
    refreshDashboard_();
    logEvent_('INFO', 'apiCreateAssignment', `Tạo bài tập ${maBai} từ Web App.`);
    return { message: `Đã tạo bài tập ${maBai}.`, data: buildWebSnapshot_() };
  });
}

function apiUpdateAssignment(payload) {
  return withWebErrorHandling_('apiUpdateAssignment', () => {
    const input = payload || {};
    const maBai = normalizeKey_(input.maBai);
    if (!maBai) throw new Error('Thiếu mã bài tập cần cập nhật.');
    const assignment = findAssignment_(maBai);
    if (!assignment) throw new Error(`Không tìm thấy bài tập ${maBai}.`);

    const fields = validateAssignmentPayload_(input);
    updateRecord_(assignment, fields);
    refreshDashboard_();
    logEvent_('INFO', 'apiUpdateAssignment', `Cập nhật bài tập ${maBai} từ Web App.`);
    return { message: `Đã cập nhật bài tập ${maBai}.`, data: buildWebSnapshot_() };
  });
}

function apiUpdateAssignmentStatus(assignmentId, newStatus) {
  return withWebErrorHandling_('apiUpdateAssignmentStatus', () => {
    const allowed = [STATUS.ASSIGNMENT_DRAFT, STATUS.ASSIGNMENT_PUBLISHED, STATUS.ASSIGNMENT_CLOSED];
    const targetStatus = normalizeKey_(newStatus);
    if (!allowed.includes(targetStatus)) throw new Error('Trạng thái bài tập không hợp lệ.');
    const assignment = findAssignment_(assignmentId);
    if (!assignment) throw new Error(`Không tìm thấy bài tập ${assignmentId}.`);
    updateRecord_(assignment, { TrangThai: targetStatus });
    refreshDashboard_();
    logEvent_('INFO', 'apiUpdateAssignmentStatus', `Cập nhật trạng thái ${assignmentId} -> ${targetStatus}.`);
    return { message: `Đã chuyển ${assignmentId} sang ${targetStatus}.`, data: buildWebSnapshot_() };
  });
}

function apiCreateStudent(payload) {
  return withWebErrorHandling_('apiCreateStudent', () => {
    const input = payload || {};
    const maHS = normalizeKey_(input.maHS);
    const hoTen = normalizeText_(input.hoTen);
    const lop = normalizeText_(input.lop);
    if (!maHS || !hoTen || !lop) {
      throw new Error('Mã học sinh, Họ tên và Lớp không được để trống.');
    }
    if (findStudent_(maHS)) {
      throw new Error(`Mã học sinh "${maHS}" đã tồn tại.`);
    }
    appendRecord_(SHEET.STUDENTS, {
      MaHS: maHS,
      HoTen: hoTen,
      Lop: lop,
      MaNhom: normalizeText_(input.maNhom),
      Nhom: normalizeText_(input.nhom),
      VaiTroNhom: normalizeText_(input.vaiTroNhom) || 'ThanhVien',
      Email: normalizeText_(input.email),
      TrangThai: normalizeText_(input.trangThai) || 'DangHoc',
      NamHoc: normalizeText_(input.namHoc),
      GhiChu: normalizeText_(input.ghiChu),
      NgayCapNhat: now_(),
    });
    refreshDashboard_();
    logEvent_('INFO', 'apiCreateStudent', `Thêm học sinh ${maHS} (${lop}) từ Web App.`);
    return { message: `Đã thêm học sinh ${hoTen} (${maHS}).`, data: buildWebSnapshot_() };
  });
}

function apiSynchronizeSubmissions() {
  return withWebErrorHandling_('apiSynchronizeSubmissions', () => {
    const result = runFullSynchronization_();
    refreshDashboard_();
    return {
      message: `Đã nhập ${result.imported} phản hồi Form và kiểm tra ${result.checked} bài nộp.`,
      data: buildWebSnapshot_(),
    };
  });
}

function apiGradeSubmissionWithAi(submissionId) {
  return withWebErrorHandling_('apiGradeSubmissionWithAi', () => {
    const submission = findRecordBy_(SHEET.SUBMISSIONS, 'MaNop', submissionId);
    if (!submission) throw new Error(`Không tìm thấy bài nộp ${submissionId}.`);
    const ai = gradeSubmissionWithAi_(submission);
    const scoreNote = ai.diemDeXuat === '' ? 'cần GV kiểm tra' : `đề xuất ${ai.diemDeXuat} điểm`;
    return {
      message: `Đã chấm AI bài ${submissionId} (${scoreNote}). Hãy kiểm tra tab Duyệt điểm.`,
      data: buildWebSnapshot_(),
    };
  });
}

function apiManualGradeSubmission(payload) {
  return withWebErrorHandling_('apiManualGradeSubmission', () => {
    const input = payload || {};
    const submission = findRecordBy_(SHEET.SUBMISSIONS, 'MaNop', input.maNop);
    if (!submission) throw new Error(`Không tìm thấy bài nộp ${input.maNop}.`);
    const assignment = findAssignment_(submission.data.MaBai);
    if (!assignment) throw new Error(`Không tìm thấy bài tập ${submission.data.MaBai}.`);

    const score = parseScore_(input.diemGiaoVien);
    const maxScore = toNumber_(assignment.data.DiemToiDa, 10);
    if (score === null || score < 0 || score > maxScore) {
      throw new Error(`Điểm chấm phải là số từ 0 đến ${maxScore}.`);
    }

    const existing = findGradeBySubmission_(submission.data.MaNop);
    assertGradeNotLocked_(existing);

    const student = findStudent_(submission.data.MaHS);
    const gradeId = existing ? existing.data.MaDanhGia : createId_('DG');
    const baseRecord = {
      MaDanhGia: gradeId,
      MaBai: assignment.data.MaBai,
      MaNop: submission.data.MaNop,
      MaHS: submission.data.MaHS,
      HoTen: student ? student.data.HoTen : submission.data.HoTen,
      Lop: student ? student.data.Lop : submission.data.Lop,
      MaNhom: submission.data.MaNhom,
      Nhom: submission.data.TenNhom,
      DiemGiaoVien: score,
      NhanXetGiaoVien: normalizeText_(input.nhanXetGiaoVien),
      TrangThaiCham: STATUS.GRADE_AI_PROPOSED,
      CanGiaoVienKiemTra: false,
      MoHinhAI: '(chấm thủ công)',
    };
    if (existing) updateRecord_(existing, baseRecord);
    else appendRecord_(SHEET.GRADES, baseRecord);

    const result = approveGradeById_(gradeId, score, input.nhanXetGiaoVien, 'GV chấm trực tiếp');
    refreshDashboard_();
    const groupNote = result.groupCreated ? ` (+${result.groupCreated} thành viên nhóm)` : '';
    return {
      message: `Đã chấm và công bố ${score}/${maxScore} điểm cho ${submission.data.MaNop}${groupNote}.`,
      data: buildWebSnapshot_(),
    };
  });
}

function apiGradePendingWithAi() {
  return withWebErrorHandling_('apiGradePendingWithAi', () => {
    const result = gradePendingSubmissionsBatch_(APP.MAX_AI_BATCH_SIZE);
    return {
      message: describeBatchResult_(result),
      data: buildWebSnapshot_(),
    };
  });
}

function apiApproveGrade(payload) {
  return withWebErrorHandling_('apiApproveGrade', () => {
    const input = payload || {};
    const result = approveGradeById_(input.maDanhGia, input.diemGiaoVien, input.nhanXetGiaoVien, input.lyDoDieuChinh);
    refreshDashboard_();
    const groupNote = result.groupCreated ? ` và tạo ${result.groupCreated} dòng điểm nhóm` : '';
    return {
      message: `Đã duyệt và công bố điểm ${input.maDanhGia}${groupNote}.`,
      data: buildWebSnapshot_(),
    };
  });
}

function apiApproveGradesBatch(gradeIds) {
  return withWebErrorHandling_('apiApproveGradesBatch', () => {
    const ids = Array.isArray(gradeIds) ? gradeIds : [];
    if (!ids.length) throw new Error('Không có bản ghi điểm nào được chọn để duyệt.');
    let count = 0;
    let groupTotal = 0;
    const errors = [];
    ids.forEach((id) => {
      try {
        const res = approveGradeById_(id, '', '', '');
        count += 1;
        groupTotal += res.groupCreated || 0;
      } catch (error) {
        errors.push(`${id}: ${error.message}`);
      }
    });
    refreshDashboard_();
    const notes = [];
    if (groupTotal) notes.push(`+${groupTotal} điểm nhóm`);
    if (errors.length) notes.push(`${errors.length} bản ghi bỏ qua`);
    return {
      message: `Đã duyệt và công bố nhanh ${count}/${ids.length} điểm${notes.length ? ` (${notes.join(', ')})` : ''}.`,
      data: buildWebSnapshot_(),
    };
  });
}

function apiTestGeminiConnection() {
  return withWebErrorHandling_('apiTestGeminiConnection', () => {
    const config = getAppConfig_();
    if (!config.geminiApiKey) throw new Error('Chưa cấu hình GEMINI_API_KEY trong Script Properties.');
    const res = callGemini_('Trả về JSON: {"ok": true}');
    return {
      message: `Kết nối Gemini OK (model phản hồi: ${res.model}).`,
      data: buildWebSnapshot_(),
    };
  });
}

function apiUpdateConfig(payload) {
  return withWebErrorHandling_('apiUpdateConfig', () => {
    const input = payload || {};
    const updates = {
      [CONFIG_KEYS.SCHOOL_NAME]: normalizeText_(input.schoolName),
      [CONFIG_KEYS.FORM_URL]: normalizeText_(input.formUrl),
      [CONFIG_KEYS.GEMINI_MODEL]: normalizeText_(input.geminiModel) || APP.DEFAULT_GEMINI_MODEL,
      [CONFIG_KEYS.GEMINI_FALLBACK_MODEL]: normalizeText_(input.geminiFallbackModel),
      [CONFIG_KEYS.REMINDER_DAYS]: String(Math.max(0, Math.floor(toNumber_(input.reminderDays, 2)))),
      [CONFIG_KEYS.NOTIFY_ON_PUBLISH]: input.notifyOnPublish === 'Co' || input.notifyOnPublish === true ? 'Co' : 'Khong',
    };
    if (updates[CONFIG_KEYS.FORM_URL] && !isSafeHttpUrl_(updates[CONFIG_KEYS.FORM_URL])) {
      throw new Error('Link Google Form phải bắt đầu bằng http:// hoặc https://.');
    }

    const sheet = getSheet_(SHEET.CONFIG);
    const records = getRecords_(SHEET.CONFIG);
    Object.keys(updates).forEach((key) => {
      const existing = records.find((r) => normalizeText_(r.data.Khoa) === key);
      if (existing) updateRecord_(existing, { GiaTri: updates[key] });
      else appendRecord_(SHEET.CONFIG, { Khoa: key, GiaTri: updates[key], MoTa: '' });
    });
    logEvent_('INFO', 'apiUpdateConfig', 'Cập nhật cấu hình hệ thống từ Web App.');
    return { message: 'Đã lưu cấu hình hệ thống.', data: buildWebSnapshot_() };
  });
}

function apiCreateProfessionalActivity(payload) {
  return withWebErrorHandling_('apiCreateProfessionalActivity', () => {
    const input = payload || {};
    const tenHoatDong = normalizeText_(input.tenHoatDong);
    if (!tenHoatDong) throw new Error('Tên hoạt động chuyên môn không được để trống.');
    const maHoatDong = normalizeKey_(input.maHoatDong) || createId_('CM');
    const thoiGianMs = parseDateMs_(input.thoiGian);

    appendRecord_(SHEET.PROFESSIONAL, {
      MaHoatDong: maHoatDong,
      TenHoatDong: tenHoatDong,
      ThoiGian: thoiGianMs !== null ? new Date(thoiGianMs) : now_(),
      DiaDiem: normalizeText_(input.diaDiem),
      NoiDung: normalizeText_(input.noiDung),
      ThanhPhanThamDu: normalizeText_(input.thanhPhanThamDu),
      BienBan: normalizeText_(input.bienBan),
      TaiLieu: normalizeText_(input.taiLieu),
      NguoiChuTri: normalizeText_(input.nguoiChuTri) || getCurrentUserEmail_(),
      GhiChu: normalizeText_(input.ghiChu),
    });
    logEvent_('INFO', 'apiCreateProfessionalActivity', `Tạo hoạt động chuyên môn ${maHoatDong}.`);
    return { message: `Đã lưu hoạt động ${maHoatDong}.`, data: buildWebSnapshot_() };
  });
}

function apiSendDeadlineReminders() {
  return withWebErrorHandling_('apiSendDeadlineReminders', () => {
    const sent = sendDeadlineReminders();
    return { message: `Đã gửi ${sent} email nhắc deadline.`, data: buildWebSnapshot_() };
  });
}

function apiCreateClassReport(className) {
  return withWebErrorHandling_('apiCreateClassReport', () => {
    const result = generateClassGradeReport_(className);
    return {
      message: `Đã tạo sheet ${result.reportName} với ${result.count} dòng điểm.`,
      data: buildWebSnapshot_(),
    };
  });
}
