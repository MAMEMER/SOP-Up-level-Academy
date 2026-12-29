"use client";

// คู่มือลอง Gym Online รอบทีมงาน — 10 ขั้นตามลำดับที่แชมป์วางไว้ (27 ธ.ค. 69) + ตารางบอท Discord
// + รายการ "ลองให้พัง" 14 ข้อ. ที่ติ๊กไว้ (ทั้งขั้นและรายการ) จำใน localStorage ของเครื่อง
// key `gym-online-test-v1` · โหลดคืนตอนเปิดหน้า · ล้างได้ด้วยปุ่มล้างที่ติ๊ก.

import { useEffect, useState, type ReactNode } from "react";
import { ExternalLink, RotateCcw } from "lucide-react";
import { GymOnlineBugReport } from "./GymOnlineBugReport.tsx";

const STORAGE_KEY = "gym-online-test-v1";

type Role = "admin" | "judge" | "all" | "player";
const ROLE_LABEL: Record<Role, string> = { admin: "แอดมิน", judge: "จัดจ์", all: "ทุกคน", player: "ผู้เล่น" };

type Shot = { src: string; alt: string; caption: string };
type Step = {
  id: string;
  roles: Role[];
  title: string;
  links?: { href: string; label: string }[];
  items: ReactNode[];
  note?: ReactNode;
  see?: ReactNode;
  shots?: Shot[];
};

const B = ({ children }: { children: ReactNode }) => <span className="gym-btnname">{children}</span>;

const STEPS: Step[] = [
  {
    id: "s1",
    roles: ["all"],
    title: "ทุกคนเข้า Discord ก่อน",
    links: [{ href: "https://discord.gg/YWMBk4sB", label: "เข้า Discord" }],
    items: [
      <>เข้าแล้วไปอยู่ห้องเสียง <B>ล็อบบี้</B> คุยกันสดตลอดการลอง เห็นอะไรแปลกพูดได้ทันที</>,
      <>แอดมินต้องได้ยศ <B>แอดมิน</B> ก่อนถึงเห็นห้อง <B>สั่งบอท</B> (แจ้งแชมป์ถ้ายังไม่ได้ยศ)</>
    ]
  },
  {
    id: "s2",
    roles: ["all"],
    title: "ทุกคนเปิด Duel ค้างไว้",
    links: [{ href: "https://duel.uplevelguild.com/?gym", label: "เปิด Duel" }],
    items: [
      "เปิด duel.uplevelguild.com/?gym แล้วเข้าสู่ระบบให้เรียบร้อย",
      <>หรือเข้าหน้าแรกของเกม จะมีแถบ Gym Online กด <B>เข้าล็อบบี้</B></>
    ],
    see: <><b>ต้องเห็น:</b> แถบ Gym Online บอกจำนวนคนที่ลงชื่อ ถ้าไม่มีแถบนี้ แปลว่าแอดมินยังไม่เปิดงาน</>,
    shots: [{ src: "gym-online-home-390.png", alt: "หน้าแรกเกม Duel มีแถบ Gym Online เปิดรับชื่อ 7 คน และปุ่มเข้าล็อบบี้", caption: "แถบ Gym Online ที่หน้าแรกของเกม" }]
  },
  {
    id: "s3",
    roles: ["admin"],
    title: "แอดมินเปิดงานของวันนี้",
    links: [{ href: "https://uplevelguild.com/pairing-dashboard", label: "หน้ารวมงานจับคู่" }],
    items: [
      <>เข้าหน้าจัดคู่ของร้าน กด <B>สร้างงานแข่งใหม่</B></>,
      <>ในกล่อง จัด Gym Battle วันนี้ กด <B>Gym Online</B></>,
      "ระบบเปิดหน้าจัดคู่ของงานวันนี้ให้เอง ไม่มีค่าสมัคร"
    ],
    see: <><b>ต้องเห็น:</b> ใน Discord ห้อง ประกาศ-gym บอทโพสต์ว่าเปิดล็อบบี้แล้ว หลังมีคนเข้าล็อบบี้คนแรก</>,
    shots: [{ src: "gym-online-dashboard-390.png", alt: "หน้าสร้างงานแข่งใหม่ มีปุ่ม Gym Online ในกล่องจัด Gym Battle วันนี้", caption: "ปุ่ม Gym Online อยู่ถัดจาก Gym บางแค และ Gym เสนาเฟสท์" }]
  },
  {
    id: "s4",
    roles: ["all"],
    title: "ทุกคนลงชื่อในเว็บ แล้วกดพร้อมในล็อบบี้ของเกม",
    links: [{ href: "https://uplevelguild.com/score", label: "หน้าผู้เล่น" }],
    items: [
      <>กด <B>ลงชื่อเข้าร่วม</B></>,
      <>กด <B>พร้อมแล้ว</B> ชื่อเราจะขึ้นคำว่า พร้อม</>,
      "ลองพิมพ์ในแชทล็อบบี้ 1 ข้อความ",
      "แอดมินที่จะลงเล่นด้วย ต้องกดลงชื่อเหมือนทุกคน"
    ],
    see: <><b>ต้องเห็น:</b> รายชื่อคนในล็อบบี้ตรงกับคนที่อยู่จริง ตัวเลข พร้อม ขยับตามที่กด</>,
    shots: [{ src: "gym-lobby-390.png", alt: "หน้าล็อบบี้ Gym Online มีประกาศจากแอดมิน รายชื่อคนในล็อบบี้ สถานะพร้อม และแชท", caption: "ล็อบบี้ฝั่งผู้เล่น" }]
  },
  {
    id: "s5",
    roles: ["admin"],
    title: "แอดมินดูว่ารายชื่อครบ ทุกคนพร้อม แล้วกดจับคู่ ทุกคนได้เลขโต๊ะ",
    items: [
      <>เลื่อนลงล่างสุดของล็อบบี้ พิมพ์ในช่อง พิมพ์ประกาศ แล้วกด <B>ประกาศ</B></>,
      "ดูบรรทัด อยู่ในล็อบบี้ กี่คน พร้อมกี่คน",
      <>ถ้าอยากเริ่มนับใหม่ กด <B>ล้างสถานะพร้อมทุกคน</B></>,
      "เปิดหน้าจัดคู่ จับคู่รอบ 1 ตามปกติเหมือนยิมที่ร้าน",
      "พอแอดมินจับคู่ ล็อบบี้จะขึ้นโต๊ะของเราและชื่อคู่แข่ง"
    ],
    see: <><b>ต้องเห็น:</b> ประกาศขึ้นบนสุดของล็อบบี้ทุกคน และบอทโพสต์ประกาศเดียวกันในห้อง ประกาศ-gym · เลขโต๊ะและชื่อคู่แข่งตรงกับที่แอดมินจับคู่ คนที่ได้บายขึ้นว่า ได้บาย</>,
    shots: [
      { src: "gym-lobby-admin-390.png", alt: "ล็อบบี้ฝั่งแอดมิน ส่วนล่างมีช่องพิมพ์ประกาศ ปุ่มประกาศ และปุ่มล้างสถานะพร้อมทุกคน", caption: "ส่วน สำหรับแอดมิน อยู่ล่างสุดของล็อบบี้" },
      { src: "gym-lobby-round-390.png", alt: "ล็อบบี้ขึ้นโต๊ะ 2 พบคู่แข่ง มีปุ่มไปที่โต๊ะ และรายการคู่ทั้งหมดในรอบ", caption: "โต๊ะของเรา" }
    ]
  },
  {
    id: "s6",
    roles: ["player"],
    title: "ผู้เล่นเข้าห้องเสียง Discord ให้ตรงโต๊ะ แล้วรอ",
    items: [
      <>เช่น A กับ B ได้โต๊ะ 1 ก็เข้าห้อง <B>โต๊ะ 1</B> แล้วรอ</>,
      <>ใน Duel กด <B>ไปที่โต๊ะ</B> เลือกเด็ค เข้าห้อง</>,
      "จะเจอหน้า รอแอดมินเริ่มรอบ เปิดหน้านี้ค้างไว้"
    ],
    note: "ตอนนี้บอทเปิดห้องเสียงของโต๊ะตอนแอดมินกดเริ่มรอบ ถ้ายังไม่เห็นห้องให้รอในล็อบบี้ก่อน",
    shots: [{ src: "gym-table-waiting-390.png", alt: "หน้าโต๊ะ ขึ้นข้อความรอแอดมินเริ่มรอบ พร้อมชื่อผู้เล่นสองฝั่ง", caption: "นั่งครบ รอเริ่ม" }]
  },
  {
    id: "s7",
    roles: ["admin"],
    title: "แอดมินเช็กทุกโต๊ะว่าพร้อม แล้วกดเริ่มรอบ เกมแจกการ์ดเอง",
    items: [
      <>ในล็อบบี้ กด <B>เริ่มรอบพร้อมกัน</B></>,
      "ดูตัวเลข นั่งครบแล้วกี่โต๊ะ ยังไม่ครบกี่โต๊ะ",
      <>กด <B>เริ่มรอบ 25 นาที</B> รอบลองจะตั้งเวลาเอง 5 ถึง 60 นาทีก็ได้</>
    ],
    see: <><b>ต้องเห็น:</b> ทุกโต๊ะที่นั่งครบเริ่มพร้อมกัน ล็อบบี้ขึ้นเวลาที่เหลือ ใน Discord บอทประกาศคู่ทุกโต๊ะ และมีห้องเสียงรายโต๊ะโผล่ในหมวด โต๊ะแข่ง</>,
    shots: [{ src: "gym-lobby-admin-round-390.png", alt: "ล็อบบี้ฝั่งแอดมินระหว่างรอบ ขึ้นเวลาเหลือ 24:59 ปุ่มจบรอบ และคู่ทั้งหมดพร้อมสถานะ", caption: "ระหว่างรอบ แอดมินเห็นเวลาและสถานะทุกโต๊ะ" }]
  },
  {
    id: "s8",
    roles: ["player", "judge"],
    title: "เล่นใน Duel จนจบ ติดอะไรกดเรียกจัดจ์",
    items: [
      "ทอยเหรียญ ตั้งกระดาน แล้วเล่นตามปกติ",
      "เกมยิมไม่มีนาฬิกาหมากรุกของแต่ละคน ใช้นาฬิการอบอันเดียว",
      "คนที่เข้าโต๊ะช้า เริ่มเล่นได้ทันที แต่เวลาจบเท่าเดิม",
      "ผู้เล่น 1 โต๊ะกดเรียกจัดจ์ในเกม เลือกเหตุผล",
      "จัดจ์ดูส่วน โต๊ะแข่ง ในล็อบบี้ โต๊ะที่เรียกขึ้นก่อนและมีกรอบแดง แตะเข้าไป",
      <>ที่โต๊ะ จัดจ์ลองกด <B>หยุดเวลา</B> พิมพ์ถึงผู้เล่น แล้วกด <B>เดินเวลาต่อ</B></>,
      <>จบเรื่องแล้วกด <B>ปิดเรื่องนี้</B></>
    ],
    see: <>
      <b>กติกาหมดเวลา:</b> เมื่อขึ้น “หมดเวลา” ให้เล่นเทิร์นปัจจุบันเป็นเทิร์น 0 ถ้ายังไม่มีใครเริ่มเทิร์น ให้นับเทิร์นถัดไปเป็น 0 จากนั้นอีกฝ่ายเล่นเทิร์น 1 เป็นเทิร์นสุดท้าย ทั้งสองเทิร์นไม่จำกัดเวลา ใครชนะระหว่างนี้ให้ใช้ผลชนะตามปกติ ถ้าจบเทิร์น 1 แล้วยังไม่มีผู้ชนะ ให้เสมอ 0-0 นับแพ้ทั้งคู่และได้ซองยิมทั้งสองคน
      <br /><b>ต้องเห็น:</b> ผู้เล่นเห็นว่าจัดจ์มาแล้ว เวลาหยุดจริง ใน Discord ห้อง เรียกจัดจ์ มีข้อความแท็กยศจัดจ์ และสถานะเปลี่ยนเป็น ปิดแล้ว
    </>,
    shots: [
      { src: "gym-table-clock-390.png", alt: "โต๊ะแข่งตอนทอยเหรียญ เลือกหัวหรือก้อย", caption: "เริ่มเกมที่โต๊ะ" },
      { src: "gym-judge-dash-390.png", alt: "ล็อบบี้ฝั่งแอดมิน ส่วนโต๊ะแข่ง โต๊ะ 5 มีกรอบแดงและคำว่าเรียกจัดจ์ พร้อมเหตุผล", caption: "โต๊ะที่เรียกมีกรอบแดง" },
      { src: "gym-judge-table-390.png", alt: "มุมมองจัดจ์ที่โต๊ะ มีปุ่มเดินเวลาต่อ ปิดเรื่องนี้ ช่องพิมพ์ถึงผู้เล่นทั้งสองคน และกลับไปดูโต๊ะ", caption: "แผงของจัดจ์ที่โต๊ะ" }
    ]
  },
  {
    id: "s9",
    roles: ["player"],
    title: "จบเกม ออกจากห้องโต๊ะ กลับห้องเสียง ล็อบบี้ คุยเล่นรอรอบถัดไป",
    items: [
      "เกมจบ ระบบส่งผลเข้าบอร์ดเอง ไม่ต้องแจ้งแอดมิน",
      <>กด <B>กลับหน้าจับคู่</B> แล้วรอรอบถัดไปในล็อบบี้</>,
      <>ใน Discord ออกจากห้องโต๊ะ กลับไปห้องเสียง <B>ล็อบบี้</B></>
    ],
    see: <><b>ต้องเห็น:</b> ข้อความ ส่งผลเข้าบอร์ดแล้ว และผลในล็อบบี้ตรงกับที่เล่นจริง</>,
    shots: [{ src: "gym-duel-result-390.png", alt: "หน้าจบเกม ขึ้นผลชนะ และข้อความส่งผลเข้าบอร์ดแล้ว", caption: "ผลส่งเข้าบอร์ดเอง" }]
  },
  {
    id: "s10",
    roles: ["admin"],
    title: "แอดมินตรวจผล แล้ววนรอบใหม่จากข้อ 5",
    items: [
      <>ทุกโต๊ะจบแล้ว กด <B>จบรอบ</B> มีให้ยืนยัน</>,
      "เปิดหน้าจัดคู่ ตรวจผลทุกโต๊ะก่อนจับคู่รอบถัดไป ถ้าผลผิดแก้ที่หน้าจัดคู่",
      "ถ้ามีเวลา เดินรอบ 2 ซ้ำอีกครั้งตั้งแต่ขั้นที่ 5"
    ],
    see: <><b>ต้องเห็น:</b> บอทโพสต์สรุปผลรอบในห้อง ประกาศ-gym และห้องเสียงรายโต๊ะหายไปเองราว 5 นาทีหลังรอบจบ เมื่อไม่มีคนอยู่ในห้อง</>
  }
];

const CHECKS: { id: string; text: string }[] = [
  { id: "c-rank", text: "ลองลงชื่อด้วยแรงค์ต่ำกว่า Bronze พนักงานต้องผ่าน ผู้เล่นทั่วไปต้องเห็นเหตุผลที่ลงชื่อไม่ได้" },
  { id: "c-unready", text: "กดพร้อม แล้วกดยกเลิกพร้อม ตัวเลขในล็อบบี้ต้องลดตาม" },
  { id: "c-close", text: "ปิดจอหรือปิดแท็บกลางเกม 20 วินาที แล้วกลับเข้ามา ต้องกลับมาที่โต๊ะเดิม" },
  { id: "c-wifi", text: "สลับจาก Wi-Fi เป็นเน็ตมือถือกลางเทิร์น เกมต้องต่อได้" },
  { id: "c-late", text: "เข้าโต๊ะช้า 2 นาทีหลังแอดมินเริ่มรอบ ต้องเริ่มเล่นได้ และเวลาจบเท่าโต๊ะอื่น" },
  { id: "c-timeup", text: "ปล่อยให้หมดเวลา 1 โต๊ะ ตรวจเทิร์น 0 และ 1 ถ้าไม่มีผู้ชนะ บอร์ดต้องขึ้น 0-0 และนับแพ้ทั้งคู่" },
  { id: "c-judge2", text: "เรียกจัดจ์พร้อมกัน 2 โต๊ะ จัดจ์ต้องเห็นทั้งสองโต๊ะ" },
  { id: "c-pause", text: "จัดจ์หยุดเวลา 1 นาที แล้วเดินต่อ โต๊ะนั้นต้องได้เวลาคืน" },
  { id: "c-concede", text: "ยอมแพ้ 1 โต๊ะ ผลต้องเข้าบอร์ดถูกฝั่ง" },
  { id: "c-bye", text: "จำนวนคนเป็นเลขคี่ คนที่ได้บายต้องเห็นคำว่า ได้บาย" },
  { id: "c-notice", text: "แอดมินประกาศ แล้วล้างประกาศ ทุกคนต้องเห็นตาม" },
  { id: "c-ask", text: "ถามบอทในห้อง ถามบอท 2 คำถาม เช่น Gym Online เล่นยังไง และงานแข่งถัดไปวันไหน" },
  { id: "c-order", text: "แอดมินพิมพ์ในห้อง สั่งบอท ขอสรุปรอบ และสั่งประกาศ 1 ครั้ง" },
  { id: "c-pack", text: "หลังจบ ดูหน้าซองยิมว่าคนที่มีผลแข่งได้ซองคนละ 1 ซอง" }
];

const BOT_ROWS: [string, string][] = [
  ["ประกาศ-gym", "เปิดล็อบบี้ · ประกาศของแอดมิน · เริ่มรอบพร้อมคู่ทุกโต๊ะ · เหลือ 5 นาที · หมดเวลา · สรุปผลรอบ"],
  ["โต๊ะแข่ง", "ห้องเสียง 1 ห้องต่อโต๊ะ ตั้งชื่อตามคู่ จำกัด 4 คน"],
  ["เรียกจัดจ์", "ข้อความแท็กยศจัดจ์ทุกครั้งที่มีโต๊ะเรียก สถานะเปลี่ยนตามจริง"],
  ["ถามบอท", "ถามวิธีเล่น วันแข่ง ค่าสมัคร เวลาเปิดร้าน บอทตอบจากปฏิทินของร้าน"],
  ["สั่งบอท", "เฉพาะแอดมิน พิมพ์ถามสถานะล็อบบี้ ขอสรุปรอบ ตั้งยศจัดจ์ สั่งประกาศ บอทให้กดยืนยันก่อนโพสต์"]
];

type Ticked = Record<string, 1>;

function loadTicked(): Ticked {
  try {
    const raw = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "{}");
    return raw && typeof raw === "object" ? raw as Ticked : {};
  } catch {
    return {};
  }
}

function TickBox({ id, checked, onToggle, children }: { id: string; checked: boolean; onToggle: (id: string) => void; children: ReactNode }) {
  return (
    <label className={checked ? "gym-tick is-done" : "gym-tick"}>
      <input type="checkbox" checked={checked} onChange={() => onToggle(id)} />
      <span>{children}</span>
    </label>
  );
}

export function GymOnlineTestGuide({ reporterEmail, reporterName }: { reporterEmail: string; reporterName: string }) {
  const [ticked, setTicked] = useState<Ticked>({});
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setTicked(loadTicked());
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ticked)); } catch { /* storage full or blocked */ }
  }, [ticked, loaded]);

  function toggle(id: string) {
    setTicked((prev) => {
      const next = { ...prev };
      if (next[id]) delete next[id]; else next[id] = 1;
      return next;
    });
  }

  function resetAll() {
    if (!window.confirm("ล้างที่ติ๊กไว้ทั้งหมด ทั้งขั้นและรายการลองให้พัง")) return;
    setTicked({});
  }

  const stepsDone = STEPS.filter((s) => ticked[s.id]).length;
  const checksDone = CHECKS.filter((c) => ticked[c.id]).length;
  const report = (label?: string) => <GymOnlineBugReport reporterEmail={reporterEmail} reporterName={reporterName} label={label} />;

  return (
    <div className="gym-guide">
      <section className="board-hero">
        <div>
          <p className="eyebrow">Up Level Academy · Gym Online</p>
          <h2>คู่มือลอง Gym Online รอบแอดมิน</h2>
          <p>Gym Online คือยิมที่เล่นผ่านเกม Duel แต่เดินงานเหมือนยิมที่ร้าน มีล็อบบี้ มีโต๊ะ มีนาฬิการอบเดียว มีจัดจ์ รอบนี้ทีมเราลองกันเองก่อนเปิดให้ลูกค้า เป้าหมายคือหาจุดที่ติดให้เจอ</p>
          <p className="gym-open-line">เปิดให้ทีมงานลองแล้ว เจออะไรแปลกกดแจ้งบัคได้เลย</p>
        </div>
        <div className="hero-actions">{report()}</div>
      </section>

      <dl className="gym-facts">
        <div><dt>30–40 นาที</dt><dd>ต่อการลองหนึ่งครั้ง</dd></div>
        <div><dt>4 คนขึ้นไป</dt><dd>ได้อย่างน้อย 2 โต๊ะ</dd></div>
        <div><dt>รอบละ 25 นาที</dt><dd>นาฬิกาเดียวทุกโต๊ะ</dd></div>
        <div><dt>มือถือของตัวเอง</dt><dd>เล่นผ่านเว็บ ไม่ต้องลงแอป</dd></div>
      </dl>

      <section className="gym-section">
        <p className="eyebrow">เตรียมตัว</p>
        <h3>ของที่ต้องมีก่อนวันลอง</h3>
        <ul className="gym-list">
          <li>ใช้บัญชี Duel แรงค์ Bronze ขึ้นไป พนักงานลงเล่นได้ทุกแรงค์</li>
          <li>เด็คในเกมอย่างน้อย 1 เด็ค จัดไว้ให้เสร็จก่อน</li>
          <li>เข้าเซิร์ฟเวอร์ Discord ชื่อ Up Level Guild แล้ว และเปิดเสียงได้</li>
          <li>ชื่อในรายชื่อผู้เล่นต้องมีเบอร์โทร 10 หลัก ถึงจะได้ซองยิม</li>
        </ul>
      </section>

      <section className="gym-section">
        <p className="eyebrow">แบ่งบท</p>
        <h3>ใครทำอะไร</h3>
        <div className="gym-roles">
          <div><span className="gym-role is-admin">แอดมิน</span><p>1 คน เปิดงาน ประกาศ จับคู่ กดเริ่มรอบและจบรอบ ลงเล่นและรับซองยิมได้เหมือนผู้เล่นคนอื่น</p></div>
          <div><span className="gym-role is-judge">จัดจ์</span><p>1 คน คอยดูโต๊ะที่เรียกจัดจ์ เข้าไปดู หยุดเวลา คุยกับผู้เล่น แล้วปิดเรื่อง</p></div>
          <div><span className="gym-role is-all">ผู้เล่น</span><p>ที่เหลือทุกคน ลงชื่อ กดพร้อม ไปโต๊ะ เล่นให้จบ</p></div>
        </div>
      </section>

      <section className="gym-section">
        <p className="eyebrow">เดินงานหนึ่งรอบ</p>
        <h3>ทำตามลำดับนี้</h3>
        <div className="gym-bar">
          <span className="gym-count" aria-live="polite">ทำแล้ว {stepsDone} จาก {STEPS.length} ขั้น</span>
        </div>
        <p className="gym-muted">รูปหน้าจอทั้งหมดมาจากข้อมูลทดสอบ ชื่อในรูปเป็นชื่อสมมติ</p>
        <ol className="gym-steps">
          {STEPS.map((step, i) => (
            <li key={step.id} className={step.shots?.length ? "gym-step" : "gym-step is-textonly"}>
              <div className="gym-step-text">
                <div className="gym-step-who">
                  <span className="eyebrow">ขั้นที่ {i + 1}</span>
                  {step.roles.map((r) => <span key={r} className={`gym-role is-${r === "player" ? "all" : r}`}>{ROLE_LABEL[r]}</span>)}
                </div>
                <h4>{step.title}</h4>
                {step.links?.length ? (
                  <div className="gym-links">
                    {step.links.map((l) => (
                      <a key={l.href} href={l.href} target="_blank" rel="noopener noreferrer" className="primary-action">
                        {l.label} <ExternalLink size={16} aria-hidden="true" />
                      </a>
                    ))}
                  </div>
                ) : null}
                <ul className="gym-list">
                  {step.items.map((item, k) => <li key={k}>{item}</li>)}
                </ul>
                {step.note ? <p className="gym-note">{step.note}</p> : null}
                {step.see ? <p className="gym-see">{step.see}</p> : null}
                <TickBox id={step.id} checked={!!ticked[step.id]} onToggle={toggle}>ทำขั้นนี้แล้ว</TickBox>
              </div>
              {step.shots?.length ? (
                <div className={step.shots.length > 1 ? "gym-shots is-multi" : "gym-shots"}>
                  {step.shots.map((s) => (
                    <figure key={s.src} className="gym-shot">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`/gym-online-test/${s.src}`} alt={s.alt} width={390} height={844} loading="lazy" />
                      <figcaption>{s.caption}</figcaption>
                    </figure>
                  ))}
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      </section>

      <section className="gym-section">
        <p className="eyebrow">ฝั่ง Discord</p>
        <h3>บอททำอะไรให้ ต้องเห็นตามนี้</h3>
        <dl className="gym-bot">
          {BOT_ROWS.map(([room, what]) => (
            <div key={room}><dt>{room}</dt><dd>{what}</dd></div>
          ))}
        </dl>
        <p className="gym-muted">คำสั่งที่พิมพ์ได้ทุกห้อง: /คู่ ดูคู่รอบนี้ · /เวลา ดูเวลาที่เหลือ · /วิธีเล่น · /เรียกจัดจ์ บอทเริ่มรอบหรือจบรอบแทนไม่ได้ ต้องกดในเกม</p>
      </section>

      <section className="gym-section">
        <p className="eyebrow">ลองให้พัง</p>
        <h3>ติ๊กเมื่อได้ลองแล้ว</h3>
        <p className="gym-muted">แบ่งกันลองคนละ 2 ถึง 3 ข้อ ไม่ต้องครบทุกคน ที่ติ๊กไว้จำอยู่ในเครื่องของแต่ละคน</p>
        <div className="gym-checks">
          {CHECKS.map((c) => (
            <TickBox key={c.id} id={c.id} checked={!!ticked[c.id]} onToggle={toggle}>{c.text}</TickBox>
          ))}
        </div>
        <div className="gym-bar">
          <span className="gym-count" aria-live="polite">ลองแล้ว {checksDone} จาก {CHECKS.length} ข้อ</span>
          <div className="gym-bar-actions">
            <button type="button" className="btn-soft gym-reset" onClick={resetAll}>
              <RotateCcw size={16} aria-hidden="true" /> ล้างที่ติ๊กทั้งหมด
            </button>
            {report()}
          </div>
        </div>
      </section>

      <section className="gym-section">
        <p className="eyebrow">เจอของแปลก</p>
        <h3>แจ้งแบบนี้ แก้ได้เร็วสุด</h3>
        <ul className="gym-list">
          <li>ถ่ายจอทันที ก่อนกดอะไรต่อ</li>
          <li>กดปุ่ม แจ้งบัค ในหน้านี้ แนบรูป แล้วบอก 3 อย่าง: อยู่ขั้นไหนหรือโต๊ะไหน กำลังกดอะไร และเกิดอะไรขึ้น</li>
          <li>โพสต์รูปในห้อง ทีมงาน ของ Discord พร้อมบอก 3 อย่าง: โต๊ะไหน กำลังกดอะไร และเกิดอะไรขึ้น</li>
          <li>ถ้าอยู่ในเกม กดปุ่มรูปแมลงที่มุมขวาบนส่งรายงานได้อีกทาง</li>
          <li>ความเห็นเรื่องใช้ยาก อ่านไม่ออก ปุ่มเล็ก ก็แจ้งได้ ไม่ต้องเป็นของพังเท่านั้น</li>
        </ul>
        <div className="gym-bar">{report("แจ้งบัค Gym Online")}</div>
      </section>

      <p className="gym-foot">Up Level Academy · Gym Online · ฉบับเตรียมลองรอบแอดมิน อัปเดต 28 ธ.ค. 2569 · ยังไม่ได้กำหนดจำนวนรอบต่อครั้ง</p>
    </div>
  );
}
