// สารบัญหน้าฝั่งเจ้าของ/แอดมิน — ที่เดียวที่บอกว่า "หน้าไหนอยู่หมวดไหน".
//
// เดิมเมนูบน (nav-links) กับการ์ดในหน้ารวมงานจัดการ (/admin) เขียนแยกกันสองชุด → หน้าใหม่
// มักโผล่แค่ที่เดียว (ตารางกิจกรรม/ของหาย/เป้าดอกไม้/ตรวจนับ Stock ไม่อยู่ในเมนูเลย) และชื่อหมวด
// ไม่ตรงกัน เจ้าของเลยหาไม่เจอว่าอะไรอยู่ไหน (แชมป์ 4 ต.ค. 2026). ตอนนี้ทั้งสองที่อ่านจากไฟล์นี้
// และมี test บังคับว่าทุกหน้าใต้ /admin ต้องอยู่ในสารบัญ.
//
// จัดหมวดตาม "มาทำอะไร" ไม่ใช่ตามระบบหลังบ้าน.

export type SiteLink = {
  href: string;
  label: string;
  /** หนึ่งบรรทัด: กดแล้วได้อะไร */
  detail: string;
  /** เห็นเฉพาะเจ้าของ (isOwner) */
  ownerOnly?: boolean;
  /** เห็นเฉพาะคนที่เปิด/ปิดสิทธิ์เข้าระบบได้ (canManageStaffAccounts) */
  staffAdminOnly?: boolean;
  /** คำค้นเพิ่ม — ให้ช่องค้นหาเจอแม้พิมพ์คนละคำ */
  keywords?: string;
};

export type SiteSection = { key: string; label: string; hint: string; links: SiteLink[] };

export const ADMIN_HOME: SiteLink = {
  href: "/admin",
  label: "หน้าหลักเจ้าของ",
  detail: "เรื่องที่ต้องตามวันนี้ + ทุกเมนูในที่เดียว"
};

export const adminSections: SiteSection[] = [
  {
    key: "today",
    label: "วันนี้",
    hint: "เปิดดูทุกวัน",
    links: [
      { href: "/admin/team-targets", label: "เป้าทีมและกองทุน", detail: "ตั้งเป้ารายเดือนและดูความคืบหน้าทีม", ownerOnly: true },
      { href: "/admin/event-attendance", label: "คนเข้ากิจกรรม", detail: "ปฏิทินรายวัน · รวมรายสัปดาห์ · เฉลี่ย · ผ่านเป้าหรือยัง", keywords: "อีเวนต์ event ยิม gym ผู้เล่น คนเข้า สลิป รอตรวจ" },
      { href: "/admin/ops", label: "ดูงานรายคน", detail: "ใครทำอะไรไปแล้ว งานค้าง ปัญหาที่ต้องตาม แยกสาขา", keywords: "สรุปทั้งร้าน ops" },
      { href: "/admin/task-review", label: "ตรวจงานที่มอบหมาย", detail: "แยกสาขา · ทีม · พนักงาน → แฟ้มรายเดือน · คอมเมนต์ + ให้คะแนน", keywords: "แฟ้มงาน ตรวจ คะแนน" },
      { href: "/admin/task-review/gold-photos", label: "ตรวจงานลูกค้า Gold+ (รวมรูป)", detail: "ใครได้รูปแล้ว ใครทักแล้ว ใครไม่สะดวก ใครยังไม่ทัก · อ่านอย่างเดียว", keywords: "gold แรงค์ รูป ลูกค้า" },
      { href: "/manager-review", label: "ตรวจงานที่ส่งมา", detail: "งานที่พนักงานกดส่งตรวจ พร้อมรูป/หลักฐาน", keywords: "รีวิว review" },
      { href: "/admin/closing", label: "ปิดยอด 2 สาขา", detail: "เงินสดแต่ละสาขา · K SHOP รวมเทียบยอดธนาคาร", keywords: "เงิน ยอดขาย kshop" }
    ]
  },
  {
    key: "plan",
    label: "ตาราง",
    hint: "ใครอยู่ไหน จัดอะไร",
    links: [
      { href: "/admin/leave", label: "สิทธิ์วันลา", detail: "ดูวันลาและตั้งสิทธิ์รายตำแหน่ง" },
      { href: "/admin/schedule", label: "ตารางกะ", detail: "วางกะรายเดือนทั้ง 2 สาขา · เทียบเวลาเข้างานจริง", keywords: "กะ เข้างาน ลา" },
      {
        href: "/admin/activities",
        label: "ตารางกิจกรรม 2 สาขา",
        detail: "วันไหนจัดเกมอะไร สาขาไหน + ใครเข้ากะ",
        ownerOnly: true,
        keywords: "event weekly ทัวร์ pokemon lorcana"
      },
      { href: "/admin/calendar", label: "ปฏิทินสั่งงาน", detail: "ทั้งเดือน วันไหนมีงาน/กิจกรรมอะไร กดวันแล้วสั่งงานได้", keywords: "calendar" },
      {
        href: "/card-prices/events",
        label: "งานแข่งร้านอื่น",
        detail: "งานที่ร้านอื่นประกาศในกลุ่ม FB · ค่าสมัคร ที่นั่ง รางวัล · วันไหนชนกับงานเรา",
        keywords: "คู่แข่ง competitor ทัวร์ event pokemon lorcana riftbound fb"
      }
    ]
  },
  {
    key: "assign",
    label: "สั่งงาน",
    hint: "ให้พนักงานทำ",
    links: [
      { href: "/influencers", label: "อินฟลูเอนเซอร์", detail: "ติดตามช่อง · สถานะการทัก · เรท · ประวัติ", keywords: "influencer มุก GO พันธมิตร" },
      { href: "/admin/posters", label: "ทำโพสเตอร์", detail: "สั่งงานโพส · ดูทุกขั้น · สั่งแก้ · ผ่านแล้วเป็นเทมเพลต", staffAdminOnly: true, keywords: "poster โปสเตอร์ dojo สายพาน เทมเพลต template" },
      { href: "/admin/posters/guide", label: "คู่มือทำโพสเตอร์", detail: "อ่านก่อนใช้ครั้งแรก · วิธีสั่งงาน สั่งแก้ ใช้เทมเพลต", staffAdminOnly: true, keywords: "คู่มือ poster โปสเตอร์ วิธีใช้" },
      { href: "/admin/dojo", label: "รีวิวโปสเตอร์", detail: "เทียบภาพอ้างอิง · ผ่าน / ให้แก้ / ไม่เอา", staffAdminOnly: true, keywords: "dojo โปสเตอร์ poster รีวิว" },
      { href: "/admin/tasks", label: "งานประจำ", detail: "งานรายวัน/สัปดาห์/เดือน ลงวันไหน กะไหน ส่งแบบไหน", keywords: "daily weekly monthly routine" },
      { href: "/admin/projects", label: "มอบหมายงานเดี่ยว/กลุ่ม", detail: "งานวันเดียวหรือหลายวัน ใครทำ ดูความคืบหน้าเป็น %", keywords: "โปรเจกต์ project" },
      { href: "/admin/stock-runs", label: "สั่งตรวจนับ Stock", detail: "มอบหมาย + ตรวจรับการนับ อุปกรณ์/Sleeve และ Single card", keywords: "นับของ สต็อก" },
      { href: "/admin/assign", label: "มอบหมายงานรายวัน (แบบเดิม)", detail: "ระบบเก่าที่ผูก KPI — งานใหม่ใช้ 'มอบหมายงานเดี่ยว/กลุ่ม'", keywords: "assign" },
      { href: "/admin/meeting-notes", label: "บันทึกการประชุม", detail: "หัวข้อ วันที่ รายละเอียด · ดูว่าพนักงานคนไหนรับทราบแล้วบ้าง", keywords: "ประชุม meeting townhall รับทราบ" }
    ]
  },
  {
    key: "score",
    label: "คะแนน & เงิน",
    hint: "KPI เงินเดือน ของหาย",
    links: [
      { href: "/admin/big-deal", label: "ตรวจ Big Deal", detail: "ตรวจและอนุมัติโบนัสดีล" },
      { href: "/admin/performance-score", label: "คะแนนพนักงาน", detail: "KPI 5 หมวด · incentive · เหตุผลที่หักรายวัน", keywords: "kpi เงินเดือน" },
      { href: "/admin/stock-check", label: "ลงผลนับ Stock", detail: "ผลนับของวันนั้น ตรง / ไม่ตรง / ไม่ได้นับ (มีผลกับคะแนน)", keywords: "สต็อก" },
      { href: "/admin/mistakes", label: "บันทึกความผิด SOP (KPI ใหม่)", detail: "ค1 · รหัสงาน ระดับ สาขา · นับ 3 เดือน · พนักงานโต้แย้งได้ 3 วัน (ยังไม่ผูกเงินเดือน)", keywords: "ค1 ความผิด หักคะแนน โต้แย้ง kpi ใหม่ mistake" },
      { href: "/admin/teach-log", label: "สรุปการสอนเกม", detail: "สรุปรายเดือน + ใส่คะแนนสอนเกมแทนพนักงาน", ownerOnly: true, keywords: "สอนเกม teach ใส่คะแนน ใส่แทน" },
      { href: "/admin/kpi-v2-targets", label: "เป้าหมาย KPI รายคน", detail: "ตั้งเป้ารายเดือน", ownerOnly: true, keywords: "kpi เป้าหมาย" },
      { href: "/admin/scores", label: "ภาพรวมคะแนนทั้งทีม (กดเจาะได้ทุกชั้น)", detail: "เป้าส่วนรวมของร้าน + คะแนนทุกหมวดของทุกคนในหน้าเดียว กดที่คนหรือตัวเลขเพื่อดูลึกลงไปถึงรายการต้นทาง", ownerOnly: true, keywords: "ภาพรวม คะแนน ทีม dashboard เป้ารวม ยอดขาย คนเข้ากิจกรรม kpi รายคน เจาะ overview scores" },
      { href: "/admin/staff-record", label: "ผลงานรายคน (ทุกคะแนน + ที่มา)", detail: "เลือกพนักงาน 1 คน เห็นคะแนนสอบทุกครั้ง สกิล KPI ความผิด งานที่มอบหมาย ว่าได้จากไหนเท่าไร", ownerOnly: true, keywords: "ผลงาน คะแนนสอบ ประวัติ รายคน ตรวจสอบ ที่มา บูม exam score record" },
      { href: "/admin/sales-breakdown", label: "ยอดขายรายคน (ใครขายอะไร วันไหน)", detail: "ยอดขายสินค้าแตกรายคน รายวัน รายสินค้า + เป้าของแต่ละคนคิดจากกะไหนเท่าไร", ownerOnly: true, keywords: "ยอดขาย เป้า แตกยอด รายวัน สินค้า sales target breakdown" },
      { href: "/admin/kpi-v2", label: "คะแนน KPI รายเดือน", detail: "คะแนนรายหมวดและตำแหน่งพนักงาน", keywords: "kpi คะแนน รายเดือน" },
      { href: "/admin/peer-review", label: "ผลประเมิน 360 (KPI ใหม่)", detail: "ค2 · คะแนนทีมเวิร์กรายเดือน ใครประเมินใคร ตัวอย่างที่เขียน", keywords: "360 ทีมเวิร์ก เพื่อนประเมิน peer kpi ใหม่" },
      { href: "/admin/staff-eval", label: "แบบประเมินพนักงาน PT / FT (ร่าง)", detail: "ผลงานเดือนนี้ 100 คะแนน + สกิลติดตัวทีละข้อย่อย · บอกขั้นต่อไปที่ต้องฝึก (ไม่ผูก KPI)", keywords: "ประเมิน แบบประเมิน rubric part-time full-time พาร์ทไทม์ สกิล evaluation" },
      { href: "/admin/plan-exam", label: "โจทย์สอบวางแผนสินค้า (ข้อมูลจริง)", detail: "ดึงยอดขาย 8 สัปดาห์ + สต็อกสาขาจาก StoreHub · ใบสั่งของ 10 รายการ + นับของจริงเทียบระบบ · มีเฉลย", keywords: "วางแผนสินค้า สั่งของ สต็อก นับของ โจทย์ สอบ plan order stock" },
      { href: "/admin/exam-bank", label: "คลังข้อสอบพนักงาน", detail: "แก้ข้อสอบร่วมกัน · แก้เอง หรือให้ AI เขียนให้อ่านง่าย ปรับช้อยส์ ทำข้อใหม่ · คัดลอกชุดไปใช้", keywords: "ข้อสอบ คลังข้อสอบ exam quiz แบบทดสอบ question bank สอบพนักงาน" },
      { href: "/admin/exam-sets", label: "ชุดข้อสอบออนไลน์ + ตรวจ", detail: "สุ่มข้อจากคลังเป็นชุด เลือกคนสอบ · ดูใครทำถึงไหน · ตรวจข้ออธิบาย (AI เสนอคะแนนได้) · ประกาศผล", keywords: "ข้อสอบออนไลน์ ชุดข้อสอบ สอบ ตรวจข้อสอบ exam set grading online test" },
      { href: "/admin/checklist-audit", label: "สุ่มตรวจ Checklist", detail: "ติ๊กว่าทำแต่ไม่ได้ทำ — หัก 10 คะแนน + ธง coach", keywords: "audit" },
      { href: "/admin/payroll", label: "เงินเดือนพนักงาน", detail: "ประจำ / พาร์ทไทม์ · OT · ปรับบวก-ลบพร้อมเหตุผล · เลิกหักตามคะแนนตั้งแต่ พ.ย. 2569", ownerOnly: true, keywords: "payroll เงินเดือน ค่าแรง ot โอที" },
      { href: "/admin/man-hours", label: "ภาระงานพนักงาน (man-hour)", detail: "แต่ละงานใช้กี่นาที · ทำครบแล้วว่างไหม หนักไหม รายคน/รายวัน", ownerOnly: true, keywords: "man hour ชั่วโมงงาน เวลาว่าง งานหนัก workload" },
      { href: "/admin/stock-loss", label: "ของหาย น้ำ/ขนม", detail: "มูลค่าของที่หายรายรอบ · จุดที่ควรตาม", ownerOnly: true, keywords: "สต็อกหาย loss" },
      { href: "/admin/line-bot", label: "ผู้ช่วยไลน์ (บอท)", detail: "บอทตอบอะไรไปบ้าง ตอบเร็วแค่ไหน · เตือนแล้วส่งทันไหม", ownerOnly: true, keywords: "line ไลน์ bot golden baby เตือน" },
      { href: "/admin/flower-target", label: "เป้าดอกไม้", detail: "เป้าดอกไม้แต่ละคน · รางวัล · อันดับเดือนนี้", ownerOnly: true, keywords: "ทิป flower" },
      { href: "/admin/kpi-rules", label: "กติกาให้คะแนน", detail: "ดูวิธีบวก/หักคะแนนทั้งหมด · เจ้าของปรับเรตได้", keywords: "เกณฑ์ kpi" }
    ]
  },
  {
    key: "people",
    label: "พนักงาน",
    hint: "บัญชี เอกสาร",
    links: [
      { href: "/admin/staff", label: "จัดการพนักงาน", detail: "เพิ่ม/แก้/ปิดบัญชี · อีเมล login · รหัส · ชื่อใน StoreHub", staffAdminOnly: true, keywords: "บัญชี account" },
      { href: "/admin/staff-documents", label: "เอกสารพนักงาน", detail: "ประกันสังคม + บัญชีเงินเดือน ใครส่งแล้วบ้าง", keywords: "ประกันสังคม" },
      { href: "/admin/staff-view", label: "ดูในมุมมองพนักงาน", detail: "เปิดเว็บแบบที่พนักงานคนนั้นเห็น (ดูอย่างเดียว)", keywords: "impersonate view as" }
    ]
  },
  {
    key: "setup",
    label: "ตั้งค่า",
    hint: "นานๆ แก้ที",
    links: [
      { href: "/admin/checklist-config", label: "แก้ Checklist", detail: "รายการ Daily / Weekly / Monthly · เวลาส่ง · ลำดับ · กะ", keywords: "เช็คลิสต์" },
      { href: "/admin/manual-config", label: "แก้คู่มืองาน", detail: "ขั้นตอน วัตถุประสงค์ ข้อควรระวัง ที่พนักงานอ่าน", keywords: "sop manual" }
    ]
  }
];

/** หน้าที่พนักงานใช้ — เจ้าของเปิดดูได้ แต่รวมไว้หมวดเดียว ไม่ปนกับเมนูจัดการ */
export const staffPagesSection: SiteSection = {
  key: "staff-pages",
  label: "หน้าพนักงาน",
  hint: "หน้าที่พนักงานใช้ทุกวัน",
  links: [
    { href: "/", label: "หน้าหลักพนักงาน", detail: "หน้าแรกที่พนักงานเห็นตอนเข้ากะ" },
    { href: "/tasks", label: "งานวันนี้", detail: "งานประจำที่ขึ้นวันนี้" },
    { href: "/checklist", label: "เช็คลิสต์", detail: "เช็คลิสต์เปิด-ปิดร้านรายวัน" },
    { href: "/closing", label: "ปิดยอด (พนักงาน)", detail: "หน้าที่พนักงานกรอกยอดปิดร้าน" },
    { href: "/orders", label: "ออเดอร์ลูกค้า", detail: "ทุกช่องทาง: ค้นเบอร์ จ่าย/ส่ง/รับของหรือยัง" },
    { href: "/parcels", label: "พัสดุการ์ด", detail: "รับพัสดุ + รูป/วิดีโอแกะกล่อง" },
    { href: "/supplies", label: "ของที่ต้องสั่ง", detail: "รายการของใกล้หมดจาก StoreHub" },
    { href: "/card-prices", label: "ราคากลางการ์ด + สเกาต์", detail: "ราคาจากกลุ่มซื้อขาย FB · ทักท้วง · ตั้งจับตาการ์ด", keywords: "ราคา การ์ด scout สเกาต์ fb pokemon lorcana riftbound" },
    { href: "/schedule", label: "ตารางกะ (พนักงาน)", detail: "ตารางกะแบบที่พนักงานเห็น" },
    { href: "/my-tasks", label: "แจ้งเตือนงาน", detail: "งานที่มอบหมายที่น้องยังไม่ได้ส่ง" },
    { href: "/my-tasks/file", label: "แฟ้มงาน", detail: "งานของน้องแยกเดือน เขียว/แดง" },
    { href: "/work-guide", label: "คู่มืองานของฉัน", detail: "งานพื้นฐานและเกณฑ์สกิล" },
    { href: "/leave-request", label: "ขอวันหยุด", detail: "พนักงานขอวันหยุดประจำปี ล่วงหน้า 1 เดือน" },
    { href: "/meeting-notes", label: "บันทึกการประชุม", detail: "อ่านเรื่องที่ประชุมกันไว้ · กดรับทราบ", keywords: "ประชุม meeting" },
    { href: "/gym-online-test", label: "คู่มือลอง Gym Online", detail: "ทีมงานลอง Gym Online ใน Duel ทีละขั้น ติ๊กสิ่งที่ลองแล้ว · ปุ่มแจ้งบัค", keywords: "gym online duel ทดลอง ทดสอบ คู่มือ discord แจ้งบัค" },
    { href: "/townhall", label: "สไลด์ Townhall", detail: "สไลด์ประชุมทีม เลื่อนดูในเว็บได้เลย · ตั้งค่าที่ sop_config/townhall" },
    { href: "/training", label: "คู่มืองาน", detail: "คู่มือที่พนักงานอ่าน" },
    { href: "/my-plan-exam", label: "โจทย์วางแผนสินค้า (พนักงาน)", detail: "หน้าที่พนักงานทำโจทย์วางแผนสินค้าที่แอดมินมอบให้ · ไม่เห็นเฉลย กดส่งเอง", keywords: "วางแผนสินค้า สั่งของ นับของ โจทย์ สอบ" },
    { href: "/exam", label: "ข้อสอบออนไลน์ (พนักงาน)", detail: "หน้าที่พนักงานทำข้อสอบบนมือถือ + ดูผลเมื่อประกาศ", keywords: "ข้อสอบ สอบ exam" },
    { href: "/flowers", label: "ดอกไม้", detail: "สวนดอกไม้ของทีม" },
    { href: "/teach-log", label: "บันทึกสอนเกม", detail: "บันทึกการสอนลูกค้า" },
    { href: "/peer-review", label: "ประเมินเพื่อนร่วมกะ (360)", detail: "พนักงานประเมินเพื่อนที่ทำกะเดียวกันทุกเดือน 6 ข้อ" },
    { href: "/my-record", label: "คะแนนทั้งหมดของฉัน (พนักงาน)", detail: "พนักงานดูคะแนนสอบ สกิล KPI ความผิด งานที่มอบหมาย ของตัวเองแบบสด พร้อมที่มา", keywords: "ผลงาน คะแนน ของฉัน real time record" },
    { href: "/my-kpi", label: "คะแนน KPI ของฉัน", detail: "คะแนนรายเดือนและหมวดที่ยังไม่มีข้อมูล" },
    { href: "/big-deal", label: "บันทึก Big Deal", detail: "บันทึกดีลและดูสถานะโบนัส" },
    { href: "/mistakes", label: "บันทึกความผิดของฉัน", detail: "พนักงานเห็นบันทึก ค1 ของตัวเอง + โต้แย้งใน 3 วัน" }
  ]
};

export type SiteViewer = { owner: boolean; staffAdmin: boolean };

export function visibleLink(link: SiteLink, viewer: SiteViewer): boolean {
  if (link.ownerOnly && !viewer.owner) return false;
  if (link.staffAdminOnly && !viewer.staffAdmin) return false;
  return true;
}

/** หมวดของแอดมิน ตัดหน้าที่คนนี้ไม่มีสิทธิ์ออก (หมวดว่างก็ตัดทิ้ง) */
export function adminSectionsFor(viewer: SiteViewer): SiteSection[] {
  return adminSections
    .map((section) => ({ ...section, links: section.links.filter((link) => visibleLink(link, viewer)) }))
    .filter((section) => section.links.length > 0);
}
