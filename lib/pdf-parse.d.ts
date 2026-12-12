// pdf-parse không kèm type (không có @types/pdf-parse trong package.json).
// Khai báo rút gọn để TypeScript chấp nhận import core lib.
// Xem lib/files.ts: import thẳng "pdf-parse/lib/pdf-parse.js" thay vì
// "pdf-parse" vì file index.js của nó chạy code test khi được load làm
// module chính (gây lỗi trong Next.js).
declare module "pdf-parse/lib/pdf-parse.js";
