# Kho Đề Thầy Tâm

Trang mới hoàn toàn chuyên về đề thi cho giáo viên: đăng nhập riêng từng giáo viên, kho học liệu, kho đề thi (soạn tay / bóc tách Word-PDF-ảnh bằng AI, đọc MathType / sinh đề theo mô tả / sinh đề tương tự), đề thi thử cho học sinh, phòng thi trên lớp, chấm điểm + chấm tự luận AI, xuất Word và Excel/CSV.

## Triển khai (GitHub web + Neon + Vercel)

1. Tạo repo GitHub mới tên `kho-de-thay-tam`, tải toàn bộ code lên bằng **Add file → Upload files** (nếu quá 100 file/lần thì tải theo từng thư mục, nhiều lần).
2. Tạo project Neon mới (region Singapore), mở **SQL Editor**, dán toàn bộ file `chay-trong-neon.sql`, bấm **Run** (tạo 9 bảng).
3. Vào Vercel → **Add New → Project** → Import repo `kho-de-thay-tam`.
4. Khai báo biến môi trường (Settings → Environment Variables):
   - `DATABASE_URL`: chuỗi kết nối Neon (dạng pooled).
   - `SESSION_SECRET`: chuỗi ngẫu nhiên dài tự tạo.
   - `GEMINI_API_KEY`: tùy chọn (mỗi giáo viên cũng nhập key riêng trong trang được).
5. Tạo kho lưu file: Vercel project → **Storage → Create Database → Blob → Create** (biến `BLOB_READ_WRITE_TOKEN` tự được thêm), rồi **Redeploy**.
6. Mở trang, bấm **Đăng ký** tạo tài khoản đầu tiên — tài khoản này là quản trị viên; đăng ký tự do tự đóng sau đó, tài khoản giáo viên khác do quản trị viên tạo trong **Quản lý tài khoản**.

## Kiểm tra sau triển khai

- Đăng nhập quản trị, nhập Gemini API key.
- Kho học liệu: tải một PDF công khai, mở `/hoc-lieu` bằng cửa sổ ẩn danh tải thử.
- Kho đề: tải file Word có MathType lên bóc tách, kiểm tra công thức; xuất Word một đề.
- Đề thi thử: tạo từ một đề, mở link nhập tên + lớp làm thử, xem điểm và bảng xếp hạng.
- Lớp & học sinh: tải file mẫu, nhập danh sách, giao đề tạo phòng thi.

## Ghi chú kỹ thuật

- Xuất Word mặc định Equation; cờ `MATHTYPE_EXPORT_DEFAULT` trong `lib/word-export.ts` bật xuất thẳng MathType sau khi kiểm chứng file thử trong Word thật.
- Học sinh thi thử/phòng thi chỉ nhập tên + lớp, không cần tài khoản.
