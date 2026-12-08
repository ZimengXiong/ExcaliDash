import React, { useEffect, useMemo, useState } from "react";
import {
  channelName,
  parseToViewMessage,
  type PresenterState,
  type ToShowMessage,
  type ViewCommand,
} from "./presenterChannel";
import { keyToCommand } from "./presenterNav";
import { PresenterView } from "./PresenterView";
import { translateSlides, type SlidesStringKey } from "./slidesI18n";
import type { FrameLike, Slide } from "./slideModel";

/**
 * Presenter-view page (route /presenter-view?session=…), opened in its own
 * window by the slideshow. It holds no drawing data: it renders the state and
 * slide images the slideshow broadcasts, and sends commands back. Closing it
 * leaves the slideshow running.
 */
export const PresenterViewPage: React.FC = () => {
  const session = useMemo(
    () => new URLSearchParams(window.location.search).get("session") ?? "",
    [],
  );
  const [state, setState] = useState<PresenterState | null>(null);
  const [images, setImages] = useState<ReadonlyMap<string, string | null>>(
    () => new Map(),
  );
  const [ended, setEnded] = useState(false);
  const [channel, setChannel] = useState<BroadcastChannel | null>(null);

  const langCode = state?.langCode ?? navigator.language ?? "en";
  const t = (key: SlidesStringKey, vars?: Record<string, string | number>) =>
    translateSlides(langCode, key, vars);

  useEffect(() => {
    if (!session || typeof BroadcastChannel === "undefined") return;
    const bc = new BroadcastChannel(channelName(session));
    setChannel(bc);
    bc.onmessage = (event) => {
      const message = parseToViewMessage(event.data);
      if (!message) return;
      if (message.type === "state") {
        setState(message.state);
        setEnded(false);
      } else if (message.type === "image") {
        setImages((previous) =>
          new Map(previous).set(message.key, message.dataUrl),
        );
      } else {
        setEnded(true);
        window.setTimeout(() => window.close(), 1500);
      }
    };
    const hello: ToShowMessage = { type: "hello" };
    bc.postMessage(hello);
    const bye = () => bc.postMessage({ type: "bye" } satisfies ToShowMessage);
    window.addEventListener("pagehide", bye);
    return () => {
      window.removeEventListener("pagehide", bye);
      bye();
      bc.close();
    };
  }, [session]);

  // Keep only the images still in use.
  const currentKey = state?.current?.key;
  const nextKey = state?.next?.key;
  useEffect(() => {
    setImages((previous) => {
      const keep = [...previous].filter(
        ([key]) => key === currentKey || key === nextKey,
      );
      return keep.length === previous.size ? previous : new Map(keep);
    });
  }, [currentKey, nextKey]);

  const send = (command: ViewCommand) =>
    channel?.postMessage({ type: "command", command } satisfies ToShowMessage);

  useEffect(() => {
    document.title = translateSlides(langCode, "presenterViewTitle");
  }, [langCode]);

  // Same keys as the slideshow (P and F do nothing here).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const command = keyToCommand(event);
      if (!command || !channel) return;
      const map: Partial<Record<typeof command, ViewCommand>> = {
        next: "next",
        prev: "prev",
        first: "first",
        last: "last",
        black: "black",
        exit: "end",
      };
      const viewCommand = map[command];
      if (!viewCommand) return;
      event.preventDefault();
      channel.postMessage({
        type: "command",
        command: viewCommand,
      } satisfies ToShowMessage);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [channel]);

  if (!session) return <Message text={t("viewNoSession")} />;
  if (ended) return <Message text={t("viewEnded")} />;
  if (!state) return <Message text={t("viewWaiting")} />;

  const asSlide = (info: PresenterState["current"]): Slide<FrameLike> | null =>
    info
      ? {
          frameId: info.key,
          index: 0,
          hidden: false,
          hasExplicitOrder: false,
          notes: info.notes,
          frame: {
            id: info.key,
            type: "frame",
            x: 0,
            y: 0,
            width: 0,
            height: 0,
            name: info.title,
          },
        }
      : null;

  return (
    <PresenterView
      t={t}
      langCode={langCode}
      index={state.index}
      total={state.total}
      current={asSlide(state.current)}
      next={asSlide(state.next)}
      currentImage={state.current ? images.get(state.current.key) : null}
      nextImage={state.next ? images.get(state.next.key) : null}
      black={state.black}
      timer={state.timer}
      onTimerToggle={() => send("timerToggle")}
      onTimerReset={() => send("timerReset")}
      onPrev={() => send("prev")}
      onNext={() => send("next")}
      onBlack={() => send("black")}
      onEnd={() => send("end")}
      audienceFullscreen={state.audienceFullscreen}
    />
  );
};

const Message: React.FC<{ text: string }> = ({ text }) => (
  <div className="flex h-screen items-center justify-center bg-neutral-900 p-8 text-center text-lg text-neutral-300">
    {text}
  </div>
);
