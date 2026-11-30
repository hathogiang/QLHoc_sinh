# Kế hoạch Triển khai và Vận hành Hệ thống EduGroup AI

Tài liệu này tổng hợp chi tiết các bước cần thực hiện để thiết lập, kiểm thử và vận hành hệ thống quản lý bài tập **EduGroup AI** trên nền tảng Google Workspace.

---

## Giai đoạn 1: Thiết lập Hệ thống Cốt lõi (Google Sheets & Apps Script)

1. **Tạo bảng tính (Spreadsheet):**
   * Tạo một file Google Sheets mới trên Google Drive và đặt tên chính xác là: `EduGroup_QuanLyBaiTap`.
2. **Cài đặt mã nguồn (Apps Script):**
   * Từ menu trên cùng của file Sheets, chọn **Extensions (Tiện ích mở rộng) > Apps Script**.
   * Tạo các file `.gs` và sao chép toàn bộ mã nguồn từ thư mục dự án vào tương ứng *(Hoặc sử dụng công cụ dòng lệnh `clasp` theo hướng dẫn ở phần tùy chọn bên dưới)*.
   * Vào **Project Settings (Cài đặt dự án)**, tích chọn **Show "appsscript.json" manifest file in editor**, sau đó mở file này và dán nội dung từ file `appsscript.json` của dự án vào.
3. **Khởi tạo cấu trúc dữ liệu:**
   * Lưu toàn bộ project Apps Script.
   * Quay lại tab Google Sheets và tải lại trang (F5).
   * Trên thanh menu mới xuất hiện, chọn **EduGroup AI > 1. Khởi tạo hệ thống** và thực hiện cấp quyền truy cập cho ứng dụng.
   * *Kết quả mong đợi:* Hệ thống tự động tạo ra 10 sheet: `HocSinh`, `BaiTap`, `NopBai`, `Diem`, `ChuyenMon`, `CauHinh`, `DanhMuc`, `Dashboard`, `NhatKy`, và `PhanHoiForm`.

---

## Giai đoạn 2: Thiết lập Biểu mẫu Nộp bài (Google Forms) & Cấu hình API

1. **Tạo Google Form:**
   * Tạo một biểu mẫu mới với **10 câu hỏi** có tiêu đề chính xác từng ký tự như sau:
     1. `Mã học sinh` *(Câu trả lời ngắn - Bắt buộc)*
     2. `Họ và tên` *(Câu trả lời ngắn - Bắt buộc)*
     3. `Lớp` *(Danh sách thả xuống hoặc Câu trả lời ngắn - Bắt buộc)*
     4. `Mã bài tập` *(Danh sách thả xuống hoặc Câu trả lời ngắn - Bắt buộc)*
     5. `Hình thức nộp` *(Trắc nghiệm/Danh sách gồm các lựa chọn: File, LinkGitHub, VanBan)*
     6. `Upload file` *(Tải tệp lên - Tùy chọn)*
     7. `Link GitHub hoặc link Drive` *(Câu trả lời ngắn - Tùy chọn)*
     8. `Nội dung nộp` *(Đoạn văn - Tùy chọn)*
     9. `Tên nhóm` *(Câu trả lời ngắn - Tùy chọn)*
     10. `Mã nhóm` *(Câu trả lời ngắn - Tùy chọn)*
2. **Liên kết Form với Sheets:**
   * Trong Google Form, chuyển sang tab **Responses (Câu trả lời)** > chọn biểu tượng **Link to Sheets (Liên kết với Trang tính)**.
   * Chọn file `EduGroup_QuanLyBaiTap` đã tạo ở Giai đoạn 1.
   * Quay lại file Sheets, tìm tab phản hồi vừa được tạo ra và đổi tên thành chính xác: `PhanHoiForm`. *(Lưu ý: Tuyệt đối không chỉnh sửa hay xóa các cột do Form tự động tạo).*
3. **Cấu hình tham số & Bảo mật API Key:**
   * Mở sheet `CauHinh` và điền các thông tin cần thiết: `FORM_URL` (link Form), `REMINDER_DAYS` (số ngày nhắc nhở), `SCHOOL_NAME` (tên trường), và `GEMINI_MODEL` (nếu cần chỉ định model).
   * Truy cập lại trình soạn thảo **Apps Script > Project Settings > Script properties** và thêm thuộc tính:
     * **Property:** `GEMINI_API_KEY` | **Value:** *(Dán mã API Key lấy từ Google AI Studio)*
     * *(Lưu ý: Không dán API Key trực tiếp vào code hoặc ô tính trên Sheets để đảm bảo an toàn).*
4. **Kích hoạt bộ lắng nghe tự động (Trigger):**
   * Quay lại Google Sheets, chạy lại menu **EduGroup AI > 1. Khởi tạo hệ thống** thêm một lần nữa để hệ thống tự động cài đặt Trigger xử lý mỗi khi có học sinh nộp Form.

---

## Giai đoạn 3: Kiểm thử Hệ thống (Test)

Trước khi đưa vào sử dụng thực tế cho học sinh, cần chạy thử nghiệm để đảm bảo luồng dữ liệu hoạt động chính xác:

1. **Chuẩn bị dữ liệu mẫu:**
   * Nhập thử 2 học sinh vào sheet `HocSinh`, tạo 1 lớp và 1 bài tập cá nhân có hạn nộp trong sheet `BaiTap`.
2. **Thực hiện nộp bài thử:**
   * Gửi 1 phản hồi Form hợp lệ (đúng Mã học sinh).
   * Gửi 1 phản hồi Form lỗi (nhập sai Mã học sinh).
3. **Đối chiếu kết quả kiểm thử:**
   * [ ] Bài hợp lệ xuất hiện bên sheet `NopBai` với trạng thái `CHO_CHAM` (hoặc `NOP_MUON` nếu quá hạn).
   * [ ] Bài sai mã xuất hiện bên sheet `NopBai` với trạng thái `THIEU_HOAC_SAI_DU_LIEU` kèm lý do lỗi cụ thể.
   * [ ] Chạy tính năng chấm AI: Hệ thống tạo dòng dữ liệu bên sheet `Diem` nhưng chưa công bố cho học sinh.
   * [ ] Thực hiện thao tác duyệt của giáo viên: Trạng thái điểm chuyển thành `DA_CONG_BO`.
   * [ ] Sheet `Dashboard` tự động cập nhật đúng các chỉ số thống kê.
   * *(Dành cho lập trình viên)*: Chạy lệnh `npm test` tại máy cá nhân để kiểm tra cú pháp, file manifest và rà soát lỗi bảo mật hard-code API key.

---

## Giai đoạn 4: Quy trình Vận hành Hằng ngày (Dành cho Giáo viên)

1. **Cập nhật danh sách & Giao bài:**
   * Đảm bảo danh sách học sinh đã có trong sheet `HocSinh` (cột `MaHS` không được trùng lặp).
   * Nhập thông tin bài tập mới vào sheet `BaiTap`, thiết lập `TrangThai = DA_GIAO`, điền `DiemToiDa`, và đặt `CanAICham = Co` nếu muốn sử dụng AI hỗ trợ chấm.
2. **Thu bài & Đồng bộ:**
   * Học sinh nộp bài qua link Google Form. Dữ liệu thô đổ về `PhanHoiForm` và tự động chuẩn hóa sang `NopBai`.
   * Có thể chạy thủ công menu **Đồng bộ và kiểm tra bài nộp** nếu cần cập nhật ngay lập tức.
3. **Chấm điểm với sự hỗ trợ của AI:**
   * Tại sheet `NopBai`, chọn một dòng bài nộp và bấm **Chấm AI bài đang chọn** (hoặc sử dụng tính năng chấm hàng loạt tối đa 5 bài chờ trên menu).
   * *(Lưu ý giới hạn)*: AI chỉ tự đọc được văn bản nhập trực tiếp hoặc file text/code nhỏ trên Drive. Các định dạng như link GitHub, PDF, Word, file nén sẽ được gắn cờ để giáo viên tự kiểm tra.
4. **Rà soát và Công bố điểm:**
   * Mở sheet `Diem` để xem điểm và nhận xét do AI đề xuất.
   * Giáo viên trực tiếp điều chỉnh lại nội dung tại cột `DiemGiaoVien` và `NhanXetGiaoVien` nếu thấy chưa phù hợp.
   * Bôi đen/chọn các dòng đã kiểm tra xong và chọn menu **Duyệt/công bố điểm đang chọn** để hoàn tất.

---

## Phụ lục: Hướng dẫn đồng bộ mã nguồn bằng `clasp` (Tùy chọn dành cho Developer)

Nếu không muốn copy-paste thủ công từng file code vào Apps Script, bạn có thể đẩy code từ máy tính lên Google Sheets bằng công cụ dòng lệnh:
1. Cài đặt công cụ qua terminal: `npm install -g @google/clasp`
2. Đăng nhập tài khoản Google: `clasp login`
3. Nhân bản file `clasp.example.json` thành `.clasp.json`, sau đó thay thế giá trị `scriptId` bằng ID của project Apps Script (lấy trong phần *Project Settings* của Apps Script).
4. Chạy lệnh `clasp push` tại thư mục chứa mã nguồn để đẩy toàn bộ file lên hệ thống.