import { test } from "node:test";
import { strict as assert } from "node:assert";
import { calendarRange, evaluationWeeks, groupSignups, isPaidStatus, storeEventsByDay, summarizeWeeks, toIsoDate, verdicts, weekMonth, type SignupRow } from "../lib/event-attendance.ts";

const row = (o: Partial<SignupRow>): SignupRow => ({ source: "gym", eventName: "Gym Battle", eventDate: "2026-11-04", phone: "0811111111", name: "a", paid: true, ...o });

test("reads sheet dates and paid wording", () => {
  assert.equal(toIsoDate("วันเสาร์ที่ 2 พฤษภาคม 2569"), "2026-05-02");
  assert.equal(toIsoDate("2026-11-30"), "2026-11-30");
  assert.equal(toIsoDate("On-demand · นัดเล่น"), "");
  assert.equal(isPaidStatus("✅ ชำระแล้ว (Auto)"), true);
  assert.equal(isPaidStatus("paid"), true);
  assert.equal(isPaidStatus("pending"), false);
  assert.equal(isPaidStatus("⏳ รอตรวจสอบ (ภาพมีปัญหา)"), false);
});

test("calendar weeks: Monday grid, cross-month week belongs to its Thursday", () => {
  const r = calendarRange("2026-11");
  assert.equal(r.from, "2026-10-26");
  assert.equal(r.to, "2026-12-06");
  assert.equal(weekMonth("2026-10-26"), "2026-10");
  assert.equal(weekMonth("2026-11-30"), "2026-12");
  assert.deepEqual(evaluationWeeks("2026-11"), ["2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23"]);
});

test("one person per event per day, paid beats pending, unpaid shown apart", () => {
  const events = groupSignups([
    row({ phone: "081-111-1111", paid: false }),
    row({ phone: "0811111111", paid: true }),
    row({ phone: "0822222222", paid: false }),
    row({ source: "lorcana", eventName: "Lorcana Core Constructed", phone: "0811111111" }),
    row({ source: "gbl", eventName: "Riftbound Vendetta Summoner Skirmish II", eventDate: "2026-11-05" }),
    row({ eventDate: "2026-12-20" })
  ], "2026-10-26", "2026-12-06");
  assert.deepEqual(events.map((e) => [e.date, e.game, e.paid, e.pending]), [
    ["2026-11-04", "pokemon", 1, 1],
    ["2026-11-04", "lorcana", 1, 0],
    ["2026-11-05", "riftbound", 1, 0]
  ]);
});

test("StoreHub event bills per day per game, returns subtract, cancelled and 0-baht giveaways skipped", () => {
  const products = [{ id: "p", name: "Pokemon Event", category: "Event" }, { id: "b", name: "Booster", category: "card" }, { id: "f", name: "Pokemom 30 ปี", category: "Event" }];
  const tx = [
    { storeId: "6aaa02f0a568500007542756", transactionTime: "2026-11-04T12:00:00Z", items: [{ productId: "p", quantity: 3, total: 660 }, { productId: "b", quantity: 9, total: 900 }, { productId: "f", quantity: 17, total: 0 }] },
    { storeId: "6aaa02f0a568500007542756", transactionTime: "2026-11-04T13:00:00Z", transactionType: "Return", items: [{ productId: "p", quantity: 1, total: 220 }] },
    { storeId: "6aaa02f0a568500007542756", transactionTime: "2026-11-04T13:00:00Z", isCancelled: true, items: [{ productId: "p", quantity: 5, total: 1100 }] }
  ];
  assert.deepEqual(storeEventsByDay(tx, products, "2026-11-01", "2026-11-30"), { "2026-11-04": { pokemon: 2 } });
});

test("verdict: average over finished weeks, pass when enough weeks hit target", () => {
  const { mondays } = calendarRange("2026-11");
  const ev = (date: string, paid: number) => ({ date, game: "pokemon" as const, title: "Gym Battle", paid, pending: 0 });
  const events = [ev("2026-11-04", 45), ev("2026-11-11", 41), ev("2026-11-18", 20), ev("2026-11-25", 40)];
  const weeks = summarizeWeeks(mondays, events, {}, "2026-11-30");
  const v = verdicts("2026-11", weeks, { pokemon: 40 }, 3).find((x) => x.game === "pokemon")!;
  assert.equal(v.weeksCounted, 4);
  assert.equal(v.average, 36.5);
  assert.equal(v.weeksPassed, 3);
  assert.equal(v.status, "passed");
  const mid = summarizeWeeks(mondays, events.slice(0, 2), {}, "2026-11-19");
  assert.equal(verdicts("2026-11", mid, { pokemon: 40 }, 3)[0].status, "open");
  const late = summarizeWeeks(mondays, [ev("2026-11-04", 45)], {}, "2026-11-30");
  assert.equal(verdicts("2026-11", late, { pokemon: 40 }, 3)[0].status, "failed");
});

test("day roster: one row per person per event, paid wins, readable status", async () => {
  const { dayRoster } = await import("../lib/event-attendance.ts");
  const people = dayRoster([
    row({ name: "บอส", fullName: "สมชาย ใจดี", phone: "0811111111", paid: false, status: "pending" }),
    row({ name: "บอส", fullName: "สมชาย ใจดี", phone: "081-111-1111", paid: true, status: "paid" }),
    row({ name: "มิว", phone: "0822223333", paid: false, status: "review" }),
    row({ source: "lorcana", eventName: "Lorcana Core Constructed", name: "เอ", phone: "0899990000", paid: false, status: "⏳ รอตรวจสอบ (ภาพมีปัญหา)" }),
    row({ eventDate: "2026-11-05", name: "ไม่ใช่วันนี้" })
  ], "2026-11-04");
  assert.deepEqual(people.map((p) => [p.title, p.name, p.fullName, p.phoneTail, p.status]), [
    ["Gym Battle", "บอส", "สมชาย ใจดี", "1111", "จ่ายแล้ว"],
    ["Gym Battle", "มิว", "", "3333", "รอแอดมินตรวจ"],
    ["Lorcana Core Constructed", "เอ", "", "0000", "รอตรวจสอบ (ภาพมีปัญหา)"]
  ]);
});

test("desk payments count as in-system; pairing shows who played and who slipped past the web", async () => {
  const { deskRows, playedByDay, groupSignups, dayRoster } = await import("../lib/event-attendance.ts");
  const boards = [
    { id: "gym-2026-11-20-senafest", name: "Gym Battle · 20 พ.ย. senafest", date: "2026-11-20", players: [
      { name: "บอส", phone: "0811111111" }, { name: "แชมป์", phone: "0822222222" }, { name: "หลุด", phone: "0833333333" }, { name: "ไม่มีเบอร์", phone: "" }
    ] },
    // บอร์ดรวมซ้ำกับบอร์ดแยกสาขา — คนเดิมต้องไม่นับซ้ำ
    { id: "gym-2026-11-20", name: "Gym Battle · 20 พ.ย.", date: "2026-11-20", players: [{ name: "บอส", phone: "081-111-1111" }] },
    { id: "plakorosenafest-2026-11-20-senafest", name: "Plakoro friendly match", date: "2026-11-20", players: [{ name: "x", phone: "0899999999" }] }
  ];
  const web = [
    row({ eventDate: "2026-11-20", name: "บอส", phone: "0811111111", paid: true }),
    row({ eventDate: "2026-11-20", name: "ลืมมา", phone: "0844444444", paid: true }),
    row({ eventDate: "2026-11-20", name: "ไม่มีเบอร์", phone: "", paid: true })
  ];
  const desk = deskRows([{ board: "gym-2026-11-20-senafest", phone: "0822222222", method: "cash" }], boards);
  assert.deepEqual(desk.map((r) => [r.eventName, r.eventDate, r.name, r.paid, r.status]), [["Gym Battle", "2026-11-20", "แชมป์", true, "จ่ายหน้าโต๊ะ (เงินสด)"]]);
  const rows = [...web, ...desk];
  assert.equal(groupSignups(rows, "2026-11-01", "2026-11-30")[0].paid, 4);
  assert.deepEqual(playedByDay(boards, rows, "2026-11-01", "2026-11-30"), { "2026-11-20": { pokemon: { played: 4, notInSystem: 1 } } });
  const roster = dayRoster(rows, "2026-11-20", boards);
  const by = Object.fromEntries(roster.map((p) => [p.name, [p.paid, p.played, p.status]]));
  assert.deepEqual(by["แชมป์"], [true, true, "จ่ายหน้าโต๊ะ (เงินสด)"]);
  assert.deepEqual(by["ลืมมา"], [true, false, "จ่ายแล้ว"]);
  assert.deepEqual(by["หลุด"], [false, true, "มาเล่น แต่ไม่อยู่ในระบบเว็บ"]);
  assert.deepEqual(by["ไม่มีเบอร์"], [true, true, "จ่ายแล้ว"]);
});

test("desk: staff free play and admin-checked slips count, on any board", async () => {
  const { deskRows } = await import("../lib/event-attendance.ts");
  const rows = deskRows([
    { board: "riftbound-2026-12-03-senafest", phone: "0811111111", method: "staff-free" },
    { board: "lorcana-night", phone: "0822222222", method: "checked", date: "2026-12-04" }
  ], []);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].eventDate, "2026-12-03");
  assert.match(rows[0].status || "", /ทีมงานเล่นฟรี/);
  assert.equal(rows[1].eventDate, "2026-12-04");
  assert.ok(rows.every((r) => r.paid));
});
