// Kho học liệu của giáo viên: GET danh sách của mình, POST tạo bản ghi
// sau khi file đã tải lên Vercel Blob qua /api/materials/upload.
import { NextResponse } from "next/server";
import { desc, eq, inArray } from "drizzle-orm";
import { materials, teachers } from "@/lib/db/schema";
import { normalizeVisibility } from "@/lib/sharing";
import {
  errorResponse,
  isErrorResponse,
  requireDb,
  requireTeacher,
} from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

function materialJson(m: typeof materials.$inferSelect) {
  return { ...m };
}

export async function GET(req: Request) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  // ?scope=shared -> "Học liệu dùng chung": học liệu chia sẻ + công khai
  // của mọi giáo viên. Mặc định: học liệu của mình.
  const scope = new URL(req.url).searchParams.get("scope");
  try {
    const rows = await db
      .select({ material: materials, ownerName: teachers.name })
      .from(materials)
      .leftJoin(teachers, eq(teachers.id, materials.teacherId))
      .where(scope === "shared"
        ? inArray(materials.visibility, ["shared", "public"])
        : eq(materials.teacherId, session.id))
      .orderBy(desc(materials.createdAt))
      .limit(200);
    return NextResponse.json({
      materials: rows.map(({ material: m, ownerName }) => ({
        ...materialJson(m),
        ownerName: ownerName ?? "Giáo viên",
        isMine: m.teacherId === session.id,
      })),
    });
  } catch (e) {
    return errorResponse(
      "Chưa tải được kho học liệu. Nếu vừa nâng cấp, thầy hãy chạy file chay-trong-neon.sql trong Neon SQL Editor trước. (" +
        (e instanceof Error ? e.message : "") +
        ")",
      500
    );
  }
}

export async function POST(req: Request) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  try {
    const body = await req.json().catch(() => ({}));
    const title = typeof body?.title === "string" ? body.title.trim() : "";
    const blobUrl = typeof body?.blobUrl === "string" ? body.blobUrl : "";
    const fileName = typeof body?.fileName === "string" ? body.fileName : "";
    if (!title) return errorResponse("Vui lòng nhập tên học liệu.", 400);
    if (!blobUrl || !fileName)
      return errorResponse("File chưa tải lên xong. Vui lòng thử lại.", 400);
    const inserted = await db
      .insert(materials)
      .values({
        teacherId: session.id,
        title,
        description:
          typeof body?.description === "string" ? body.description.trim() : "",
        grade: typeof body?.grade === "string" && body.grade ? body.grade : "12",
        topic: typeof body?.topic === "string" ? body.topic.trim() : "",
        fileName,
        fileType: typeof body?.fileType === "string" ? body.fileType : "",
        fileSize: Number.isFinite(Number(body?.fileSize))
          ? Math.max(0, Math.round(Number(body.fileSize)))
          : 0,
        blobUrl,
        visibility: normalizeVisibility(body?.visibility),
      })
      .returning();
    return NextResponse.json(
      { material: materialJson(inserted[0]) },
      { status: 201 }
    );
  } catch (e) {
    return errorResponse(
      e instanceof Error ? e.message : "Không lưu được học liệu.",
      500
    );
  }
}
