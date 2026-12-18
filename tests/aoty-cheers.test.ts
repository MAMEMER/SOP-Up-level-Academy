import assert from "node:assert/strict";
import test from "node:test";
import {
  AOTY_CHEERS_RELEASE_AT,
  DEFAULT_AOTY_CANDIDATES,
  candidateIdForStaff,
  cheersReleased,
  sortCheers,
  toCheerView
} from "../lib/aoty-cheers.ts";

test("cheers open at 19:00 Bangkok on 19 Dec 2026, not a minute before", () => {
  assert.equal(new Date(AOTY_CHEERS_RELEASE_AT).toISOString(), "2026-12-19T12:00:00.000Z");
  assert.equal(cheersReleased(AOTY_CHEERS_RELEASE_AT - 60_000), false);
  assert.equal(cheersReleased(AOTY_CHEERS_RELEASE_AT), true);
});

test("staff map to their candidate by email first, then by name or code", () => {
  const c = DEFAULT_AOTY_CANDIDATES;
  assert.equal(candidateIdForStaff(c, { code: "Wipop", email: "WIPOP.tho@gmail.com", displayName: "Pee" }), "pee");
  assert.equal(candidateIdForStaff(c, { code: "Kongh", email: null, displayName: "Kongh" }), "kongh");
  assert.equal(candidateIdForStaff(c, { code: "Waranon", email: "", displayName: "Non" }), "non");
  assert.equal(candidateIdForStaff(c, { code: "ICE", email: "someone@else.com", displayName: "ICE" }), null);
});

test("a cheer keeps the writer's name and text but drops uid and photo", () => {
  const view = toCheerView("x1", { uid: "secret", photoURL: "http://p", codename: "Totozheanphra", rank: "Grandmaster II", text: "ขอบคุณที่ดูแล", createdAt: { toMillis: () => 5 } });
  assert.deepEqual(view, { id: "x1", from: "Totozheanphra", rank: "Grandmaster II", text: "ขอบคุณที่ดูแล", createdAt: 5 });
  assert.equal(Object.hasOwn(view, "uid"), false);
});

test("newest first, blank messages dropped", () => {
  const rows = sortCheers([
    { id: "a", from: "A", rank: null, text: "one", createdAt: 1 },
    { id: "b", from: "B", rank: null, text: "   ", createdAt: 9 },
    { id: "c", from: "C", rank: null, text: "two", createdAt: 3 }
  ]);
  assert.deepEqual(rows.map((r) => r.id), ["c", "a"]);
});
