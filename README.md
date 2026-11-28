# EduGroup AI — Google Sheets + Forms + Apps Script

MVP quản lý bài tập cá nhân/nhóm, thu bài, thống kê tiến độ, hỗ trợ Gemini đề xuất chấm và quản lý chuyên môn tổ Toán–Tin.

## Nguyên tắc an toàn

- Gemini chỉ tạo **điểm đề xuất** và nhận xét; giáo viên duyệt trước khi công bố.
- Không nhập `GEMINI_API_KEY` vào sheet hoặc source code. Lưu trong **Apps Script > Project Settings > Script properties**.
- Không gửi email học sinh, thông tin định danh không cần thiết hoặc dữ liệu nhạy cảm trong prompt AI.
- MVP không chạy code học sinh. File/link không đọc được sẽ được gắn cờ để giáo viên kiểm tra.

## 1. Tạo Spreadsheet và Apps Script

1. Tạo Google Spreadsheet tên `EduGroup_QuanLyBaiTap`.
2. Vào **Extensions > Apps Script**.
3. Tạo các file `.gs` cùng nội dung từ thư mục dự án này (hoặc dùng `clasp` để push).
4. Dán nội dung `appsscript.json` vào **Project Settings > Show appsscript.json manifest file**.
5. Lưu project, tải lại Spreadsheet, chọn menu **EduGroup AI > 1. Khởi tạo hệ thống** và cấp quyền.

Sau khi chạy, hệ thống tạo các sheet: `HocSinh`, `BaiTap`, `NopBai`, `Diem`, `ChuyenMon`, `CauHinh`, `DanhMuc`, `Dashboard`, `NhatKy`, `PhanHoiForm`.

## 2. Tạo Google Form nộp bài

Tạo Form với các câu hỏi có **đúng tên cột** sau:

1. `Mã học sinh` — câu trả lời ngắn, bắt buộc.
2. `Họ và tên` — câu trả lời ngắn, bắt buộc.
3. `Lớp` — danh sách hoặc câu trả lời ngắn, bắt buộc.
4. `Mã bài tập` — danh sách/câu trả lời ngắn, bắt buộc.
5. `Hình thức nộp` — File, LinkGitHub, VanBan.
6. `Upload file` — tải tệp (tùy chọn).
7. `Link GitHub hoặc link Drive` — câu trả lời ngắn (tùy chọn).
8. `Nội dung nộp` — đoạn văn dài (tùy chọn).
9. `Tên nhóm` — câu trả lời ngắn (tùy chọn).
10. `Mã nhóm` — câu trả lời ngắn (tùy chọn).

Trong Form chọn **Responses > Link to Sheets**, chọn Spreadsheet EduGroup. Google Forms sẽ tạo một sheet phản hồi. Đổi tên sheet này thành chính xác `PhanHoiForm`. Không sửa/xóa các cột do Form tạo.

Trong sheet `CauHinh`, điền `FORM_URL`, `REMINDER_DAYS`, `SCHOOL_NAME` và (nếu cần) `GEMINI_MODEL`. Sau đó vào Apps Script **Project Settings > Script properties** và thiết lập:

| Property | Giá trị |
|---|---|
| `GEMINI_API_KEY` | API key Gemini từ Google AI Studio |
| `SPREADSHEET_ID` | Được tự động tạo khi chạy Khởi tạo hệ thống |

Sau khi liên kết Form, hãy chạy lại **EduGroup AI > 1. Khởi tạo hệ thống** một lần để tạo trigger xử lý phản hồi.

## 2.1. Đồng bộ mã nguồn bằng clasp (tùy chọn)

1. Cài `@google/clasp` trên máy phát triển.
2. Đăng nhập bằng `clasp login`.
3. Sao chép `clasp.example.json` thành `.clasp.json` và thay `scriptId` bằng ID Apps Script của file Google Sheet.
4. Chạy `clasp push` trong thư mục dự án.

Tệp `.clasp.json` đã được bỏ qua bởi Git vì chứa mã định danh dự án Google cụ thể.

## 3. Quy trình sử dụng hằng ngày

1. Nhập học sinh vào `HocSinh`. `MaHS` phải là duy nhất.
2. Nhập bài vào `BaiTap`; đặt `TrangThai=DA_GIAO`; điền `DiemToiDa`; đặt `CanAICham=Co` nếu cần AI hỗ trợ.
3. Học sinh nộp Form. Dữ liệu thô nằm tại `PhanHoiForm`, dữ liệu chuẩn hóa nằm tại `NopBai`.
4. Nếu cần, chạy **Đồng bộ và kiểm tra bài nộp**.
5. Chọn một dòng ở `NopBai` rồi dùng **Chấm AI bài đang chọn**, hoặc chấm tối đa 5 bài chờ bằng menu hàng loạt.
6. Kiểm tra sheet `Diem`, sửa `DiemGiaoVien` và `NhanXetGiaoVien` nếu cần.
7. Chọn dòng tại `Diem` và dùng **Duyệt/công bố điểm đang chọn**.

## 4. Kiểm thử trước khi dùng thật

Tạo dữ liệu thử: 2 học sinh, 1 lớp, 1 bài cá nhân có hạn nộp, 1 phản hồi Form đúng và 1 phản hồi sai mã HS. Kiểm tra:

- Bài đúng xuất hiện ở `NopBai` với `TrangThaiNop=CHO_CHAM` hoặc `NOP_MUON`.
- Bài sai mã HS có `TrangThaiNop=THIEU_HOAC_SAI_DU_LIEU` và lý do cụ thể.
- AI tạo một dòng ở `Diem` nhưng không tự công bố.
- Điểm chỉ thành `DA_CONG_BO` sau thao tác duyệt của giáo viên.
- `Dashboard` cập nhật chỉ số.

Tại máy phát triển, chạy `npm test` để kiểm tra cú pháp, manifest, các entry point bắt buộc và nguyên tắc không hard-code API key.

## Giới hạn MVP

- Chỉ tự đọc nội dung nhập trực tiếp và các tệp text/code nhỏ trên Drive mà tài khoản script có quyền truy cập.
- GitHub link, PDF, Word, tệp nén và code cần thực thi được chuyển sang giáo viên kiểm tra trong phiên bản này.
- Chấm code bằng test case, phân tích Git commit và phân quyền học sinh chi tiết là phần mở rộng sau MVP.