"use client";

import { useEffect } from "react";

/** Registers /pos/sw.js so the register opens without a connection (docs/POS.md §4). */
export function ServiceWorker() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/pos/sw.js", { scope: "/pos" }).catch((err: unknown) => {
      console.warn("POS offline support is unavailable:", err);
    });
  }, []);
  return null;
}
