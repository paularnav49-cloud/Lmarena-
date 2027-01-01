import type { SkillSlot } from '../types';

/**
 * Batch 21 §6: real vector tool glyphs.
 *
 * The tool rows used to fall back to a raw emoji when the WebGL thumbnail could not be rendered
 * (low quality mode, a device without a second canvas, a browser with an old emoji font). On the
 * player's phone the excavation shovel and the pickaxe came out as empty tofu boxes. These inline
 * SVGs always render, carry the same wood + steel colours as the 3D models, and never depend on a
 * font or a GPU.
 */

interface Glyph {
  /** Steel / metal head. */
  head: string;
  /** Wooden shaft or handle. */
  handle: string;
  /** Optional accent (cloth, basket weave, water). */
  accent?: string;
}

const GLYPHS: Record<string, Glyph> = {
  hoe: {
    head: 'M4 6h9v3.2H7.6c-1 0-1.8.6-2 1.6L4 6Z',
    handle: 'M8.4 9.2h2.6l7.6 11.4a1.3 1.3 0 0 1-2.1 1.4L8.4 9.2Z'
  },
  can: {
    head: 'M7 9h9v8.5A2.5 2.5 0 0 1 13.5 20h-4A2.5 2.5 0 0 1 7 17.5V9Z',
    handle: 'M16 12.4l4.6-3a1 1 0 0 1 1.4 1.7l-4.4 3.2-.5-1.3-.8-1.3-.3-.3Z',
    accent: 'M9.5 11.4h4v6.2h-4z'
  },
  sickle: {
    head: 'M19.6 3.4c-6.6-.6-12.3 3.6-13.6 9.6-.2 1 .5 1.9 1.5 2 .9.1 1.7-.5 1.9-1.4 1-4.3 5-7.4 9.6-7.2.7 0 1.3-.5 1.4-1.2.1-.8-.3-1.6-.8-1.8Z',
    handle: 'M6.6 14.6l2.6 2.2-4.6 4a1.4 1.4 0 0 1-2-2l4-4.2Z'
  },
  hammer: {
    head: 'M5.4 5.2 9 3.4l4.2 1.6-2.8 6-4.6-2.4a1.6 1.6 0 0 1-.4-3.4Z',
    handle: 'M9.2 9.4l2 1-5.6 9.6a1.3 1.3 0 0 1-2.2-1.3L9.2 9.4Z'
  },
  axe: {
    head: 'M13.6 3.6c3 .6 5.2 2.6 6.2 5.6-2.4 1.8-5.4 2.4-8.4 1.4l-1-1.4 3.2-5.6Z',
    handle: 'M10.4 9.4l2 .8-6.4 9.4a1.3 1.3 0 0 1-2.2-1.4l6.6-8.8Z'
  },
  basket: {
    head: 'M4 9h16l-1.8 9.2A2.4 2.4 0 0 1 15.8 20H8.2a2.4 2.4 0 0 1-2.4-1.8L4 9Z',
    handle: 'M7.4 9a4.6 4.6 0 0 1 9.2 0',
    accent: 'M6.4 12.4h11.2l-.5 2.6H6.9l-.5-2.6Zm1 4.6h9.2l-.4 2H7.8l-.4-2Z'
  },
  pickaxe: {
    head: 'M12 3.2c3.6.4 6.6 2.4 8.2 5.2-2.2 1-4.6 1.2-6.8.6l-1.4-1.4-1.4 1.4c-2.2.6-4.6.4-6.8-.6C5.4 5.6 8.4 3.6 12 3.2Z',
    handle: 'M11 10.2h2.2l2.6 9.4a1.3 1.3 0 0 1-2.5.7L11 10.2Zm2.2 0-2.4 9.6a1.3 1.3 0 0 1-2.5-.7l2.7-8.9h2.2Z'
  },
  shovel: {
    head: 'M9 3.4h6l-.6 9.2c-.1 1.7-1.4 3-3.1 3s-3-1.4-3.1-3L9 3.4Z',
    handle: 'M6.2 3.4h11.6v2.2H6.2zM10.9 15.4h2.2v4.4h-2.2z'
  },
  rod: {
    head: 'M4 4.4 18.6 16.2M18.6 16.2a1.5 1.5 0 1 1 2.2 2 1.5 1.5 0 0 1-2.2-2Z',
    handle: 'M4 4.4h2.6v2.2H4zM11.6 20.6c1.6 0 2.6-.9 2.6-2.2 0-1-.6-1.8-1.4-2.4l-1.7 1.2c.5.4.8.8.8 1.3 0 .5-.4.8-1 .8-.5 0-.9-.2-1.2-.6l-1.5 1.2c.7.5 1.6.7 2.4.7Z'
  },
  drill: {
    head: 'M11 2.6h2.2l.8 9.6h-3.8l.8-9.6Zm-1 9.6h4.2l-.4 2.4h-3.4l-.4-2.4Z',
    handle: 'M9.4 3.4h5.4v2.2H9.4zM8.6 15h7.2v3.4a3.6 3.6 0 0 1-7.2 0V15Z'
  },
  craft: {
    head: 'M6 5.4 9.6 3.6l4.2 1.6-2.8 6-4.6-2.4a1.6 1.6 0 0 1-.4-3.4Z',
    handle: 'M9.8 9.6l2 1-5.4 9.4a1.3 1.3 0 0 1-2.2-1.3l5.6-9.1Z',
    accent: 'M18.6 14.2a2.4 2.4 0 1 1 0 4.8 2.4 2.4 0 0 1 0-4.8Z'
  },
  toolkit: {
    head: 'M4.4 8.4h15.2a1.6 1.6 0 0 1 1.6 1.6v6.4a2.4 2.4 0 0 1-2.4 2.4H5.2a2.4 2.4 0 0 1-2.4-2.4v-6.4a1.6 1.6 0 0 1 1.6-1.6Z',
    handle: 'M9.2 8.4V6.6A2.2 2.2 0 0 1 11.4 4.4h1.2a2.2 2.2 0 0 1 2.2 2.2v1.8',
    accent: 'M6 12.6h5.2v1.6H6zM14.4 12.6h3.6v1.6h-3.6z'
  },
  extractor: {
    head: 'M11 3.2h2.4l1 8.6h-4.4l1-8.6Z',
    handle: 'M8.2 12.6h7.6l-.6 6.2a2.2 2.2 0 0 1-2.2 2h-2a2.2 2.2 0 0 1-2.2-2l-.6-6.2Z',
    accent: 'M10.4 3.6h3.2v1.6h-3.2z'
  },
  transform: {
    head: 'M12 3.4l2.6 5.4 5.8.8-4.2 4.2 1 5.8-5.2-2.8-5.2 2.8 1-5.8L3.6 9.6l5.8-.8L12 3.4Z',
    handle: 'M12 16.2v4.4h-1.6v-4.4h1.6Z',
    accent: 'M11.2 8.2h1.6v4.6h-1.6z'
  },
  tongs: {
    head: 'M4.2 3.6l5.4 9.4-2.4 1.2L2 4.8a1.3 1.3 0 0 1 2.2-1.2Zm15.6 0a1.3 1.3 0 0 0-2.2-1.2l-5.4 9.4 2.4 1.2 5.2-9.4Z',
    handle: 'M7.4 13.4l1.6-2.8 4 .6 4-.6 1.6 2.8-5.6 1.4-5.6-1.4Z'
  }
};

const FALLBACK: Glyph = {
  head: 'M5.4 5.2 9 3.4l4.2 1.6-2.8 6-4.6-2.4a1.6 1.6 0 0 1-.4-3.4Z',
  handle: 'M9.2 9.4l2 1-5.6 9.6a1.3 1.3 0 0 1-2.2-1.3L9.2 9.4Z'
};

/** True when a slot has a hand-drawn glyph (all shipped slots do; the fallback is defensive). */
export function hasToolGlyph(slot: string): boolean {
  return Object.prototype.hasOwnProperty.call(GLYPHS, slot);
}

/**
 * Inline SVG for a tool slot. Rendered with `currentColor` for the wood so it inherits the label
 * colour of whatever row or slot it sits in, with a fixed steel tone for the head.
 */
export function toolGlyph(slot: SkillSlot | string, size = 24): string {
  const glyph = GLYPHS[slot] ?? FALLBACK;
  const accent = glyph.accent ? `<path d="${glyph.accent}" fill="#f2f6f4" fill-opacity=".82"/>` : '';
  return `<svg class="tool-glyph" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" focusable="false">
    <path d="${glyph.handle}" fill="currentColor" fill-opacity=".92"/>
    <path d="${glyph.head}" fill="#c9d4d8"/>
    ${accent}
  </svg>`;
}
