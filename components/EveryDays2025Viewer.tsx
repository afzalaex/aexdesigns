"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import styles from "./EveryDays2026Viewer.module.css";

const COLLECTION_URL = "/data/collection-2025.json";
const MEDIA_BASE_URL =
  "https://raw.githubusercontent.com/afzalaex/every-days-2025/main/media";
const LOADER_MIN_VISIBLE_MS = 180;
const RESUME_REFRESH_DEBOUNCE_MS = 15_000;

type Artwork = {
  id: number;
  name: string;
  file: string;
};

type CollectionResponse = {
  artworks?: unknown;
};

type FrameState = "idle" | "loading" | "ready" | "error";

type LoadingBar = {
  key: string;
  begin: string;
};

const LOADING_BARS: readonly LoadingBar[] = [
  { key: "top", begin: "0s" },
  { key: "middle", begin: "0.08s" },
  { key: "bottom", begin: "0.16s" },
] as const;

function normalizeArtwork(item: unknown): Artwork | null {
  if (!item || typeof item !== "object") {
    return null;
  }

  const candidate = item as Partial<Record<keyof Artwork, unknown>>;
  const id = Number(candidate.id);
  const file = typeof candidate.file === "string" ? candidate.file.trim() : "";

  if (!Number.isInteger(id) || id <= 0 || file.length === 0) {
    return null;
  }

  return {
    id,
    name: typeof candidate.name === "string" ? candidate.name : "",
    file,
  };
}

function normalizeCollection(data: unknown): Artwork[] {
  const response = data as CollectionResponse | null;
  const artworks = Array.isArray(response?.artworks) ? response.artworks : [];

  return artworks
    .map(normalizeArtwork)
    .filter((artwork): artwork is Artwork => artwork !== null)
    .sort((a, b) => a.id - b.id);
}

function getLatestArtworkId(artworks: Artwork[]): number | null {
  const latestArtwork = artworks[artworks.length - 1];
  return latestArtwork ? latestArtwork.id : null;
}

function areCollectionsEqual(first: Artwork[], second: Artwork[]): boolean {
  if (first.length !== second.length) {
    return false;
  }

  return first.every((artwork, index) => {
    const otherArtwork = second[index];

    return (
      otherArtwork !== undefined &&
      artwork.id === otherArtwork.id &&
      artwork.name === otherArtwork.name &&
      artwork.file === otherArtwork.file
    );
  });
}

async function fetchCollection(): Promise<Artwork[]> {
  const url = `${COLLECTION_URL}?t=${Date.now()}`;
  const response = await fetch(url, { cache: "no-store" });

  if (!response.ok) {
    throw new Error(`Collection request failed with ${response.status}.`);
  }

  return normalizeCollection((await response.json()) as unknown);
}

function formatArtworkLabel(artwork: Artwork): string {
  const name = artwork.name.trim().length > 0 ? artwork.name.trim() : "Untitled";
  return `${name} #${artwork.id}`;
}

function mediaUrl(file: string): string {
  return `${MEDIA_BASE_URL}/${file.split("/").map(encodeURIComponent).join("/")}`;
}

function EveryDaysLoadingIcon() {
  return (
    <div role="img" aria-label="Loading artwork" className={styles.loaderIcon}>
      {LOADING_BARS.map((bar) => {
        return (
          <span
            key={bar.key}
            className={`${styles.loaderBarBase} ${styles.loaderBarPulse}`}
            style={{ animationDelay: bar.begin }}
          />
        );
      })}
    </div>
  );
}

export function EveryDays2025Viewer() {
  const [artworks, setArtworks] = useState<Artwork[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [isCollectionLoading, setIsCollectionLoading] = useState(true);
  const [collectionError, setCollectionError] = useState<string | null>(null);
  const [frameState, setFrameState] = useState<FrameState>("idle");
  const [frameError, setFrameError] = useState<string | null>(null);
  const [isSelectorOpen, setIsSelectorOpen] = useState(false);
  const selectorId = useId();
  const selectorRef = useRef<HTMLDivElement | null>(null);
  const mediaRef = useRef<HTMLImageElement | null>(null);
  const loadingStartedAtRef = useRef<number | null>(null);
  const frameTransitionTimerRef = useRef<number | null>(null);
  const shouldFollowLatestRef = useRef(true);
  const lastCollectionRefreshAtRef = useRef(0);
  const collectionRequestIdRef = useRef(0);

  function clearPendingFrameTransition() {
    if (frameTransitionTimerRef.current !== null) {
      window.clearTimeout(frameTransitionTimerRef.current);
      frameTransitionTimerRef.current = null;
    }
  }

  function beginFrameLoading() {
    clearPendingFrameTransition();
    loadingStartedAtRef.current = window.performance.now();
    setFrameState("loading");
    setFrameError(null);
  }

  function settleFrame(nextState: Exclude<FrameState, "loading">, nextError: string | null) {
    clearPendingFrameTransition();

    const startedAt = loadingStartedAtRef.current;
    const elapsed =
      startedAt === null ? LOADER_MIN_VISIBLE_MS : window.performance.now() - startedAt;
    const remaining = LOADER_MIN_VISIBLE_MS - elapsed;

    if (remaining <= 0) {
      loadingStartedAtRef.current = null;
      setFrameState(nextState);
      setFrameError(nextError);
      return;
    }

    frameTransitionTimerRef.current = window.setTimeout(() => {
      frameTransitionTimerRef.current = null;
      loadingStartedAtRef.current = null;
      setFrameState(nextState);
      setFrameError(nextError);
    }, remaining);
  }

  const applyCollection = useCallback((nextArtworks: Artwork[]) => {
    const latestId = getLatestArtworkId(nextArtworks);

    setArtworks((currentArtworks) =>
      areCollectionsEqual(currentArtworks, nextArtworks) ? currentArtworks : nextArtworks
    );
    setCollectionError(nextArtworks.length === 0 ? "No 2025 artworks were found." : null);
    setSelectedId((current) => {
      if (latestId === null) {
        shouldFollowLatestRef.current = true;
        return null;
      }

      const currentStillExists =
        current !== null && nextArtworks.some((artwork) => artwork.id === current);
      const nextId =
        currentStillExists && !shouldFollowLatestRef.current ? current : latestId;

      shouldFollowLatestRef.current = nextId === latestId;
      return nextId;
    });
  }, []);

  const loadCollection = useCallback(
    (options: { silent?: boolean; force?: boolean } = {}) => {
      const now = Date.now();

      if (
        options.silent &&
        !options.force &&
        now - lastCollectionRefreshAtRef.current < RESUME_REFRESH_DEBOUNCE_MS
      ) {
        return;
      }

      lastCollectionRefreshAtRef.current = now;
      const requestId = collectionRequestIdRef.current + 1;
      collectionRequestIdRef.current = requestId;

      void fetchCollection()
        .then((nextArtworks) => {
          if (collectionRequestIdRef.current !== requestId) {
            return;
          }

          applyCollection(nextArtworks);
          setIsCollectionLoading(false);
        })
        .catch((error) => {
          if (collectionRequestIdRef.current !== requestId) {
            return;
          }

          console.error("Failed to load 2025 collection:", error);
          if (!options.silent) {
            setArtworks([]);
            setSelectedId(null);
            setCollectionError("Unable to load the 2025 collection.");
          }

          setIsCollectionLoading(false);
        });
    },
    [applyCollection]
  );

  useEffect(() => {
    loadCollection({ force: true });
  }, [loadCollection]);

  useEffect(() => {
    function refreshIfVisible() {
      if (document.visibilityState !== "visible") {
        return;
      }

      loadCollection({ silent: true });
    }

    document.addEventListener("visibilitychange", refreshIfVisible);
    window.addEventListener("focus", refreshIfVisible);
    window.addEventListener("pageshow", refreshIfVisible);

    return () => {
      document.removeEventListener("visibilitychange", refreshIfVisible);
      window.removeEventListener("focus", refreshIfVisible);
      window.removeEventListener("pageshow", refreshIfVisible);
    };
  }, [loadCollection]);

  useEffect(() => {
    if (selectedId === null) {
      if (isCollectionLoading) {
        beginFrameLoading();
      } else {
        clearPendingFrameTransition();
        loadingStartedAtRef.current = null;
        setFrameState("idle");
        setFrameError(null);
      }
      return;
    }

    const selectedArtwork = artworks.find((artwork) => artwork.id === selectedId);
    if (!selectedArtwork) {
      clearPendingFrameTransition();
      loadingStartedAtRef.current = null;
      setFrameState("error");
      setFrameError("Selected artwork metadata is missing.");
      return;
    }

    beginFrameLoading();
    const media = mediaRef.current;
    if (media && media.complete && media.naturalWidth > 0) {
      settleFrame("ready", null);
    }
  }, [artworks, isCollectionLoading, selectedId]);

  useEffect(() => {
    return () => {
      clearPendingFrameTransition();
    };
  }, []);

  useEffect(() => {
    if (!isSelectorOpen) {
      return;
    }

    function handlePointerDown(event: MouseEvent) {
      if (!selectorRef.current?.contains(event.target as Node)) {
        setIsSelectorOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsSelectorOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isSelectorOpen]);

  const selectedArtwork =
    selectedId === null
      ? null
      : (artworks.find((artwork) => artwork.id === selectedId) ?? null);
  const selectorArtworks = artworks.slice().reverse();

  return (
    <div className={styles.root}>
      <div className={styles.selector} ref={selectorRef}>
        <button
          type="button"
          className={styles.select}
          aria-haspopup="listbox"
          aria-expanded={isSelectorOpen}
          aria-controls={selectorId}
          onClick={() => {
            if (artworks.length === 0) {
              return;
            }

            setIsSelectorOpen((current) => !current);
          }}
          disabled={artworks.length === 0}
        >
          <span>
            {selectedArtwork ? formatArtworkLabel(selectedArtwork) : "No artworks available"}
          </span>
          <span className={styles.selectChevron} aria-hidden="true">
            {isSelectorOpen ? "-" : "+"}
          </span>
        </button>
        {isSelectorOpen ? (
          <div className={styles.selectorMenuShell}>
            <div
              id={selectorId}
              className={styles.selectorMenu}
              role="listbox"
              aria-label="2025 artwork selector"
            >
              {selectorArtworks.map((artwork) => {
                const isSelected = artwork.id === selectedId;

                return (
                  <button
                    key={artwork.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`${styles.selectorOption}${isSelected ? ` ${styles.selectorOptionActive}` : ""}`}
                    onClick={() => {
                      shouldFollowLatestRef.current = artwork.id === getLatestArtworkId(artworks);
                      setSelectedId(artwork.id);
                      setIsSelectorOpen(false);
                    }}
                  >
                    {formatArtworkLabel(artwork)}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      <div className={styles.canvasFrame}>
        <div className={styles.canvasShell}>
          {selectedArtwork ? (
            <img
              key={selectedArtwork.id}
              ref={mediaRef}
              className={`${styles.media}${frameState === "loading" ? ` ${styles.mediaLoading}` : ""}`}
              src={mediaUrl(selectedArtwork.file)}
              alt={formatArtworkLabel(selectedArtwork)}
              draggable={false}
              onLoad={(event) => {
                if (event.currentTarget.naturalWidth <= 0) {
                  settleFrame("error", "Unable to load artwork.");
                  return;
                }

                settleFrame("ready", null);
              }}
              onError={() => {
                settleFrame("error", "Unable to load artwork.");
              }}
            />
          ) : (
            <div className={styles.placeholder} aria-hidden="true" />
          )}

          {frameState === "loading" ? (
            <div className={styles.overlay} aria-live="polite">
              <EveryDaysLoadingIcon />
              <span className={styles.srOnly}>Loading artwork...</span>
            </div>
          ) : null}

          {frameState === "error" && frameError ? (
            <div className={styles.overlayError} role="alert">
              {frameError}
            </div>
          ) : null}
        </div>
      </div>

      {collectionError ? (
        <p
          className={`${styles.collectionError} notion-text notion-text__content notion-semantic-string`}
          role="alert"
        >
          {collectionError}
        </p>
      ) : null}
    </div>
  );
}
