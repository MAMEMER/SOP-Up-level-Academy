import Link from "next/link";
import { requireUser } from "../../../lib/auth.ts";
import { adminBucket, adminDb, hasAdminCredentials } from "../../../lib/firebase-admin.ts";
import SlideViewer, { type ViewerSlide } from "../../../components/SlideViewer.tsx";

export const dynamic = "force-dynamic";

type StoredSlide = { path: string; note?: string };
type TownhallDeck = { id?: string; title: string; date?: string; url?: string; note?: string; slides?: StoredSlide[] };

// Deck content lives in Firestore (sop_config/townhall) and private Storage
// (sop-private/townhall/...), never in this public repo. Slide images are served
// through short-lived signed URLs, so only signed-in SOP users can see them.
async function loadDecks(): Promise<TownhallDeck[]> {
  if (!hasAdminCredentials()) return [];
  const data = (await adminDb().doc("sop_config/townhall").get()).data();
  const decks = Array.isArray(data?.decks) ? data.decks : [];
  return decks.filter((d: unknown): d is TownhallDeck => typeof (d as Partial<TownhallDeck>)?.title === "string");
}

async function signSlides(slides: StoredSlide[] | undefined): Promise<ViewerSlide[]> {
  if (!Array.isArray(slides) || slides.length === 0) return [];
  const bucket = adminBucket();
  const expires = Date.now() + 6 * 60 * 60 * 1000;
  return Promise.all(
    slides
      .filter((s) => typeof s?.path === "string" && s.path.startsWith("sop-private/townhall/"))
      .map(async (s) => {
        const [src] = await bucket.file(s.path).getSignedUrl({ action: "read", expires, version: "v4" });
        return { src, note: typeof s.note === "string" ? s.note : "" };
      })
  );
}

export default async function TownhallPage() {
  await requireUser();
  const decks = await loadDecks().catch(() => []);
  const prepared = await Promise.all(
    decks.map(async (deck) => ({ deck, slides: await signSlides(deck.slides).catch(() => []) }))
  );

  return (
    <main className="page">
      <Link href="/" className="back-link">← กลับหน้าหลัก</Link>
      <section className="board-hero">
        <div>
          <p className="eyebrow">ประชุมทีม</p>
          <h2>สไลด์ Townhall</h2>
          <p>ปัดซ้าย-ขวาเพื่อเลื่อนสไลด์ · ข้อความใต้สไลด์คือสิ่งที่พูดในห้องประชุม</p>
        </div>
      </section>
      {prepared.length === 0 ? (
        <section className="owner-ops__panel"><p>ยังไม่มีสไลด์</p></section>
      ) : prepared.map(({ deck, slides }) => (
        <section className="townhall-deck" key={deck.id || deck.title}>
          <h3>{deck.title}</h3>
          {deck.note ? <p className="townhall-deck__meta">{deck.note}</p> : null}
          {slides.length > 0 ? (
            <SlideViewer deckId={deck.id || deck.title} slides={slides} />
          ) : deck.url ? (
            <a href={deck.url} target="_blank" rel="noopener noreferrer" className="primary-action">เปิดสไลด์</a>
          ) : (
            <p>ยังไม่มีสไลด์</p>
          )}
        </section>
      ))}
    </main>
  );
}
