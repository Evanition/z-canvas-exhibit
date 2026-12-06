import {
  KEY_MOD_ALT,
  KEY_MOD_CTRL,
  KEY_MOD_META,
  KEY_MOD_SHIFT,
  encodeKeyStepPacket,
  encodePointerDownPacket,
  encodePointerMovePacket,
  encodePointerUpPacket,
  encodeResizePacket,
  encodeSetReducedMotionPacket,
  encodeWheelPacket,
} from './protocol.js';

export interface InputControllerOptions {
  canvas: HTMLCanvasElement;
  dispatchPacket: (buffer: ArrayBuffer) => void;
  reducedMotionOverride?: boolean;
}

function getLocalCoords(
  canvas: HTMLCanvasElement,
  clientX: number,
  clientY: number
): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  return {
    x: clientX - rect.left,
    y: clientY - rect.top,
  };
}

function normalizeWheelDelta(delta: number, deltaMode: number): number {
  if (deltaMode === 1) {
    // DOM_DELTA_LINE
    return delta * 16;
  }
  if (deltaMode === 2) {
    // DOM_DELTA_PAGE
    const pageSize = typeof window !== 'undefined' ? window.innerHeight || 800 : 800;
    return delta * pageSize;
  }
  return delta;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!target || typeof HTMLElement === 'undefined') return false;
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return target.isContentEditable;
}

function isInSrOnlyFocusable(target: EventTarget | null): boolean {
  if (
    typeof HTMLElement !== 'undefined' &&
    target instanceof HTMLElement &&
    typeof target.closest === 'function'
  ) {
    return target.closest('.sr-only-focusable') !== null;
  }
  return false;
}

/**
 * Attach DOM input, ResizeObserver, touch Z-scroll, and reduced-motion listeners
 * to the host HTMLCanvasElement and dispatch transferable packets to the Worker.
 */
export function attachInputListeners(options: InputControllerOptions): () => void {
  const { canvas, dispatchPacket, reducedMotionOverride } = options;
  let disposed = false;

  const send = (buf: ArrayBuffer): void => {
    if (!disposed) {
      dispatchPacket(buf);
    }
  };

  const onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const { x, y } = getLocalCoords(canvas, event.clientX, event.clientY);
    const dx = normalizeWheelDelta(event.deltaX, event.deltaMode);
    const dy = normalizeWheelDelta(event.deltaY, event.deltaMode);
    const dz = normalizeWheelDelta(event.deltaZ, event.deltaMode);
    const ctrlOrMeta = event.ctrlKey || event.metaKey ? 1 : 0;
    send(encodeWheelPacket(dx, dy, dz, ctrlOrMeta, x, y));
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') return;
    const { x, y } = getLocalCoords(canvas, event.clientX, event.clientY);
    send(encodePointerMovePacket(x, y, event.buttons));
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') return;
    const { x, y } = getLocalCoords(canvas, event.clientX, event.clientY);
    send(encodePointerDownPacket(x, y, event.button, event.buttons));
  };

  const onPointerUp = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') return;
    const { x, y } = getLocalCoords(canvas, event.clientX, event.clientY);
    send(encodePointerUpPacket(x, y, event.button, event.buttons));
  };

  let activeTouchY: number | null = null;
  let activeTouchX: number | null = null;
  let activePinchDist: number | null = null;

  const getPinchDistance = (touches: TouchList): number | null => {
    if (touches.length < 2) return null;
    const t0 = touches[0]!;
    const t1 = touches[1]!;
    return Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
  };

  const onTouchStart = (event: TouchEvent): void => {
    if (event.touches.length === 1) {
      const t = event.touches[0]!;
      activeTouchX = t.clientX;
      activeTouchY = t.clientY;
      activePinchDist = null;
      const { x, y } = getLocalCoords(canvas, t.clientX, t.clientY);
      send(encodePointerDownPacket(x, y, 0, 1));
    } else if (event.touches.length >= 2) {
      activePinchDist = getPinchDistance(event.touches);
      activeTouchX = null;
      activeTouchY = null;
    }
  };

  const onTouchMove = (event: TouchEvent): void => {
    event.preventDefault();
    if (event.touches.length >= 2) {
      const dist = getPinchDistance(event.touches);
      if (dist !== null && activePinchDist !== null) {
        const pinchDelta = activePinchDist - dist;
        const midX = (event.touches[0]!.clientX + event.touches[1]!.clientX) * 0.5;
        const midY = (event.touches[0]!.clientY + event.touches[1]!.clientY) * 0.5;
        const { x, y } = getLocalCoords(canvas, midX, midY);
        send(encodeWheelPacket(0, pinchDelta * 2.0, 0, 0, x, y));
      }
      activePinchDist = dist;
      return;
    }

    if (event.touches.length === 1) {
      const t = event.touches[0]!;
      if (activeTouchY !== null && activeTouchX !== null) {
        const dy = (activeTouchY - t.clientY) * 1.5;
        const dx = (activeTouchX - t.clientX) * 0.5;
        const { x, y } = getLocalCoords(canvas, t.clientX, t.clientY);
        send(encodeWheelPacket(dx, dy, 0, 0, x, y));
      }
      activeTouchX = t.clientX;
      activeTouchY = t.clientY;
    }
  };

  const onTouchEnd = (event: TouchEvent): void => {
    if (event.touches.length === 0) {
      if (activeTouchX !== null && activeTouchY !== null) {
        const { x, y } = getLocalCoords(canvas, activeTouchX, activeTouchY);
        send(encodePointerUpPacket(x, y, 0, 0));
      }
      activeTouchX = null;
      activeTouchY = null;
      activePinchDist = null;
    } else if (event.touches.length === 1) {
      activeTouchX = event.touches[0]!.clientX;
      activeTouchY = event.touches[0]!.clientY;
      activePinchDist = null;
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (isEditableElement(event.target)) return;
    let dx = 0;
    let dy = 0;
    let dz = 0;

    switch (event.key) {
      case 'ArrowUp':
      case 'PageUp':
        dz = -1;
        break;
      case 'ArrowDown':
      case 'PageDown':
        dz = 1;
        break;
      case 'ArrowLeft':
        dx = -1;
        break;
      case 'ArrowRight':
        dx = 1;
        break;
      default:
        return;
    }

    if (
      !(event.ctrlKey || event.metaKey || event.altKey) &&
      !isInSrOnlyFocusable(event.target)
    ) {
      event.preventDefault();
    }

    const modifiers =
      (event.shiftKey ? KEY_MOD_SHIFT : 0) |
      (event.ctrlKey ? KEY_MOD_CTRL : 0) |
      (event.altKey ? KEY_MOD_ALT : 0) |
      (event.metaKey ? KEY_MOD_META : 0);

    send(encodeKeyStepPacket(dx, dy, dz, modifiers));
  };

  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('touchstart', onTouchStart, { passive: false });
  canvas.addEventListener('touchmove', onTouchMove, { passive: false });
  canvas.addEventListener('touchend', onTouchEnd);
  canvas.addEventListener('touchcancel', onTouchEnd);

  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', onKeyDown);
  }

  let lastWidth = -1;
  let lastHeight = -1;
  let lastDpr = -1;

  const emitResize = (widthCss: number, heightCss: number, dprOverride?: number): void => {
    const dpr = dprOverride ?? (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    const width = Math.max(1e-3, widthCss);
    const height = Math.max(1e-3, heightCss);
    if (width === lastWidth && height === lastHeight && dpr === lastDpr) return;
    lastWidth = width;
    lastHeight = height;
    lastDpr = dpr;
    send(encodeResizePacket(width, height, dpr));
  };

  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target !== canvas) continue;
        const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
        const dpBox = entry.devicePixelContentBoxSize?.[0];
        if (dpBox && dpBox.inlineSize > 0 && dpBox.blockSize > 0) {
          const physWidth = Math.max(1, Math.round(dpBox.inlineSize));
          const physHeight = Math.max(1, Math.round(dpBox.blockSize));
          emitResize(physWidth / dpr, physHeight / dpr, dpr);
          continue;
        }
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          emitResize(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)), dpr);
        }
      }
    });
    try {
      resizeObserver.observe(canvas, { box: 'device-pixel-content-box' } as ResizeObserverOptions);
    } catch {
      resizeObserver.observe(canvas);
    }
  }

  const onWindowResize = (): void => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      emitResize(Math.max(1, Math.round(rect.width)), Math.max(1, Math.round(rect.height)));
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', onWindowResize);
  }

  let mql: MediaQueryList | null = null;
  const onReducedMotionChange = (event: MediaQueryListEvent): void => {
    send(encodeSetReducedMotionPacket(event.matches));
  };
  if (
    reducedMotionOverride === undefined &&
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function'
  ) {
    mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onReducedMotionChange);
    } else if (typeof mql.addListener === 'function') {
      mql.addListener(onReducedMotionChange);
    }
  }

  return () => {
    if (disposed) return;
    disposed = true;
    canvas.removeEventListener('wheel', onWheel);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('touchstart', onTouchStart);
    canvas.removeEventListener('touchmove', onTouchMove);
    canvas.removeEventListener('touchend', onTouchEnd);
    canvas.removeEventListener('touchcancel', onTouchEnd);

    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onWindowResize);
    }

    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }

    if (mql) {
      if (typeof mql.removeEventListener === 'function') {
        mql.removeEventListener('change', onReducedMotionChange);
      } else if (typeof mql.removeListener === 'function') {
        mql.removeListener(onReducedMotionChange);
      }
      mql = null;
    }
  };
}

export const attachInputBridge = attachInputListeners;
