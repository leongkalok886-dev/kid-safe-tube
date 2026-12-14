import { useCallback, useEffect, useRef, useState } from 'react';

interface UseAppFullscreenOptions {
  autoEnable: boolean;
}

interface WebkitDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface WebkitHTMLElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

function getFullscreenElement(): Element | null {
  if (typeof document === 'undefined') return null;
  const doc = document as WebkitDocument;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

function getNativeFullscreenPwa(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(display-mode: fullscreen)').matches;
}

function getCanUseFullscreenApi(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.documentElement as WebkitHTMLElement;
  return (
    typeof el.requestFullscreen === 'function' ||
    typeof el.webkitRequestFullscreen === 'function'
  );
}

export function useAppFullscreen({ autoEnable }: UseAppFullscreenOptions) {
  const [isNativeFullscreenPwa, setIsNativeFullscreenPwa] = useState<boolean>(
    getNativeFullscreenPwa
  );
  const [isDocumentFullscreen, setIsDocumentFullscreen] = useState<boolean>(() =>
    Boolean(getFullscreenElement())
  );
  const canUseFullscreenApi = getCanUseFullscreenApi();
  const userExitedManuallyRef = useRef<boolean>(false);

  useEffect(() => {
    const syncDocFs = () => {
      setIsDocumentFullscreen(Boolean(getFullscreenElement()));
    };

    document.addEventListener('fullscreenchange', syncDocFs);
    document.addEventListener('webkitfullscreenchange', syncDocFs);

    let mediaQuery: MediaQueryList | null = null;
    const onDisplayModeChange = (event: MediaQueryListEvent) => {
      setIsNativeFullscreenPwa(event.matches);
    };

    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      mediaQuery = window.matchMedia('(display-mode: fullscreen)');
      mediaQuery.addEventListener('change', onDisplayModeChange);
    }

    return () => {
      document.removeEventListener('fullscreenchange', syncDocFs);
      document.removeEventListener('webkitfullscreenchange', syncDocFs);
      mediaQuery?.removeEventListener('change', onDisplayModeChange);
    };
  }, []);

  const enterFullscreen = useCallback(async () => {
    if (typeof document === 'undefined' || getFullscreenElement()) return;
    userExitedManuallyRef.current = false;
    const root = document.documentElement as WebkitHTMLElement;

    try {
      if (typeof root.requestFullscreen === 'function') {
        try {
          await root.requestFullscreen({ navigationUI: 'hide' });
        } catch {
          await root.requestFullscreen();
        }
      } else if (typeof root.webkitRequestFullscreen === 'function') {
        await root.webkitRequestFullscreen();
      }
    } catch {
      // Browser may require a direct user gesture or disallow fullscreen
    }
  }, []);

  const exitFullscreen = useCallback(async () => {
    if (typeof document === 'undefined' || !getFullscreenElement()) return;
    userExitedManuallyRef.current = true;
    const doc = document as WebkitDocument;

    try {
      if (typeof doc.exitFullscreen === 'function') {
        await doc.exitFullscreen();
      } else if (typeof doc.webkitExitFullscreen === 'function') {
        await doc.webkitExitFullscreen();
      }
    } catch {
      // Ignore errors exiting fullscreen
    }
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (getFullscreenElement()) {
      void exitFullscreen();
    } else {
      void enterFullscreen();
    }
  }, [enterFullscreen, exitFullscreen]);

  // Automatically enter root fullscreen on first tap in Kid Mode when browser requires a gesture
  useEffect(() => {
    if (!autoEnable || isNativeFullscreenPwa || !canUseFullscreenApi || isDocumentFullscreen) {
      return;
    }

    const onFirstTapCapture = () => {
      if (userExitedManuallyRef.current || getFullscreenElement()) return;
      void enterFullscreen();
    };

    document.addEventListener('click', onFirstTapCapture, { capture: true });
    return () => {
      document.removeEventListener('click', onFirstTapCapture, { capture: true });
    };
  }, [autoEnable, isNativeFullscreenPwa, canUseFullscreenApi, isDocumentFullscreen, enterFullscreen]);

  return {
    isFullscreen: isNativeFullscreenPwa || isDocumentFullscreen,
    isNativeFullscreenPwa,
    canUseFullscreenApi,
    enterFullscreen,
    exitFullscreen,
    toggleFullscreen,
  };
}
