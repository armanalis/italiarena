/** Win / new-best feedback: confetti, a short fanfare and a buzz, each following the player's settings. */
"use client";

import { useEffect, useRef } from "react";
import { getEffectiveSoundVolume, isHapticsEnabled } from "@/lib/preferences";

const COLORS = ["#22c55e", "#3b82f6", "#f59e0b", "#ef4444", "#a855f7", "#ffffff"];
// C5 E5 G5 C6: a rising major arpeggio.
const FANFARE_HZ = [523.25, 659.25, 783.99, 1046.5];

function confetti() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.style.cssText = "position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:9999";
  document.body.append(layer);
  const pieces = Array.from({ length: 80 }, (_, index) => {
    const piece = document.createElement("span");
    const size = 6 + Math.random() * 6;
    piece.style.cssText = `position:absolute;top:-16px;left:${Math.random() * 100}%;width:${size}px;height:${size * 0.5}px;background:${COLORS[index % COLORS.length]};border-radius:2px`;
    layer.append(piece);
    const drift = (Math.random() - 0.5) * 240;
    return piece.animate(
      [
        { transform: "translate(0, 0) rotate(0deg)", opacity: 1 },
        { transform: `translate(${drift}px, 105vh) rotate(${720 * Math.random() + 360}deg)`, opacity: 0.9 },
      ],
      { duration: 1800 + Math.random() * 1400, delay: Math.random() * 300, easing: "cubic-bezier(.2,.6,.4,1)", fill: "forwards" }
    ).finished;
  });
  void Promise.allSettled(pieces).then(() => layer.remove());
}

function fanfare() {
  const volume = getEffectiveSoundVolume() / 100;
  if (volume === 0 || typeof AudioContext === "undefined") return;
  const audio = new AudioContext();
  // Safari may start it suspended when no tap came just before (a timer ended the game).
  void audio.resume();
  FANFARE_HZ.forEach((hz, index) => {
    const start = audio.currentTime + index * 0.11;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = "triangle";
    oscillator.frequency.value = hz;
    // Fade out so the notes do not click.
    gain.gain.setValueAtTime(0.12 * volume, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + (index === 3 ? 0.5 : 0.18));
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.55);
  });
  window.setTimeout(() => void audio.close(), 1200);
}

export function celebrate() {
  try {
    confetti();
    fanfare();
    if (isHapticsEnabled() && "vibrate" in navigator) navigator.vibrate([40, 60, 80]);
  } catch {
    // A missing browser feature never breaks the result screen.
  }
}

/**
 * Celebrates when `active` turns true, not when a page opens already true (a reload of a won game).
 * `undefined`: not known yet (store still loading); the first known value is the starting point.
 */
export function useCelebrate(active: boolean | undefined) {
  const previous = useRef<boolean | undefined>(undefined);
  useEffect(() => {
    if (active === undefined) return;
    if (previous.current === false && active) celebrate();
    previous.current = active;
  }, [active]);
}
