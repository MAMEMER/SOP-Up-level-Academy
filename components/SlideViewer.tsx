"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Maximize2, Minimize2 } from "lucide-react";

export type ViewerSlide = { src: string; note: string };

/**
 * Swipeable slide deck: scroll-snap track (touch swipe on phones), arrow buttons,
 * keyboard ←/→, fullscreen, and the speaker note under each slide. The last slide
 * seen is remembered per deck so reopening the page continues where you left off.
 */
export default function SlideViewer({ deckId, slides }: { deckId: string; slides: ViewerSlide[] }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const storageKey = `sop-townhall-slide:${deckId}`;

  const goTo = useCallback((i: number, smooth = true) => {
    const track = trackRef.current;
    if (!track) return;
    const next = Math.max(0, Math.min(slides.length - 1, i));
    track.scrollTo({ left: next * track.clientWidth, behavior: smooth ? "smooth" : "auto" });
  }, [slides.length]);

  // Restore the last slide once the track has its width.
  useEffect(() => {
    const saved = Number(window.localStorage.getItem(storageKey));
    if (Number.isInteger(saved) && saved > 0 && saved < slides.length) {
      requestAnimationFrame(() => goTo(saved, false));
    }
  }, [goTo, slides.length, storageKey]);

  // Track the visible slide from the scroll position (covers swipes, buttons, keys).
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
        setIndex(i);
        window.localStorage.setItem(storageKey, String(i));
      });
    };
    track.addEventListener("scroll", onScroll, { passive: true });
    return () => { track.removeEventListener("scroll", onScroll); cancelAnimationFrame(frame); };
  }, [storageKey]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "ArrowRight" || e.key === "PageDown") { e.preventDefault(); goTo(index + 1); }
      if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); goTo(index - 1); }
      if (e.key === "Home") goTo(0);
      if (e.key === "End") goTo(slides.length - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goTo, index, slides.length]);

  // Keep the current slide in place when the width changes (rotate, fullscreen).
  useEffect(() => {
    const onResize = () => goTo(index, false);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [goTo, index]);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === shellRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void shellRef.current?.requestFullscreen?.();
  };

  const note = slides[index]?.note ?? "";

  return (
    <div className="slide-viewer">
      <div className={`slide-viewer__shell${fullscreen ? " is-full" : ""}`} ref={shellRef}>
        <div className="slide-viewer__track" ref={trackRef}>
          {slides.map((slide, i) => (
            <div className="slide-viewer__slide" key={slide.src}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={slide.src}
                alt={`สไลด์ ${i + 1}`}
                loading={i < 3 ? "eager" : "lazy"}
                decoding="async"
                draggable={false}
              />
            </div>
          ))}
        </div>
        <button type="button" className="slide-viewer__nav is-prev" onClick={() => goTo(index - 1)} disabled={index === 0} aria-label="สไลด์ก่อนหน้า">
          <ChevronLeft size={24} />
        </button>
        <button type="button" className="slide-viewer__nav is-next" onClick={() => goTo(index + 1)} disabled={index >= slides.length - 1} aria-label="สไลด์ถัดไป">
          <ChevronRight size={24} />
        </button>
      </div>

      <div className="slide-viewer__bar">
        <span className="slide-viewer__count">{index + 1} / {slides.length}</span>
        <input
          type="range"
          min={1}
          max={slides.length}
          value={index + 1}
          onChange={(e) => goTo(Number(e.target.value) - 1, false)}
          aria-label="เลื่อนไปสไลด์"
        />
        <button type="button" className="slide-viewer__tool" onClick={toggleFullscreen} aria-label={fullscreen ? "ออกจากเต็มจอ" : "เต็มจอ"}>
          {fullscreen ? <Minimize2 size={20} /> : <Maximize2 size={20} />}
        </button>
      </div>

      {note ? <p className="slide-viewer__note">{note}</p> : null}
    </div>
  );
}
