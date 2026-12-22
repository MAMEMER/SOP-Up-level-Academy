// แบบประเมินพนักงาน ชั่วคราว / ประจำ — เกณฑ์ทั้งหมดอยู่ในไฟล์นี้ไฟล์เดียว
// แก้ข้อความ เพิ่ม/ลบข้อ หรือเปลี่ยนเป้า ได้ที่นี่โดยไม่ต้องแตะหน้าเว็บ.
//
// โครง: ใบ 1 "ผลงานเดือนนี้" เต็ม 100 (ส่วน ก ตัวเลขจากระบบ 50 + ส่วน ข สุ่มดูหน้าร้าน 50
// + ข้อตัดสินความซื่อสัตย์) · ใบ 2 "สกิลติดตัว" = matrix 1–4 ทีละข้อย่อย จาก
// artifact "สกิลกับงานประจำ" (7 พ.ย. 69). ไม่ผูก KPI / เงินเดือน.
//
// ⚠️ id ของทุกข้อถูกเก็บในผลประเมินที่บันทึกไว้แล้ว — เปลี่ยนข้อความได้ แต่อย่าเปลี่ยน id
// และอย่าสลับลำดับข้อย่อยของสกิล (คะแนนเก็บตามลำดับ) ถ้าจะเพิ่มข้อย่อยให้ต่อท้าย.

export type EvalPosition = "pt" | "ft";

/** ส่วน ก — เลือก 1 ช่อง ช่องแรก = 4 คะแนน ไล่ลงไปจนช่องสุดท้าย = 0 */
export type SystemItem = { id: string; pos: EvalPosition[]; title: string; source: string; unit: string; options: string[]; allowNA?: boolean };
/** ส่วน ข — ติ๊ก 4 ข้อ ข้อละ 1 คะแนน */
export type ObserveItem = { id: string; pos: EvalPosition[]; title: string; checks: string[]; allowNA?: boolean };
export type SkillCriterion = { name: string; how: string; levels: [string, string, string, string] };
export type Skill = { id: string; name: string; group: SkillGroup; exam: string; criteria: SkillCriterion[] };
export type SkillGroup = "sell" | "game" | "event" | "grade" | "art" | "plan";

const PCT = ["98% ขึ้นไป", "95–97%", "90–94%", "80–89%", "ต่ำกว่า 80%"];
const ONTIME = ["100%", "90–99%", "80–89%", "60–79%", "ต่ำกว่า 60%"];

export const systemItems: SystemItem[] = [
  { id: "att", pos: ["pt", "ft"], title: "มาทำงานตรงเวลา", source: "SOP · เข้างาน", unit: "นับครั้งที่สาย หรือไม่ได้ลงเวลา ในเดือน", options: ["0 ครั้ง", "1 ครั้ง", "2–3 ครั้ง", "4–5 ครั้ง", "6 ครั้งขึ้นไป"] },
  { id: "chk", pos: ["pt", "ft"], title: "เช็คลิสต์เปิด-ปิดร้าน", source: "SOP · เช็คลิสต์", unit: "% หัวข้อที่ส่งครบและตรงเวลา", options: PCT },
  { id: "stock", pos: ["pt", "ft"], title: "นับสต็อก", source: "SOP · นับสต็อก", unit: "รอบที่ไม่ได้นับหรือนับช้า + ส่วนต่างที่หาสาเหตุไม่ได้ รวมกัน", options: ["0", "1", "2", "3", "4 ขึ้นไป"], allowNA: true },
  { id: "work", pos: ["pt", "ft"], title: "งานที่ได้รับมอบหมาย", source: "SOP · งานมอบหมาย", unit: "% งานที่เสร็จทันกำหนด", options: ONTIME, allowNA: true },
  { id: "svc", pos: ["pt", "ft"], title: "เสียงลูกค้า", source: "เสียงจากสมาชิก · ดอกไม้ / ใบไม้แห้ง", unit: "เรื่องร้องเรียนที่หัวหน้ายืนยันแล้ว", options: ["0 เรื่อง และได้คำชมหรือดอกไม้", "0 เรื่อง", "1 เรื่อง แก้ได้ทันที", "1 เรื่อง ซ้ำหรือรุนแรง", "2 เรื่องขึ้นไป"] },
  { id: "online", pos: ["ft"], title: "ออเดอร์ออนไลน์", source: "SOP · /orders", unit: "% ออเดอร์ที่ส่งและแจ้ง tracking ภายในกำหนด", options: PCT, allowNA: true },
  { id: "event", pos: ["ft"], title: "ปิดงานอีเวนต์", source: "SOP · Weekly Event", unit: "% อีเวนต์ที่ส่งผลและรายงานผู้ผลิตภายในวันจัด", options: ONTIME, allowNA: true }
];

export const observeItems: ObserveItem[] = [
  { id: "greet", pos: ["pt", "ft"], title: "ต้อนรับลูกค้า", checks: ["ทักภายใน 10 วินาทีที่ลูกค้าเดินเข้าร้าน", "ไม่ก้มเล่นมือถือตอนมีลูกค้าในร้าน", "ถามก่อนเสนอของ ว่าหาอะไรหรือเล่นเกมไหน", "กล่าวลาและชวนมาเล่นอีเวนต์ครั้งหน้า"] },
  { id: "cash", pos: ["pt", "ft"], title: "คิดเงินและออกบิล", checks: ["บิลติดหมวดสินค้าและรหัสผู้เล่น", "ทวนยอดให้ลูกค้าฟังก่อนรับเงิน", "QR ที่ส่งให้ลูกค้ายอดตรงกับบิล", "ส่งของครบและแจ้งช่องทางรับใบเสร็จ"] },
  { id: "floor", pos: ["pt", "ft"], title: "หน้าร้านพร้อมขาย", checks: ["เคาน์เตอร์ไม่มีของส่วนตัววาง", "ชั้นขายไม่มีช่องว่าง เติมของแล้ว", "ทุกชิ้นที่เห็นมีป้ายราคา", "โต๊ะเล่นเก็บเรียบร้อยภายใน 5 นาทีหลังลูกค้าลุก"] },
  { id: "play", pos: ["pt", "ft"], title: "ดูแลโซนเล่นและอีเวนต์", checks: ["เช็คอินผู้เล่นในระบบครบทุกคน", "ประกาศเวลาเริ่มและเวลาหมดรอบ", "ตอบกติกาพื้นฐานได้ หรือเรียกคนที่รู้ภายใน 1 นาที", "เก็บโต๊ะและอุปกรณ์ครบหลังจบงาน"] },
  { id: "hand", pos: ["pt", "ft"], title: "ส่งต่อกะ", checks: ["เขียนบันทึกส่งกะก่อนออก", "แจ้งออเดอร์หรืองานค้างครบ", "นับเงินลิ้นชักต่อหน้าคนรับกะ", "ไม่ออกก่อนคนรับกะมาถึง"] },
  { id: "pack", pos: ["ft"], title: "แพ็คออเดอร์ออนไลน์", checks: ["การ์ดเดี่ยวใส่ sleeve และ toploader", "ห่อกันกระแทก กล่องไม่ขยับเมื่อเขย่า", "ถ่ายรูปของในกล่องก่อนปิด", "แปะใบปะหน้าและบันทึกเลขพัสดุวันเดียวกัน"], allowNA: true },
  { id: "lead", pos: ["ft"], title: "ดูแลน้องในกะ", checks: ["แบ่งงานให้น้องตั้งแต่ต้นกะ", "ตรวจเช็คลิสต์ที่น้องส่งก่อนจบกะ", "เข้าช่วยเมื่อคิวจ่ายเงินเกิน 3 คน", "บอกน้องทันทีเมื่อเห็นทำผิด พร้อมวิธีที่ถูก"], allowNA: true }
];

const TICK4: [string, string, string, string] = ["ผ่าน 0–1 ข้อ", "ผ่าน 2 ข้อ", "ผ่าน 3 ข้อ", "ผ่านครบ 4 ข้อ"];
const c = (name: string, how: string, levels: [string, string, string, string]): SkillCriterion => ({ name, how, levels });

const gameExam = "สถานการณ์กติกา 10 ข้อ · คำถามเรื่องล่าสุด 5 ข้อ · จัดเด็คตามงบ · สอนมือใหม่ตัวจริงให้เล่นจบ 1 เกม";
const gameCriteria: SkillCriterion[] = [
  c("ตัดสินกติกา", "ตอบถูกกี่ข้อจาก 10", ["ต่ำกว่า 6 ข้อ", "6–7 ข้อ", "8–9 ข้อ", "10 ข้อ"]),
  c("อ้างเหตุผล", "อ้างกฎหรือข้อความบนการ์ดได้ถูกกี่ข้อจาก 10", ["ต่ำกว่า 5 ข้อ", "5–6 ข้อ", "7–8 ข้อ", "9 ข้อขึ้นไป"]),
  c("เรื่องล่าสุด", "การ์ดแบน ฟอร์แมต เซ็ตใหม่ ถูกกี่ข้อจาก 5", ["ไม่เกิน 2 ข้อ", "3 ข้อ", "4 ข้อ", "5 ข้อ"]),
  c("สอนมือใหม่", "นับนาทีจนมือใหม่เล่นจบ 1 เกม", ["ไม่จบใน 45 นาที", "ไม่เกิน 45 นาที", "ไม่เกิน 30 นาที", "ไม่เกิน 30 นาที และเกมที่ 2 มือใหม่เล่นเองได้"]),
  c("จัดเด็คตามงบ", "ติ๊ก 4 ข้อ: ถูกกติกาฟอร์แมต · อยู่ในงบ · ใช้ของที่ร้านมีอย่างน้อย 70% · อธิบายแผนการเล่นได้", TICK4)
];

export const skills: Skill[] = [
  {
    id: "sell", name: "การขายและดูแลลูกค้า", group: "sell",
    exam: "ผู้ประเมินเล่นเป็นลูกค้า 3 บท บทละไม่เกิน 5 นาที: มือใหม่งบ 500 · สายแข่งหาการ์ดเมต้า · ลูกค้าไม่พอใจเพราะของหมด",
    criteria: [
      c("ถามความต้องการ", "นับคำถามก่อนเสนอของ เช่น เล่นเกมอะไร งบเท่าไหร่ ซื้อให้ใคร", ["เสนอของเลยโดยไม่ถาม", "ถาม 1–2 คำถาม", "ถามอย่างน้อย 3 คำถามทุกบท", "ถาม 3 คำถามขึ้นไปทุกบท และทวนความต้องการก่อนเสนอ"]),
      c("เสนอตรงงบ", "ของที่เสนออยู่ในงบที่ลูกค้าบอกกี่บท", ["เกินงบอย่างน้อย 1 บท", "อยู่ในงบ 2 จาก 3 บท", "อยู่ในงบครบ 3 บท", "อยู่ในงบครบ และเสนอ 2 ทางเลือกราคาต่างกัน"]),
      c("ข้อมูลสินค้าถูก", "นับจุดผิด: ราคา ของในสต็อก ของในกล่อง ชื่อเซ็ต", ["ผิดตั้งแต่ 2 จุด", "ผิด 1 จุด", "ไม่ผิดเลย", "ไม่ผิด และบอกความต่างของ 2 ตัวที่เสนอได้"]),
      c("ปิดการขาย", "นับบทที่ลูกค้าตกลงซื้อ", ["ไม่ได้เลย", "ได้ 1 บท", "ได้ 2 บท", "ได้ 3 บท และเสนอของเสริมอย่างน้อย 1 บท"]),
      c("รับมือลูกค้าไม่พอใจ", "บทที่ 3 ติ๊ก 4 ข้อ: ไม่เถียงหรือโทษคนอื่น · ขอโทษและทวนปัญหา · เสนอทางออก · จดช่องทางติดต่อกลับ", TICK4)
    ]
  },
  { id: "game-pkm", name: "ความรู้เกม · Pokémon TCG", group: "game", exam: gameExam, criteria: gameCriteria },
  { id: "game-lor", name: "ความรู้เกม · Lorcana", group: "game", exam: gameExam, criteria: gameCriteria },
  { id: "game-rb", name: "ความรู้เกม · Riftbound", group: "game", exam: gameExam, criteria: gameCriteria },
  {
    id: "event", name: "ดำเนินอีเวนต์", group: "event",
    exam: "จำลองเหตุหน้างาน 4 ข้อ: คนมาเกินที่ · แพร์ริ่งผิด · ผู้เล่นมีปัญหากัน · ระบบล่ม แล้วผู้ประเมินนั่งดูอีเวนต์จริงที่น้องคุมเอง 1 ครั้ง",
    criteria: [
      c("แก้เหตุจำลอง", "แก้ถูกตามคู่มือกี่ข้อจาก 4", ["ไม่เกิน 1 ข้อ", "2 ข้อ", "3 ข้อ", "4 ข้อ"]),
      c("คุมเวลา", "อีเวนต์จริง รวมเวลาที่ช้ากว่ากำหนดทุกรอบ", ["เกิน 30 นาที", "ไม่เกิน 30 นาที", "ไม่เกิน 15 นาที", "ไม่เกิน 5 นาที"]),
      c("สื่อสารกับผู้เล่น", "ติ๊ก 4 ข้อ: ประกาศโครงและกติกาก่อนเริ่ม · เตือนก่อนหมดเวลารอบ · ประกาศแพร์ริ่งทุกรอบ · ประกาศผลและรางวัลตอนจบ", TICK4),
      c("ผลแข่งถูกต้อง", "นับผลที่ต้องแก้ย้อนหลัง", ["ตั้งแต่ 2 ครั้ง", "1 ครั้ง", "ไม่มี", "ไม่มี และไม่มีผู้เล่นร้องเรียนเรื่องการตัดสิน"]),
      c("คะแนนผู้เล่น", "เฉลี่ยจากแบบสอบถาม 1–5 อย่างน้อย 5 คน", ["ต่ำกว่า 3.5", "3.5–3.9", "4.0–4.4", "4.5 ขึ้นไป"])
    ]
  },
  {
    // แชมป์ 16 ธ.ค. 69: ร้านขายการ์ดเล่น (ของจัดเด็ค + การ์ดหรู) ไม่ใช่การ์ดเกรด — ฝึกตั้งราคาและรู้ว่าหาข้อมูลจากไหน
    id: "grade", name: "ตั้งราคาการ์ดเดี่ยว", group: "grade",
    exam: "การ์ดเล่น 15 ใบ: ของจัดเด็ค 10 ใบ + การ์ดหรู 5 ใบ (บางใบชื่อเดียวกันแต่คนละ rarity) ให้ระบุเวอร์ชัน ตั้งราคาขาย และบอกแหล่งที่ใช้ ภายใน 20 นาที · ถามราคาของจัดเด็คปากเปล่า 10 ใบ · ปิดท้ายบทลูกค้าถามว่าทำไมแพงกว่าที่อื่น",
    criteria: [
      c("แยกเวอร์ชันถูก", "ชื่อ เซ็ต เลขการ์ด และ rarity ตรงกับเฉลยกี่ใบจาก 15", ["ต่ำกว่า 12 ใบ", "12–13 ใบ", "14 ใบ", "15 ใบ"]),
      c("ราคาตรงตลาด", "ราคาขายที่ตั้ง เพี้ยนจากราคาอ้างอิงวันนั้นเฉลี่ยกี่ %", ["เกิน 20%", "ไม่เกิน 20%", "ไม่เกิน 10%", "ไม่เกิน 5%"]),
      c("หาข้อมูลถูกที่", "ติ๊ก 4 ข้อ: ใช้แหล่งที่ร้านกำหนด · การ์ดหรูเทียบอย่างน้อย 2 แหล่ง · ใช้ราคาที่ขายจริงล่าสุดไม่เกิน 14 วัน · ไม่เอาราคาต่าง rarity มาปนกัน", TICK4),
      c("รู้ราคาของจัดเด็ค", "ถามปากเปล่า 10 ใบ ห้ามเปิดดู ตอบห่างจากราคาอ้างอิงไม่เกิน 20% กี่ใบ", ["ไม่เกิน 4 ใบ", "5–6 ใบ", "7–8 ใบ", "9–10 ใบ"]),
      c("เวลา", "นับนาทีจนตั้งราคาครบ 15 ใบ", ["เกิน 30 นาที", "ไม่เกิน 30 นาที", "ไม่เกิน 20 นาที", "ไม่เกิน 15 นาที"]),
      c("อธิบายราคาให้ลูกค้า", "ติ๊ก 4 ข้อ: บอกได้ว่าเวอร์ชันหรือ rarity ทำให้ราคาต่างกันยังไง · เปิดราคาอ้างอิงให้ลูกค้าดู · ไม่ลดต่ำกว่าเพดานของร้าน · เสนอเวอร์ชันที่ถูกกว่าเป็นทางเลือก", TICK4)
    ]
  },
  {
    id: "art", name: "งานสร้างสรรค์ (Art work)", group: "art",
    exam: "ทำโปสเตอร์ Weekly Lorcana ขนาด 4:5 ภายใน 60 นาที จากข้อมูลที่ให้: วันเวลา ค่าสมัคร รางวัล QR โลโก้ ฟุตเตอร์ รูปการ์ด 3 ใบ",
    criteria: [
      c("ตรงโจทย์", "ให้คน 3 คนดู 3 วินาที แล้วตอบว่างานอะไร วันไหน", ["ข้อมูลบังคับขาดอย่างน้อย 1 อย่าง", "ครบ แต่ตอบถูกไม่ถึง 2 จาก 3 คน", "ตอบถูก 2 จาก 3 คน", "ตอบถูก 3 จาก 3 คน และบอกรางวัลได้"]),
      c("องค์ประกอบ", "ติ๊ก 4 ข้อ: ภาพหลักจุดเดียว · ไม่มีอะไรทับกัน · ขอบเว้นเท่ากัน 4 ด้าน · ไม่มีที่ว่างที่ไม่ได้ตั้งใจ", TICK4),
      c("ตัวอักษร", "ดูบนมือถือขนาดจริง ติ๊ก 4 ข้อ: ไม่เกิน 2 ฟอนต์ · ตัวเล็กสุดอ่านออก · ขนาด 3 ระดับชัด · ไม่ตัดบรรทัดผิด", TICK4),
      c("แบรนด์", "ติ๊ก 4 ข้อ: โลโก้ขนาดตามระเบียบ · ฟุตเตอร์ฉบับล่าสุด · QR แบบแต่ง · สีอยู่ในชุดสีของเกมนั้น", TICK4),
      c("ความถูกต้อง", "นับจุดผิด: วัน เวลา ราคา คำสะกด ปลายทาง QR", ["ผิดตั้งแต่ 2 จุด", "ผิด 1 จุด", "ไม่ผิดเลย", "ไม่ผิด และแนบรูปที่สแกน QR เอง"]),
      c("เวลาและรอบแก้", "นับนาทีและจำนวนรอบที่ต้องแก้", ["ส่งเกินเวลา", "ทัน แต่แก้ 3 รอบขึ้นไป", "ทัน แก้ไม่เกิน 2 รอบ", "ทัน แก้ไม่เกิน 1 รอบ"])
    ]
  },
  {
    id: "plan", name: "วางแผนสินค้าและตัวเลข", group: "plan",
    exam: "ให้ยอดขาย 4 สัปดาห์ สต็อก ของที่กำลังเข้า และงบ แล้วทำใบสั่งของ 10 SKU พร้อมเหตุผล อีกข้อให้ 3 รายการที่สต็อกไม่ตรง แล้วหาสาเหตุใน StoreHub",
    criteria: [
      c("สั่งของแม่น", "จำนวนที่สั่งเพี้ยนจากยอดขายจริงเดือนถัดไปเฉลี่ยกี่ %", ["เกิน 40%", "ไม่เกิน 40%", "ไม่เกิน 25%", "ไม่เกิน 15%"]),
      c("ของหมดก่อนรอบสั่ง", "นับ SKU ในใบสั่งที่ของหมดก่อนรอบถัดไป", ["ตั้งแต่ 3 SKU", "2 SKU", "1 SKU", "ไม่มี"]),
      c("ของค้าง", "นับ SKU ในใบสั่งที่ค้างเกิน 60 วัน", ["ตั้งแต่ 3 SKU", "2 SKU", "1 SKU", "ไม่มี"]),
      c("เหตุผลประกอบ", "ติ๊ก 4 ข้อ: อ้างยอดขายจริง · นับของที่กำลังเข้า · คิดอีเวนต์และเซ็ตใหม่ · รวมไม่เกินงบ", TICK4),
      c("หาสาเหตุสต็อกเพี้ยน", "หาสาเหตุถูกกี่รายการจาก 3", ["ไม่ได้เลย", "1 รายการ", "2 รายการ", "3 รายการ และแก้ในระบบถูก"])
    ]
  }
];

export const groupNames: Record<SkillGroup, string> = {
  sell: "การขายและดูแลลูกค้า",
  game: "ความรู้เกม (เกมที่ดีที่สุด)",
  event: "ดำเนินอีเวนต์",
  grade: "ตั้งราคาการ์ดเดี่ยว",
  art: "งานสร้างสรรค์",
  plan: "วางแผนสินค้าและตัวเลข"
};

export const positions: Record<EvalPosition, { label: string; groups: SkillGroup[] }> = {
  pt: { label: "ชั่วคราว", groups: ["sell", "game", "event", "grade", "art", "plan"] },
  ft: { label: "ประจำ", groups: ["sell", "game", "event", "grade", "art", "plan"] }
};

/** ชุดสกิลที่สอบ (แชมป์สั่ง 16 ธ.ค. 69): พนักงานตอนนี้ทุกคนสอบชุดเต็ม 6 สกิล เพื่อดูว่าเป็นประจำได้ไหม
 * · พนักงานใหม่นัดสอบแค่ 2 สกิลแรก (ขาย + เกม). ผลที่บันทึกก่อนมีช่องนี้ถือเป็นชุดเต็ม. */
/**
 * ใบประเมินที่ใช้ = ตาม "ตำแหน่ง" (ชั่วคราว / ประจำ / ผู้จัดการสาขา) ไม่ใช่แบบการจ้าง — Townhall 23 พ.ย. 69:
 * เต็มเวลา/พาร์ทไทม์เป็นแบบการจ้าง ไม่ใช่ตำแหน่ง. ยังไม่ได้ตั้งตำแหน่ง = ดูจากแบบการจ้างแบบเดิม.
 */
export function evalPositionFor(position: "temporary" | "regular" | "branch_manager" | undefined, employmentType: "full_time" | "part_time"): EvalPosition {
  if (position) return position === "temporary" ? "pt" : "ft";
  return employmentType === "full_time" ? "ft" : "pt";
}

export type SkillTrack = "full" | "new";
export const skillTracks: Record<SkillTrack, { label: string; hint: string; groups: SkillGroup[] }> = {
  full: { label: "ชุดเต็ม 6 สกิล", hint: "วัดว่าเป็นพนักงานประจำได้ไหม", groups: ["sell", "game", "event", "grade", "art", "plan"] },
  new: { label: "พนักงานใหม่ 2 สกิล", hint: "สอบแค่การขายกับความรู้เกม", groups: ["sell", "game"] }
};
export const asSkillTrack = (v: unknown): SkillTrack => (v === "new" ? "new" : "full");

/** ทุกสกิลที่ตำแหน่งนี้ต้องประเมินต้องได้อย่างน้อยระดับนี้ */
export const TARGET_LEVEL = 2;
/** ชั่วคราว พร้อมขึ้น ประจำ: ผลงานรายเดือนอย่างน้อยเท่านี้ ติดกันกี่รอบล่าสุด — ตามมาสเตอร์แพลน (มติ 22 พ.ย. 2569, เนมยืนยัน 80 แทน 90 เดิม, proposal P-088) */
export const PT_PROMOTE_MONTHLY = { min: 80, rounds: 3 };
/** ประจำ พร้อมขึ้น ผู้จัดการสาขา: ต้องได้ระดับ 4 (ทำงานระดับผู้จัดการได้) ครบทุกสกิล — ล็อก 6 จาก 6 กลุ่ม ตามมาสเตอร์แพลน section 28 */
export const MANAGER_PROMOTE_LEVEL = 4;
export const MANAGER_PROMOTE_SKILLS = 6;

/* ---------------- pure scoring (shared by page + tests) ---------------- */

/** ส่วน ก: index ช่องที่เลือก (0 = ดีสุด) หรือ "na" · ส่วน ข: ติ๊ก 4 ช่อง หรือ "na" */
export type EvalAnswers = {
  system: Record<string, number | "na" | null | undefined>;
  observe: Record<string, boolean[] | "na" | null | undefined>;
  gate: boolean;
};
/** คะแนนสกิล: ต่อ skill id = ระดับ 1–4 ต่อข้อย่อย (0 = ยังไม่ได้ประเมิน) */
/** ระดับต่อข้อย่อย 0–4 · null = ยังไม่ได้สอบข้อนี้ (ระดับ 0 = สอบแล้วไม่ได้คะแนนเลย — แชมป์เพิ่ม 16 ธ.ค. 69) */
export type SkillScores = Record<string, (number | null)[]>;
export const LEVEL_ZERO_TEXT = "ไม่ได้คะแนนในส่วนนี้เลย";
const isRated = (v: number | null | undefined): v is number => typeof v === "number" && v >= 0;

export function itemsFor<T extends { pos: EvalPosition[] }>(list: T[], pos: EvalPosition): T[] {
  return list.filter((item) => item.pos.includes(pos));
}

const avg = (xs: number[]) => xs.reduce((s, v) => s + v, 0) / xs.length;

export type MonthlyResult = { system: number | null; observe: number | null; total: number | null; answered: number; required: number };

export function monthlyScore(pos: EvalPosition, answers: EvalAnswers): MonthlyResult {
  const sys = itemsFor(systemItems, pos);
  const obs = itemsFor(observeItems, pos);
  const sysParts: number[] = [];
  const obsParts: number[] = [];
  let answered = 0;
  for (const item of sys) {
    const v = answers.system[item.id];
    if (v == null) continue;
    answered += 1;
    if (v === "na") continue;
    sysParts.push((4 - v) / 4);
  }
  for (const item of obs) {
    const v = answers.observe[item.id];
    if (v == null) continue;
    answered += 1;
    if (v === "na") continue;
    obsParts.push(v.filter(Boolean).length / 4);
  }
  const system = sysParts.length ? avg(sysParts) * 50 : null;
  const observe = obsParts.length ? avg(obsParts) * 50 : null;
  const required = sys.length + obs.length;
  const total = answers.gate ? 0 : answered === required && system != null && observe != null ? Math.round(system + observe) : null;
  return { system, observe, total, answered, required };
}

export function monthlyGrade(total: number | null, gate: boolean): { label: string; tone: "a" | "b" | "c" | "d" | "e" | "x" | "none" } {
  if (gate) return { label: "ไม่ผ่าน · ส่งผู้บริหาร", tone: "x" };
  if (total == null) return { label: "ยังประเมินไม่ครบ", tone: "none" };
  if (total >= 90) return { label: "ดีมาก", tone: "a" };
  if (total >= 80) return { label: "ดี", tone: "b" };
  if (total >= 70) return { label: "ผ่าน", tone: "c" };
  if (total >= 60) return { label: "ต้องปรับ", tone: "d" };
  return { label: "คุยและวางแผนแก้ทันที", tone: "e" };
}

export type SkillResult =
  | { state: "none" }
  | { state: "partial"; rated: number; of: number; avg: number }
  | { state: "done"; level: 0 | 1 | 2 | 3 | 4; avg: number; score: number };

export function skillById(id: string): Skill | undefined {
  return skills.find((s) => s.id === id);
}

/** ระดับ 0: มีข้อได้ 0 · ระดับ 1: มีข้อได้ 1 · 2: ทุกข้อ ≥2 · 3: เฉลี่ย ≥3 ทุกข้อ ≥2 · 4: เฉลี่ย ≥3.5 ทุกข้อ ≥3 */
export function skillResult(skill: Skill, scores: (number | null)[] | undefined): SkillResult {
  const row = skill.criteria.map((_, i) => scores?.[i]);
  const rated = row.filter(isRated);
  if (!rated.length) return { state: "none" };
  if (rated.length < row.length) return { state: "partial", rated: rated.length, of: row.length, avg: avg(rated) };
  const a = avg(rated);
  const min = Math.min(...rated);
  const level = min < 1 ? 0 : min < 2 ? 1 : a >= 3.5 && min >= 3 ? 4 : a >= 3 ? 3 : 2;
  return { state: "done", level, avg: a, score: Math.round((a / 4) * 100) };
}

/** ผลของกลุ่ม — กลุ่มเกมใช้เกมที่ดีที่สุดที่ประเมินครบแล้ว */
export function groupResult(group: SkillGroup, scores: SkillScores): SkillResult & { skillId?: string } {
  const members = skills.filter((s) => s.group === group);
  let best: (SkillResult & { skillId?: string }) | null = null;
  let partial: (SkillResult & { skillId?: string }) | null = null;
  for (const s of members) {
    const r = skillResult(s, scores[s.id]);
    if (r.state === "done" && (!best || best.state !== "done" || r.level > best.level || (r.level === best.level && r.avg > best.avg))) best = { ...r, skillId: s.id };
    if (r.state === "partial" && !partial) partial = { ...r, skillId: s.id };
  }
  return best || partial || { state: "none" };
}

export type DevStep = { skillId: string; skillName: string; criterion: string; current: number; now: string; next: string };

/** 3 ข้อที่ควรฝึกก่อน: ข้อที่ต่ำกว่าเป้าก่อน แล้วข้อที่ได้น้อยสุด */
export function developmentSteps(track: SkillTrack, scores: SkillScores, limit = 3): DevStep[] {
  const groups = skillTracks[track].groups;
  const steps: (DevStep & { rank: number })[] = [];
  for (const s of skills) {
    if (!groups.includes(s.group)) continue;
    const row = scores[s.id] || [];
    if (s.group === "game" && !row.some(isRated)) continue;
    s.criteria.forEach((cr, i) => {
      const v = row[i];
      if (!isRated(v) || v >= 4) return;
      steps.push({ skillId: s.id, skillName: s.name, criterion: cr.name, current: v, now: v === 0 ? LEVEL_ZERO_TEXT : cr.levels[v - 1], next: cr.levels[v], rank: (v < TARGET_LEVEL ? 0 : 10) + v });
    });
  }
  return steps.sort((a, b) => a.rank - b.rank).slice(0, limit).map(({ rank: _rank, ...step }) => step);
}

/** ข้อในใบผลงานที่ได้น้อยสุด 3 ข้อ */
export function monthlyFixList(pos: EvalPosition, answers: EvalAnswers): string[] {
  const out: [number, string][] = [];
  for (const item of itemsFor(systemItems, pos)) {
    const v = answers.system[item.id];
    if (typeof v === "number" && v >= 2) out.push([v, `${item.title}: ${item.options[v]} (เป้า ${item.options[0]})`]);
  }
  for (const item of itemsFor(observeItems, pos)) {
    const v = answers.observe[item.id];
    if (!Array.isArray(v)) continue;
    const miss = item.checks.filter((_, k) => !v[k]);
    if (miss.length >= 2) out.push([miss.length, `${item.title}: ยังไม่เห็น ${miss.join(" · ")}`]);
  }
  return out.sort((a, b) => b[0] - a[0]).slice(0, 3).map((x) => x[1]);
}

export type Readiness = { ready: boolean; known: boolean; text: string };

export function promotionReadiness(pos: EvalPosition, scores: SkillScores, recentMonthly: (number | null)[], track: SkillTrack = "full"): Readiness {
  if (track === "new") return { ready: false, known: false, text: "พนักงานใหม่สอบแค่ 2 สกิลแรก ถ้าจะดูว่าพร้อมเป็นประจำไหม ต้องสอบชุดเต็ม 6 สกิล" };
  const results = skillTracks.full.groups.map((g) => groupResult(g, scores));
  if (results.some((r) => r.state !== "done")) return { ready: false, known: false, text: "ยังบอกไม่ได้ ประเมินให้ครบทั้ง 6 สกิลก่อน" };
  const levels = results.map((r) => (r.state === "done" ? r.level : 0));
  if (pos === "pt") {
    const skillOk = levels.every((l) => l >= TARGET_LEVEL);
    const last = recentMonthly.slice(-PT_PROMOTE_MONTHLY.rounds);
    const monthOk = last.length === PT_PROMOTE_MONTHLY.rounds && last.every((t) => t != null && t >= PT_PROMOTE_MONTHLY.min);
    return {
      ready: skillOk && monthOk,
      known: true,
      text: `พร้อมขึ้นประจำ: สกิล${skillOk ? "ถึงเป้าแล้ว" : "ยังไม่ถึงเป้า"} · ผลงาน ${PT_PROMOTE_MONTHLY.min}+ ${PT_PROMOTE_MONTHLY.rounds} รอบล่าสุด ${monthOk ? "ถึงแล้ว" : `ยังไม่ถึง (บันทึกไว้ ${last.length} รอบ)`}`
    };
  }
  const n4 = levels.filter((l) => l >= MANAGER_PROMOTE_LEVEL).length;
  return {
    ready: n4 >= MANAGER_PROMOTE_SKILLS,
    known: true,
    text: `พร้อมขึ้นผู้จัดการสาขา: ระดับ 4 แล้ว ${n4} จาก ${MANAGER_PROMOTE_SKILLS} สกิลที่ต้องการ (ครบทุกสกิล)`
  };
}

/** ตรวจ/ทำความสะอาดข้อมูลที่มาจาก client ก่อนบันทึก */
export function sanitizeAnswers(raw: unknown, pos: EvalPosition): EvalAnswers {
  const src = (raw && typeof raw === "object" ? raw : {}) as Partial<EvalAnswers>;
  const system: EvalAnswers["system"] = {};
  const observe: EvalAnswers["observe"] = {};
  for (const item of itemsFor(systemItems, pos)) {
    const v = src.system?.[item.id];
    if (v === "na" && item.allowNA) system[item.id] = "na";
    else if (typeof v === "number" && Number.isInteger(v) && v >= 0 && v < item.options.length) system[item.id] = v;
  }
  for (const item of itemsFor(observeItems, pos)) {
    const v = src.observe?.[item.id];
    if (v === "na" && item.allowNA) observe[item.id] = "na";
    else if (Array.isArray(v)) observe[item.id] = item.checks.map((_, k) => v[k] === true);
  }
  return { system, observe, gate: src.gate === true };
}

export function sanitizeSkillScores(raw: unknown): SkillScores {
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: SkillScores = {};
  for (const s of skills) {
    const row = src[s.id];
    if (!Array.isArray(row)) continue;
    const clean = s.criteria.map((_, i) => {
      const v = row[i];
      return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 4 ? v : null;
    });
    if (clean.some(isRated)) out[s.id] = clean;
  }
  return out;
}

/* ---------------- สอบพร้อมกันหลายคน ---------------- */

/** สิ่งที่คนบันทึกแก้จริงในเครื่องตัวเอง เทียบกับตอนเปิดใบ — ใช้รวมผลเวลาแชมป์กับเนมคุมคนละฐานแล้วบันทึกคนเดียวกัน */
export type EvalTouched = { skills: string[]; notes: string[]; answers: boolean; position: boolean; skillTrack: boolean };

export function sanitizeTouched(raw: unknown): EvalTouched | null {
  if (!raw || typeof raw !== "object") return null;
  const src = raw as Record<string, unknown>;
  const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 40)).slice(0, 50) : []);
  return { skills: ids(src.skills), notes: ids(src.notes), answers: src.answers === true, position: src.position === true, skillTrack: src.skillTrack === true };
}

type Mergeable = { position: EvalPosition; skillTrack?: SkillTrack; answers: EvalAnswers; skills: SkillScores; notes: Record<string, string> };

/** เอาของที่บันทึกล่าสุดเป็นฐาน แล้วทับเฉพาะส่วนที่เครื่องนี้แก้ — คะแนนฐานของอีกคนไม่หาย */
export function mergeTouched<T extends Mergeable>(existing: T, incoming: T, touched: EvalTouched): T {
  const skills: SkillScores = { ...existing.skills };
  for (const id of touched.skills) {
    if (incoming.skills[id]) skills[id] = incoming.skills[id];
    else delete skills[id];
  }
  const notes: Record<string, string> = { ...(existing.notes || {}) };
  for (const id of touched.notes) {
    if (incoming.notes[id]) notes[id] = incoming.notes[id];
    else delete notes[id];
  }
  return {
    ...incoming,
    position: touched.position ? incoming.position : existing.position,
    skillTrack: touched.skillTrack ? incoming.skillTrack : existing.skillTrack ?? incoming.skillTrack,
    answers: touched.answers ? incoming.answers : existing.answers,
    skills,
    notes
  };
}

/** เทียบใบตอนเปิดกับใบตอนนี้ */
export function diffTouched(base: Mergeable, now: Mergeable): EvalTouched {
  const keys = (a: object, b: object) => [...new Set([...Object.keys(a), ...Object.keys(b)])];
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  return {
    skills: keys(base.skills, now.skills).filter((id) => !same(base.skills[id], now.skills[id])),
    notes: keys(base.notes || {}, now.notes || {}).filter((id) => !same(base.notes?.[id] || "", now.notes?.[id] || "")),
    answers: !same(base.answers, now.answers),
    position: base.position !== now.position,
    skillTrack: (base.skillTrack ?? "full") !== (now.skillTrack ?? "full")
  };
}
