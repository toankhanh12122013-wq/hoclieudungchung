// POST /api/materials/upload-server — đường dự phòng tải học liệu qua máy
// chủ khi tải thẳng từ trình duyệt (presigned URL) thất bại.
// put() xác thực qua OIDC (BLOB_STORE_ID) hoặc read-write token, SDK tự chọn. File đi qua hàm
// serverless nên tối đa 4 MB (trần request của Vercel là 4,5 MB).
// Chỉ giáo viên đã đăng nhập mới tải được.
import { put } from "@vercel/blob";
import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import {
  BLOB_NOT_CONFIGURED_MESSAGE,
  SERVER_UPLOAD_MAX_BYTES,
  blobConfigured,
  materialContentType,
  sanitizeMaterialPathname,
} from "@/lib/material-upload";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  if (!blobConfigured()) {
    return NextResponse.json(
      { error: BLOB_NOT_CONFIGURED_MESSAGE },
      { status: 503 }
    );
  }
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      { error: "Chưa đăng nhập. Vui lòng đăng nhập lại." },
      { status: 401 }
    );
  }

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json(
      { error: "Chưa nhận được file. Thầy chọn file rồi tải lại giúp em." },
      { status: 400 }
    );
  }
  if (file.size > SERVER_UPLOAD_MAX_BYTES) {
    return NextResponse.json(
      {
        error:
          "File lớn hơn 4 MB nên không đi qua đường tải dự phòng được. Thầy kiểm tra kho Blob trên Vercel đã kết nối với project và đã Redeploy chưa, rồi thử tải lại.",
      },
      { status: 413 }
    );
  }
  const contentType = materialContentType(file.name, file.type);
  if (!contentType) {
    return NextResponse.json(
      {
        error:
          "Định dạng file chưa được hỗ trợ. Thầy dùng Word, PDF, Excel, PowerPoint, ảnh, txt hoặc zip nhé.",
      },
      { status: 415 }
    );
  }

  try {
    const blob = await put(sanitizeMaterialPathname(file.name), file, {
      access: "public",
      contentType,
    });
    return NextResponse.json({ url: blob.url, pathname: blob.pathname });
  } catch (e) {
    return NextResponse.json(
      {
        error:
          e instanceof Error
            ? `Tải file qua máy chủ thất bại: ${e.message}`
            : "Tải file qua máy chủ thất bại. Thầy kiểm tra kho Blob trên Vercel đã kết nối với project chưa.",
      },
      { status: 502 }
    );
  }
}
