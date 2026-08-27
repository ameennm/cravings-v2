"use client";

import { create } from "zustand";

/**
 * Screens that want the shell out of the way.
 *
 * admin-v3 is one shell with one sidebar, and the shell decides its own layout
 * from `activeView`. That is enough for a whole section — POS collapses the
 * sidebar because a till needs the width — but not for a screen NESTED inside
 * one. The WhatsApp flow builder is a canvas that wants the whole window; the
 * Flows list it opens from does not, and the shell cannot tell those apart
 * because both are `waScreen === "Flows"`.
 *
 * So the screen says so itself: the builder sets this while it is mounted and
 * clears it on the way out. Declared by the thing that knows, rather than
 * inferred by the shell from a route that is too coarse to carry the answer.
 */
type ChromeState = {
  /** A full-window screen is open; the shell hides its sidebar. */
  fullBleed: boolean;
  setFullBleed: (v: boolean) => void;
};

export const useV3Chrome = create<ChromeState>((set) => ({
  fullBleed: false,
  setFullBleed: (v) => set({ fullBleed: v }),
}));
