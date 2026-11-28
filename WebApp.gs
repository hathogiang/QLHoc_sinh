/** @fileoverview Backend Web App cho Google Apps Script (doGet + google.script.run). */

function doGet() {
  try {
    assertWebAccess_();
    const template = HtmlService.createTemplateFromFile("Index");
    return template.evaluate()
      .setTitle("EduGroup AI — Qu?n lý bài t?p & Ch?m di?m")
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  } catch (error) {
    return HtmlService.createHtmlOutput(
      `<div style="font-family:sans-serif;max-width:560px;margin:40px auto;padding:24px;border:1px solid #dadce0;border-radius:8px;">
        <h2 style="color:#c5221f;margin-top:0;">Không có quy?n truy c?p EduGroup AI</h2>
        <p>${escapeHtml_(error.message)}</p>
      </div>`
    ).setTitle("EduGroup AI — Truy c?p b? t? ch?i");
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
    throw new Error("Tài kho?n c?a b?n chua n?m trong danh sách TEACHER_EMAILS du?c phép truy c?p.");
  }
}

function withWebErrorHandling_(action, callback) {
  try {
    assertWebAccess_();
    return callback();
  } catch (error) {
    logEvent_("ERROR", action, error.message, { stack: error.stack });
    throw new Error(error.message || "Ðã x?y ra l?i khi x? lý yêu c?u.");
  }
}

function serializeRecordData_(data) {
  const result = {};
  Object.keys(data).forEach((key) => {
    const value = data[key];
    if (value instanceof Date) {
      result[key] = formatDate_(value);
    } else if (value === undefined || value === null) {
      result[key] = "";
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
    schoolName: config.schoolName || "T? Toán – Tin",
    formUrl: config.formUrl,
    geminiModel: config.geminiModel,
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
  return withWebErrorHandling_("apiGetInitialData", () => buildWebSnapshot_());
}

function apiCreateAssignment(payload) {
  return withWebErrorHandling_("apiCreateAssignment", () => {
    const input = payload || {};
    const tenBai = normalizeText_(input.tenBai);
    if (!tenBai) throw new Error("Tên bài t?p không du?c d? tr?ng.");

    let maBai = normalizeKey_(input.maBai);
    if (!maBai) {
      maBai = createId_("BT");
    } else if (findAssignment_(maBai)) {
      throw new Error(`Mã bài t?p “${maBai}” dã t?n t?i.`);
    }

    const hanNopMs = parseDateMs_(input.hanNop);
    if (normalizeText_(input.hanNop) && hanNopMs === null) {
      throw new Error("H?n n?p không dúng d?nh d?ng (ví d?: 31/12/2026 23:59).");
    }

    appendRecord_(SHEET.ASSIGNMENTS, {
      MaBai: maBai,
      TenBai: tenBai,
      MoTa: normalizeText_(input.moTa),
      LoaiBai: normalizeText_(input.loaiBai) || "CaNhan",
      LopApDung: normalizeText_(input.lopApDung) || "TatCa",
      NgayMoNop: now_(),
      HanNop: hanNopMs !== null ? new Date(hanNopMs) : "",
      LinkTaiLieu: normalizeText_(input.linkTaiLieu),
      TieuChiDanhGia: normalizeText_(input.tieuChiDanhGia),
      MucTieuHocTap: normalizeText_(input.mucTieuHocTap),
      DiemToiDa: toNumber_(input.diemToiDa, 10),
      ChoPhepNopMuon: input.choPhepNopMuon === "Khong" ? "Khong" : "Co",
      SoLanNopToiDa: toNumber_(input.soLanNopToiDa, 0),
      CanAICham: input.canAICham === "Khong" ? "Khong" : "Co",
      CheDoCham: normalizeText_(input.cheDoCham) || "CaNhan",
      TrangThai: normalizeText_(input.trangThai) || STATUS.ASSIGNMENT_PUBLISHED,
      NguoiTao: getCurrentUserEmail_(),
      NgayTao: now_(),
    });
    refreshDashboard_();
    logEvent_("INFO", "apiCreateAssignment", `T?o bài t?p ${maBai} t? Web App.`);
    return { message: `Ðã t?o bài t?p ${maBai}.`, data: buildWebSnapshot_() };
  });
}

function apiUpdateAssignmentStatus(assignmentId, newStatus) {
  return withWebErrorHandling_("apiUpdateAssignmentStatus", () => {
    const allowed = [STATUS.ASSIGNMENT_DRAFT, STATUS.ASSIGNMENT_PUBLISHED, STATUS.ASSIGNMENT_CLOSED];
    const targetStatus = normalizeKey_(newStatus);
    if (!allowed.includes(targetStatus)) throw new Error("Tr?ng thái bài t?p không h?p l?.");
    const assignment = findAssignment_(assignmentId);
    if (!assignment) throw new Error(`Không tìm th?y bài t?p ${assignmentId}.`);
    updateRecord_(assignment, { TrangThai: targetStatus });
    refreshDashboard_();
    logEvent_("INFO", "apiUpdateAssignmentStatus", `C?p nh?t tr?ng thái ${assignmentId} -> ${targetStatus}.`);
    return { message: `Ðã chuy?n ${assignmentId} sang ${targetStatus}.`, data: buildWebSnapshot_() };
  });
}

function apiSynchronizeSubmissions() {
  return withWebErrorHandling_("apiSynchronizeSubmissions", () => {
    const result = runFullSynchronization_();
    refreshDashboard_();
    return {
      message: `Ðã nh?p ${result.imported} ph?n h?i Form và ki?m tra ${result.checked} bài n?p.`,
      data: buildWebSnapshot_(),
    };
  });
}

function apiGradeSubmissionWithAi(submissionId) {
  return withWebErrorHandling_("apiGradeSubmissionWithAi", () => {
    const submission = findRecordBy_(SHEET.SUBMISSIONS, "MaNop", submissionId);
    if (!submission) throw new Error(`Không tìm th?y bài n?p ${submissionId}.`);
    gradeSubmissionWithAi_(submission);
    return {
      message: `Ðã t?o d? xu?t ch?m AI cho ${submissionId}. Hãy ki?m tra ? tab Duy?t di?m.`,
      data: buildWebSnapshot_(),
    };
  });
}

function apiGradePendingWithAi() {
  return withWebErrorHandling_("apiGradePendingWithAi", () => {
    const result = gradePendingSubmissionsBatch_(APP.MAX_AI_BATCH_SIZE);
    const errorNote = result.errors.length ? ` (${result.errors.length} bài l?i)` : "";
    return {
      message: `Ðã x? lý ${result.processed}/${result.total} bài n?p b?ng AI${errorNote}.`,
      data: buildWebSnapshot_(),
    };
  });
}

function apiApproveGrade(payload) {
  return withWebErrorHandling_("apiApproveGrade", () => {
    const input = payload || {};
    approveGradeById_(input.maDanhGia, input.diemGiaoVien, input.nhanXetGiaoVien, input.lyDoDieuChinh);
    refreshDashboard_();
    return {
      message: `Ðã duy?t và công b? di?m ${input.maDanhGia}.`,
      data: buildWebSnapshot_(),
    };
  });
}

function apiCreateProfessionalActivity(payload) {
  return withWebErrorHandling_("apiCreateProfessionalActivity", () => {
    const input = payload || {};
    const tenHoatDong = normalizeText_(input.tenHoatDong);
    if (!tenHoatDong) throw new Error("Tên ho?t d?ng chuyên môn không du?c d? tr?ng.");
    const maHoatDong = normalizeKey_(input.maHoatDong) || createId_("CM");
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
    logEvent_("INFO", "apiCreateProfessionalActivity", `T?o ho?t d?ng chuyên môn ${maHoatDong}.`);
    return { message: `Ðã luu ho?t d?ng ${maHoatDong}.`, data: buildWebSnapshot_() };
  });
}

function apiSendDeadlineReminders() {
  return withWebErrorHandling_("apiSendDeadlineReminders", () => {
    const sent = sendDeadlineReminders();
    return { message: `Ðã g?i ${sent} email nh?c deadline.`, data: buildWebSnapshot_() };
  });
}

function apiCreateClassReport(className) {
  return withWebErrorHandling_("apiCreateClassReport", () => {
    const result = generateClassGradeReport_(className);
    return {
      message: `Ðã t?o sheet ${result.reportName} v?i ${result.count} dòng di?m trong Google Spreadsheet.`,
      data: buildWebSnapshot_(),
    };
  });
}

