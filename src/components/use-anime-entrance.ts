"use client";

import { animate, createScope, stagger } from "animejs";
import { useEffect, useRef } from "react";
import type { RefObject } from "react";

export function useAnimeEntrance<T extends HTMLElement>(selector: string | null, animationKey?: string): RefObject<T | null> {
  const root = useRef<T>(null);

  useEffect(() => {
    const rootElement = root.current;
    if (!rootElement || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const scope = createScope({ root }).add(() => {
      animate(selector ?? rootElement, {
        opacity: [0, 1],
        y: [14, 0],
        delay: stagger(55, { start: 20 }),
        duration: 480,
        ease: "out(4)",
      });
    });

    return () => scope.revert();
  }, [selector, animationKey]);

  return root;
}
