// การสอบสกิลแต่ละครั้ง = 1 รายการแยก: ใคร · สกิลไหน · วันเวลาไหน · ใครคุมสอบ (แชมป์สั่ง 16 ธ.ค. 69).
// สอบไม่จบในวันเดียวได้ — กดเฉพาะข้อย่อยที่สอบครั้งนั้น โปรไฟล์ใช้ผลล่าสุดของแต่ละข้อย่อย.
// ผู้คุมสอบหลายคนบันทึกพร้อมกันได้ เพราะแต่ละครั้งเป็นรายการของตัวเอง ไม่ทับกัน.
import { skills, type SkillScores } from "./staff-eval-criteria.ts";

export const SKILL_SESSIONS_COLLECTION = "sop_skill_sessions";

export type SkillSession = {
  id: string;
  staffCode: string;
  skillId: string;
  /** ระดับ 0–4 ต่อข้อย่อยตามลำดับเกณฑ์ · null = ไม่ได้สอบข้อนี้ในครั้งนี้ */
  scores: (number | null)[];
  note: string;
  /** เวลาที่สอบจริง (ผู้คุมสอบแก้ย้อนหลังได้) */
  at: string;
  by: string;
  createdAt: string;
};

export type SessionInput = { skillId: string; scores: (number | null)[]; note: string; at: string };

const DAY = 24 * 3600 * 1000;

/** ตรวจข้อมูลจากเครื่องผู้คุมสอบ — คืน null ถ้าใช้ไม่ได้ */
export function sanitizeSession(raw: unknown, now = Date.now()): SessionInput | null {
  if (!raw || typeof raw !== "object") return null;
  const src = raw as Record<string, unknown>;
  const skill = skills.find((s) => s.id === src.skillId);
  if (!skill || !Array.isArray(src.scores)) return null;
  const scores = skill.criteria.map((_, i) => {
    const v = (src.scores as unknown[])[i];
    return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 4 ? v : null;
  });
  if (!scores.some((v) => v !== null)) return null;
  const t = typeof src.at === "string" ? Date.parse(src.at) : NaN;
  if (Number.isNaN(t) || t > now + 3600 * 1000 || t < now - 400 * DAY) return null;
  const note = typeof src.note === "string" ? src.note.trim().slice(0, 1000) : "";
  return { skillId: skill.id, scores, note, at: new Date(t).toISOString() };
}

/** โปรไฟล์สกิล = ฐาน (ผลแบบเก่าก่อนมีรายการแยก) แล้วทับด้วยผลล่าสุดของแต่ละข้อย่อย จนถึงเวลา until */
export function profileFromSessions(sessions: SkillSession[], base: SkillScores = {}, until?: string): SkillScores {
  const out: SkillScores = {};
  for (const [id, row] of Object.entries(base)) out[id] = [...row];
  const list = sessions.filter((s) => !until || s.at < until).sort((a, b) => a.at.localeCompare(b.at) || a.createdAt.localeCompare(b.createdAt));
  for (const s of list) {
    const skill = skills.find((k) => k.id === s.skillId);
    if (!skill) continue;
    const row: (number | null)[] = out[s.skillId] ? [...out[s.skillId]] : skill.criteria.map(() => null);
    s.scores.forEach((v, i) => {
      if (typeof v === "number" && v >= 0 && i < skill.criteria.length) row[i] = v;
    });
    out[s.skillId] = row;
  }
  return out;
}

/** จุดจบของรอบ YYYY-MM ตามเวลาไทย (ISO) — ใช้ดูโปรไฟล์ ณ สิ้นเดือนนั้น */
export function roundEndIso(round: string): string {
  const [y, m] = round.split("-").map(Number);
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  return new Date(`${ny}-${String(nm).padStart(2, "0")}-01T00:00:00+07:00`).toISOString();
}
