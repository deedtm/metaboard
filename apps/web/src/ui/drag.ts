export interface PointerDragOptions {
  createGhost(): HTMLElement;
  onStart?(): void;
  onMove?(clientX: number, clientY: number): void;
  onDrop(clientX: number, clientY: number): void;
  onCancel?(): void;
  threshold?: number;
}

const DRAG_THRESHOLD_DEFAULT = 6;
let suppressClickUntil = 0;

export function shouldSuppressPostDragClick(): boolean {
  return Date.now() < suppressClickUntil;
}

export function attachPointerDrag(sourceEl: HTMLElement, opts: PointerDragOptions): void {
  const threshold = opts.threshold ?? DRAG_THRESHOLD_DEFAULT;
  sourceEl.style.touchAction = 'none';

  sourceEl.addEventListener('pointerdown', (startEv) => {
    if (startEv.button !== 0 && startEv.pointerType === 'mouse') return;
    const pointerId = startEv.pointerId;
    const startX = startEv.clientX;
    const startY = startEv.clientY;
    let dragging = false;
    let ghostEl: HTMLElement | null = null;
    let ghostHalfW = 24;
    let ghostHalfH = 24;

    const positionGhost = (x: number, y: number) => {
      if (!ghostEl) return;
      ghostEl.style.left = `${x - ghostHalfW}px`;
      ghostEl.style.top = `${y - ghostHalfH}px`;
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey, { capture: true });
      window.removeEventListener('blur', onBlur);
      if (ghostEl) {
        ghostEl.remove();
        ghostEl = null;
      }
      sourceEl.classList.remove('is-dragging-source');
    };

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (!sourceEl.isConnected) {
        cleanup();
        opts.onCancel?.();
        return;
      }
      if (!dragging) {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (Math.hypot(dx, dy) < threshold) return;
        dragging = true;
        const srcRect = sourceEl.getBoundingClientRect();
        ghostEl = opts.createGhost();
        ghostEl.classList.add('mb-drag-ghost');
        if (srcRect.width > 0 && srcRect.height > 0) {
          ghostEl.style.width = `${Math.round(srcRect.width)}px`;
          ghostEl.style.height = `${Math.round(srcRect.height)}px`;
          ghostHalfW = srcRect.width / 2;
          ghostHalfH = srcRect.height / 2;
        }
        document.body.appendChild(ghostEl);
        sourceEl.classList.add('is-dragging-source');
        opts.onStart?.();
      }
      ev.preventDefault();
      positionGhost(ev.clientX, ev.clientY);
      opts.onMove?.(ev.clientX, ev.clientY);
    };

    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const wasDragging = dragging;
      const stillConnected = sourceEl.isConnected;
      cleanup();
      if (wasDragging) {
        suppressClickUntil = Date.now() + 260;
        if (stillConnected) {
          opts.onDrop(ev.clientX, ev.clientY);
        } else {
          opts.onCancel?.();
        }
      }
    };

    const onCancel = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const wasDragging = dragging;
      cleanup();
      if (wasDragging) {
        suppressClickUntil = Date.now() + 180;
        opts.onCancel?.();
      }
    };

    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && dragging) {
        ev.stopImmediatePropagation();
        ev.preventDefault();
        suppressClickUntil = Date.now() + 180;
        cleanup();
        opts.onCancel?.();
      }
    };

    const onBlur = () => {
      const wasDragging = dragging;
      cleanup();
      if (wasDragging) {
        opts.onCancel?.();
      }
    };

    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey, { capture: true });
    window.addEventListener('blur', onBlur);
  });
}
