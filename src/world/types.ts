// Batch 12: Connected World and Gameplay Overhaul — world data model.
// All world state lives inside the single existing AppState save (storage.ts).

export type InstanceState = 'AVAILABLE' | 'BEING_PLACED' | 'PLACED';
export type InstanceSource = 'SHOP' | 'CRAFT' | 'REWARD' | 'LEGACY';

export interface ItemDefinition {
  definitionId: string;
  name: string;
  price: number;
  footprint: { w: number; h: number };
  category: 'Nature' | 'Decor' | 'Structures' | 'Garden' | 'Crystal' | 'Crafted';
  maxLevel: number;
  solid: boolean;
  scale: number; // multiplier relative to the 1.8 u player scale
  artwork: string;
  color: string;
  transformTo?: string;
}

export interface ItemInstance {
  instanceId: string;
  definitionId: string;
  owned: true;
  state: InstanceState;
  islandId?: string;
  position?: { x: number; z: number; rotationY: number }; // island-local world units
  rotationY: number;
  scale: number;
  upgradeLevel: number;
  transform?: { originalDefinitionId: string };
  source: InstanceSource;
  needsReview?: boolean;
  purchasedAt: string;
  placedAt?: string;
  movedAt?: string;
}

export interface Vec3 { x: number; y: number; z: number; }
export type Vec3WithHint = Vec3 & { islandIdHint?: string };

export interface IslandDefinition {
  id: string;
  name: string;
  price: number;
  theme: 'green' | 'forest' | 'desert' | 'snow' | 'volcanic' | 'crystal';
  description: string;
  purpose: string;
  terrain: string;
  center: Vec3; // ground plane center, y = ground elevation
  radius: number;
  groundY: number;
  spawn: Vec3;
  entrance: Vec3;
  exit: Vec3;
  placementBounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export interface BridgeDefinition {
  id: string;
  from: string;
  to: string;
  start: Vec3;
  end: Vec3;
  width: number;
  kind: 'bridge' | 'portal';
}

export interface PortalDefinition {
  id: string;
  from: string;
  to: string;
  position: Vec3;
  arrival: Vec3;
  triggerRadius: number;
}

export interface Resources {
  wood: number;
  stone: number;
  wheat: number;
  carrot: number;
  pumpkin: number;
  fish: number;
  crystal: number;
  energy: number;
}

export type CropType = 'wheat' | 'carrot' | 'pumpkin';
export type PlotState = 'EMPTY' | 'PLANTED' | 'GROWING' | 'READY';

export interface FarmPlot {
  id: string;
  islandId: string;
  position: { x: number; z: number };
  crop?: CropType;
  state: PlotState;
  wateredAt?: number;
  readyAt?: number;
  boostedBy?: string[]; // rewardKeys applied to this planting
}

export type NodeKind = 'tree' | 'stone';

export interface ResourceNode {
  id: string;
  islandId: string;
  kind: NodeKind;
  position: { x: number; z: number };
  resetAt?: number;
}

export interface FishingHole {
  id: string;
  position: { x: number; z: number };
  resetAt?: number;
}

export interface DigSite {
  id: string;
  position: { x: number; z: number };
  resetAt?: number;
  treasure?: boolean;
}

export type ExpeditionState = 'AVAILABLE' | 'ACTIVE' | 'COMPLETE' | 'CLAIMED';

export interface Expedition {
  id: string;
  state: ExpeditionState;
  energySpent: number;
  objectives: { id: string; label: string; target: number; progress: number }[];
  reward?: Partial<Resources>;
  claimKey?: string;
}

export interface CameraState {
  yaw: number;   // degrees, unlimited (wrapped when applied)
  pitch: number; // degrees, clamped -65..+65
  distance: number;
}

export interface PlayerState {
  islandId: string;
  position: Vec3; // world coordinates (x, y = ground elevation, z)
  facing: number; // degrees
  lastSafe: Vec3;
}

export type WeatherType = 'clear' | 'rain' | 'snow' | 'fog' | 'cloudy' | 'leaves';

export interface WeatherState {
  type: WeatherType;
  until: number; // epoch ms
  islandId: string;
}

export interface TravelState {
  originIslandId: string;
  destinationIslandId: string;
  position: Vec3;
  lastPortalId?: string;
}

export interface WorldState {
  schemaVersion: 12;
  unlockedIds: string[];
  currentIslandId: string;
  player: PlayerState;
  lastSafe: Vec3;
  camera: CameraState;
  weather: WeatherState;
  instances: ItemInstance[];
  resources: Resources;
  farm: FarmPlot[];
  nodes: ResourceNode[];
  fishing: FishingHole[];
  excavation: DigSite[];
  expedition?: Expedition;
  travel: TravelState;
  rewardKeys: string[]; // compact one-time keys, never a purchase history
  energyAt?: number; // last epoch ms used for ambient energy regeneration
  migrationLog: string[];
  legacyUnresolved: unknown[];
  hintsSeen: string[];
  quality: 'high' | 'low';
}

export interface Interactable {
  id: string;
  islandId: string;
  position: { x: number; z: number };
  range: number;
  label: string;
  promptText: (state: import('../types').AppState) => string;
  isAvailable: (state: import('../types').AppState) => { ok: boolean; reason?: string };
  modalId: string;
}

export type ActionResult = { ok: boolean; message: string };
