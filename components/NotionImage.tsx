"use client";

import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { CardImageSequenceContext } from "./ScrollReveal";

type NotionImageProps = {
  primarySrc: string;
  fallbackSrc?: string;
  alt: string;
  eager?: boolean;
};

function BaseNotionImage({
  primarySrc,
  fallbackSrc,
  alt,
  eager = false,
}: NotionImageProps) {
  const imageSequence = useContext(CardImageSequenceContext);
  const shouldLoad = imageSequence?.shouldLoad ?? true;
  const shouldRevealInSequence = imageSequence?.shouldReveal ?? true;
  const reportImageReady = imageSequence?.reportImageReady;
  const [src, setSrc] = useState(
    shouldLoad ? primarySrc || fallbackSrc || "" : ""
  );
  const [isLoaded, setIsLoaded] = useState(false);
  const hasReportedReadyRef = useRef(false);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const reportImageReadyRef = useRef(reportImageReady);
  reportImageReadyRef.current = reportImageReady;

  const markImageReady = useCallback(() => {
    if (hasReportedReadyRef.current) {
      return;
    }

    hasReportedReadyRef.current = true;
    reportImageReadyRef.current?.();
  }, []);

  useEffect(() => {
    hasReportedReadyRef.current = false;
    setIsLoaded(false);
    setSrc(shouldLoad ? primarySrc || fallbackSrc || "" : "");
  }, [shouldLoad, primarySrc, fallbackSrc]);

  useEffect(() => {
    const img = imgRef.current;

    if (!shouldLoad || !src || !img) {
      return;
    }

    if (!(img.complete && img.naturalWidth > 0)) {
      return;
    }

    let cancelled = false;
    let outerFrameId = 0;
    let innerFrameId = 0;

    outerFrameId = window.requestAnimationFrame(() => {
      innerFrameId = window.requestAnimationFrame(() => {
        if (cancelled) {
          return;
        }

        setIsLoaded(true);
        markImageReady();
      });
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(outerFrameId);
      window.cancelAnimationFrame(innerFrameId);
    };
  }, [src, shouldLoad, markImageReady]);

  if (!src) {
    return null;
  }

  const shouldReveal = isLoaded && shouldRevealInSequence;

  return (
    <img
      ref={imgRef}
      src={src}
      alt={alt}
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager ? "high" : "auto"}
      decoding="async"
      style={{
        opacity: shouldReveal ? 1 : 0,
        transition: "opacity 0.5s ease-out",
        width: "100%",
        height: "100%",
        objectFit: "cover",
      }}
      onLoad={() => {
        setIsLoaded(true);
        markImageReady();
      }}
      onError={() => {
        if (fallbackSrc && src !== fallbackSrc) {
          setSrc(fallbackSrc);
          setIsLoaded(false);
          return;
        }

        markImageReady();
        setSrc("");
      }}
    />
  );
}

export function NotionImage(props: NotionImageProps) {
  return <BaseNotionImage {...props} />;
}

export function NotionCardImage(props: NotionImageProps) {
  return <BaseNotionImage {...props} eager={props.eager ?? true} />;
}
