"use client";

import { useEffect } from "react";

/**
 * Each checkout step opens at the top. Information → Payment is the same page with another
 * `?step=`, so Next.js would keep the scroll position of the step before.
 */
export function StepTop({ step }: { step: string }) {
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [step]);
  return null;
}
