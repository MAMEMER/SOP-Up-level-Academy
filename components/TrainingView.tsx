"use client";

import Link from "next/link";
import { ArrowLeft, BookOpen, Download, FileText, Folder, FolderOpen } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { LinkifiedText } from "./LinkifiedText.tsx";
import { cardStoreWorkflow } from "../lib/card-store-workflow.ts";
import { fetchChecklistConfig } from "../lib/daily-checklist-store.ts";
import { applyChecklistConfig, emptyChecklistConfig, type ChecklistConfig } from "../lib/daily-checklist.ts";
import { applyManualOverrides } from "../lib/work-manual.ts";
import { storehubStocktakesUrl, weeklyStockSleevePhase } from "../lib/weekly-stock-workflow.ts";
import { monthlyStockSinglePhase } from "../lib/monthly-stock-single-workflow.ts";
import { seatingTableRules, weeklyEvents } from "../lib/weekly-event-tasks.ts";

// Photos + evidence notes per phase. Phases without a photo (e.g. งานบนเว็บกิลด์)
// simply omit `src` — the manual still renders steps, evidence and cautions.
const manualMedia: Record<string, {
  src?: string;
  alt?: string;
  evidence: string[];
  photoGuide?: string[];
  proofExamples?: Array<{ src: string; alt: string; caption: string }>;
}> = {
  "open-store": {
    src: "/training/snack-shelf-opening.jpg",
    alt: "ตัวอย่างชั้นวางขนมเปิดร้านที่ต้องถ่ายเป็นหลักฐาน",
    evidence: [
      "รูปหน้าร้านพร้อมเปิด",
      "รูปชั้นวางขนมเปิดร้าน",
      "รูปเงินทอนหรือยอดเงิน",
      "ยืนยัน POS / QR Payment เปิดใช้งาน"
    ],
    photoGuide: [
      "ถ่ายให้เห็นชั้นวางขนมและน้ำทั้งชั้น",
      "จัดสินค้าให้เรียบร้อยก่อนถ่าย เช่น ขนมไม่ล้ม กล่องไม่บังสินค้า และชั้นไม่รก",
      "ถ่ายให้เห็นว่าพื้นที่พร้อมขายก่อนเปิดร้าน"
    ],
    proofExamples: [
      {
        src: "/training/open-store-line-proof.jpg",
        alt: "ตัวอย่างการส่งงานเปิดร้านในกลุ่ม LINE Admin",
        caption: "ตัวอย่างการส่งงานเปิดร้านในกลุ่ม LINE Admin · กดดูรูปตัวอย่างเต็ม"
      }
    ]
  },
  "guild-chat-exp": {
    evidence: [
      "แคปหน้าจอกล่องแชทที่ตอบครบแล้ว",
      "แคปหน้า /admin ของเว็บกิลด์ หลังอนุมัติ Exp / เควสต์ค้างหมด"
    ]
  },
  "stock-work": {
    src: "/training/stocktake.jpg",
    alt: "ตัวอย่างหน้า Stock Take ในมือถือที่ต้องส่งเป็นหลักฐาน",
    evidence: [
      "รูปหน้า Stock Take ในมือถือ",
      "ต้องเห็นปุ่ม Start New Stock Take หรือ Ongoing Session",
      "ต้องเห็นสถานะ In Progress พร้อมชื่อสาขา วันที่ และหมวดที่นับ",
      "รายการสินค้าที่ใกล้หมด",
      "หมายเหตุผลต่างถ้ามี"
    ],
    photoGuide: [
      "เปิดหน้า Stock Take ในมือถือ",
      "ถ่ายให้เห็น New Session / Start New Stock Take หรือ Ongoing Session",
      "ถ้ามีงานค้าง ต้องเห็นสถานะ In Progress, วันที่, และชื่อหมวด เช่น น้ำ, ขนม"
    ]
  },
  "daytime-work": {
    src: "/training/packing.jpg",
    alt: "ตัวอย่างการแพ็คสินค้าก่อนจัดส่ง",
    evidence: ["รูปสินค้าก่อนแพ็ค", "เลข tracking", "ข้อความแจ้งลูกค้า"]
  },
  "close-store": {
    src: "/training/closing-sales.jpg",
    alt: "ตัวอย่างการตรวจสอบยอดขายก่อนปิดร้าน",
    evidence: ["ยอดขายรวมและแยกช่องทาง", "รูปเงินสดปิดร้าน", "ส่งหลักฐานยืนยันในกลุ่ม LINE Admin"],
    proofExamples: [
      {
        src: "/training/line-admin-proof.jpg",
        alt: "ตัวอย่างข้อความและรูปหลักฐานที่ส่งในกลุ่ม LINE Admin",
        caption: "ตัวอย่างข้อความและรูปหลักฐานที่ส่งในกลุ่ม LINE Admin · กดดูรูปตัวอย่างเต็ม"
      }
    ]
  }
};

// Planogram (การจัดเรียงสินค้า) — a reference manual, not a checklist phase, so it
// doesn't add anything to the scored checklist.
const productDisplayPlans = [
  { src: "/training/planogram-cabinet.jpg", alt: "แปลนจัดตู้ไม้โชว์สินค้า แบ่งเกมตามคอลัมน์" },
  { src: "/training/planogram-wall.jpg", alt: "แปลนจัดผนังสินค้า 3 ชุด A · B · C" }
];

const productDisplaySteps = [
  {
    title: "แบ่งโซนตามเกม",
    tasks: [
      "ตู้ไม้: คอลัมน์ซ้าย Lorcana · กลาง Riftbound / ของเด่นประจำเดือน · ขวา Pokémon",
      "ผนัง B (สินค้าเกม): แถวบน Pokémon → แถวกลาง Lorcana → แถวล่าง Riftbound",
      "ชั้นวาง A และผนัง C: อุปกรณ์เสริมเท่านั้น (ซองการ์ด กล่องเด็ค ลูกเต๋า แฟ้ม แผ่นรองเล่น)",
      "สินค้าเกมเดียวกันต้องอยู่รวมกัน ห้ามกระจายหลายช่อง"
    ]
  },
  {
    title: "เลือกชั้นตามความสำคัญ",
    tasks: [
      "ชั้นบนสุด: ของชิ้นใหญ่ไว้โชว์ ให้เห็นจากไกล",
      "ระดับสายตา: ชุดใหม่ ของขายดี และป้ายโปรโมชันในกรอบอะคริลิก",
      "ระดับเอว: ชุดรอง ซอง และของเสริม",
      "ชั้นล่าง: ของราคาย่อมเยาและของเด็ก"
    ]
  },
  {
    title: "วางของให้เป็นมาตรฐาน",
    tasks: [
      "ทุกกล่องหันหน้าตรง ห่างขอบชั้นประมาณ 2 ซม.",
      "จัดของไว้กลางช่อง ใช้พื้นที่ประมาณ 70–80% ไม่ชิดซ้ายและไม่โล่งเกินครึ่ง",
      "วางช่องละ 1, 3 หรือ 5 ชิ้น หรือวางพีระมิด 2+1",
      "ของใหญ่อยู่หลังหรือบน ของเล็กอยู่หน้า",
      "ผนังแขวน: เรียงเต็มแถว ไม่เว้นช่องตรงกลาง ไม่แขวนเลยขอบแผง แผ่นรองเล่นต้องแขวน ห้ามตั้งพื้น"
    ]
  },
  {
    title: "ป้ายและความเรียบร้อย",
    tasks: [
      "ป้ายราคาขนาดเดียวกันทั้งร้าน ติดที่ขอบชั้นใต้สินค้า หรือที่ตะขอ",
      "ติดป้ายชื่อเกม / หมวดที่หัวคอลัมน์หรือหัวชั้น",
      "เก็บลังสต็อกไว้หลังร้าน หรือตู้บานเลื่อนใต้ตู้ไม้",
      "ด้านบนตู้: ป้ายโลโก้ร้านตรงกลาง ไม่วางของใช้ เช่น เครื่องพ่นน้ำหอม"
    ]
  }
];

// POS layout ของการ์ดเดี่ยวใน StoreHub (หน้าตา POS) — คู่มืออ้างอิง ไม่ผูก checklist/KPI
const singleCardLayoutPlans = [
  { src: "/training/pos-single-card-layout.jpg", alt: "แผนผังหน้า POS การ์ดเดี่ยว 3 แท็บ · PKM เดี่ยว · PKM ชุดเก่า · Lorcana เดี่ยว" }
];

const singleCardLayoutSteps = [
  {
    title: "หลักการวางช่อง",
    tasks: [
      "1 ช่อง = 1 ชุด (สินค้าหลักของชุด) กดแล้ว POS เด้งรายชื่อการ์ดในชุดให้เลือก สต็อกตัดรายใบเอง",
      "ห้ามลากการ์ดทีละใบลงหน้า POS — การ์ดมีหลายพันใบ ให้เลือกผ่านช่องชุดหรือช่องค้นหาแทน",
      "หน้าละ 5 คอลัมน์ ไม่เกิน 5 แถวต่อแท็บ เรียงชุดใหม่ไว้ก่อนเสมอ",
      "ช่อง Single card แบบกดรวม วางไว้มุมล่างขวาสุดของแท็บเท่านั้น"
    ]
  },
  {
    title: "แท็บ PKM เดี่ยว",
    tasks: [
      "แถว 1 เทรนเนอร์: ซัพพอร์ต · ไอเทม · Tool · สเตเดียม · Ace Spec",
      "แถว 2: พลังงาน แล้วต่อด้วยชุด MA จากใหม่ไปเก่า (MA5 → MA1)",
      "ถัดไป: ชุด SV จากใหม่ไปเก่า (SV11s → SV4a)",
      "มุมล่างขวา: Single card Pokemon"
    ]
  },
  {
    title: "แท็บ PKM ชุดเก่า และ Lorcana เดี่ยว",
    tasks: [
      "PKM ชุดเก่า: SV4K · SV4M · SV3a · SV2a · SV2P · SV2D · SV1a · SV1S · SV1V",
      "Lorcana เดี่ยว: ชุดใหม่ไปเก่า S14 → S1 · มุมล่างขวา Single card Lorcana"
    ]
  },
  {
    title: "เมื่อมีชุดใหม่",
    tasks: [
      "ค้นใน StoreHub ก่อนว่ามีสินค้าหลักของชุดแล้วหรือยัง ถ้ายังไม่มีให้สร้างก่อน (กันสร้างซ้ำ)",
      "เปิด BackOffice → ตั้งค่า → หน้าตา POS → เลือกสาขา → เลือกแท็บ",
      "ลากสินค้าหลักของชุดจากรายการด้านซ้ายมาวางเป็นช่องแรกของกลุ่ม แล้วเลื่อนชุดอื่นถอยไป",
      "ชุดที่ล้นแท็บ PKM เดี่ยว ให้ย้ายไปแท็บ PKM ชุดเก่า",
      "ใส่รูปซองหรือโลโก้ชุดให้สินค้าหลักใน BackOffice เพื่อให้ช่องบนจอดูง่าย"
    ]
  }
];

// ใบงาน WI (A4 หนึ่งหน้า) ต่อแฟ้ม — แสดงในแท็บ "ใบงาน" ของแฟ้มนั้น. Weekly event ทุกเกมใช้แผ่นเดียวกัน
const worksheetFor = (id: string): string | undefined => {
  if (id.startsWith("weekly-event-")) return "/training/worksheets/weekly-event.jpg";
  const known = [
    "open-store",
    "guild-chat-exp",
    "daytime-work",
    "stock-work",
    "close-store",
    "stock-sleeve-work",
    "stock-single-card-work",
    "product-display",
    "single-card-layout",
    "admin-websites",
    "mc-script",
    "orientation-day",
    "mentor-trainee-day",
    "customer-event-switch",
    "staff-eval"
  ];
  return known.includes(id) ? `/training/worksheets/${id}.jpg` : undefined;
};

// คู่มือพนักงานใหม่ (ปฐมนิเทศวันแรก) — หัวข้อข้อมูลอ้างอิง ไม่ผูก checklist/KPI รายวัน
const orientationSteps = [
  {
    title: "ช่วงเช้า · ภาพรวมร้าน (09:00-11:00)",
    tasks: [
      "09:00-09:30 รู้จักร้าน Up Level: สาขา สินค้าหลัก ลูกค้า ทีมงาน ใครทำอะไร ติดขัดแล้วถามใคร",
      "09:30-10:15 เดินผังร้านจริง: โซนหน้าร้าน (เคาน์เตอร์ ชั้นสินค้า) และโซนหลังร้าน (สต็อก แพ็คของ)",
      "10:15-11:00 ดูวงจรงานหน้าบ้าน 1 รอบสด: เปิดร้าน → ขาย/POS → ดูแลลูกค้า → ปิดร้าน"
    ]
  },
  {
    title: "ช่วงบ่าย · ระบบและขั้นตอนทำงาน (13:00-15:15)",
    tasks: [
      "13:00-13:45 ขายหน้าร้าน & POS: ระบบ StoreHub POS · คู่มือ WI การขาย บนเว็บ SOP",
      "13:45-14:30 สต็อกสินค้า & อีเวนต์: ระบบสต็อกและปฏิทินอีเวนต์ใน SOP · คู่มือ weekly stock / weekly-event",
      "14:30-15:15 สมาชิก & ส่งงานประจำวัน: เช็คสถานะสมาชิกที่ guild.uplevelguild.com · ส่งหลักฐานที่หน้าแฟ้มงาน SOP"
    ]
  }
];

const orientationHomework = [
  "ร้าน Up Level ขายอะไรเป็นหลัก และมีกี่สาขา ที่ไหนบ้าง",
  "ในร้าน แบ่งเป็นโซนหน้าบ้านกับหลังบ้านอย่างไร แต่ละโซนมีไว้ทำอะไร",
  "ลองเรียงลำดับวงจรงานหน้าบ้าน 1 วัน (ตั้งแต่เปิดร้านถึงปิดร้าน)",
  "ถ้าเจอปัญหาหน้างานที่ตัดสินใจเองไม่ได้ ต้องถามใคร และถามผ่านช่องทางไหน",
  "ระบบที่ใช้คิดเงินหน้าร้านชื่ออะไร",
  "ถ้าอยากรู้ขั้นตอนการทำงานแบบละเอียด ต้องไปเปิดดูคู่มือที่เว็บไหน",
  "ระบบตรวจสต็อกกับปฏิทินอีเวนต์ ใช้ดูที่ไหน",
  "จะเช็คว่าลูกค้าคนไหนเป็นสมาชิกร้าน ต้องเข้าเว็บอะไร",
  "เมื่อทำงานเสร็จแต่ละอย่าง ต้องส่งหลักฐานที่ไหน และสถานะงานมีกี่แบบ อะไรบ้าง",
  "วันนี้มีอะไรที่ยังไม่แน่ใจ หรืออยากให้พี่เลี้ยงสอนเพิ่มพรุ่งนี้"
];

const mentorTraineeSteps = [
  {
    title: "ช่วงเช้า · ภาพรวมร้าน (09:00-11:00)",
    tasks: [
      "09:00-09:30 น้องใหม่ฟังภาพรวมร้าน / พี่เลี้ยงแนะนำร้านด้วยตัวเอง บอกสาขา สินค้า ลูกค้า ทีมงาน ชื่อ-หน้าที่ให้น้องจำได้",
      "09:30-10:15 น้องใหม่เดินดูผังร้านจริง / พี่เลี้ยงพาเดินชี้ทีละจุดจริง ไม่ปล่อยให้น้องเดินดูเอง",
      "10:15-11:00 น้องใหม่ดูวงจรงานหน้าบ้าน / พี่เลี้ยงสาธิตให้ดูสด 1 รอบ ให้น้องยืนดูข้างๆ"
    ]
  },
  {
    title: "ช่วงบ่าย · ระบบและขั้นตอนทำงาน (13:00-15:15)",
    tasks: [
      "13:00-13:45 น้องใหม่ลองคิดเงินจริงบน StoreHub 2-3 บิล / พี่เลี้ยงคุมอยู่ข้างๆ แก้ให้ทันถ้าพลาด",
      "13:45-14:30 น้องใหม่ดูระบบสต็อก/ปฏิทินอีเวนต์ของจริง / พี่เลี้ยงชี้จุดที่คู่มือ WI อยู่ในเว็บ SOP",
      "14:30-15:15 น้องใหม่เช็คสถานะสมาชิกและส่งหลักฐานที่แฟ้มงาน SOP เอง 1 รอบ / พี่เลี้ยงสอนเปิด guild และส่งหลักฐานให้ดูก่อน"
    ]
  },
  {
    title: "ปิดวันนี้",
    tasks: [
      "ทั้งคู่ส่งงานให้พี่เนมตรวจ: น้องใหม่ส่งคำตอบการบ้าน 10 ข้อ / พี่เลี้ยงส่งสรุปว่าสอนอะไรไปบ้าง น้องแม่น/ไม่แม่นเรื่องไหน"
    ]
  }
];

export function TrainingView({ branch }: { branch: string }) {
  // The manual text is owner-editable at /admin/manual-config; the code below is the
  // fallback that ships with the app. Fetched client-side, same as the checklist config.
  const [config, setConfig] = useState<ChecklistConfig>(emptyChecklistConfig);

  useEffect(() => {
    let alive = true;
    fetchChecklistConfig(branch)
      .then((data) => alive && setConfig(data))
      .catch(() => alive && setConfig(emptyChecklistConfig));
    return () => {
      alive = false;
    };
  }, [branch]);

  // Build the same หัวข้อ list the checklist shows — built-in phases plus any custom
  // หัวข้อ the owner added, renamed titles applied, hidden ones dropped — then layer the
  // owner's manual text on top. Without the custom phases here, a หัวข้อ added at
  // /admin/checklist-config appeared in the checklist but never in this staff manual.
  const configuredPhases = applyChecklistConfig(cardStoreWorkflow, config);
  const manualPhases = applyManualOverrides(configuredPhases, config.manual);

  // แฟ้มคู่มือ (แบบเดียวกับแฟ้มงานที่มอบหมาย) — กดแฟ้มเพื่อเปิดดูรายละเอียดทีละเรื่อง.
  // ลิงก์เดิม /training#<id> จาก checklist ยังเปิดแฟ้มนั้นให้ตรงเรื่องเหมือนเดิม
  const folderGroups = [
    {
      title: "พนักงานใหม่",
      items: [
        { id: "orientation-day", code: "WI-ORI", title: "ปฐมนิเทศพนักงานใหม่ (1 วัน 6 ช่วง)", time: "วันแรกที่เริ่มงาน" },
        { id: "mentor-trainee-day", code: "WI-ORI-2", title: "สอนงานวันแรก คู่กัน (น้องใหม่ + พี่เลี้ยง)", time: "วันแรกที่เริ่มงาน" }
      ]
    },
    {
      title: "งานประจำวัน",
      items: manualPhases.map((phase, phaseIndex) => ({
        id: phase.id,
        code: `WI-${String(phaseIndex + 1).padStart(2, "0")}`,
        title: phase.title,
        time: phase.timeLabel
      }))
    },
    {
      title: "งานประจำสัปดาห์ / เดือน",
      items: [
        { id: weeklyStockSleevePhase.id, code: "WI-W1", title: weeklyStockSleevePhase.title, time: weeklyStockSleevePhase.timeLabel },
        { id: monthlyStockSinglePhase.id, code: "WI-M1", title: monthlyStockSinglePhase.title, time: monthlyStockSinglePhase.timeLabel }
      ]
    },
    {
      title: "การจัดร้าน",
      items: [
        { id: "product-display", code: "WI-D1", title: "คู่มือการจัดเรียงสินค้า (Planogram)", time: "ทุกครั้งที่เติมของหรือของเข้าใหม่" },
        { id: "single-card-layout", code: "WI-D2", title: "คู่มือการจัดการ lay out Single card", time: "ทุกครั้งที่มีชุดใหม่ หรือแก้หน้า POS" }
      ]
    },
    {
      title: "ระบบ",
      items: [
        { id: "admin-websites", code: "WI-00", title: "เว็บที่ Admin Up Level ต้องใช้ทั้งหมด", time: "ภาพรวม · ใช้ตลอดการทำงาน" },
        { id: "customer-event-switch", code: "WI-S1", title: "ลูกค้าย้ายงาน / เลื่อนวัน / คูปองส่วนต่าง", time: "เมื่อมีแจ้งเตือน Telegram ว่ามีคนย้ายงาน" },
        { id: "staff-eval", code: "WI-S2", title: "แบบประเมินพนักงาน ชั่วคราว / ประจำ", time: "เฉพาะแอดมิน · ทุกรอบเดือน" }
      ]
    },
    {
      title: "การขายและดูแลลูกค้า",
      items: [
        { id: "customer-handling", code: "WI-S3", title: "การรับมือกับลูกค้า", time: "ทุกครั้งที่ขายหรือดูแลลูกค้าหน้าร้าน" }
      ]
    },
    {
      title: "กิจกรรมประจำสัปดาห์",
      items: [
        ...weeklyEvents.map((event) => ({ id: event.id, code: "Weekly event", title: event.name, time: event.timeWindow })),
        { id: "mc-script", code: "Weekly event", title: "สคริปต์พิธีกร", time: "ใช้ได้กับทุกกิจกรรม" }
      ]
    }
  ].filter((group) => group.items.length);

  const [openId, setOpenId] = useState<string | null>(null);
  const [tab, setTab] = useState<"manual" | "worksheet">("manual");
  const detailRef = useRef<HTMLDivElement>(null);
  const scrollOnOpen = useRef(false);

  useEffect(() => {
    const syncFromHash = () => {
      const id = decodeURIComponent(window.location.hash.replace(/^#/, ""));
      scrollOnOpen.current = Boolean(id);
      setOpenId(id || null);
      setTab("manual");
    };
    syncFromHash();
    window.addEventListener("hashchange", syncFromHash);
    return () => window.removeEventListener("hashchange", syncFromHash);
  }, []);

  useEffect(() => {
    if (openId && scrollOnOpen.current) detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    scrollOnOpen.current = false;
  }, [openId]);

  const openFolder = (id: string | null) => {
    scrollOnOpen.current = Boolean(id);
    setOpenId(id);
    setTab("manual");
    window.history.replaceState(null, "", id ? `#${id}` : window.location.pathname + window.location.search);
  };

  const openItem = folderGroups.flatMap((group) => group.items).find((item) => item.id === openId);
  const worksheetSrc = openItem ? worksheetFor(openItem.id) : undefined;
  const showWorksheet = Boolean(worksheetSrc) && tab === "worksheet";

  return (
    <main className="page">
      <Link href="/" className="back-link">← กลับ Dashboard</Link>
      <section className="board-hero wi-hero">
        <div>
          <p className="eyebrow">WI Working Instruction</p>
          <h2>คู่มือวิธีปฏิบัติงานประจำร้าน</h2>
          <p>รายละเอียดวิธีการทำงานทีละขั้นตอน พร้อมรูปประกอบ จุดตรวจ และหลักฐานที่ต้องส่งใน checklist</p>
        </div>
      </section>

      <div className="ti-file wi-file">
        {folderGroups.map((group) => (
          <section key={group.title} className="wi-folder-group">
            <h3 className="ti-section__title">
              {group.title} <span>{group.items.length}</span>
            </h3>
            <div className="ti-folders" role="tablist" aria-label={`แฟ้มคู่มือ${group.title}`}>
              {group.items.map((item) => {
                const on = item.id === openId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    aria-controls={item.id}
                    className={on ? "ti-folder is-on" : "ti-folder"}
                    onClick={() => openFolder(on ? null : item.id)}
                  >
                    {on ? <FolderOpen size={18} aria-hidden /> : <Folder size={18} aria-hidden />}
                    <span className="ti-folder__name">{item.title}</span>
                    <span className="wi-folder__meta">{item.code} · {item.time}</span>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
        {!openItem ? <p className="ti-empty">กดแฟ้มด้านบนเพื่อเปิดดูรายละเอียดคู่มือแต่ละเรื่อง</p> : null}
      </div>

      <div ref={detailRef} className="wi-manual-list wi-file-detail">
        {openItem ? (
          <button type="button" className="ti-toggle" onClick={() => openFolder(null)}>
            <ArrowLeft size={16} aria-hidden /> ปิดแฟ้ม {openItem.code} · กลับไปเลือกแฟ้มอื่น
          </button>
        ) : null}

        {openItem && worksheetSrc ? (
          <div className="wi-tabs" role="tablist" aria-label="คู่มือหรือใบงาน">
            <button
              type="button"
              role="tab"
              aria-selected={!showWorksheet}
              className={showWorksheet ? "wi-tab" : "wi-tab is-on"}
              onClick={() => setTab("manual")}
            >
              <BookOpen size={16} aria-hidden /> คู่มือ
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={showWorksheet}
              className={showWorksheet ? "wi-tab is-on" : "wi-tab"}
              onClick={() => setTab("worksheet")}
            >
              <FileText size={16} aria-hidden /> ใบงาน
            </button>
          </div>
        ) : null}

        {showWorksheet && openItem && worksheetSrc ? (
          <section className="wi-worksheet" aria-label={`ใบงาน ${openItem.title}`}>
            <a className="wi-image-link" href={worksheetSrc} target="_blank" rel="noreferrer">
              <img src={worksheetSrc} alt={`ใบงาน ${openItem.title}`} width={990} height={1400} loading="lazy" />
            </a>
            <div className="wi-worksheet__actions">
              <a className="wi-tab" href={worksheetSrc} download>
                <Download size={16} aria-hidden /> ดาวน์โหลดใบงาน (A4)
              </a>
              <span>กดที่รูปเพื่อดูเต็มจอ หรือพิมพ์ใช้หน้าร้าน</span>
            </div>
          </section>
        ) : null}

        <div hidden={showWorksheet}>
        {manualPhases.map((phase, phaseIndex) => {
          // fall back to an empty entry so adding a new phase can never 500 this page
          const media = manualMedia[phase.id] || { evidence: [] };
          return (
          <article key={phase.id} id={phase.id} hidden={openId !== phase.id} className={`training-card wi-manual phase-${phase.category}`}>
            <div className="workflow-card-head">
              <span className="phase-icon">{phase.icon}</span>
              <div>
                <p className="eyebrow">WI-{String(phaseIndex + 1).padStart(2, "0")} · {phase.timeLabel}</p>
                <h3>{phase.title}</h3>
              </div>
            </div>

            <div className="wi-manual-body">
              {media.src ? (
                <figure className="wi-figure">
                  <a className="wi-image-link" href={media.src} target="_blank" rel="noreferrer">
                    <img src={media.src} alt={media.alt} />
                  </a>
                  <figcaption>{media.alt} · กดดูรูปตัวอย่างเต็ม</figcaption>
                </figure>
              ) : null}

              {media.proofExamples?.map((example) => (
                <figure key={example.src} className="wi-figure">
                  <a className="wi-image-link" href={example.src} target="_blank" rel="noreferrer">
                    <img src={example.src} alt={example.alt} />
                  </a>
                  <figcaption>{example.caption}</figcaption>
                </figure>
              ))}

              <div className="wi-content">
                <section className="wi-summary-grid">
                  <div>
                    <h4>วัตถุประสงค์</h4>
                    <p>{phase.goal}</p>
                  </div>
                  <div>
                    <h4>ขอบเขต / เวลา</h4>
                    <p>{phase.timeLabel}</p>
                  </div>
                </section>

                {phase.sections.length ? (
                  <section>
                    <h4>ขั้นตอนการปฏิบัติงาน</h4>
                    <div className="wi-step-list">
                      {phase.sections.map((section, sectionIndex) => (
                        <div key={section.title} className="wi-step-section">
                          <strong>{sectionIndex + 1}. {section.title}</strong>
                          <ol>
                            {section.tasks.map((task) => (
                              <li key={task}><LinkifiedText text={task} /></li>
                            ))}
                          </ol>
                        </div>
                      ))}
                    </div>
                  </section>
                ) : null}

                <section className="wi-summary-grid">
                  <div>
                    <h4>หลักฐานที่ต้องแนบ</h4>
                    <ul>
                      {media.evidence.map((item) => <li key={item}>{item}</li>)}
                    </ul>
                  </div>
                  <div>
                    <h4>สิ่งที่ต้องระวัง</h4>
                    <p>{phase.caution}</p>
                  </div>
                </section>

                {media.photoGuide ? (
                  <section className="wi-photo-guide">
                    <h4>วิธีถ่ายรูปหลักฐาน</h4>
                    <ol>
                      {media.photoGuide.map((item) => <li key={item}>{item}</li>)}
                    </ol>
                  </section>
                ) : null}

            {phase.checklist.length ? (
              <section>
                    <h4>จุดตรวจใน Checklist</h4>
                <ul>
                  {phase.checklist.map((item) => <li key={item}>{item}</li>)}
                </ul>
              </section>
            ) : null}

            {phase.example ? (
              <section className="example-box">
                <h4>ตัวอย่าง</h4>
                <pre>{phase.example}</pre>
              </section>
            ) : null}
              </div>
            </div>
          </article>
          );
        })}

        <article
          id={weeklyStockSleevePhase.id}
          hidden={openId !== weeklyStockSleevePhase.id}
          className={`training-card wi-manual phase-${weeklyStockSleevePhase.category}`}
        >
          <div className="workflow-card-head">
            <span className="phase-icon">{weeklyStockSleevePhase.icon}</span>
            <div>
              <p className="eyebrow">WI-W1 · {weeklyStockSleevePhase.timeLabel}</p>
              <h3>{weeklyStockSleevePhase.title}</h3>
            </div>
          </div>

          <div className="wi-manual-body">
            <div className="wi-content">
              <section className="wi-summary-grid">
                <div>
                  <h4>วัตถุประสงค์</h4>
                  <p>{weeklyStockSleevePhase.goal}</p>
                </div>
                <div>
                  <h4>ขอบเขต / เวลา</h4>
                  <p>{weeklyStockSleevePhase.timeLabel}</p>
                </div>
              </section>

              <section>
                <h4>จุดตรวจใน Checklist</h4>
                <ul>
                  {weeklyStockSleevePhase.checklist.map((item) => <li key={item}>{item}</li>)}
                </ul>
              </section>

              <section className="wi-summary-grid">
                <div>
                  <h4>หลักฐานที่ต้องแนบ</h4>
                  <ul>
                    <li>รูปแคปหน้า StoreHub Stock Take หลังนับสินค้า</li>
                    <li>สรุปรายการอุปกรณ์ / Sleeve ทั้งหมด (ชื่อสินค้า | จำนวนที่เหลือ)</li>
                    <li>สรุปรายการที่ตรงและไม่ตรง</li>
                  </ul>
                </div>
                <div>
                  <h4>สิ่งที่ต้องระวัง</h4>
                  <p>{weeklyStockSleevePhase.caution}</p>
                </div>
              </section>

              <section>
                <h4>ระบบที่เกี่ยวข้อง</h4>
                <ul>
                  <li>
                    <a href={storehubStocktakesUrl} target="_blank" rel="noreferrer">StoreHub Stock Take</a>
                  </li>
                </ul>
              </section>
            </div>
          </div>
        </article>

        <article
          id={monthlyStockSinglePhase.id}
          hidden={openId !== monthlyStockSinglePhase.id}
          className={`training-card wi-manual phase-${monthlyStockSinglePhase.category}`}
        >
          <div className="workflow-card-head">
            <span className="phase-icon">{monthlyStockSinglePhase.icon}</span>
            <div>
              <p className="eyebrow">WI-M1 · {monthlyStockSinglePhase.timeLabel}</p>
              <h3>{monthlyStockSinglePhase.title}</h3>
            </div>
          </div>

          <div className="wi-manual-body">
            <div className="wi-content">
              <section className="wi-summary-grid">
                <div>
                  <h4>วัตถุประสงค์</h4>
                  <p>{monthlyStockSinglePhase.goal}</p>
                </div>
                <div>
                  <h4>ขอบเขต / เวลา</h4>
                  <p>{monthlyStockSinglePhase.timeLabel}</p>
                </div>
              </section>

              <section>
                <h4>จุดตรวจใน Checklist</h4>
                <ul>
                  {monthlyStockSinglePhase.checklist.map((item) => <li key={item}>{item}</li>)}
                </ul>
              </section>

              <section className="wi-summary-grid">
                <div>
                  <h4>หลักฐานที่ต้องแนบ</h4>
                  <ul>
                    <li>รูป Binder / ตู้ / กล่อง Stock ก่อนเริ่มนับ และแคปหน้า StoreHub</li>
                    <li>รูปหลังนับ / จัดเข้าที่ ของการ์ดมูลค่าสูงหรือรายการที่ไม่ตรง</li>
                    <li>สรุปรายการ +/- พร้อมสาเหตุและรายการที่ต้องให้หัวหน้าตรวจ</li>
                  </ul>
                </div>
                <div>
                  <h4>สิ่งที่ต้องระวัง</h4>
                  <p>{monthlyStockSinglePhase.caution}</p>
                </div>
              </section>

              <section>
                <h4>ระบบที่เกี่ยวข้อง</h4>
                <ul>
                  <li>
                    <a href={storehubStocktakesUrl} target="_blank" rel="noreferrer">StoreHub Stock Take</a>
                  </li>
                </ul>
              </section>
            </div>
          </div>
        </article>

        <article id="product-display" hidden={openId !== "product-display"} className="training-card wi-manual phase-stock">
          <div className="workflow-card-head">
            <span className="phase-icon">PG</span>
            <div>
              <p className="eyebrow">WI-D1 · ทุกครั้งที่เติมของหรือของเข้าใหม่</p>
              <h3>คู่มือการจัดเรียงสินค้า (Planogram)</h3>
            </div>
          </div>

          <div className="wi-plan-gallery">
            {productDisplayPlans.map((plan) => (
              <figure key={plan.src} className="wi-figure wi-plan">
                <a className="wi-image-link" href={plan.src} target="_blank" rel="noreferrer">
                  <img src={plan.src} alt={plan.alt} loading="lazy" />
                </a>
                <figcaption>{plan.alt} · กดดูรูปตัวอย่างเต็ม</figcaption>
              </figure>
            ))}
          </div>

          <div className="wi-content">
            <section className="wi-summary-grid">
              <div>
                <h4>วัตถุประสงค์</h4>
                <p>จัดตู้และผนังสินค้าให้เหมือนกันทุกสาขา ลูกค้าหาสินค้าเจอเร็ว และร้านดูเป็นมาตรฐาน</p>
              </div>
              <div>
                <h4>ขอบเขต / เวลา</h4>
                <p>ตู้ไม้โชว์สินค้า · ชั้นวาง A · ผนังแขวน B และ C · ทุกครั้งที่เติมของ ของเข้าใหม่ หรือเปลี่ยนโปรโมชัน</p>
              </div>
            </section>

            <section>
              <h4>ขั้นตอนการปฏิบัติงาน</h4>
              <div className="wi-step-list">
                {productDisplaySteps.map((section, sectionIndex) => (
                  <div key={section.title} className="wi-step-section">
                    <strong>{sectionIndex + 1}. {section.title}</strong>
                    <ol>
                      {section.tasks.map((task) => (
                        <li key={task}><LinkifiedText text={task} /></li>
                      ))}
                    </ol>
                  </div>
                ))}
              </div>
            </section>

            <section className="wi-summary-grid">
              <div>
                <h4>จุดตรวจหลังจัดเสร็จ</h4>
                <ul>
                  <li>สินค้าแต่ละเกมอยู่รวมกลุ่มเดียว ไม่กระจายหลายช่อง</li>
                  <li>ทุกกล่องหันหน้าตรง ไม่มีช่องโล่งเกินครึ่ง</li>
                  <li>ทุกชิ้นมีป้ายราคาแบบเดียวกัน</li>
                  <li>ไม่มีลังสต็อก บับเบิ้ล หรือของส่วนตัวให้ลูกค้าเห็น</li>
                </ul>
              </div>
              <div>
                <h4>สิ่งที่ต้องระวัง</h4>
                <p>ห้ามวางลังสต็อกที่มีสติกเกอร์ขนส่งไว้หน้าร้าน ห้ามแปะป้ายกระดาษบนกล่องลัง ให้ใส่กรอบอะคริลิกเสมอ</p>
              </div>
            </section>
          </div>
        </article>

        <article id="single-card-layout" hidden={openId !== "single-card-layout"} className="training-card wi-manual phase-stock">
          <div className="workflow-card-head">
            <span className="phase-icon">SC</span>
            <div>
              <p className="eyebrow">WI-D2 · ทุกครั้งที่มีชุดใหม่ หรือแก้หน้า POS</p>
              <h3>คู่มือการจัดการ lay out Single card</h3>
            </div>
          </div>

          <div className="wi-plan-gallery">
            {singleCardLayoutPlans.map((plan) => (
              <figure key={plan.src} className="wi-figure wi-plan">
                <a className="wi-image-link" href={plan.src} target="_blank" rel="noreferrer">
                  <img src={plan.src} alt={plan.alt} loading="lazy" />
                </a>
                <figcaption>{plan.alt} · กดดูรูปตัวอย่างเต็ม</figcaption>
              </figure>
            ))}
          </div>

          <div className="wi-content">
            <section className="wi-summary-grid">
              <div>
                <h4>วัตถุประสงค์</h4>
                <p>จัดหน้า POS การ์ดเดี่ยวให้พนักงานลงการ์ดได้ทีละใบอย่างรวดเร็ว และสต็อกการ์ดเดี่ยวในระบบตัดตรงกับของจริง</p>
              </div>
              <div>
                <h4>ขอบเขต / เวลา</h4>
                <p>StoreHub BackOffice · ตั้งค่า → หน้าตา POS · ทุกครั้งที่มีชุดใหม่ สร้างสินค้าหลักชุดใหม่ หรือย้ายชุดเก่าออกจากหน้าแรก</p>
              </div>
            </section>

            <section>
              <h4>ขั้นตอนการปฏิบัติงาน</h4>
              <div className="wi-step-list">
                {singleCardLayoutSteps.map((section, sectionIndex) => (
                  <div key={section.title} className="wi-step-section">
                    <strong>{sectionIndex + 1}. {section.title}</strong>
                    <ol>
                      {section.tasks.map((task) => (
                        <li key={task}><LinkifiedText text={task} /></li>
                      ))}
                    </ol>
                  </div>
                ))}
              </div>
            </section>

            <section className="wi-summary-grid">
              <div>
                <h4>จุดตรวจหลังจัดเสร็จ</h4>
                <ul>
                  <li>ทุกชุดที่มีการ์ดในสต็อกมีช่องบนหน้า POS และไม่มีชุดซ้ำ</li>
                  <li>ลองกดช่องชุดที่เครื่อง POS แล้วเห็นรายชื่อการ์ดเด้งขึ้นมา</li>
                  <li>ช่อง Single card แบบกดรวมอยู่มุมล่างขวาสุดของแท็บ</li>
                </ul>
              </div>
              <div>
                <h4>สิ่งที่ต้องระวัง</h4>
                <p>ห้ามวางช่อง Single card แบบกดรวมเป็นช่องหลัก เพราะขายแล้วสต็อกการ์ดใบนั้นไม่ลด · บางแคยังนับการ์ดเทรนเนอร์แยกตามชุด จนกว่าจะนับสต็อกบางแคใหม่</p>
              </div>
            </section>
          </div>
        </article>

        <article id="admin-websites" hidden={openId !== "admin-websites"} className="training-card wi-manual phase-stock">
          <div className="workflow-card-head">
            <span className="phase-icon">WS</span>
            <div>
              <p className="eyebrow">WI-00 · ภาพรวม · ใช้ตลอดการทำงาน</p>
              <h3>เว็บที่ Admin Up Level ต้องใช้ทั้งหมด</h3>
            </div>
          </div>

          <div className="wi-content">
            <section className="wi-summary-grid">
              <div>
                <h4>วัตถุประสงค์</h4>
                <p>รู้ว่าเว็บไหนใช้ทำอะไร และเข้าเว็บที่เกี่ยวกับงานของตัวเองได้ถูกต้อง ครบทั้ง 5 เว็บหลัก</p>
              </div>
              <div>
                <h4>ขอบเขต / เวลา</h4>
                <p>แอดมินทุกคน · ใช้ตลอดการทำงานประจำวัน</p>
              </div>
            </section>

            <section>
              <h4>5 เว็บหลักที่ต้องเข้าใช้งาน</h4>
              <div className="wi-step-list">
                <div className="wi-step-section">
                  <strong>1. uplevelguild.com — เว็บหลักของร้าน</strong>
                  <ol>
                    <li><LinkifiedText text="โชว์กิจกรรม ปฏิทิน Weekly Event และลิงก์สมัครสมาชิกให้ลูกค้า https://uplevelguild.com" /></li>
                  </ol>
                </div>
                <div className="wi-step-section">
                  <strong>2. guild.uplevelguild.com/admin — แอดมินกิลด์</strong>
                  <ol>
                    <li><LinkifiedText text="ตอบแชทลูกค้า อนุมัติ Exp และเควสต์ของสมาชิก https://guild.uplevelguild.com/admin" /></li>
                  </ol>
                </div>
                <div className="wi-step-section">
                  <strong>3. sop.uplevelguild.com — เว็บ SOP พนักงาน</strong>
                  <ol>
                    <li><LinkifiedText text="อ่านคู่มือ ทำใบงาน WI และปิด checklist งานประจำวัน https://sop.uplevelguild.com" /></li>
                  </ol>
                </div>
                <div className="wi-step-section">
                  <strong>4. uplevel.storehubhq.com — ระบบ POS</strong>
                  <ol>
                    <li><LinkifiedText text="ขายสินค้า ตัดสต็อก และจัดหน้า POS การ์ดเดี่ยว https://uplevel.storehubhq.com" /></li>
                  </ol>
                </div>
                <div className="wi-step-section">
                  <strong>5. facebook.com/uplevel.acad — เพจร้าน</strong>
                  <ol>
                    <li><LinkifiedText text="ตอบแชทลูกค้า โพสต์ประกาศกิจกรรมและโปรโมชัน https://www.facebook.com/uplevel.acad" /></li>
                  </ol>
                </div>
              </div>
            </section>

            <section className="wi-summary-grid">
              <div>
                <h4>จุดตรวจความเข้าใจ</h4>
                <ul>
                  <li>บอกได้ว่าแต่ละเว็บใช้ทำอะไร และเข้าเว็บที่เกี่ยวกับงานของตัวเองได้ถูกต้องครบทั้ง 5 เว็บ</li>
                </ul>
              </div>
              <div>
                <h4>สิ่งที่ต้องระวัง</h4>
                <p>ห้ามใช้บัญชีส่วนตัวแทนบัญชีแอดมินของร้าน ห้ามจำ URL ผิดจนเข้าเว็บไม่ถูก ห้ามปล่อยแชทลูกค้าในเพจ Facebook ค้างไม่ตอบ ห้ามแก้ไขข้อมูลเว็บไซต์โดยไม่ได้รับอนุมัติ</p>
              </div>
            </section>
          </div>
        </article>

        <article id="customer-event-switch" hidden={openId !== "customer-event-switch"} className="training-card wi-manual phase-stock">
          <div className="workflow-card-head">
            <span className="phase-icon">CS</span>
            <div>
              <p className="eyebrow">WI-S1 · ระบบหน้าร้าน</p>
              <h3>ลูกค้าย้ายงาน / เลื่อนวัน / คูปองส่วนต่าง</h3>
            </div>
          </div>

          <div className="wi-content">
            <section className="wi-summary-grid">
              <div>
                <h4>วัตถุประสงค์</h4>
                <p>ลูกค้ากดย้ายงาน/เลื่อนวันเองที่เว็บกิลด์ได้ทุกกรณี แอดมินมีหน้าที่ย้ายชื่อในบอร์ด/ชีตให้ตรง และสแกนคูปองส่วนต่างให้ลูกค้าตอนมาใช้ที่ร้าน</p>
              </div>
              <div>
                <h4>ขอบเขต / เวลา</h4>
                <p>แอดมินทุกคน · ทำทันทีเมื่อมีแจ้งเตือนกลุ่ม Telegram ว่ามีคนย้ายงาน</p>
              </div>
            </section>

            <section>
              <h4>ฝั่งลูกค้า: ย้ายงาน หรือเลื่อนไปแข่งวันอื่น (ใช้ปุ่มเดียวกัน)</h4>
              <div className="wi-step-list">
                <div className="wi-step-section">
                  <strong>1. เข้า "งานแข่งของฉัน"</strong>
                  <ol>
                    <li><LinkifiedText text={"รวมทุกงานที่ลูกค้าสมัคร วัน เวลา สาขา สถานะจ่ายเงิน และปุ่มดูโต๊ะ งานที่ยังไม่เริ่มจะมีปุ่ม \"เปลี่ยนงาน\" (หรือเปิดตรง /switch-event) https://guild.uplevelguild.com/my-events"} /></li>
                  </ol>
                </div>
                <div className="wi-step-section">
                  <strong>2. เลือกงานใหม่</strong>
                  <ol>
                    <li>ไม่ว่างวันเดิม = เลือกเกมเดิมวันอื่น</li>
                    <li>สมัครผิดเกม = เลือกเกมที่ถูก</li>
                    <li>ป้ายด้านขวาบอกเองว่า "จ่ายเพิ่ม ฿X" / "ได้คูปอง ฿X" / "ราคาเท่ากัน"</li>
                  </ol>
                </div>
                <div className="wi-step-section">
                  <strong>3. งานแพงกว่า: สแกนจ่ายส่วนต่าง</strong>
                  <ol>
                    <li>QR ยอดส่วนต่างพอดี มีโลโก้ร้านคู่โลโก้เกม กด "บันทึกรูป QR" แล้วสแกนจากแอปธนาคาร ลูกค้าโอนแค่ส่วนต่าง</li>
                  </ol>
                </div>
                <div className="wi-step-section">
                  <strong>4. แนบสลิป แล้วกดยืนยัน</strong>
                  <ol>
                    <li>ปุ่มยืนยันกดได้หลังแนบสลิปเท่านั้น ระบบตรวจสลิปเอง ผ่านแล้วย้ายทันที งานถูกกว่า/ราคาเท่ากัน ไม่มี QR กดยืนยันได้เลย</li>
                  </ol>
                </div>
              </div>
            </section>

            <section>
              <h4>คูปองส่วนต่าง (ย้ายไปงานที่ถูกกว่า)</h4>
              <div className="wi-step-list">
                <div className="wi-step-section">
                  <strong>ลูกค้า: ดูและใช้คูปอง</strong>
                  <ol>
                    <li><LinkifiedText text={"ย้ายเสร็จ ได้คูปองทันที ไม่ต้องรอแอดมิน เปิด https://guild.uplevelguild.com/vouchers (หรือเมนู ของฉัน) ที่ร้าน กด \"ใช้ที่ร้าน\" บนคูปอง ขึ้น QR ให้พนักงานสแกน ใช้ได้ 60 วัน ซื้อสินค้าในร้าน ไม่คืนเป็นเงินสด"} /></li>
                  </ol>
                </div>
                <div className="wi-step-section">
                  <strong>แอดมิน: สแกนคูปอง</strong>
                  <ol>
                    <li><LinkifiedText text={"เปิด https://guild.uplevelguild.com/admin/voucher กด \"เปิดกล้องสแกน QR\" สแกนจอลูกค้า (หรือพิมพ์รหัส V-xxxxxx แล้วกด ค้น) เช็คยอด บาท เจ้าของ วันหมดอายุ ใส่เลขบิลในหมายเหตุ แล้วกด \"ยืนยัน Redeem\""} /></li>
                  </ol>
                </div>
                <div className="wi-step-section">
                  <strong>แอดมิน: ลดราคาใน POS</strong>
                  <ol>
                    <li>หลังขึ้น "redeem สำเร็จ" แล้วเท่านั้น ไปที่ POS ใส่ส่วนลดตามยอดคูปอง เลือกเป็น voucher คูปองใช้แล้วใช้ซ้ำไม่ได้ (ระบบตัดทันที) ยอดซื้อน้อยกว่าคูปอง ส่วนที่เหลือไม่ทอนเงินสด</li>
                  </ol>
                </div>
              </div>
            </section>

            <section>
              <h4>เช็คสถานะ + งานที่แอดมินต้องทำเอง</h4>
              <div className="wi-step-list">
                <div className="wi-step-section">
                  <strong>ระบบทำให้อัตโนมัติ</strong>
                  <ol>
                    <li>ลูกค้าเช็คเอง: หน้า "งานแข่งของฉัน" ขึ้นงานใหม่แทนงานเดิม คูปองอยู่ที่ /vouchers</li>
                    <li>แอดมินรู้ได้จาก: ทุกครั้งที่ลูกค้าย้าย ระบบแจ้งกลุ่ม Telegram "Up Level Notifier" (ชื่อ งานเดิม &gt; งานใหม่ จ่ายเพิ่ม/คูปองเท่าไร)</li>
                  </ol>
                </div>
                <div className="wi-step-section">
                  <strong>แอดมินต้องทำเอง (ระบบย้ายให้ไม่ได้)</strong>
                  <ol>
                    <li>ย้ายชื่อในบอร์ด/ชีตแข่ง: ใส่ชื่อในงานใหม่ เอาออกจากงานเดิม ให้ตรงกับที่ลูกค้าย้ายเอง</li>
                    <li>งานเริ่มไปแล้ว: ลูกค้ากดเองไม่ได้ ถ้าเจ้าของร้านอนุมัติกรณีพิเศษ แจ้งแชมป์ให้เปิดสิทธิ์ แล้วลูกค้าเปิด /switch-event กดเองได้</li>
                    <li>สลิปไม่ผ่าน: ให้ลูกค้าแนบใหม่ ยอดต้องตรงกับ QR ถ้ายังไม่ผ่าน ส่งสลิปให้แอดมินตรวจ</li>
                  </ol>
                </div>
              </div>
            </section>

            <section className="wi-summary-grid">
              <div>
                <h4>จุดตรวจความเข้าใจ</h4>
                <ul>
                  <li>ตอบลูกค้าได้ว่าย้ายงาน/เลื่อนวันกดเองที่ไหน และเช็คว่าย้ายชื่อบอร์ด/ชีตครบทุกแจ้งเตือน Telegram</li>
                  <li>สแกน Redeem คูปองและลดราคาใน POS ถูกขั้นตอน ไม่ซ้ำ ไม่เกินวันหมดอายุ</li>
                </ul>
              </div>
              <div>
                <h4>สิ่งที่ต้องระวัง</h4>
                <p>ห้ามคืนเงินสดส่วนต่างหรือคูปองให้ลูกค้า ห้ามย้ายงานให้ลูกค้าหลังงานเดิมเริ่มไปแล้วโดยไม่ได้รับอนุมัติพิเศษ ห้ามลืมย้ายชื่อในบอร์ด/ชีตหลังลูกค้าย้ายงานเอง ห้ามกด Redeem คูปองโดยไม่เช็ควันหมดอายุหรือยอด ย้ายได้ไม่จำกัดครั้งแต่ต้องกดก่อนงานเดิมเริ่มเท่านั้น</p>
              </div>
            </section>
          </div>
        </article>

        <article id="staff-eval" hidden={openId !== "staff-eval"} className="training-card wi-manual phase-stock">
          <div className="workflow-card-head">
            <span className="phase-icon">SE</span>
            <div>
              <p className="eyebrow">WI-S2 · เฉพาะแอดมิน</p>
              <h3>แบบประเมินพนักงาน ชั่วคราว / ประจำ</h3>
            </div>
          </div>

          <div className="wi-content">
            <section className="wi-summary-grid">
              <div>
                <h4>วัตถุประสงค์</h4>
                <p>ประเมินพนักงานชั่วคราวและประจำทุกรอบเดือน เป็นเกณฑ์ประกอบการสอนงานและเลื่อนขั้น (ยังไม่ผูก KPI / เงินเดือน) เกณฑ์ทั้งหมดแก้ได้ไฟล์เดียวที่ lib/staff-eval-criteria.ts</p>
              </div>
              <div>
                <h4>ขอบเขต / เวลา</h4>
                <p>เฉพาะแอดมิน (role admin) · ทำทุกรอบเดือนที่ /admin/staff-eval</p>
              </div>
            </section>

            <section>
              <h4>ใบ 1: ผลงานเดือนนี้ (เต็ม 100)</h4>
              <div className="wi-step-list">
                <div className="wi-step-section">
                  <strong>1. เลือกพนักงาน + รอบเดือน</strong>
                  <ol>
                    <li><LinkifiedText text={"เปิด https://sop.uplevelguild.com/admin/staff-eval เลือกชื่อพนักงานและรอบเดือนที่จะประเมิน"} /></li>
                  </ol>
                </div>
                <div className="wi-step-section">
                  <strong>2. ส่วน ก: ตัวเลขจากระบบ (50 คะแนน)</strong>
                  <ol>
                    <li>เลือกช่องตามตัวเลขจริงในระบบ เช่น มาสาย เช็คลิสต์เปิด-ปิดร้าน นับสต็อก งานที่มอบหมาย เสียงลูกค้า (ประจำเพิ่มออเดอร์ออนไลน์ + ปิดงานอีเวนต์)</li>
                  </ol>
                </div>
                <div className="wi-step-section">
                  <strong>3. ส่วน ข: สุ่มดูหน้าร้านจริง (50 คะแนน)</strong>
                  <ol>
                    <li>ต้องยืนสังเกตหน้าร้านจริงก่อนติ๊ก ห้ามเดา ติ๊กทีละข้อย่อย 4 ข้อต่อหัวข้อ เช่น ต้อนรับลูกค้า คิดเงินออกบิล หน้าร้านพร้อมขาย ดูแลโซนเล่น ส่งต่อกะ</li>
                  </ol>
                </div>
                <div className="wi-step-section">
                  <strong>4. ดูเกรดรวม</strong>
                  <ol>
                    <li>กรอกครบทุกข้อ ระบบถึงจะคิดคะแนนรวมและเกรดให้ (ดีมาก/ดี/ผ่าน/ต้องปรับ/คุยและวางแผนแก้ทันที) มีช่อง "ไม่ผ่านจรรยาบรรณ" ให้กดแยก ส่งผู้บริหารทันทีโดยคะแนนเป็น 0</li>
                  </ol>
                </div>
              </div>
            </section>

            <section>
              <h4>ใบ 2: สกิลติดตัว + เช็คพร้อมเลื่อนขั้น</h4>
              <div className="wi-step-list">
                <div className="wi-step-section">
                  <strong>5. ให้คะแนนสกิลทีละข้อย่อย (1–4)</strong>
                  <ol>
                    <li>ตามสถานการณ์จำลอง/ข้อสอบของแต่ละสกิล (การขาย ความรู้เกม ดำเนินอีเวนต์ ประเมินการ์ด งานสร้างสรรค์ วางแผนสินค้า) ห้ามสลับลำดับข้อย่อย เพราะคะแนนเก่าเก็บอิงตามลำดับเดิม</li>
                  </ol>
                </div>
                <div className="wi-step-section">
                  <strong>6. ดูระดับสกิลที่ระบบสรุปให้</strong>
                  <ol>
                    <li>ระบบคิดระดับ 1–4 ให้เองจากคะแนนข้อย่อย และชี้ 3 ข้อที่ควรฝึกก่อน ระดับ 2 คือเป้าขั้นต่ำของทุกสกิลที่ตำแหน่งนั้นต้องใช้</li>
                  </ol>
                </div>
                <div className="wi-step-section">
                  <strong>7. เช็คความพร้อมเลื่อนขั้น</strong>
                  <ol>
                    <li>ชั่วคราว → ประจำ: สกิลถึงระดับ 2 ครบ และผลงานเดือนนี้ 80 ขึ้นไปติดกัน 3 รอบล่าสุด</li>
                    <li>ประจำ → ผู้จัดการสาขา: ระดับ 4 ครบทั้ง 6 กลุ่มสกิล</li>
                  </ol>
                </div>
              </div>
            </section>

            <section className="wi-summary-grid">
              <div>
                <h4>จุดตรวจความเข้าใจ</h4>
                <ul>
                  <li>กรอกครบทั้ง 2 ใบและกดบันทึกทุกรอบเดือน ไม่ปล่อยค้าง</li>
                  <li>บอกได้ว่าพนักงานคนนี้พร้อมเลื่อนขั้นหรือยัง จากเกณฑ์ที่ระบบสรุป</li>
                </ul>
              </div>
              <div>
                <h4>สิ่งที่ต้องระวัง</h4>
                <p>ห้ามเอาผลประเมินนี้ไปตัดสินเงินเดือนหรือ KPI ตอนนี้ (ยังไม่ผูกกัน) ห้ามติ๊กส่วน ข โดยไม่ได้ดูหน้าร้านจริง ห้ามสลับลำดับข้อย่อยของสกิลหรือแก้ id ในไฟล์เกณฑ์ ห้ามประเมินไม่ครบแล้วปล่อยค้างข้ามรอบเดือน</p>
              </div>
            </section>
          </div>
        </article>

        <article id="customer-handling" hidden={openId !== "customer-handling"} className="training-card wi-manual phase-stock">
          <div className="workflow-card-head">
            <span className="phase-icon">CH</span>
            <div>
              <p className="eyebrow">WI-S3 · การขายและดูแลลูกค้า</p>
              <h3>การรับมือกับลูกค้า</h3>
            </div>
          </div>

          <div className="wi-content">
            <section className="wi-summary-grid">
              <div>
                <h4>วัตถุประสงค์</h4>
                <p>ขายของตรงความต้องการลูกค้า ไม่ให้ข้อมูลผิด ปิดการขายได้ และรับมือลูกค้าไม่พอใจได้โดยไม่บานปลาย ตามเกณฑ์สกิล "การขายและดูแลลูกค้า" ที่ใช้ประเมินพนักงานทุกตำแหน่ง</p>
              </div>
              <div>
                <h4>ขอบเขต / เวลา</h4>
                <p>พนักงานทุกคน (ชั่วคราวและประจำ) · ใช้ทุกครั้งที่ขายหรือดูแลลูกค้าหน้าร้าน</p>
              </div>
            </section>

            <section>
              <h4>1. ทักทาย + ถามความต้องการก่อนเสนอของ</h4>
              <div className="wi-step-list">
                <div className="wi-step-section">
                  <strong>ทักและถามก่อนเสนอ</strong>
                  <ol>
                    <li>ทักทายลูกค้าภายใน 10 วินาทีที่เดินเข้าร้าน ไม่ก้มเล่นมือถือ เช่น "สวัสดีครับ/ค่ะ ยินดีต้อนรับสู่ Up Level ครับ/ค่ะ วันนี้หาการ์ดเกมอะไรเป็นพิเศษไหมครับ/คะ"</li>
                    <li>ถ้าลูกค้าเดินดูเฉยๆ ให้พูดว่า "เดินชมได้ตามสบายเลยนะครับ/คะ มีอะไรสงสัยเรียกได้ตลอดครับ/ค่ะ" ไม่ตามประกบจนลูกค้าอึดอัด</li>
                    <li>สังเกตประเภทลูกค้าก่อนเลือกวิธีคุย เช่น ลูกค้าใหม่ ลูกค้าประจำ ผู้ปกครองพาเด็กมา หรือนักสะสม/นักแข่ง</li>
                    <li>ถามอย่างน้อย 3 คำถามก่อนเสนอของทุกครั้ง เช่น เล่นเกมอะไร งบเท่าไหร่ ซื้อให้ใครหรือซื้อเล่นเอง</li>
                    <li>ทวนความต้องการที่ได้ยินก่อนเริ่มเสนอของ กันเข้าใจผิด</li>
                  </ol>
                </div>
              </div>
            </section>

            <section>
              <h4>2. เสนอของให้ตรงงบและข้อมูลถูกต้อง</h4>
              <div className="wi-step-list">
                <div className="wi-step-section">
                  <strong>อยู่ในงบที่บอก</strong>
                  <ol>
                    <li>ของที่เสนอต้องอยู่ในงบที่ลูกค้าบอกเสมอ ถ้าไม่มีของในงบพอดี ให้เสนอ 2 ทางเลือกราคาต่างกันแทนการเสนอของเกินงบ</li>
                  </ol>
                </div>
                <div className="wi-step-section">
                  <strong>ข้อมูลสินค้าต้องถูก</strong>
                  <ol>
                    <li>เช็คราคา ของในสต็อก ของในกล่อง และชื่อเซ็ตให้ตรงก่อนพูดกับลูกค้า ห้ามเดา ถ้าไม่แน่ใจให้เปิดดูในระบบหรือถามเพื่อนร่วมงานก่อน</li>
                    <li>อธิบายความต่างของของที่เสนอได้ เช่น ทำไมราคาต่างกัน ต่างกันตรงไหน</li>
                  </ol>
                </div>
                <div className="wi-step-section">
                  <strong>ชวนสมัครสมาชิก Up Level Guild และชวนเข้ากิจกรรม เมื่อเข้าทาง</strong>
                  <ol>
                    <li>ถ้าลูกค้ายังไม่เคยมาร้าน หรือสนใจเข้ากลุ่ม/แข่งขัน ให้แนะนำ "Up Level Guild" ว่าเป็นระบบสมาชิกของร้าน แล้วเล่าสิทธิประโยชน์ตามที่ร้านประกาศจริงตอนนั้น ห้ามแต่งสิทธิ์ขึ้นเอง</li>
                    <li>สมาชิก Up Level Guild เป็นแบบเสียเงิน ห้ามพูดคำว่า "ฟรี" ใกล้คำว่า "สมาชิก" เด็ดขาด บอกราคาสมาชิกตามป้ายร้าน/ระบบปัจจุบันเท่านั้น (เช็คก่อนพูดทุกครั้ง) แล้วเล่าว่าคุ้มค่าอย่างไร</li>
                    <li>ถ้าลูกค้าเป็นเด็กหรือผู้เริ่มต้น ให้ชวนมาเล่นกิจกรรมของร้านที่เหมาะกับมือใหม่ จะได้ฝึกฝีมือและได้เพื่อนใหม่</li>
                    <li>ถ้าช่วงนั้นมีอีเวนต์ของสาขา ให้เช็คปฏิทินกิจกรรมก่อนพูด แล้วชวนลงชื่อ บอกวัน เวลา และวิธีชำระเงิน/ลงทะเบียนให้ชัดเจน ถ้ามีค่าสมัครต้องให้ลูกค้าจ่ายก่อนยืนยันสิทธิ์เสมอ</li>
                  </ol>
                </div>
              </div>
            </section>

            <section>
              <h4>3. ปิดการขาย</h4>
              <div className="wi-step-list">
                <div className="wi-step-section">
                  <strong>ชวนตัดสินใจและเสนอของเสริม</strong>
                  <ol>
                    <li>หลังเสนอของตรงความต้องการแล้ว ชวนลูกค้าตัดสินใจ ไม่ปล่อยให้เงียบจนลูกค้าเดินหนี</li>
                    <li>เสนอของเสริมที่เกี่ยวข้อง เช่น ซองใส่การ์ด กล่องเด็ค หลังลูกค้าตกลงซื้อหลัก</li>
                    <li>สรุปสิ่งที่ลูกค้าจะได้รับอีกครั้งสั้นๆ ก่อนจ่ายเงิน แล้วถามเพิ่มแบบไม่กดดัน เช่น "สนใจสมัครสมาชิก Guild เพิ่มด้วยไหมครับ"</li>
                    <li>แจ้งช่องทางจ่ายเงินให้ชัดเจน (เงินสด/โอน/QR) และตรวจสลิปทุกครั้งก่อนปิดบิล</li>
                    <li>ขอบคุณและเชิญกลับมาใหม่ เช่น "ขอบคุณมากครับ/ค่ะ แวะมาเล่นกับเราอีกนะครับ มีกิจกรรมอัปเดตในไลน์/เพจร้านตลอดเลยครับ"</li>
                  </ol>
                </div>
              </div>
            </section>

            <section>
              <h4>4. รับมือลูกค้าไม่พอใจ / คำถามที่พบบ่อย</h4>
              <div className="wi-step-list">
                <div className="wi-step-section">
                  <strong>ขั้นตอนเมื่อลูกค้าไม่พอใจ (เช่น ของหมด ราคาไม่ตรง รอนาน)</strong>
                  <ol>
                    <li>ไม่เถียงและไม่โทษคนอื่นหรือระบบ ฟังให้จบก่อน</li>
                    <li>ขอโทษและทวนปัญหาที่ลูกค้าเจอ ให้ลูกค้ารู้ว่าเราเข้าใจ</li>
                    <li>เสนอทางออกที่ทำได้จริง เช่น ของทดแทน คิวใหม่ หรือแจ้งเมื่อของเข้า</li>
                    <li>ถ้าตัดสินใจเองไม่ได้ จดช่องทางติดต่อกลับลูกค้าไว้ แล้วแจ้งหัวหน้า/แอดมินต่อทันที</li>
                  </ol>
                </div>
                <div className="wi-step-section">
                  <strong>ตัวอย่างคำถามที่พบบ่อยและวิธีตอบ</strong>
                  <ul>
                    <li>"แพงไปหน่อย" → เทียบคุณค่าไม่ใช่แค่ราคา เช่น "ของแท้ 100% ครับ" และถ้าลูกค้ายังไม่เป็นสมาชิก ให้เล่าสิทธิประโยชน์สมาชิก Guild ตามที่ร้านประกาศจริง</li>
                    <li>"ขอดูของก่อน" → ปล่อยให้ดูอย่างเป็นมิตร ไม่กดดัน "ดูตามสบายเลยครับ มีคำถามเรียกได้เลยนะครับ"</li>
                    <li>"ยังไม่มั่นใจว่าจะเล่นต่อไหม" → เสนอทางเลือกเล็กๆ ก่อน เช่น ซองเดี่ยว/การ์ดเดี่ยวราคาย่อมเยา แทนการยัดชุดใหญ่</li>
                    <li>"มีโปรอะไรไหม" → เล่าเฉพาะโปรที่มีจริง ณ ตอนนี้เท่านั้น ห้ามสัญญาโปรที่ไม่แน่ใจ</li>
                  </ul>
                </div>
              </div>
            </section>

            <section>
              <h4>5. จุดอ่อนจากผลประเมินสกิลล่าสุด (รอบ ธ.ค. 69) เน้นฝึกจุดนี้ก่อน</h4>
              <div className="wi-step-list">
                <div className="wi-step-section">
                  <strong>ข้อมูลสินค้าถูกต้อง (คะแนนเฉลี่ยทีมต่ำสุดในหมวดการขาย)</strong>
                  <ol>
                    <li>ก่อนบอกลูกค้าว่าของในงบไม่มี ให้เปิดเช็คสต็อก/ราคาจริงก่อนทุกครั้ง อย่าตัดสินใจจากความจำ (พบเคสบอกลูกค้างบ 700 ว่า "เล่นไม่ไหว" ทั้งที่ยังไม่ได้เช็คของในงบนั้นจริง)</li>
                    <li>ท่องชีตราคาเริ่มต้นของแต่ละเกม (starter / เด็คพร้อมเล่น / ของเสริม) ให้ขึ้นใจ เพื่อเสนอ 2 ทางเลือกราคาได้ทันทีแทนการปฏิเสธลูกค้า</li>
                  </ol>
                </div>
                <div className="wi-step-section">
                  <strong>รับมือลูกค้าไม่พอใจ (ยังทำไม่ครบขั้นตอน)</strong>
                  <ol>
                    <li>ที่พบบ่อย: รีบโทษของ/ระบบ/คนอื่นก่อนฟังจบ และข้ามขั้นตอน "ขอโทษ + ทวนปัญหา" ไปเสนอทางออกเลย ให้กลับไปทำครบ 4 ขั้นในข้อ 4 ทุกครั้ง</li>
                  </ol>
                </div>
                <div className="wi-step-section">
                  <strong>เสนอของเสริม / ชวนอีเวนต์ (ยังทำน้อย)</strong>
                  <ol>
                    <li>หลังลูกค้าตกลงซื้อหลักแล้ว ต้องเสนอของเสริมหรือชวนอีเวนต์ทุกครั้ง ไม่ใช่แค่เมื่อลูกค้าถามเอง</li>
                  </ol>
                </div>
              </div>
            </section>

            <section className="wi-summary-grid">
              <div>
                <h4>จุดตรวจความเข้าใจ</h4>
                <ul>
                  <li>ทำตามลำดับ ทักทาย → ถามความต้องการ → เสนอตรงงบและข้อมูลถูก → ปิดการขาย → รับมือไม่พอใจได้ ครบทุกขั้น</li>
                  <li>เกณฑ์ประเมินจริงอยู่ที่ <LinkifiedText text={"https://sop.uplevelguild.com/admin/staff-eval#skills"} /> หมวด "การขายและดูแลลูกค้า" (เฉพาะแอดมินเปิดดูได้)</li>
                </ul>
              </div>
              <div>
                <h4>สิ่งที่ต้องระวัง</h4>
                <p>ห้ามเสนอของเกินงบที่ลูกค้าบอกโดยไม่ถามก่อน ห้ามให้ข้อมูลราคาหรือสต็อกผิดเพราะไม่เช็ค ห้ามพูดคำว่า "ฟรี" ใกล้คำว่า "สมาชิก" เด็ดขาด ห้ามเถียงหรือโทษลูกค้า/คนอื่นตอนลูกค้าไม่พอใจ ห้ามกดดันให้ลูกค้าซื้อเกินความจำเป็นโดยเฉพาะกับเด็ก ห้ามปล่อยปัญหาลูกค้าค้างไว้โดยไม่แจ้งหัวหน้า</p>
              </div>
            </section>
          </div>
        </article>

        <article id="orientation-day" hidden={openId !== "orientation-day"} className="training-card wi-manual phase-event">
          <div className="workflow-card-head">
            <span className="phase-icon">OR</span>
            <div>
              <p className="eyebrow">WI-ORI · วันแรกที่เริ่มงาน</p>
              <h3>ปฐมนิเทศพนักงานใหม่ (1 วัน 6 ช่วง)</h3>
            </div>
          </div>

          <div className="wi-content">
            <section className="wi-summary-grid">
              <div>
                <h4>วัตถุประสงค์</h4>
                <p>ให้พนักงานใหม่เห็นภาพรวมร้านทั้งหน้าบ้านและหลังบ้านก่อน แล้วรู้ว่าแต่ละงานมีระบบ/คู่มือให้เปิดดูต่อเองที่ไหน</p>
              </div>
              <div>
                <h4>ขอบเขต / เวลา</h4>
                <p>วันแรกที่เริ่มงาน 1 วัน แบ่งเป็น 6 ช่วง เช้า 09:00-11:00 · บ่าย 13:00-15:15</p>
              </div>
            </section>

            <section>
              <h4>ขั้นตอนการปฏิบัติงาน</h4>
              <div className="wi-step-list">
                {orientationSteps.map((section, sectionIndex) => (
                  <div key={section.title} className="wi-step-section">
                    <strong>{sectionIndex + 1}. {section.title}</strong>
                    <ol>
                      {section.tasks.map((task) => (
                        <li key={task}><LinkifiedText text={task} /></li>
                      ))}
                    </ol>
                  </div>
                ))}
              </div>
            </section>

            <section>
              <h4>การบ้านท้ายวัน (ตอบหลังจบวัน ส่งให้พี่เนม)</h4>
              <ol>
                {orientationHomework.map((item) => <li key={item}>{item}</li>)}
              </ol>
            </section>

            <section className="wi-summary-grid">
              <div>
                <h4>หลักฐานที่ต้องแนบ</h4>
                <ul>
                  <li>คำตอบการบ้านท้ายวันครบ 10 ข้อ</li>
                  <li>ใบงาน WI ที่พี่เลี้ยงเซ็นรับรองแล้ว</li>
                </ul>
              </div>
              <div>
                <h4>สิ่งที่ต้องระวัง</h4>
                <p>ห้ามปล่อยให้พนักงานใหม่เข้าระบบ POS/SOP จริงก่อนดูคู่มือ และห้ามข้ามการเดินผังร้านจริงแล้วสอนแต่ในห้อง</p>
              </div>
            </section>
          </div>
        </article>

        <article id="mentor-trainee-day" hidden={openId !== "mentor-trainee-day"} className="training-card wi-manual phase-event">
          <div className="workflow-card-head">
            <span className="phase-icon">OR</span>
            <div>
              <p className="eyebrow">WI-ORI-2 · วันแรกที่เริ่มงาน</p>
              <h3>สอนงานวันแรก คู่กัน (น้องใหม่ + พี่เลี้ยง)</h3>
            </div>
          </div>

          <div className="wi-content">
            <section className="wi-summary-grid">
              <div>
                <h4>วัตถุประสงค์</h4>
                <p>ให้มีพี่เลี้ยงรับผิดชอบสอนจริงแต่ละช่วงคู่กับพนักงานใหม่ ไม่ใช่ปล่อยให้น้องอ่านคู่มือเองทั้งวัน</p>
              </div>
              <div>
                <h4>ขอบเขต / เวลา</h4>
                <p>ใช้คู่กับ WI-ORI ในวันแรกที่เริ่มงาน 1 วัน แบ่งเป็น 6 ช่วงเวลาเดียวกัน</p>
              </div>
            </section>

            <section>
              <h4>ขั้นตอนการปฏิบัติงาน</h4>
              <div className="wi-step-list">
                {mentorTraineeSteps.map((section, sectionIndex) => (
                  <div key={section.title} className="wi-step-section">
                    <strong>{sectionIndex + 1}. {section.title}</strong>
                    <ol>
                      {section.tasks.map((task) => (
                        <li key={task}><LinkifiedText text={task} /></li>
                      ))}
                    </ol>
                  </div>
                ))}
              </div>
            </section>

            <section className="wi-summary-grid">
              <div>
                <h4>หลักฐานที่ต้องแนบ</h4>
                <ul>
                  <li>ใบงาน WI คู่ที่มีลายเซ็นน้องใหม่และพี่เลี้ยงครบ</li>
                  <li>สรุปของพี่เลี้ยงว่าน้องแม่น/ไม่แม่นเรื่องไหน ส่งให้พี่เนม</li>
                </ul>
              </div>
              <div>
                <h4>สิ่งที่ต้องระวัง</h4>
                <p>ห้ามเซ็นรับรองลอยโดยไม่ได้สอนจริงตามช่วงเวลา และห้ามให้น้องลงมือทำ POS/ส่งงานจริงโดยไม่มีพี่เลี้ยงคุมอยู่ข้างๆ ในวันแรก</p>
              </div>
            </section>
          </div>
        </article>

        {weeklyEvents.map((event) => (
          <article key={event.id} id={event.id} hidden={openId !== event.id} className="training-card wi-manual phase-event">
            <div className="workflow-card-head">
              <span className="phase-icon">EV</span>
              <div>
                <p className="eyebrow">Weekly event · {event.timeWindow}</p>
                <h3>{event.name}</h3>
              </div>
            </div>

            <div className="wi-manual-body">
              <div className="wi-content">
                <section className="wi-summary-grid">
                  <div>
                    <h4>วัตถุประสงค์</h4>
                    <p>
                      บันทึกงานหลักของวันกิจกรรม {event.name} ตั้งแต่ Final ของแจกจนถึงสรุปและประกาศของรางวัล ·
                      ลงผลแต่ละรอบใน{event.lineGroup}
                    </p>
                  </div>
                  <div>
                    <h4>ขอบเขต / เวลา</h4>
                    <p>{event.timeWindow}</p>
                  </div>
                </section>

                <section>
                  <h4>Checklist วันกิจกรรม ({event.checklist.length} ข้อ)</h4>
                  <ol className="wi-step-list">
                    {event.checklist.map((item) => (
                      <li key={item.id}>
                        <strong>{item.title}</strong>
                        {item.rule ? <span> — {item.rule}</span> : null}
                        <ul>
                          <li>ข้อมูลที่ต้องกรอก: {item.requiredData.map((field) => field.label).join(", ")}</li>
                          <li>หลักฐาน: {item.evidence.join(", ")}</li>
                          {item.hint ? <li>{item.hint}</li> : null}
                        </ul>
                      </li>
                    ))}
                  </ol>
                </section>

                <section>
                  <h4>กติกาจำนวนโต๊ะตามจำนวนผู้เล่น</h4>
                  <ul>
                    {seatingTableRules.map((rule) => (
                      <li key={rule.players}>
                        {rule.players} = {rule.tables}
                      </li>
                    ))}
                  </ul>
                </section>

                <section className="example-box">
                  <strong>ตัวอย่างข้อความสรุป</strong>
                  <pre className="weekly-event-summary">{event.summaryTemplate}</pre>
                </section>
              </div>
            </div>
          </article>
        ))}

        <article id="mc-script" hidden={openId !== "mc-script"} className="training-card wi-manual phase-event">
          <div className="workflow-card-head">
            <span className="phase-icon">EV</span>
            <div>
              <p className="eyebrow">Weekly event · ใช้ได้กับทุกกิจกรรม</p>
              <h3>สคริปต์พิธีกร</h3>
            </div>
          </div>

          <div className="wi-manual-body">
            <div className="wi-content">
              <section className="wi-summary-grid">
                <div>
                  <h4>วัตถุประสงค์</h4>
                  <p>คำพูดต้นแบบสำหรับพิธีกรใช้คุมงาน Weekly event ตั้งแต่เรียกรวมตัว เปิดงาน แจ้งเตือนเวลา จนถึงประกาศผลและมอบรางวัล ใช้ได้กับทุกเกม</p>
                </div>
                <div>
                  <h4>ขอบเขต / เวลา</h4>
                  <p>ก่อนเริ่มแข่ง 15–30 นาที จนถึงจบการแข่งขันและมอบรางวัล</p>
                </div>
              </section>

              <section>
                <h4>5 ช่วงของสคริปต์</h4>
                <ol className="wi-step-list">
                  <li><strong>เรียกรวมตัว / รับสมัคร</strong> — ก่อนเริ่มแข่ง 15–30 นาที ย้ำค่าสมัครและจำนวนรอบ</li>
                  <li><strong>เปิดงาน + แจ้งกติกา</strong> — ก่อน Round 1 แจ้งรูปแบบแข่ง เวลา Extra Turn และให้เรียกเจ้าหน้าที่ตัดสินกติกา</li>
                  <li><strong>แจ้งเตือนเวลา</strong> — ระหว่างแข่งทุกรอบ เหลือ 10 นาทีสุดท้าย และตอนหมดเวลา</li>
                  <li><strong>เริ่มรอบถัดไป</strong> — ทำซ้ำทุกรอบจนครบ N รอบ</li>
                  <li><strong>ประกาศผล + มอบรางวัล</strong> — จบรอบสุดท้าย ประกาศอันดับ 1–3 แล้วเชิญรับของรางวัล</li>
                </ol>
              </section>

              <section className="wi-summary-grid">
                <div>
                  <h4>หลักฐานที่ต้องแนบ</h4>
                  <ul>
                    <li>ไม่มี — เอกสารนี้เป็นสคริปต์อ้างอิงสำหรับพิธีกร ไม่ผูกกับ checklist</li>
                  </ul>
                </div>
                <div>
                  <h4>สิ่งที่ต้องระวัง</h4>
                  <p>ห้ามตัดสินกติกาหรือข้อโต้แย้งการ์ดเอง ให้เรียกเจ้าหน้าที่/หัวหน้าร้านมาตัดสินเสมอ · พูดชื่อ/โค้ดเนมผู้ชนะให้ตรงกับที่ลงทะเบียนไว้ · ถ้าชวนสมัครสมาชิกกิลด์ระหว่างงาน ห้ามใช้คำว่า "ฟรี" คู่กับ "สมาชิก"</p>
                </div>
              </section>

              <section className="example-box">
                <strong>ดูสคริปต์เต็มได้ที่แท็บ "ใบงาน" ด้านบน (ใบงาน A4 พร้อมพิมพ์)</strong>
              </section>
            </div>
          </div>
        </article>
        </div>
      </div>
    </main>
  );
}
