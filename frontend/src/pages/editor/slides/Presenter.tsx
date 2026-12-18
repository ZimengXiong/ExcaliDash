import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { MainMenu, useI18n } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import {
  ChevronLeft,
  ChevronRight,
  Maximize,
  Minimize,
  MonitorSpeaker,
  Presentation,
  Square,
  Sparkles,
  X,
} from "lucide-react";
import clsx from "clsx";
import { enterFullscreen, exitFullscreen, isFullscreen } from "./fullscreen";
import {
  channelName,
  newSessionId,
  parseToShowMessage,
  type PresenterState,
  type SlideInfo,
  type ToViewMessage,
  type ViewCommand,
} from "./presenterChannel";
import { getStartIndex, keyToCommand, navigate } from "./presenterNav";
import {
  startPresentation,
  stopPresentation,
  usePresenterRequest,
} from "./presenterStore";
import {
  pauseTimer,
  resumeTimer,
  startTimer,
  type TimerState,
} from "./presenterTimer";
import { openPresenterViewWindow } from "./presenterWindow";
import {
  getSlideBackground,
  renderSlidePng,
  renderSlideSvg,
} from "./renderSlide";
import {
  getCachedScreens,
  getScreens,
  pickAudienceScreen,
  primeScreenDetails,
  supportsScreenPlacement,
  type ScreenInfo,
} from "./screens";
import { hasSecondScreen } from "./secondScreen";
import { getVisibleSlides, type FrameLike, type Slide } from "./slideModel";
import { useSlidesT } from "./slidesI18n";
import { useSlides } from "./useSlides";
import "./slides.css";

const CONTROLS_HIDE_MS = 2500;
const HINT_MS = 7000;
const FADE_STORAGE_KEY = "excalidash.slides.fade";

const readFade = () => {
  try {
    return window.localStorage.getItem(FADE_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
};

let mountedPresenters = 0;

/**
 * Whether the current click or key press still allows full screen and
 * pop-ups (Chromium's navigator.userActivation; assume yes elsewhere).
 */
const stillActivated = () =>
  (navigator as Navigator & { userActivation?: { isActive: boolean } })
    .userActivation?.isActive ?? true;
/** Window-management permission refused: use plain pop-ups from then on. */
let placementRefused = false;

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
 * Mounts the full-screen slideshow when a presentation is requested. Render
 * as a child of <Excalidraw> (for i18n); the overlay itself is portalled to
 * <body> so it covers the whole app and sits outside Excalidraw's key handling.
 */
export const SlidesPresenter: React.FC<{
  api: ExcalidrawImperativeAPI | null;
}> = ({ api }) => {
  const request = usePresenterRequest();
  // Leaving the editor ends the show (deferred, so StrictMode's dev-only
  // unmount/remount does not end it).
  useEffect(() => {
    mountedPresenters += 1;
    return () => {
      mountedPresenters -= 1;
      window.setTimeout(() => {
        if (mountedPresenters === 0) stopPresentation();
      }, 0);
    };
  }, []);
  if (!request.open || !api) return null;
  return createPortal(
    <PresenterOverlay api={api} startFrameId={request.startFrameId} />,
    document.body,
  );
};

type Wanted = { key: string; frameId: string };

type SlideRenderer<T> = (
  api: ExcalidrawImperativeAPI,
  frameId: string,
) => Promise<T | null>;

// Inline SVG for the audience view: uses the page's loaded fonts, so fonts
// are not embedded.
const renderAudienceSlide: SlideRenderer<SVGSVGElement> = (api, frameId) =>
  renderSlideSvg(api, frameId, { inlineFonts: false });

// PNG for the presenter-view page (another window, drawn here where the
// editor's fonts are loaded).
const renderPreviewSlide: SlideRenderer<string> = (api, frameId) =>
  renderSlidePng(api, frameId, 1600);

/**
 * Renders the wanted slides one at a time, in order (current first, then the
 * neighbours), and keeps only wanted entries. Values are null when rendering
 * failed; a missing key means "not rendered yet".
 */
const useRenderedSlides = <T,>(
  api: ExcalidrawImperativeAPI,
  wanted: Wanted[],
  render: SlideRenderer<T>,
) => {
  const [cache, setCache] = useState<ReadonlyMap<string, T | null>>(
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
    const store = (value: T | null) => {
      if (cancelled) return;
      const keep = new Set(list.map((item) => item.key));
      setCache((previous) => {
        const next = new Map([...previous].filter(([key]) => keep.has(key)));
        next.set(missing.key, value);
        return next;
      });
    };
    render(api, missing.frameId)
      .then((value) => store(value))
      .catch((error) => {
        console.warn("[slides] slide render failed", missing.frameId, error);
        store(null);
      });
    return () => {
      cancelled = true;
    };
  }, [api, cache, signature, render]);

  return cache;
};

const toSlideInfo = (
  slide: Slide<FrameLike>,
  key: string,
  title: string,
): SlideInfo => ({ key, title, notes: slide.notes });

const PresenterOverlay: React.FC<{
  api: ExcalidrawImperativeAPI;
  startFrameId: string | null;
}> = ({ api, startFrameId }) => {
  const t = useSlidesT();
  const { langCode } = useI18n();
  const { slides, contentKeys, renderKey } = useSlides(api);
  const visible = useMemo(() => getVisibleSlides(slides), [slides]);
  const total = visible.length;
  const [index, setIndex] = useState(() => getStartIndex(slides, startFrameId));
  const shownIndex = Math.min(index, total);
  const current = shownIndex < total ? visible[shownIndex] : null;
  const nextSlide = shownIndex + 1 < total ? visible[shownIndex + 1] : null;

  const [black, setBlack] = useState(false);
  const [fade, setFade] = useState(readFade);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isFullscreenState, setIsFullscreen] = useState(false);
  const [displayed, setDisplayed] = useState<{
    key: string;
    svg: SVGSVGElement | null;
  } | null>(null);
  const [timer, setTimer] = useState<TimerState>(() => startTimer(Date.now()));

  // Presenter view: a separate page synced over BroadcastChannel.
  const [session] = useState(newSessionId);
  const [viewConnected, setViewConnected] = useState(false);
  const [viewHellos, setViewHellos] = useState(0);
  const [viewBlocked, setViewBlocked] = useState(false);
  const [showScreenHint, setShowScreenHint] = useState(false);
  // Permission just granted but the key press expired: "press P again".
  const [screensReady, setScreensReady] = useState(false);
  // Detected without any prompt; Chromium only (see secondScreen.ts).
  const secondScreen = hasSecondScreen();

  const overlayRef = useRef<HTMLDivElement>(null);
  const hideTimerRef = useRef<number | undefined>(undefined);
  const leavingFullscreenRef = useRef(false);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const commandRef = useRef<(command: ViewCommand) => void>(() => {});
  const hintShownRef = useRef(false);
  const viewWindowRef = useRef<Window | null>(null);

  const keyOf = (frameId: string) =>
    `${frameId}|${renderKey}|${contentKeys.get(frameId) ?? ""}`;
  const titleOf = (slide: Slide<FrameLike>, position: number) =>
    slide.frame.name || t("slide", { n: position + 1 });
  const wanted: Wanted[] = [shownIndex, shownIndex + 1, shownIndex - 1]
    .filter((i) => i >= 0 && i < total)
    .map((i) => ({
      key: keyOf(visible[i].frameId),
      frameId: visible[i].frameId,
    }));
  const images = useRenderedSlides(api, wanted, renderAudienceSlide);
  const currentKey = current ? keyOf(current.frameId) : null;
  const currentSvg = currentKey ? images.get(currentKey) : undefined;
  const background = getSlideBackground(api);

  const previewWanted: Wanted[] = viewConnected
    ? [current, nextSlide].flatMap((slide) =>
        slide ? [{ key: keyOf(slide.frameId), frameId: slide.frameId }] : [],
      )
    : [];
  const previews = useRenderedSlides(api, previewWanted, renderPreviewSlide);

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

  // Must run in a click or key press in this window (browser rule).
  const toggleFullscreen = () => {
    if (isFullscreen()) {
      leavingFullscreenRef.current = true;
      exitFullscreen();
    } else {
      enterFullscreen().catch(() => {});
    }
  };

  const go = (command: "next" | "prev" | "first" | "last") => {
    setBlack(false);
    setIndex((i) => navigate(Math.min(i, total), total, command));
  };

  const toggleTimer = () =>
    setTimer((state) =>
      state.pausedAt === null
        ? pauseTimer(state, Date.now())
        : resumeTimer(state, Date.now()),
    );

  /**
   * Opens the presenter view (toolbar button or P; must run in that click
   * or key press). One screen, or a browser that cannot tell: plain pop-up.
   * Two screens: ask for the screen layout once (permission prompt), put the
   * slides full screen on the other screen and open the presenter view on
   * this one; if refused, plain pop-up.
   */
  const openPresenterView = () => {
    // Already open: nothing to do. Placing again would treat the projector
    // (where the slides now are) as "this" screen and move the slides back,
    // and focusing the window from a full-screen page makes Chrome leave
    // full screen.
    const existing = viewWindowRef.current;
    if (existing && !existing.closed) return;
    setViewBlocked(false);
    setShowScreenHint(false);
    setScreensReady(false);
    // Chrome leaves full screen when a full-screen page opens a pop-up: that
    // is not the presenter pressing Esc, so it must not end the show.
    const expectFullscreenExit = () => {
      leavingFullscreenRef.current = isFullscreen();
      window.setTimeout(() => {
        leavingFullscreenRef.current = false;
      }, 1500);
    };
    const opened = (popup: Window | null) => {
      viewWindowRef.current = popup;
      if (!popup) setViewBlocked(true);
    };
    const openPlain = () => {
      expectFullscreenExit();
      opened(openPresenterViewWindow(session));
    };
    const placeAndOpen = (details: {
      screens: ScreenInfo[];
      currentScreen: ScreenInfo;
    }) => {
      const target = pickAudienceScreen(details.screens, details.currentScreen);
      if (!target) {
        openPlain();
        return;
      }
      // Moving full screen to another screen can report an exit first.
      expectFullscreenExit();
      enterFullscreen(target).catch(() => {});
      // Allowed right after full screen on another screen ("companion window").
      opened(openPresenterViewWindow(session, details.currentScreen));
    };
    if (!secondScreen || !supportsScreenPlacement() || placementRefused) {
      openPlain();
      return;
    }
    const cached = getCachedScreens();
    if (cached) {
      placeAndOpen(cached);
      return;
    }
    // First time: the browser asks for permission. A prompt can take the
    // page out of full screen (not an Esc: keep the show), and answering it
    // can outlast the key press, after which the browser refuses both the
    // move and the pop-up. Then ask for P again: the screens are known now
    // and the second P works in one go.
    leavingFullscreenRef.current = isFullscreen();
    void getScreens().then((details) => {
      leavingFullscreenRef.current = false;
      if (!details) {
        placementRefused = true;
        if (stillActivated()) openPlain();
        else setViewBlocked(true);
        return;
      }
      if (stillActivated()) placeAndOpen(details);
      else setScreensReady(true);
    });
  };

  // Commands from the presenter view; latest closures via a ref.
  useEffect(() => {
    commandRef.current = (command) => {
      if (command === "end") stopPresentation();
      else if (command === "black") setBlack((value) => !value);
      else if (command === "timerToggle") toggleTimer();
      else if (command === "timerReset") setTimer(startTimer(Date.now()));
      else go(command);
    };
  });

  // Channel to the presenter view. Closing the view ("bye") only stops the
  // updates; the slideshow goes on. Ending the slideshow tells the view.
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(channelName(session));
    channelRef.current = channel;
    channel.onmessage = (event) => {
      const message = parseToShowMessage(event.data);
      if (!message) return;
      if (message.type === "hello") {
        setViewConnected(true);
        setViewHellos((count) => count + 1);
      } else if (message.type === "bye") {
        setViewConnected(false);
      } else {
        commandRef.current(message.command);
      }
    };
    return () => {
      channel.postMessage({ type: "ended" } satisfies ToViewMessage);
      channel.close();
      channelRef.current = null;
    };
  }, [session]);

  const viewState: PresenterState = {
    index: shownIndex,
    total,
    black,
    audienceFullscreen: isFullscreenState,
    langCode,
    timer,
    current: current
      ? toSlideInfo(
          current,
          keyOf(current.frameId),
          titleOf(current, shownIndex),
        )
      : null,
    next: nextSlide
      ? toSlideInfo(
          nextSlide,
          keyOf(nextSlide.frameId),
          titleOf(nextSlide, shownIndex + 1),
        )
      : null,
  };
  const viewStateJson = JSON.stringify(viewState);
  useEffect(() => {
    if (!viewConnected) return;
    channelRef.current?.postMessage({
      type: "state",
      state: JSON.parse(viewStateJson) as PresenterState,
    } satisfies ToViewMessage);
  }, [viewStateJson, viewConnected, viewHellos]);
  useEffect(() => {
    if (!viewConnected) return;
    for (const [key, dataUrl] of previews) {
      channelRef.current?.postMessage({
        type: "image",
        key,
        dataUrl,
      } satisfies ToViewMessage);
    }
  }, [previews, viewConnected, viewHellos]);

  // Full screen is requested by the click that started the show (see
  // startPresentation). Here: track it; leaving full screen (Esc) ends the
  // show, unless we left it on purpose (F, moving to another screen). On
  // first entering full screen with a second screen, hint at P once.
  useEffect(() => {
    overlayRef.current?.focus();
    if (hasSecondScreen()) void primeScreenDetails();
    let hintTimer: number | undefined;
    const maybeHint = () => {
      if (hintShownRef.current || !hasSecondScreen()) return;
      hintShownRef.current = true;
      setShowScreenHint(true);
      hintTimer = window.setTimeout(() => setShowScreenHint(false), HINT_MS);
    };
    setIsFullscreen(isFullscreen());
    if (isFullscreen()) maybeHint();
    const onFullscreenChange = () => {
      const active = isFullscreen();
      setIsFullscreen(active);
      if (active) {
        maybeHint();
      } else if (leavingFullscreenRef.current) {
        leavingFullscreenRef.current = false;
      } else {
        stopPresentation();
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
      window.clearTimeout(hintTimer);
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
      else if (command === "presenterView") openPresenterView();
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
              label={titleOf(current, shownIndex)}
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
          {isFullscreenState ? <Minimize size={18} /> : <Maximize size={18} />}
        </ControlButton>
        <ControlButton
          title={
            secondScreen ? t("openPresenterViewSecond") : t("openPresenterView")
          }
          pressed={viewConnected}
          highlight={secondScreen}
          onClick={openPresenterView}
        >
          <MonitorSpeaker size={18} />
        </ControlButton>
        <ControlButton title={t("exit")} onClick={stopPresentation}>
          <X size={18} />
        </ControlButton>
      </div>
      {viewBlocked ? (
        <p className="excalidash-presenter-notice">{t("popupBlocked")}</p>
      ) : screensReady ? (
        <p className="excalidash-presenter-notice excalidash-presenter-notice--info">
          {t("screensReady")}
        </p>
      ) : viewConnected && !isFullscreenState ? (
        <p className="excalidash-presenter-notice excalidash-presenter-notice--info">
          {t("pressFForFullscreen")}
        </p>
      ) : showScreenHint ? (
        <p className="excalidash-presenter-notice excalidash-presenter-notice--info">
          {t("secondScreenHint")}
        </p>
      ) : null}
    </div>
  );
};

const ControlButton: React.FC<{
  title: string;
  onClick: () => void;
  pressed?: boolean;
  /** Draws attention (presenter view with a second screen attached). */
  highlight?: boolean;
  children: React.ReactNode;
}> = ({ title, onClick, pressed, highlight, children }) => (
  <button
    type="button"
    title={title}
    aria-label={title}
    aria-pressed={pressed}
    onClick={onClick}
    className={clsx(
      "rounded-md p-1.5 hover:bg-white/20",
      pressed && "bg-white/25",
      highlight && "excalidash-presenter-control--highlight",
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
  // The SVG box must have the frame's proportions: inline SVG draws content
  // outside its viewBox when the box is larger, i.e. elements sticking out of
  // the frame would show. slides.css sizes it from --slide-ratio.
  const viewBox = svg.viewBox?.baseVal;
  const ratio =
    viewBox && viewBox.width > 0 && viewBox.height > 0
      ? viewBox.width / viewBox.height
      : 16 / 9;
  return (
    <div
      ref={hostRef}
      role="img"
      aria-label={label}
      className={className}
      style={{ "--slide-ratio": String(ratio) } as React.CSSProperties}
    />
  );
};
