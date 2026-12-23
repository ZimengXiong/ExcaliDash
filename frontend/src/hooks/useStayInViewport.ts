import { useLayoutEffect, type RefObject } from "react";

const EDGE_GAP = 8;

export const useStayInViewport = (ref: RefObject<HTMLElement>) => {
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.style.transform = "none";
    const rect = element.getBoundingClientRect();
    const parent = element.offsetParent?.getBoundingClientRect();
    const overflowX = rect.right - (window.innerWidth - EDGE_GAP);
    const overflowY = rect.bottom - (window.innerHeight - EDGE_GAP);
    const flippedLeft = (parent?.left ?? 0) - rect.width - EDGE_GAP;
    let x = 0;
    if (overflowX > 0) {
      x = flippedLeft >= EDGE_GAP ? flippedLeft - rect.left : -overflowX;
    }
    const y = overflowY > 0 ? -Math.min(overflowY, rect.top - EDGE_GAP) : 0;
    element.style.transform = x || y ? `translate(${x}px, ${y}px)` : "none";
  });
};
