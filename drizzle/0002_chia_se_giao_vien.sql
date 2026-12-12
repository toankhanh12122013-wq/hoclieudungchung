-- Chia sẻ giáo viên: đề dùng chung (exams.shared).
-- materials.visibility là varchar không check constraint nên mức 'shared'
-- dùng được ngay, không cần đổi cấu trúc.
ALTER TABLE "exams" ADD COLUMN IF NOT EXISTS "shared" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "exams_shared_idx" ON "exams" ("shared");
