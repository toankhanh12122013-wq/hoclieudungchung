# Kho Đề Thầy Tâm — THỬ NGHIỆM (hoclieudungchung-thu-nghiem)

Bản sao riêng để thử lưu hình đề trên **Cloudflare R2** (S3 API, ký SigV4
trong `lib/figure-blob.ts`, không thêm thư viện). R2 chưa cấu hình hoặc
lỗi thì dự phòng Vercel Blob; cả hai không có thì giữ nguyên hình nhúng.

**Không phải trang chính thức.** Repo, Vercel, Neon, bucket R2 của bản
này đều tạo mới, tách hẳn trang thật `hoclieudungchung`.

Dựng trang thử: làm theo `HUONG-DAN-THU-NGHIEM.txt` trong gói
(repo GitHub mới → Neon mới + `chay-trong-neon-thu-nghiem.sql` →
bucket R2 công khai + API token → Vercel mới + biến môi trường
trong `.env.example`).
