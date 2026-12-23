import { useCallback, useEffect, useRef, useState } from 'react';

interface FullscreenDoc extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
  mozFullScreenElement?: Element | null;
  msFullscreenElement?: Element | null;
}

interface FullscreenEl extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
  mozRequestFullScreen?: () => Promise<void> | void;
  msRequestFullscreen?: () => Promise<void> | void;
}

export function getActiveFullscreenElement(): Element | null {
  if (typeof document === 'undefined') return null;
  const d = document as FullscreenDoc;
  return (
    d.fullscreenElement ||
    d.webkitFullscreenElement ||
    d.mozFullScreenElement ||
    d.msFullscreenElement ||
    null
  );
}

export function isNativeFullscreenSupported(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.documentElement as FullscreenEl;
  return Boolean(
    el.requestFullscreen ||
      el.webkitRequestFullscreen ||
      el.mozRequestFullScreen ||
      el.msRequestFullscreen
  );
}

export async function requestNativeFullscreen(target?: HTMLElement | null): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  const el = (target || document.documentElement) as FullscreenEl;
  try {
    if (el.requestFullscreen) {
      await el.requestFullscreen();
      return true;
    }
    if (el.webkitRequestFullscreen) {
      await el.webkitRequestFullscreen();
      return true;
    }
    if (el.mozRequestFullScreen) {
      await el.mozRequestFullScreen();
      return true;
    }
    if (el.msRequestFullscreen) {
      await el.msRequestFullscreen();
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export async function exitNativeFullscreen(): Promise<void> {
  if (typeof document === 'undefined') return;
  const d = document as FullscreenDoc;
  try {
    if (!getActiveFullscreenElement()) return;
    if (d.exitFullscreen) {
      await d.exitFullscreen();
    } else if (d.webkitExitFullscreen) {
      await d.webkitExitFullscreen();
    }
  } catch {
    // Ignore browser errors when exiting fullscreen
  }
}

export interface UseFullscreenOptions {
  /** Optional callback fired when user exits fullscreen unexpectedly */
  onExit?: () => void;
}

/**
 * Reusable Full Screen hook with:
 * - Native Fullscreen API + vendor prefixes
 * - `fullscreenchange` sync (keeps state accurate when user presses Esc)
 * - Graceful CSS pseudo-fullscreen fallback for iOS Safari / restricted iframes
 */
export function useFullscreen<T extends HTMLElement = HTMLDivElement>(
  options?: UseFullscreenOptions
) {
  const containerRef = useRef<T | null>(null);
  const [isNativeFs, setIsNativeFs] = useState<boolean>(() => Boolean(getActiveFullscreenElement()));
  const [isPseudoFs, setIsPseudoFs] = useState<boolean>(false);
  const wasFsRef = useRef<boolean>(false);
  const onExitRef = useRef(options?.onExit);
  onExitRef.current = options?.onExit;

  const isFullscreen = isNativeFs || isPseudoFs;

  useEffect(() => {
    const handleChange = () => {
      const active = Boolean(getActiveFullscreenElement());
      setIsNativeFs(active);
      if (wasFsRef.current && !active) {
        onExitRef.current?.();
      }
      wasFsRef.current = active || isPseudoFs;
    };

    document.addEventListener('fullscreenchange', handleChange);
    document.addEventListener('webkitfullscreenchange', handleChange);
    document.addEventListener('mozfullscreenchange', handleChange);
    document.addEventListener('MSFullscreenChange', handleChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleChange);
      document.removeEventListener('webkitfullscreenchange', handleChange);
      document.removeEventListener('mozfullscreenchange', handleChange);
      document.removeEventListener('MSFullscreenChange', handleChange);
    };
  }, [isPseudoFs]);

  // Allow Esc key to exit pseudo-fullscreen
  useEffect(() => {
    if (!isPseudoFs) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsPseudoFs(false);
        wasFsRef.current = false;
        onExitRef.current?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isPseudoFs]);

  const enterFullscreen = useCallback(async (useElement = false): Promise<boolean> => {
    const target = useElement ? containerRef.current : document.documentElement;
    const ok = await requestNativeFullscreen(target);
    if (ok) {
      setIsNativeFs(true);
      setIsPseudoFs(false);
      wasFsRef.current = true;
      return true;
    }
    // Fallback for iOS Safari / restricted iframes
    setIsPseudoFs(true);
    wasFsRef.current = true;
    return false;
  }, []);

  const exitFullscreen = useCallback(async (): Promise<void> => {
    wasFsRef.current = false;
    setIsPseudoFs(false);
    await exitNativeFullscreen();
    setIsNativeFs(false);
  }, []);

  const toggleFullscreen = useCallback(async (): Promise<void> => {
    if (isFullscreen) {
      await exitFullscreen();
    } else {
      await enterFullscreen(false);
    }
  }, [isFullscreen, enterFullscreen, exitFullscreen]);

  return {
    containerRef,
    isFullscreen,
    isNativeFullscreen: isNativeFs,
    isPseudoFullscreen: isPseudoFs,
    isSupported: isNativeFullscreenSupported(),
    enterFullscreen,
    exitFullscreen,
    toggleFullscreen,
  };
}
