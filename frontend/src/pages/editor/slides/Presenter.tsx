import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { MainMenu } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import {
  ChevronLeft,
  ChevronRight,
  Maximize,
  Minimize,
  Presentation,
  Square,
  Sparkles,
  X,
} from "lucide-react";
import clsx from "clsx";
import { getVisibleSlides } from "./slideModel";
import { getStartIndex, keyToCommand, navigate } from "./presenterNav";
import {
  startPresentation,
  stopPresentation,
  usePresenterRequest,
} from "./presenterStore";
import { getSlideBackground, renderSlideSvg } from "./renderSlide";
import { useSlidesT } from "./slidesI18n";
import { useSlides } from "./useSlides";

const CONTROLS_HIDE_MS = 2500;
const FADE_STORAGE_KEY = "excalidash.slides.fade";

const readFade = () => {
  try {
    return window.localStorage.getItem(FADE_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
};

/** Main-menu entry that starts the presentation at the first slide. */
export const PresentMenuItem: React.FC = () => {
  const t = useSlidesT();
  return (
    <MainMenu.Item
      onSelect={() => startPresentation()}
      icon={<Presentation size={16} />}
    >
      {t("present")}
    </MainMenu.Item>
  );
};

/**
 * Mounts the full-screen presenter when a presentation is requested. Render
 * as a child of <Excalidraw> (for i18n); the overlay itself is portalled to
 * <body> so it covers the whole app and sits outside Excalidraw's key handling.
 */
export const SlidesPresenter: React.FC<{
  api: ExcalidrawImperativeAPI | null;
}> = ({ api }) => {
  const request = usePresenterRequest();
  if (!request.open || !api) return null;
  return createPortal(
    <PresenterOverlay api={api} startFrameId={request.startFrameId} />,
    document.body,
  );
};

type Wanted = { key: string; frameId: string };

/**
 * Renders the wanted slides one at a time (first = current, then the
 * neighbours), keeping only wanted entries. Values are detached SVG elements,
 * or null when rendering failed.
 */
const useSlideImages = (api: ExcalidrawImperativeAPI, wanted: Wanted[]) => {
  const [cache, setCache] = useState<ReadonlyMap<string, SVGSVGElement | null>>(
    () => new Map(),
  );
  const signature = wanted.map((w) => `${w.key}\t${w.frameId}`).join("\n");

  useEffect(() => {
    const list = signature
      ? signature.split("\n").map((line) => {
          const [key, frameId] = line.split("\t");
          return { key, frameId };
        })
      : [];
    const missing = list.find((item) => !cache.has(item.key));
    if (!missing) return;
    let cancelled = false;
    const store = (svg: SVGSVGElement | null) => {
      if (cancelled) return;
      const keep = new Set(list.map((item) => item.key));
      setCache((previous) => {
        const next = new Map([...previous].filter(([key]) => keep.has(key)));
        next.set(missing.key, svg);
        return next;
      });
    };
    // Shown inline (not in an <img>), so the page's already loaded fonts
    // apply and nothing has to be fetched or embedded.
    renderSlideSvg(api, missing.frameId, { inlineFonts: false })
      .then((svg) => store(svg))
      .catch((error) => {
        console.warn("[slides] slide render failed", missing.frameId, error);
        store(null);
      });
    return () => {
      cancelled = true;
    };
  }, [api, cache, signature]);

  return cache;
};

const PresenterOverlay: React.FC<{
  api: ExcalidrawImperativeAPI;
  startFrameId: string | null;
}> = ({ api, startFrameId }) => {
  const t = useSlidesT();
  const { slides, contentKeys, renderKey } = useSlides(api);
  const visible = useMemo(() => getVisibleSlides(slides), [slides]);
  const total = visible.length;
  const [index, setIndex] = useState(() => getStartIndex(slides, startFrameId));
  const shownIndex = Math.min(index, total);
  const current = shownIndex < total ? visible[shownIndex] : null;

  const [black, setBlack] = useState(false);
  const [fade, setFade] = useState(readFade);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [displayed, setDisplayed] = useState<{
    key: string;
    svg: SVGSVGElement | null;
  } | null>(null);

  const overlayRef = useRef<HTMLDivElement>(null);
  const hideTimerRef = useRef<number | undefined>(undefined);
  const leavingFullscreenRef = useRef(false);

  const keyOf = (frameId: string) =>
    `${frameId}|${renderKey}|${contentKeys.get(frameId) ?? ""}`;
  const wanted: Wanted[] = [shownIndex, shownIndex + 1, shownIndex - 1]
    .filter((i) => i >= 0 && i < total)
    .map((i) => ({
      key: keyOf(visible[i].frameId),
      frameId: visible[i].frameId,
    }));
  const images = useSlideImages(api, wanted);
  const currentKey = current ? keyOf(current.frameId) : null;
  const currentSvg = currentKey ? images.get(currentKey) : undefined;
  const background = getSlideBackground(api);

  // Show a slide once rendered; until then keep the previous one on screen.
  useEffect(() => {
    if (currentKey && currentSvg !== undefined) {
      setDisplayed({ key: currentKey, svg: currentSvg });
    }
  }, [currentKey, currentSvg]);

  const showControls = () => {
    setControlsVisible(true);
    window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(
      () => setControlsVisible(false),
      CONTROLS_HIDE_MS,
    );
  };

  const toggleFullscreen = () => {
    const element = overlayRef.current;
    if (!element) return;
    if (document.fullscreenElement) {
      leavingFullscreenRef.current = true;
      document.exitFullscreen().catch(() => {});
    } else {
      element.requestFullscreen?.().catch(() => {});
    }
  };

  const go = (command: "next" | "prev" | "first" | "last") => {
    setBlack(false);
    setIndex((i) => navigate(Math.min(i, total), total, command));
  };

  // Enter full screen on open; leaving full screen with Esc ends the show.
  useEffect(() => {
    const element = overlayRef.current;
    element?.focus();
    element?.requestFullscreen?.().catch(() => {});
    const onFullscreenChange = () => {
      const active = document.fullscreenElement === element;
      setIsFullscreen(active);
      if (!active) {
        if (leavingFullscreenRef.current) leavingFullscreenRef.current = false;
        else stopPresentation();
      }
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    const hideTimer = hideTimerRef;
    hideTimer.current = window.setTimeout(
      () => setControlsVisible(false),
      CONTROLS_HIDE_MS,
    );
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      window.clearTimeout(hideTimer.current);
      if (document.fullscreenElement === element) {
        document.exitFullscreen().catch(() => {});
      }
    };
  }, []);

  // Keys: handled in the capture phase and never passed on, so the editor
  // behind does not move, delete or pan anything while presenting.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      event.stopPropagation();
      if (event.type !== "keydown") return;
      const command = keyToCommand(event);
      if (!command) return;
      event.preventDefault();
      if (command === "exit") stopPresentation();
      else if (command === "black") setBlack((value) => !value);
      else if (command === "fullscreen") toggleFullscreen();
      else go(command);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKey, true);
    };
  });

  const toggleFade = () =>
    setFade((value) => {
      try {
        window.localStorage.setItem(FADE_STORAGE_KEY, String(!value));
      } catch {
        // storage unavailable: keep for this presentation only
      }
      return !value;
    });

  let message: string | null = null;
  if (total === 0) message = t("noSlides");
  else if (!current) message = t("endOfShow");
  else if (displayed?.key === currentKey && displayed.svg === null)
    message = t("renderFailed");

  return (
    <div
      ref={overlayRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={t("present")}
      data-testid="slides-presenter"
      className={clsx(
        "excalidash-presenter",
        !controlsVisible && "excalidash-presenter--idle",
      )}
      onMouseMove={showControls}
      onClick={() => go("next")}
    >
      <div className="excalidash-presenter-stage">
        {current && displayed && displayed.svg ? (
          <>
            <div
              className="excalidash-presenter-background"
              style={{
                backgroundColor: background.color,
                filter: background.filter,
              }}
            />
            <InlineSvg
              key={displayed.key}
              svg={displayed.svg}
              label={current.frame.name || t("slide", { n: shownIndex + 1 })}
              className={clsx(
                "excalidash-presenter-slide",
                fade && "excalidash-presenter-slide--fade",
              )}
            />
          </>
        ) : null}
      </div>
      {message ? (
        <p className="excalidash-presenter-message">{message}</p>
      ) : null}
      {black ? <div className="excalidash-presenter-black" /> : null}
      <div
        className="excalidash-presenter-controls"
        onClick={(event) => event.stopPropagation()}
      >
        <ControlButton title={t("previous")} onClick={() => go("prev")}>
          <ChevronLeft size={20} />
        </ControlButton>
        <span className="min-w-16 text-center text-sm tabular-nums">
          {t("counter", { n: Math.min(shownIndex + 1, total), total })}
        </span>
        <ControlButton title={t("next")} onClick={() => go("next")}>
          <ChevronRight size={20} />
        </ControlButton>
        <span className="mx-1 h-5 w-px bg-white/30" />
        <ControlButton title={t("fade")} pressed={fade} onClick={toggleFade}>
          <Sparkles size={18} />
        </ControlButton>
        <ControlButton
          title={t("black")}
          pressed={black}
          onClick={() => setBlack((value) => !value)}
        >
          <Square size={18} />
        </ControlButton>
        <ControlButton title={t("fullscreen")} onClick={toggleFullscreen}>
          {isFullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
        </ControlButton>
        <ControlButton title={t("exit")} onClick={stopPresentation}>
          <X size={18} />
        </ControlButton>
      </div>
    </div>
  );
};

const ControlButton: React.FC<{
  title: string;
  onClick: () => void;
  pressed?: boolean;
  children: React.ReactNode;
}> = ({ title, onClick, pressed, children }) => (
  <button
    type="button"
    title={title}
    aria-label={title}
    aria-pressed={pressed}
    onClick={onClick}
    className={clsx(
      "rounded-md p-1.5 hover:bg-white/20",
      pressed && "bg-white/25",
    )}
  >
    {children}
  </button>
);

/**
 * Mounts an exported slide SVG into the page. Inline SVG uses the fonts the
 * editor has already loaded and shows embedded images like the canvas does;
 * an <img> would need fonts embedded and isolates the SVG document.
 */
const InlineSvg: React.FC<{
  svg: SVGSVGElement;
  label: string;
  className?: string;
}> = ({ svg, label, className }) => {
  const hostRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    host.replaceChildren(svg);
    return () => {
      if (svg.parentNode === host) host.removeChild(svg);
    };
  }, [svg]);
  return (
    <div ref={hostRef} role="img" aria-label={label} className={className} />
  );
};
