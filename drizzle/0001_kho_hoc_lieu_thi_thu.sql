-- Nâng cấp: Kho học liệu + Đề thi thử (12/2026)
-- Chỉ THÊM bảng mới, không sửa 6 bảng cũ. Chạy lại nhiều lần vẫn an toàn
-- (CREATE TABLE IF NOT EXISTS). Dán toàn bộ vào Neon SQL Editor rồi Run.

CREATE TABLE IF NOT EXISTS "materials" (
	"id" serial PRIMARY KEY NOT NULL,
	"teacher_id" integer NOT NULL REFERENCES "teachers"("id") ON DELETE CASCADE,
	"title" varchar(256) NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"grade" varchar(16) DEFAULT '12' NOT NULL,
	"topic" varchar(128) DEFAULT '' NOT NULL,
	"file_name" varchar(256) NOT NULL,
	"file_type" varchar(128) DEFAULT '' NOT NULL,
	"file_size" integer DEFAULT 0 NOT NULL,
	"blob_url" text NOT NULL,
	"visibility" varchar(16) DEFAULT 'public' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "mock_exams" (
	"id" serial PRIMARY KEY NOT NULL,
	"teacher_id" integer NOT NULL REFERENCES "teachers"("id") ON DELETE CASCADE,
	"exam_id" integer NOT NULL REFERENCES "exams"("id") ON DELETE CASCADE,
	"title" varchar(256) NOT NULL,
	"code" varchar(32) NOT NULL UNIQUE,
	"duration_minutes" integer DEFAULT 45 NOT NULL,
	"open_at" timestamp,
	"close_at" timestamp,
	"show_answers" boolean DEFAULT true NOT NULL,
	"show_leaderboard" boolean DEFAULT true NOT NULL,
	"max_attempts" integer DEFAULT 1 NOT NULL,
	"is_published" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "mock_attempts" (
	"id" serial PRIMARY KEY NOT NULL,
	"mock_exam_id" integer NOT NULL REFERENCES "mock_exams"("id") ON DELETE CASCADE,
	"student_name" varchar(128) NOT NULL,
	"class_name" varchar(64) DEFAULT '' NOT NULL,
	"started_at" timestamp DEFAULT now() NOT NULL,
	"submitted_at" timestamp,
	"answers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"auto_score" numeric(6, 3),
	"total_score" numeric(6, 3),
	"essay_pending" boolean DEFAULT false NOT NULL,
	"duration_seconds" integer
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "materials_teacher_idx" ON "materials" ("teacher_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "materials_visibility_idx" ON "materials" ("visibility");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mock_attempts_exam_idx" ON "mock_attempts" ("mock_exam_id");
