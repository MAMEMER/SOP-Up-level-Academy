import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { adminDb, hasAdminCredentials } from "./firebase-admin.ts";
import { SKILL_SESSIONS_COLLECTION, type SkillSession } from "./skill-sessions.ts";

// รายการสอบสกิลแต่ละครั้ง (/admin/staff-eval แท็บสกิลติดตัว) · service account เหมือน staff-eval-store.
const LOCAL_STORE = join(process.cwd(), ".data", "skill-sessions.json");
const runningOnVercel = Boolean(process.env.VERCEL);

function storageMode(): "firestore" | "local-file" | "unavailable" {
  if (hasAdminCredentials()) return "firestore";
  return runningOnVercel ? "unavailable" : "local-file";
}

async function readLocal(): Promise<SkillSession[]> {
  try {
    return (JSON.parse(await readFile(LOCAL_STORE, "utf8")) as { sessions?: SkillSession[] }).sessions || [];
  } catch {
    return [];
  }
}

async function writeLocal(rows: SkillSession[]) {
  await mkdir(dirname(LOCAL_STORE), { recursive: true });
  await writeFile(LOCAL_STORE, JSON.stringify({ sessions: rows }, null, 2), "utf8");
}

export async function fetchSkillSessions(staffCode: string): Promise<SkillSession[]> {
  const mode = storageMode();
  let rows: SkillSession[] = [];
  if (mode === "firestore") {
    const snap = await adminDb().collection(SKILL_SESSIONS_COLLECTION).where("staffCode", "==", staffCode).get();
    rows = snap.docs.map((d) => d.data() as SkillSession);
  } else if (mode === "local-file") {
    rows = (await readLocal()).filter((r) => r.staffCode === staffCode);
  }
  return rows.sort((a, b) => a.at.localeCompare(b.at));
}

export async function addSkillSession(input: Omit<SkillSession, "id" | "createdAt">): Promise<SkillSession> {
  const mode = storageMode();
  if (mode === "unavailable") throw new Error("skill_session_storage_unavailable");
  const session: SkillSession = { ...input, id: randomUUID(), createdAt: new Date().toISOString() };
  if (mode === "firestore") {
    await adminDb().collection(SKILL_SESSIONS_COLLECTION).doc(session.id).set(session);
  } else {
    await writeLocal([...(await readLocal()), session]);
  }
  return session;
}

export async function deleteSkillSession(id: string, staffCode: string): Promise<boolean> {
  const mode = storageMode();
  if (mode === "unavailable") throw new Error("skill_session_storage_unavailable");
  if (mode === "firestore") {
    const ref = adminDb().collection(SKILL_SESSIONS_COLLECTION).doc(id);
    const snap = await ref.get();
    if (!snap.exists || (snap.data() as SkillSession).staffCode !== staffCode) return false;
    await ref.delete();
    return true;
  }
  const rows = await readLocal();
  if (!rows.some((r) => r.id === id && r.staffCode === staffCode)) return false;
  await writeLocal(rows.filter((r) => r.id !== id));
  return true;
}
