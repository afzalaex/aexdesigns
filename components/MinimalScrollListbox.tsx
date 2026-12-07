"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import styles from "./EveryDays2026Viewer.module.css";

const MIN_THUMB_HEIGHT_PX = 24;
const TRACK_VERTICAL_MARGIN_PX = 2;

type MinimalScrollListboxProps = {
  id: string;
  ariaLabel: string;
  children: ReactNode;
};

/**
 * Listbox with native scrolling and an explicit flat-rectangle scroll bar
 * so the indicator remains visible and draggable across desktop and mobile browsers.
 */
export function MinimalScrollListbox({
  id,
  ariaLabel,
  children,
}: MinimalScrollListboxProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLDivElement | null>(null);
  const metricsRef = useRef({ height: MIN_THUMB_HEIGHT_PX, top: 0 });
  const dragRef = useRef<{
    pointerId: number;
    startY: number;
    startScrollTop: number;
  } | null>(null);
  const [hasOverflow, setHasOverflow] = useState(false);

  const syncScrollbar = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) {
      return;
    }

    const { clientHeight, scrollHeight, scrollTop } = viewport;
    const maxScroll = scrollHeight - clientHeight;
    const nextOverflow = maxScroll > 1;

    setHasOverflow((current) => (current === nextOverflow ? current : nextOverflow));

    if (!nextOverflow) {
      return;
    }

    const trackHeight =
      trackRef.current?.clientHeight ||
      Math.max(0, clientHeight - TRACK_VERTICAL_MARGIN_PX * 2);

    if (trackHeight <= 0) {
      return;
    }

    const rawHeight = (clientHeight / scrollHeight) * trackHeight;
    const thumbHeight = Math.max(
      Math.min(MIN_THUMB_HEIGHT_PX, trackHeight),
      Math.min(trackHeight, Math.round(rawHeight))
    );
    const maxThumbTop = Math.max(0, trackHeight - thumbHeight);
    const scrollRatio =
      maxScroll > 0 ? Math.min(1, Math.max(0, scrollTop / maxScroll)) : 0;
    const thumbTop = scrollRatio * maxThumbTop;

    metricsRef.current = { height: thumbHeight, top: thumbTop };

    const thumb = thumbRef.current;
    if (thumb) {
      thumb.style.height = `${thumbHeight}px`;
      thumb.style.transform = `translate3d(0, ${thumbTop}px, 0)`;
    }
  }, []);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (viewport) {
      const selected = viewport.querySelector<HTMLElement>('[aria-selected="true"]');
      selected?.scrollIntoView({ block: "nearest" });
    }
    syncScrollbar();
  }, [children, hasOverflow, syncScrollbar]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || typeof ResizeObserver === "undefined") {
      return;
    }

    const observer = new ResizeObserver(() => {
      syncScrollbar();
    });

    observer.observe(viewport);
    if (trackRef.current) {
      observer.observe(trackRef.current);
    }

    return () => {
      observer.disconnect();
    };
  }, [hasOverflow, syncScrollbar]);

  function handleTrackPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (event.target === thumbRef.current) {
      return;
    }

    const viewport = viewportRef.current;
    const track = trackRef.current;
    if (!viewport || !track) {
      return;
    }

    event.preventDefault();
    const rect = track.getBoundingClientRect();
    const thumbHeight = metricsRef.current.height;
    const maxThumbTop = Math.max(1, rect.height - thumbHeight);
    const desiredTop = event.clientY - rect.top - thumbHeight / 2;
    const ratio = Math.min(1, Math.max(0, desiredTop / maxThumbTop));
    viewport.scrollTop = ratio * (viewport.scrollHeight - viewport.clientHeight);
  }

  function handleThumbPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    const viewport = viewportRef.current;
    if (!viewport) {
      return;
    }

    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startScrollTop: viewport.scrollTop,
    };
  }

  function handleThumbPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    const viewport = viewportRef.current;
    const track = trackRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !viewport || !track) {
      return;
    }

    const maxScroll = viewport.scrollHeight - viewport.clientHeight;
    const maxThumbTop = Math.max(1, track.clientHeight - metricsRef.current.height);
    const deltaY = event.clientY - drag.startY;
    viewport.scrollTop = drag.startScrollTop + (deltaY / maxThumbTop) * maxScroll;
  }

  function handleThumbPointerEnd(event: React.PointerEvent<HTMLDivElement>) {
    if (dragRef.current?.pointerId === event.pointerId) {
      dragRef.current = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    }
  }

  function handleListKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const viewport = viewportRef.current;
    if (!viewport) {
      return;
    }

    const options = Array.from(
      viewport.querySelectorAll<HTMLElement>('[role="option"]:not([disabled])')
    );
    if (options.length === 0) {
      return;
    }

    const currentIndex = options.indexOf(document.activeElement as HTMLElement);
    let nextIndex = -1;

    switch (event.key) {
      case "ArrowDown":
        nextIndex = currentIndex === -1 ? 0 : Math.min(currentIndex + 1, options.length - 1);
        break;
      case "ArrowUp":
        nextIndex = currentIndex <= 0 ? 0 : currentIndex - 1;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = options.length - 1;
        break;
      default:
        return;
    }

    event.preventDefault();
    const targetOption = options[nextIndex];
    targetOption.focus();
    targetOption.scrollIntoView({ block: "nearest" });
  }

  return (
    <div className={styles.selectorMenuShell}>
      <div
        ref={viewportRef}
        id={id}
        className={styles.selectorMenu}
        role="listbox"
        aria-label={ariaLabel}
        onScroll={syncScrollbar}
        onKeyDown={handleListKeyDown}
      >
        {children}
      </div>
      {hasOverflow ? (
        <div
          ref={trackRef}
          className={styles.selectorScrollTrack}
          aria-hidden="true"
          onPointerDown={handleTrackPointerDown}
        >
          <div
            ref={thumbRef}
            className={styles.selectorScrollThumb}
            onPointerDown={handleThumbPointerDown}
            onPointerMove={handleThumbPointerMove}
            onPointerUp={handleThumbPointerEnd}
            onPointerCancel={handleThumbPointerEnd}
          />
        </div>
      ) : null}
    </div>
  );
}
