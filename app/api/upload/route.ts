// POST /api/upload — nhận file multipart {file}.
// Kho Blob đã cấu hình (OIDC hoặc read-write token) thì lưu file lên
// Vercel Blob và trả URL,
// không có token thì chỉ trả {stored: false} (file được xử lý trong bộ nhớ
// ở các route khác, không bắt buộc lưu).
import { put } from "@vercel/blob";
import { NextResponse } from "next/server";
import { getSession } from "../../../lib/auth";
import { blobConfigured } from "../../../lib/material-upload";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      { error: "Chưa đăng nhập. Vui lòng đăng nhập lại." },
      { status: 401 }
    );
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json(
      { error: "Dữ liệu gửi lên không hợp lệ." },
      { status: 400 }
    );
  }
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json(
      { error: "Chưa chọn file hoặc file rỗng." },
      { status: 400 }
    );
  }

  if (!blobConfigured()) {
    return NextResponse.json({
      stored: false,
      name: file.name,
      size: file.size,
    });
  }

  try {
    const blob = await put(`uploads/${Date.now()}-${file.name}`, file, {
      access: "public",
    });
    return NextResponse.json({
      url: blob.url,
      name: file.name,
      size: file.size,
    });
  } catch {
    return NextResponse.json(
      { error: "Không lưu được file lên kho lưu trữ." },
      { status: 502 }
    );
  }
}
