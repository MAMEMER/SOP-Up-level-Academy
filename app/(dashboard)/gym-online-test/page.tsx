import Link from "next/link";
import { requireUser } from "../../../lib/auth.ts";
import { GymOnlineTestGuide } from "../../../components/GymOnlineTestGuide.tsx";

export const metadata = { title: "คู่มือลอง Gym Online รอบทีมงาน" };

export default async function GymOnlineTestPage() {
  const user = await requireUser();
  return (
    <main className="page">
      <Link href="/" className="back-link">← กลับหน้าหลัก</Link>
      <GymOnlineTestGuide reporterEmail={user.actualEmail} reporterName={user.actualName} />
    </main>
  );
}
