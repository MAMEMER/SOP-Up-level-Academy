import type { ShiftCode } from "./shift-schedule.ts";

export type WorkflowSection = {
  title: string;
  tasks: string[];
};

export type WorkflowPhase = {
  id: string;
  title: string;
  timeLabel: string;
  category: "open" | "online" | "stock" | "shipping" | "close";
  icon: string;
  goal: string;
  caution: string;
  /**
   * Which shift(s) this phase belongs to. Shift 1 (opening) does เปิดร้าน; shift 2
   * (closing) does ปิดร้าน; stock + shipping are shared by both. Omitted = shown to
   * every shift (safe default so a new phase never disappears by accident).
   */
  shift?: ShiftCode[];
  sections: WorkflowSection[];
  checklist: string[];
  example?: string;
};

export function workflowManualHref(phaseId: string) {
  return `/training#${phaseId}`;
}

/** Phases a given shift should see: tagged for that shift, or untagged (shared). */
export function phasesForShift(phases: WorkflowPhase[], shift: ShiftCode): WorkflowPhase[] {
  return phases.filter((phase) => !phase.shift || phase.shift.includes(shift));
}

/**
 * True when a phase belongs to `shift` (tagged for it, or untagged/shared). An unknown
 * phaseId is treated as in-shift so a renamed/removed phase never gets falsely flagged.
 * Used by the owner dashboard to spot records ticked outside a staffer's rostered shift —
 * e.g. a closing (s2) worker who submitted the opening (เปิดร้าน) checklist.
 */
export function isPhaseInShift(phaseId: string, shift: ShiftCode): boolean {
  const phase = cardStoreWorkflow.find((item) => item.id === phaseId);
  if (!phase) return true;
  return !phase.shift || phase.shift.includes(shift);
}

export const stockWorkSummaryCards = [
  { id: "daily", kicker: "01 Daily", title: "น้ำ ขนม" },
  { id: "weekly", kicker: "02 Weekly", title: "อุปกรณ์, Sleeve" },
  { id: "monthly", kicker: "03 Monthly", title: "single card" }
] as const;

export const cardStoreWorkflow: WorkflowPhase[] = [
  {
    id: "open-store",
    title: "เปิดร้าน",
    timeLabel: "ก่อนเปิด 30 นาที",
    category: "open",
    shift: ["s1"],
    icon: "OP",
    goal: "เตรียมร้านให้พร้อมขาย ระบบพร้อมใช้ สินค้าพร้อมโชว์ และพื้นที่พร้อมรับลูกค้า",
    caution: "ห้ามเปิดบริการถ้าเงินทอน POS QR Payment อินเทอร์เน็ต หรือสินค้ามูลค่าสูงยังไม่เรียบร้อย",
    sections: [
      {
        title: "เข้าร้านและเตรียมพื้นที่",
        tasks: [
          "เข้าร้านก่อนเวลาเปิดอย่างน้อย 30 นาที",
          "เปิดไฟ เปิดแอร์ เปิดระบบอินเทอร์เน็ต",
          "ตรวจความเรียบร้อยของหน้าร้าน",
          "เช็ดโต๊ะ เคาน์เตอร์ ชั้นวางสินค้า และพื้นที่เล่นการ์ด",
          "ตรวจว่าทางเดินไม่มีของวางเกะกะ",
          "ตรวจกล้องวงจรปิด ถ้ามี",
          "เปิดเพลงหรือบรรยากาศร้านตามมาตรฐานร้าน"
        ]
      },
      {
        title: "ตรวจความปลอดภัยและเงินทอน",
        tasks: [
          "เช็กประตู หน้าต่าง และกุญแจ",
          "ตรวจเงินทอนในลิ้นชัก",
          "ตรวจเครื่องคิดเงิน / POS / QR Payment",
          "ตรวจอุปกรณ์แพ็กของ เช่น ซองกันกระแทก กล่อง เทป สลีฟ Toploader",
          "ตรวจว่าของมีมูลค่าสูงอยู่ในตู้ล็อกเรียบร้อย"
        ]
      },
      {
        title: "เตรียมสินค้าและระบบขาย",
        tasks: [
          "เช็กสินค้าหน้าร้านว่าครบและจัดเรียงเรียบร้อย",
          "เติมสินค้าขายดี เช่น ซองการ์ด Booster Pack Sleeve Deck Box",
          "ตรวจตู้โชว์การ์ด Rare / Single Card / Graded Card",
          "เช็กป้ายราคาให้ตรงกับระบบ",
          "แยกสินค้า preorder, reserved, sold, pending payment ให้ชัดเจน",
          "เปิดเครื่อง POS หรือระบบบันทึกยอดขาย",
          "เปิดช่องทางแชต เช่น Facebook, LINE, Shopee, TikTok, Instagram",
          "เช็กข้อความค้าง ออเดอร์ค้าง ยอดโอนรอตรวจ และงานที่หัวหน้าฝากไว้"
        ]
      }
    ],
    checklist: [
      "เปิดระบบขาย / POS / QR Payment",
      "เปิดไฟ / แอร์ / อินเทอร์เน็ต",
      "เช็คความสะอาดร้าน",
      "ตรวจเงินสด",
      "ตอบแชทลูกค้า ค้างก่อน 12.00",
      "เติมสินค้าบนชั้น",
      "ติดราคา / นำสินค้าใหม่ออกขาย"
    ]
  },
  {
    id: "guild-chat-exp",
    title: "จัดการแชทและ Exp ค้าง",
    timeLabel: "หลังเปิดร้าน",
    category: "open",
    shift: ["s1", "s2"],
    icon: "GX",
    goal: "เคลียร์แชทลูกค้าที่ค้าง และอนุมัติ Exp / เควสต์ที่รออยู่บนเว็บกิลด์ ให้สมาชิกได้แต้มตรงรอบ",
    caution: "อย่าปล่อยคำขอ Exp ค้างข้ามวัน สมาชิกจะเสียแต้มของรอบนั้น",
    sections: [
      {
        title: "เคลียร์งานค้างบนเว็บกิลด์",
        tasks: [
          "เปิด https://guild.uplevelguild.com/admin",
          "ตอบแชทลูกค้าที่ค้างจากเมื่อวานให้หมด",
          "ตรวจและอนุมัติคำขอ Exp / เควสต์ที่รออยู่",
          "เช็ครายการที่ต้องให้เจ้าของร้านตัดสินใจ แล้วแจ้งต่อ"
        ]
      },
      {
        title: "ลูกค้าย้ายงาน / เลื่อนวัน / คูปองส่วนต่าง",
        tasks: [
          "ลูกค้ากดเปลี่ยนงานเองที่ guild.uplevelguild.com/my-events ได้ทุกกรณี: ไม่ว่างวันเดิม (เลือกเกมเดิมวันอื่น) / สมัครผิดเกม (เลือกเกมที่ถูก) / งานแพงกว่า (สแกน QR จ่ายส่วนต่าง แนบสลิป ยืนยัน) / งานถูกกว่า (ได้คูปองส่วนต่างทันที ดูที่ /vouchers) / ราคาเท่ากัน (กดยืนยันได้เลย)",
          "ต้องกดก่อนงานที่สมัครไว้เริ่ม และย้ายได้เฉพาะรายการที่ระบบยืนยันยอดแล้ว (ถ้าเพิ่งโอนให้รอสักครู่) ย้ายได้ไม่จำกัดครั้ง ไม่คืนเงินสด",
          "ระบบแจ้งเข้ากลุ่ม Telegram ทุกครั้งที่มีคนย้ายงาน — แอดมินต้องย้ายชื่อในบอร์ด/ชีตให้ตรงเองทันที",
          "คูปองส่วนต่าง: ลูกค้ากดใช้ที่ร้าน โชว์ QR ให้แอดมินสแกนที่ guild.uplevelguild.com/admin/voucher แล้วกดยืนยัน Redeem เพื่อลดราคาใน POS"
        ]
      }
    ],
    checklist: [
      "ตอบแชทค้างครบ",
      "อนุมัติ Exp / เควสต์ค้างครบ",
      "ย้ายชื่อในบอร์ด/ชีตให้ตรงกับที่ลูกค้าย้ายงานเอง (เช็คแจ้งเตือน Telegram)"
    ]
  },
  {
    id: "daytime-work",
    title: "จัดส่งสินค้า",
    timeLabel: "ระหว่างเปิดบริการ",
    category: "shipping",
    shift: ["s1", "s2"],
    icon: "DW",
    goal: "จัดการออเดอร์ที่ต้องจัดส่งให้ครบ ตั้งแต่ตรวจสินค้า แพ็ค นำส่ง และแจ้งเลข tracking ลูกค้า",
    caution: "ห้ามส่งของก่อนตรวจรายการ สภาพสินค้า ที่อยู่ และต้องลงเลข tracking ให้เรียบร้อยทุกออเดอร์",
    sections: [
      {
        title: "งานแพ็คและส่งของ",
        tasks: [
          "ตรวจสอบเช็คสินค้าที่ต้องจัดส่ง แยกตามช่องทาง Facebook, IG, Line group และ Shopee",
          "แพ็คสินค้าตามขั้นตอนให้ตรงรายการและป้องกันความเสียหาย",
          "จัดส่งสินค้าพร้อมเพิ่ม record เลข track",
          "แจ้งเลข tracking กับลูกค้า"
        ]
      }
    ],
    checklist: [
      "ตรวจสอบเช็คสินค้าที่ต้องจัดส่ง",
      "จำนวนออเดอร์ทั้งหมดที่ต้องส่ง",
      "แพ็คสินค้าตามขั้นตอน",
      "แจ้งเลข tracking กับลูกค้า"
    ]
  },
  {
    id: "stock-work",
    title: "Stock",
    timeLabel: "ระหว่างเปิดบริการ",
    category: "stock",
    shift: ["s1", "s2"],
    icon: "ST",
    goal: "ดึงผลการนับ Stock น้ำและขนมจาก StoreHub Stock Take ให้ตรงของจริง พร้อมสรุปรายการที่ต้องสั่งเพิ่ม",
    caution: "ข้อแรกจะ approve ได้เมื่อสถานะใน StoreHub Stock Take เป็น Completed และต้องมีหลักฐานรูปหรือแคปหน้าจอทุกครั้ง",
    sections: [
      {
        title: "Daily Stock น้ำ / ขนม",
        tasks: [
          "เปิด StoreHub Stock Take และเลือก session น้ำ/ขนมล่าสุด",
          "นับจำนวนจริงหน้าร้านและพื้นที่เก็บสำรอง",
          "ตรวจสถานะ Stock Take ให้เป็น Completed ก่อนส่งงาน",
          "สรุปรายวันสินค้าใกล้หมดจาก StoreHub Supply Needs เฉพาะชื่อสินค้าและจำนวนที่เหลือ",
          "แคปหน้าจอ StoreHub Stock Take หลังทำรายการเสร็จ",
          "สรุปรายการน้ำ/ขนมที่ต้องสั่งเพิ่ม"
        ]
      },
      {
        title: "เพิ่มสินค้าใน StoreHub",
        tasks: [
          "ค้นหาสินค้าใน StoreHub ก่อนเพิ่ม เพื่อป้องกันการสร้างสินค้าซ้ำ",
          "เพิ่มชื่อสินค้า หมวดหมู่ รุ่น/variant SKU หรือ barcode ราคา และต้นทุนถ้ามี",
          "เปิด track inventory สำหรับสินค้าที่ต้องนับจำนวนจริง",
          "ใส่จำนวนเริ่มต้นหลังตรวจนับของจริงแล้วเท่านั้น",
          "บันทึกและตรวจว่าสินค้าแสดงถูกหมวดในระบบ/POS"
        ]
      },
      {
        title: "รับสินค้าเข้า",
        tasks: [
          "ตรวจรายการสินค้ากับใบส่งของ supplier หรือรายการ transfer",
          "เช็กชื่อสินค้า SKU/barcode variant จำนวน และสภาพสินค้า",
          "แยกสินค้าผิดรายการ เสียหาย ของจอง และสินค้ามูลค่าสูงออกก่อนบันทึก",
          "เพิ่มจำนวนรับเข้าใน StoreHub ให้ตรง product และ outlet",
          "ติดป้ายราคา/หมวดหมู่ และจัดสินค้าเข้าชั้น ตู้โชว์ คลัง หรือกล่องล็อก"
        ]
      },
      {
        title: "นับ Stock / Stocktake",
        tasks: [
          "กำหนดขอบเขตการนับก่อนเริ่ม เช่น ทั้งร้าน หมวดหมู่ ชั้นวาง ตู้โชว์ ตู้การ์ดแพง หรือพื้นที่ของจอง",
          "หยุดเคลื่อนย้ายหรือขายสินค้าในพื้นที่ที่กำลังนับจนกว่าจะบันทึกหรือพักงานชัดเจน",
          "นับจำนวนจริงแยกตามสินค้า SKU/barcode และ variant",
          "เทียบจำนวนจริงกับจำนวนใน StoreHub",
          "นับซ้ำทุกรายการที่จำนวนไม่ตรงก่อนสรุปผล"
        ]
      },
      {
        title: "ตรวจผลต่างและรายงาน",
        tasks: [
          "บันทึกเหตุผลของผลต่าง เช่น ขายแล้วยังไม่ตัด รับเข้าแล้วยังไม่เพิ่ม เสียหาย วางผิดที่ ของจอง สูญหาย หรือ SKU ซ้ำ",
          "แจ้งหัวหน้าทันทีหากเป็นสินค้ามูลค่าสูงหรือผลต่างผิดปกติ",
          "ปรับจำนวนใน StoreHub หลังตรวจซ้ำและได้รับอนุมัติ",
          "ตรวจซ้ำว่าจำนวนใน StoreHub ชั้นวาง ตู้โชว์ และพื้นที่เก็บตรงกัน",
          "สรุปรายการใกล้หมด รายการต้องเติม และรายการที่ต้องติดตาม"
        ]
      }
    ],
    checklist: [
      "ดึงข้อมูลการนับจาก StoreHub Stock Take และ approve เมื่อสถานะ Completed",
      "นับจำนวนจริงหน้าร้านและห้อง Stock",
      "แจ้งเตือนสินค้าใกล้หมดจาก StoreHub Supply Needs — แนบรูปหน้าจอหรือสรุปชื่อและจำนวนที่เหลือ",
      "เติมสินค้าบนชั้น",
      "สรุปรายการน้ำ/ขนมที่ต้องสั่งเพิ่ม"
    ]
  },
  {
    id: "close-store",
    title: "ปิดร้าน",
    timeLabel: "1 ชั่วโมงก่อนปิดร้าน",
    category: "close",
    shift: ["s2"],
    icon: "CL",
    goal: "เคลียร์ออเดอร์ พื้นที่ สต๊อกสำคัญ ยอดขาย และล็อกร้านให้ครบก่อนออกจากร้าน",
    caution: "ยอดขาย เงินสด หลักฐานสลิป สินค้าแพง และรูปยืนยันปิดร้านต้องครบก่อนออกจากร้าน",
    sections: [
      {
        title: "เคลียร์ออเดอร์และหน้าร้าน",
        tasks: [
          "แพ็คออเดอร์ที่ค้าง",
          "แจ้งในกลุ่มแอดมินเพื่อส่งของในวันพรุ่งนี้",
          "แนบรูปแพ็คออเดอร์ที่ค้าง",
          "เก็บสินค้ากลับเข้าที่",
          "เก็บอุปกรณ์ ทำความสะอาดพื้นที่เล่น และส่งรูปหลักฐาน",
          "ตรวจของตกค้างของลูกค้า"
        ]
      },
      {
        title: "ตรวจสต๊อกสำคัญและสรุปยอด",
        tasks: [
          "ตรวจสินค้าแพงในตู้โชว์",
          "ตรวจสินค้าขายดีที่ใกล้หมด",
          "ตรวจสินค้าที่ถูกจอง",
          "บันทึกสินค้าที่ต้องเติม",
          "แจ้งหัวหน้าถ้ามีสินค้าเสียหายหรือสูญหาย",
          "สรุปยอดขายรวม แยกยอดขายตามช่องทาง และแยกวิธีชำระ",
          "ตรวจเงินทอนคงเหลือ",
          "บันทึกรายจ่ายประจำวัน",
          "แนบรูปหรือหลักฐานสลิปถ้าจำเป็น"
        ]
      },
      {
        title: "งานส่งต่อกะถัดไป",
        tasks: [
          "รวบรวมงานค้างและสิ่งที่กะเปิดร้านวันถัดไปต้องทำต่อ เช่น ออเดอร์ที่ต้องส่ง ของที่ลูกค้าฝากไว้ ของที่ต้องเติม และงานที่หัวหน้าฝาก",
          "สรุปงานส่งต่อให้กะเปิดร้านวันถัดไปเป็นข้อความ พร้อมระบุผู้รับผิดชอบถ้ามี",
          "ลงงานส่งต่อในหน้า งานส่งต่อ (Handoff) เพื่อให้กะถัดไปเห็นบน Dashboard",
          "ต้องสรุปงานส่งต่อให้เรียบร้อยก่อนออกจากร้าน"
        ]
      },
      {
        title: "รายงานหัวหน้าและล็อกร้าน",
        tasks: [
          "แจ้งสรุปประจำวันในกลุ่มแอดมิน",
          "รายงานปัญหาที่พบ ลูกค้าที่ต้องติดตาม และงานที่ต้องส่งต่อวันถัดไป",
          "ปิด POS หรือระบบขาย",
          "ปิดคอมพิวเตอร์ / เครื่องพิมพ์ / อุปกรณ์ไฟฟ้า",
          "ปิดไฟบางจุดตามมาตรฐานร้าน",
          "ปิดแอร์",
          "ตรวจประตูและหน้าต่าง",
          "ล็อกร้าน",
          "ส่งรูปหรือข้อความยืนยันปิดร้านให้หัวหน้า"
        ]
      }
    ],
    checklist: [
      "แพ็คออเดอร์ที่ค้าง",
      "เก็บอุปกรณ์ ทำความสะอาดพื้นที่เล่น",
      "ปิดยอดร้านและบันทึกเงินสด",
      "แจ้งสรุปประจำวันในกลุ่มแอดมิน",
      "สรุปงานส่งต่อให้กะเปิดร้านวันถัดไป",
      "ปิดระบบขาย / ปิดไฟ / ปิดแอร์",
      "ล็อกประตูและยืนยันปิดร้าน"
    ],
    example: "สรุปประจำวันที่ ___\nยอดขายรวม: ___ บาท\nหน้าร้าน: ___ บาท\nออนไลน์: ___ บาท\nออเดอร์ทั้งหมด: ___ รายการ\nสินค้าขายดี: ___\nสินค้าที่ต้องเติม: ___\nปัญหาที่พบ: ___\nงานส่งต่อพรุ่งนี้: ___"
  }
];

export const managerReviewItems = [
  "พนักงานทำ checklist ครบไหม",
  "ยอดขายตรงไหม",
  "ออเดอร์ค้างไหม",
  "สินค้าแพงครบไหม",
  "มีปัญหาอะไรต้อง follow up"
];

export function workflowChecklistTotal() {
  return cardStoreWorkflow.reduce((sum, phase) => sum + phase.checklist.length, 0);
}

// Built-in detail panels in the checklist UI (StoreHub Stock Take radios, refill list, ปิดร้าน cash
// photo, ฯลฯ) are written per phase. They used to be selected by an item's POSITION, but the owner
// can reorder / delete / move items at /admin/checklist-config, which shifts positions and pairs an
// item with the wrong panel (bug: "สรุปรายการที่ต้องสั่งเพิ่ม" showed the "เติมสินค้าบนชั้น" panel).
// This maps each phase's default item text → its panel slot, so the UI can bind panels to item
// IDENTITY instead of position — the same way `evidence`/`guides` follow the item text.
// Legacy/alternate wordings of built-in checklist items. When the owner saved a checklist
// override at /admin/checklist-config BEFORE a default item was reworded, their stored item keeps
// the OLD text. Panels are bound to item text IDENTITY (commit 1431f32), so without these aliases
// an old-text item resolves to NO panel — and the staff loses its input UI "แบบเดิม"
// (ticket KnaD1nJqHBumocwNRyor: สาขา bangkae kept the pre-ac5a497 "สินค้าใกล้หมด" wording, so the
// "แนบรูป/สรุป" panel disappeared). Each entry maps a legacy item text → its current default text,
// so the legacy text points at the same panel slot. Add a new line here whenever a default
// checklist item is reworded.
const BUILTIN_ITEM_ALIASES: Record<string, Record<string, string>> = {
  "stock-work": {
    // ac5a497 reworded item #2 (เพิ่มแนบรูปแทนพิมพ์ในข้อแจ้งเตือนสินค้าใกล้หมด)
    "สรุปรายวันสินค้าใกล้หมดจาก StoreHub Supply Needs เฉพาะชื่อและจำนวนที่เหลือ":
      "แจ้งเตือนสินค้าใกล้หมดจาก StoreHub Supply Needs — แนบรูปหน้าจอหรือสรุปชื่อและจำนวนที่เหลือ"
  }
};

const BUILTIN_DETAIL_INDEX: Record<string, Map<string, number>> = (() => {
  const map: Record<string, Map<string, number>> = {};
  for (const phase of cardStoreWorkflow) {
    const byText = new Map<string, number>();
    phase.checklist.forEach((item, index) => {
      const key = item.trim();
      if (!byText.has(key)) byText.set(key, index); // first occurrence wins
    });
    map[phase.id] = byText;
  }
  // Point each known legacy wording at the same slot as its current default text.
  for (const [phaseId, aliases] of Object.entries(BUILTIN_ITEM_ALIASES)) {
    const byText = map[phaseId];
    if (!byText) continue;
    for (const [legacy, current] of Object.entries(aliases)) {
      const slot = byText.get(current.trim());
      const key = legacy.trim();
      if (slot !== undefined && !byText.has(key)) byText.set(key, slot);
    }
  }
  return map;
})();

/** The built-in-panel slot for this item, or -1 when the item has no code panel (custom/renamed). */
export function builtinDetailIndex(phaseId: string, item: string): number {
  return BUILTIN_DETAIL_INDEX[phaseId]?.get(item.trim()) ?? -1;
}
