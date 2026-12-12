import CayHanhPhucStudent from "@/components/CayHanhPhucStudent";

export const dynamic = "force-dynamic";

/** Học sinh xem Cây Hạnh Phúc bằng mã PIN lớp (ẩn danh bạn cùng lớp). */
export default function CayHanhPhucStudentPage() {
  return (
    <div className="card" style={{ maxWidth: "860px", margin: "0 auto" }}>
      <CayHanhPhucStudent />
    </div>
  );
}
