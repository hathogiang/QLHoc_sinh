/** @fileoverview Hằng số dùng chung của EduGroup AI. */

const APP = Object.freeze({
  NAME: 'EduGroup AI',
  MENU_NAME: 'EduGroup AI',
  DATE_FORMAT: 'dd/MM/yyyy HH:mm',
  MAX_AI_BATCH_SIZE: 5,
  AI_RETRY_LIMIT: 2,
  LOCK_WAIT_MS: 20 * 1000,
  // Apps Script giới hạn 6 phút/lần chạy; dừng chấm hàng loạt sớm để còn thời gian ghi dữ liệu.
  AI_TIME_BUDGET_MS: 4 * 60 * 1000,
  AI_GRADING_GUARD_SECONDS: 180,
  MAX_AI_TEXT_CHARS: 24000,
  MAX_AI_ATTACHMENTS: 3,
  MAX_AI_ATTACHMENT_BYTES: 12 * 1024 * 1024,
  DEFAULT_GEMINI_MODEL: 'gemini-3.6-flash',
  DEFAULT_GEMINI_FALLBACK_MODEL: 'gemini-3.5-flash-lite',
});

const SHEET = Object.freeze({
  STUDENTS: 'HocSinh',
  ASSIGNMENTS: 'BaiTap',
  FORM_RESPONSES: 'PhanHoiForm',
  SUBMISSIONS: 'NopBai',
  GRADES: 'Diem',
  PROFESSIONAL: 'ChuyenMon',
  CONFIG: 'CauHinh',
  CATALOGS: 'DanhMuc',
  DASHBOARD: 'Dashboard',
  LOGS: 'NhatKy',
});

const HEADERS = Object.freeze({
  [SHEET.STUDENTS]: [
    'MaHS', 'HoTen', 'Lop', 'MaNhom', 'Nhom', 'VaiTroNhom', 'Email',
    'TrangThai', 'NamHoc', 'GhiChu', 'NgayCapNhat',
  ],
  [SHEET.ASSIGNMENTS]: [
    'MaBai', 'TenBai', 'MoTa', 'LoaiBai', 'LopApDung', 'NgayMoNop', 'HanNop',
    'LinkTaiLieu', 'TieuChiDanhGia', 'MucTieuHocTap', 'DiemToiDa',
    'ChoPhepNopMuon', 'SoLanNopToiDa', 'CanAICham', 'CheDoCham', 'TrangThai',
    'NguoiTao', 'NgayTao',
    // Cột mới luôn thêm vào CUỐI để không lệch dữ liệu của Sheet đang dùng.
    'DapAnMau',
  ],
  [SHEET.SUBMISSIONS]: [
    'MaNop', 'ThoiGianNop', 'MaHS', 'HoTen', 'Lop', 'MaBai', 'LoaiNop',
    'LinkFile', 'NoiDungNop', 'MaNhom', 'TenNhom', 'NguoiNopDaiDien', 'LanNop',
    'LaNopMuon', 'TrangThaiNop', 'DaXuLyAI', 'GhiChuXuLy', 'NgayDongBo',
  ],
  [SHEET.GRADES]: [
    'MaDanhGia', 'MaBai', 'MaNop', 'MaHS', 'HoTen', 'Lop', 'MaNhom', 'Nhom',
    'DiemAIDeXuat', 'DiemGiaoVien', 'DiemChinhThuc', 'MucDoTinCay',
    'NhanXetAI', 'NhanXetGiaoVien', 'DiemManh', 'DiemYeu', 'GoiYCaiThien',
    'TrangThaiCham', 'CanGiaoVienKiemTra', 'LyDoCanKiemTra', 'LyDoDieuChinh',
    'NguoiCham', 'ThoiGianCham',
    'ChiTietTieuChi', 'MoHinhAI',
  ],
  [SHEET.PROFESSIONAL]: [
    'MaHoatDong', 'TenHoatDong', 'ThoiGian', 'DiaDiem', 'NoiDung',
    'ThanhPhanThamDu', 'BienBan', 'TaiLieu', 'NguoiChuTri', 'GhiChu',
  ],
  [SHEET.CONFIG]: ['Khoa', 'GiaTri', 'MoTa'],
  [SHEET.CATALOGS]: ['NhomDanhMuc', 'GiaTri'],
  [SHEET.LOGS]: ['ThoiGian', 'MucDo', 'ChucNang', 'ThongDiep', 'ChiTiet', 'NguoiThucHien'],
});

const STATUS = Object.freeze({
  ASSIGNMENT_DRAFT: 'NHAP',
  ASSIGNMENT_PUBLISHED: 'DA_GIAO',
  ASSIGNMENT_CLOSED: 'DA_DONG',
  SUBMISSION_VALID: 'HOP_LE',
  SUBMISSION_LATE: 'NOP_MUON',
  SUBMISSION_INVALID: 'THIEU_HOAC_SAI_DU_LIEU',
  SUBMISSION_WAITING: 'CHO_CHAM',
  GRADE_PENDING: 'CHUA_CHAM',
  GRADE_AI_PROPOSED: 'AI_DA_DE_XUAT',
  GRADE_TEACHER_APPROVED: 'GIAO_VIEN_DA_DUYET',
  GRADE_PUBLISHED: 'DA_CONG_BO',
  AI_CAN_GRADE: 'CO_THE_CHAM',
  AI_MISSING_DATA: 'THIEU_DU_LIEU',
  AI_UNREADABLE_FILE: 'KHONG_DOC_DUOC_TEP',
  AI_CHECK_LINK: 'CAN_KIEM_TRA_LINK',
});

/** Các trạng thái hợp lệ mà Gemini được phép trả về. */
const AI_STATUSES = Object.freeze([
  STATUS.AI_CAN_GRADE, STATUS.AI_MISSING_DATA, STATUS.AI_UNREADABLE_FILE, STATUS.AI_CHECK_LINK,
]);

const CONFIDENCE_LEVELS = Object.freeze(['CAO', 'TRUNG_BINH', 'THAP']);
const GRADABLE_SUBMISSION_STATUSES = Object.freeze([
  STATUS.SUBMISSION_WAITING, STATUS.SUBMISSION_LATE, STATUS.SUBMISSION_VALID,
]);
const ASSIGNMENT_TYPES = Object.freeze(['CaNhan', 'Nhom']);
const GRADING_MODES = Object.freeze(['CaNhan', 'Nhom', 'NhomCoDieuChinhCaNhan']);

const CONFIG_KEYS = Object.freeze({
  SPREADSHEET_ID: 'SPREADSHEET_ID',
  GEMINI_API_KEY: 'GEMINI_API_KEY',
  GEMINI_MODEL: 'GEMINI_MODEL',
  GEMINI_FALLBACK_MODEL: 'GEMINI_FALLBACK_MODEL',
  NOTIFY_ON_PUBLISH: 'NOTIFY_ON_PUBLISH',
  GEMINI_ENDPOINT: 'GEMINI_ENDPOINT',
  REMINDER_DAYS: 'REMINDER_DAYS',
  FORM_URL: 'FORM_URL',
  SCHOOL_NAME: 'SCHOOL_NAME',
  TEACHER_EMAILS: 'TEACHER_EMAILS',
});

const FORM_FIELD_ALIASES = Object.freeze({
  timestamp: ['Timestamp', 'Dấu thời gian', 'ThoiGianNop'],
  studentId: ['Mã học sinh', 'MaHS', 'Mã HS'],
  fullName: ['Họ và tên', 'HoTen', 'Họ tên'],
  className: ['Lớp', 'Lop'],
  assignmentId: ['Mã bài tập', 'MaBai', 'Mã bài'],
  submissionType: ['Hình thức nộp', 'LoaiNop'],
  fileLink: ['Upload file', 'Link GitHub hoặc link Drive', 'LinkFile', 'Link bài nộp'],
  content: ['Nội dung nộp', 'NoiDungNop'],
  groupName: ['Tên nhóm', 'TenNhom'],
  groupId: ['Mã nhóm', 'MaNhom'],
});