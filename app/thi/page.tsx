import PinEntry from "@/components/PinEntry";

export const dynamic = "force-dynamic";

/** Trang Vào lớp của em: học sinh chỉ nhập mã PIN vào lớp. */
export default function VaoLopPage() {
  return (
    <div className="card" style={{ maxWidth: "720px", margin: "0 auto" }}>
      <h1>Kho Đề Thầy Tâm</h1>
      <PinEntry />
    </div>
  );
}
