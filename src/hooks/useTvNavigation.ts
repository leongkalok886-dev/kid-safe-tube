import { useEffect } from 'react';

type Direction = 'up' | 'down' | 'left' | 'right';

function isTextInputElement(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    return true;
  }
  return el instanceof HTMLElement && el.isContentEditable;
}

function getActiveScope(): ParentNode {
  const dialogs = Array.from(document.querySelectorAll('[role="dialog"]')).filter(
    (el) => el instanceof HTMLElement && el.offsetParent !== null
  );
  if (dialogs.length > 0) {
    return dialogs[dialogs.length - 1];
  }
  return document;
}

function getFocusableElements(scope: ParentNode): HTMLElement[] {
  const candidates = Array.from(
    scope.querySelectorAll<HTMLElement>('[data-tv-focusable="true"]')
  );
  return candidates.filter((el) => {
    if (el instanceof HTMLButtonElement && el.disabled) return false;
    if (el.getAttribute('aria-disabled') === 'true') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
}

function findNextInDirection(
  current: HTMLElement,
  candidates: HTMLElement[],
  dir: Direction
): HTMLElement | null {
  const curRect = current.getBoundingClientRect();
  const curCx = curRect.left + curRect.width / 2;
  const curCy = curRect.top + curRect.height / 2;

  let best: HTMLElement | null = null;
  let bestScore = Infinity;

  for (const el of candidates) {
    if (el === current) continue;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    const dx = cx - curCx;
    const dy = cy - curCy;

    let primary = 0;
    let secondary = 0;

    if (dir === 'right') {
      if (dx <= 4) continue;
      primary = dx;
      secondary = Math.abs(dy);
    } else if (dir === 'left') {
      if (dx >= -4) continue;
      primary = -dx;
      secondary = Math.abs(dy);
    } else if (dir === 'down') {
      if (dy <= 4) continue;
      primary = dy;
      secondary = Math.abs(dx);
    } else {
      if (dy >= -4) continue;
      primary = -dy;
      secondary = Math.abs(dx);
    }

    const score = primary + secondary * 2.2;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }

  return best;
}

export function useTvNavigation(): void {
  useEffect(() => {
    const onPointerDown = () => {
      document.documentElement.setAttribute('data-input-mode', 'touch');
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const dirMap: Record<string, Direction | undefined> = {
        ArrowUp: 'up',
        ArrowDown: 'down',
        ArrowLeft: 'left',
        ArrowRight: 'right',
      };
      const dir = dirMap[event.key];
      if (!dir) return;
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if (isTextInputElement(document.activeElement)) return;

      document.documentElement.setAttribute('data-input-mode', 'tv');

      const scope = getActiveScope();
      const focusables = getFocusableElements(scope);
      if (focusables.length === 0) return;

      const active =
        document.activeElement instanceof HTMLElement &&
        focusables.includes(document.activeElement)
          ? document.activeElement
          : null;

      if (!active) {
        event.preventDefault();
        focusables[0].focus();
        focusables[0].scrollIntoView({
          block: 'nearest',
          inline: 'nearest',
          behavior: 'smooth',
        });
        return;
      }

      const next = findNextInDirection(active, focusables, dir);
      if (next) {
        event.preventDefault();
        next.focus();
        next.scrollIntoView({
          block: 'nearest',
          inline: 'nearest',
          behavior: 'smooth',
        });
      }
    };

    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);
}
