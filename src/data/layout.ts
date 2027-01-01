/**
 * Batch 17 section 1-3: shared island layout maths. Kept dependency-free (no imports) so that both the
 * activity table and the island plan can use it without a circular import.
 *
 * Bridge mouths always sit on the four axes, so every building and work area is placed on the
 * diagonals: nothing can ever block the only way off an island.
 */

export const SHOP_RADIUS = 14.2;
export const GUIDE_RADIUS = 13.6;
export const WORK_RADIUS = 11.9;
export const STATION_RADIUS = 10.2;

export const SE = Math.PI / 4;
export const SW = Math.PI - Math.PI / 4;
export const NE = -Math.PI / 4;
export const NW = Math.PI + Math.PI / 4;
/** The work area sits just past the guide, between the guide and the west bridge. */
export const WORK_ANGLE = SW + 0.35;

export interface Spot { x: number; z: number; }

export const ringSpot = (radius: number, angle: number): Spot => ({
  x: Number((Math.cos(angle) * radius).toFixed(3)),
  z: Number((Math.sin(angle) * radius).toFixed(3))
});

/** A building looks back at the centre of the island, so its door faces the play area. */
export const faceCentre = (x: number, z: number): number => Math.atan2(-x, -z);

export const SHOP_SPOT: Spot = ringSpot(SHOP_RADIUS, SE);
export const GUIDE_SPOT: Spot = ringSpot(GUIDE_RADIUS, SW);
export const WORK_SPOT: Spot = ringSpot(WORK_RADIUS, WORK_ANGLE);

/** Station slots, used for the work-sign props of the non-shop stations. */
const STATION_SLOTS: Spot[] = [
  ringSpot(STATION_RADIUS, NE),
  ringSpot(STATION_RADIUS + 1.1, NW),
  ringSpot(STATION_RADIUS - 0.6, SE + 0.5),
  ringSpot(STATION_RADIUS + 0.8, SW - 0.6)
];

export const stationSlot = (index: number): Spot => STATION_SLOTS[index % STATION_SLOTS.length];
