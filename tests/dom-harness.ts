import { JSDOM } from 'jsdom';
import * as THREE from 'three';
import type { AppState } from '../src/types';
import { defaultState } from '../src/data/state';

/**
 * Shared jsdom harness for scene-level tests (Batch 18).
 *
 * Extracted from scene-smoke.test.ts so more than one test file can build the real scene without
 * importing another test file (which would re-register its tests). The 2D canvas is a recording no-op:
 * jsdom has no rasteriser, so painted pixels are not inspected here — pixel-level normal validation
 * happens against the pure height-field / Sobel helpers in textures.ts instead.
 */

export class HeadlessRenderer {
  domElement: HTMLCanvasElement;
  shadowMap = { enabled: false, type: 0, autoUpdate: true };
  toneMapping = 0;
  toneMappingExposure = 1;
  outputColorSpace = '';
  frames = 0;
  size = { width: 0, height: 0 };
  autoClear = true;
  info = { render: { calls: 0, triangles: 0 }, memory: { geometries: 0, textures: 0 } };
  capabilities = { isWebGL2: true, maxTextureSize: 4096, getMaxAnisotropy: () => 4 };
  state = { buffers: { depth: { setTest() {}, getReversed() { return false; } }, color: { setClear() {} } } };
  xr = { enabled: false, isPresenting: false };
  constructor(canvas: HTMLCanvasElement) {
    this.domElement = canvas;
  }
  setSize(width: number, height: number) { this.size = { width, height }; }
  setPixelRatio() {}
  setClearColor() {}
  clear() {}
  compile() {}
  render() { this.frames += 1; }
  dispose() {}
  getRenderTarget() { return null; }
  setRenderTarget() {}
  readRenderTargetPixels() {}
  getActiveCubeFace() { return 0; }
  getActiveMipmapLevel() { return 0; }
  getContext() { return {}; }
  getSize(target?: THREE.Vector2) { return target ? target.set(1, 1) : { width: 1, height: 1 }; }
  getClearColor(target?: THREE.Color) { return target ? target.setRGB(0, 0, 0) : new THREE.Color(0, 0, 0); }
  getClearAlpha() { return 1; }
  getPixelRatio() { return 1; }
  getDrawingBufferSize(target?: THREE.Vector2) { return target ? target.set(1, 1) : { x: 1, y: 1 }; }
  setViewport() {}
  setScissor() {}
  setScissorTest() {}
  getViewport(target?: THREE.Vector4) { return target ?? new THREE.Vector4(0, 0, 1, 1); }
}

export interface Harness { state: AppState; dom: JSDOM; cleanup: () => void; }

export function installDom(quality: 'low' | 'medium' | 'high' = 'low'): Harness {
  const dom = new JSDOM('<!doctype html><html><body><div id="host"></div></body></html>', { pretendToBeVisual: true, url: 'https://localhost/' });
  const { window } = dom;
  const g = globalThis as Record<string, unknown>;
  const define = (key: string, value: unknown) => Object.defineProperty(g, key, { value, configurable: true, writable: true });
  define('window', window);
  define('document', window.document);
  define('navigator', window.navigator);
  define('HTMLElement', window.HTMLElement);
  define('Element', window.Element);
  define('Node', window.Node);
  define('MouseEvent', window.MouseEvent);
  define('Event', window.Event);
  define('localStorage', window.localStorage);
  define('devicePixelRatio', 1);
  define('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  define('requestAnimationFrame', window.requestAnimationFrame.bind(window));
  define('cancelAnimationFrame', window.cancelAnimationFrame.bind(window));
  (window as unknown as { ResizeObserver: unknown }).ResizeObserver = g.ResizeObserver;

  const gradient = { addColorStop() {} };
  const context2d = (canvas: HTMLCanvasElement) => new Proxy({}, {
    get(_target, property: string) {
      if (property === 'canvas') return canvas;
      if (property === 'createLinearGradient' || property === 'createRadialGradient' || property === 'createConicGradient') return () => gradient;
      if (property === 'createPattern') return () => ({});
      if (property === 'createImageData') return (w: number, h: number) => ({ data: new Uint8ClampedArray(Math.max(4, w * h * 4)), width: w, height: h });
      if (property === 'getImageData') return (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(Math.max(4, w * h * 4)), width: w, height: h });
      if (property === 'measureText') return () => ({ width: 10 });
      if (property === 'getTransform') return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      if (property === 'getLineDash') return () => [];
      return () => undefined;
    },
    set() { return true; }
  });
  (window.HTMLCanvasElement.prototype as unknown as { getContext: (kind: string) => unknown }).getContext = function (this: HTMLCanvasElement, kind: string) {
    if (kind !== '2d') return null;
    const holder = this as unknown as { __context?: unknown };
    holder.__context = holder.__context ?? context2d(this);
    return holder.__context;
  };

  window.localStorage.setItem('habitisland-graphics', quality);
  return {
    state: defaultState(),
    dom,
    cleanup: () => { window.close(); }
  };
}
