import Link from "next/link";
import { Gamepad2 } from "lucide-react";

// การ์ดบนสุดของหน้าหลัก: ชวนทีมลอง Gym Online ตามคู่มือ /gym-online-test (แชมป์สั่ง 27 ธ.ค. 69).
// ทุกคนที่ล็อกอินเข้าหน้าหลักเดียวกัน จึงขึ้นให้ทุกคน. ลบไฟล์นี้ + บรรทัดใน app/(dashboard)/page.tsx เมื่อจบรอบลอง.
export function GymOnlineTestBanner() {
  return (
    <Link href="/gym-online-test" className="gym-banner">
      <Gamepad2 className="gym-banner-icon" aria-hidden />
      <span className="gym-banner-body">
        <span className="gym-banner-eyebrow">ทดลองระบบ</span>
        <span className="gym-banner-title">ลอง Gym Online รอบทีมงาน</span>
        <span className="gym-banner-detail">เดินตามคู่มือ 10 ขั้น เจออะไรติดกดแจ้งบัค</span>
      </span>
      <span className="gym-banner-cta">เปิดคู่มือ</span>
    </Link>
  );
}
