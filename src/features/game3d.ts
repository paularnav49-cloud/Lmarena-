import * as THREE from 'three';
import { registerPlugin } from '@capacitor/core';
const orientationPlugin=registerPlugin<{setLandscape():Promise<void>;setPortrait():Promise<void>;setImmersive(options:{enabled:boolean}):Promise<void>}>('GameOrientation');
import type { AppState, IslandPlacement } from '../types';
import { catalogueItem } from '../data/catalogue';
import { escapeHtml } from '../components/ui';
import { liftPlacement, placeFromInventory } from '../data/inventory';
import { islandDefinition } from '../data/islands';
import { reservedTile } from '../data/island';
import { cropState, farmPlots, nodeState, positionedNodes } from '../data/world';
import { stationsFor } from '../data/activities';
import { nearbyTargets, wireGameWork, type GameWorkApi } from './gamework';
import { heldTool as heldToolOf, holdTool, toolById } from '../data/tools';
import { toolGlyph } from './toolglyph';
import { CONSUMABLES } from '../data/inventoryview';
import { applyLook, clampDistance, smoothingFor, wrapYaw } from './camera';
import { createDaylight, configureRenderer, createEnvironment, skyColorFor, FOG_COLOR, FOG_NEAR, SUN_DIRECTION } from './daylight';
import { loadQuality, profileFor, saveQuality, nextQuality, type QualityProfile } from './quality';
import { movementVector, turnToward, wrapAngle, PLAYER_RADIUS } from './controls';
import { buildPlayer, createMotion, stepMotion, posePlayer, alignToGround, PLAYER_SPEC } from './player';
import { createWorkQueue, type PendingClaim } from './workEvents';
import { activityById } from '../data/activities';
import { foamTexture, normalTexture, surfaceMaterial, texture, TEXTURE_SIZE, disposeTextures, waterNormalTexture } from './textures';
import { createCaustics } from './caustics';
import { applyWind, tickWind, WIND_PRESETS } from './wind';
import { BRIDGE, HOUSE, PLOT, BUSH_BAND, ROCK_BAND, collisionRadius, sceneryTreeSize, treeHeight, unit } from './scale';
import { bindJumpButton, createVertical, pressJump, stepVertical, type Vertical } from './controller';
import { createSky } from './sky';
import { createOcean } from './ocean';
import { canopyCardGeometry, canopyOffsets, canopyShellGeometry, disposeFoliage, grassAtlasTexture, grassCardGeometry, grassTuftGeometry, irregularRockGeometry, leafAtlasTexture, GRASS_VARIANTS } from './vegetation';
import { STARTER_HOUSE, STARTER_POND, inApproachZone, pruneApproachObstacles, starterHouseYaw, starterObstacles } from './placements';
import { barrierAt, bridgesFrom, enteredIsland, groundAt, backgroundIslands, relativeCenter, terrainHeight, walkableAt, OCEAN_Y, worldIsland, WALK_RADIUS, ISLAND_RADIUS, COAST_RADIUS, COAST_SKIRT_RADIUS } from '../data/worldmap';
import { purchaseIsland } from '../data/islands';
import { selectIsland } from '../data/islands';
import { petById, petPlacementError, placePetAt } from '../data/living';
import { islandPlan, islandPaths, type IslandPlan } from '../data/islandplan';
import { mergeGeometryList, mergeStaticMeshes } from './optimize';
import { floatChip, haptic } from './feedback';
import { islandLife } from '../data/living';
import { THEMES, mix, shade, themeArt } from './artDirection';
import { buildNpc, buildShop, buildWorkArea, paletteFor, type BuildingMaterials, type NpcRig, type Seat } from './buildings';
import { buildToolModel, disposeProp, propMaterials } from './toolmodels';
import { createPetMotion, stepPet, type PetMotion } from '../data/pets';
import { nodeWorldPosition } from '../data/nodelayout';
import { animatePetModel, buildPetModel, disposePetMaterials } from './pets3d';
import { buildDecorModel, decorMaterials, disposeDecorMaterials } from './decor';

let cleanup: (()=>void)|undefined;
const savedKey=(id:string)=>`habitisland-player-${id}`;
export function stopGame3d(){cleanup?.();cleanup=undefined;void orientationPlugin.setImmersive({enabled:false}).catch(()=>{});void orientationPlugin.setPortrait().catch(()=>{});try{(screen.orientation as unknown as {unlock?:()=>void}).unlock?.()}catch{}}
export interface Game3dOptions {
  /** Test seam: a renderer factory, so the whole scene can be built without a GPU. */
  createRenderer?: (canvas: HTMLCanvasElement, profile: QualityProfile) => THREE.WebGLRenderer;
}
/** What the host gets back: the scene graph, the renderer and a stop handle (used by tests). */
export interface Game3dHandle { scene: THREE.Scene; renderer: THREE.WebGLRenderer; player: THREE.Group; stop: () => void; }

/**
 * Batch 22 §7: true while a rebuild is expected. A restart tears the game down and builds it again in
 * a later microtask, so the loading card must survive that gap — but it must not survive leaving the
 * game completely.
 */
let islandLoadingPending = false;

export function startGame3d(state:AppState, update:(fn:(s:AppState)=>AppState)=>void, exit:()=>void, restart?:()=>void, options:Game3dOptions = {}):Game3dHandle|undefined{
 stopGame3d(); const root=document.querySelector<HTMLElement>('.game3d');const canvas=root?.querySelector<HTMLCanvasElement>('canvas');if(!root||!canvas)return;let selectedPet=root.dataset.petId||undefined;
 let quality=loadQuality();let profile=profileFor(quality);
 let renderer:THREE.WebGLRenderer;
 const createRenderer=()=>{const created=options.createRenderer?options.createRenderer(canvas,profile):new THREE.WebGLRenderer({canvas,antialias:profile.antialias,alpha:false,powerPreference:'high-performance'});configureRenderer(created,profile);return created};
 try{renderer=createRenderer();}catch{root.innerHTML='<p class="game-error">3D graphics are unavailable on this device.</p>';return;}
 void orientationPlugin.setLandscape().catch(()=>{});void orientationPlugin.setImmersive({enabled:true}).catch(()=>{});try{(screen.orientation as unknown as {lock?:(value:string)=>Promise<void>}).lock?.('landscape').catch(()=>{})}catch{}
 const scene=new THREE.Scene();
 const theme=islandDefinition(state.islands.activeId)?.theme??'green';
 // Batch 20 §1-§2: every ground, foliage and sand colour now comes from artDirection, so the island
 // is light and warm instead of deep green.
 const art=themeArt(theme);
 const palettes:Record<string,number>=Object.fromEntries(Object.entries(THEMES).map(([id,recipe])=>[id,recipe.land]));
 const groundColor=palettes[theme]??palettes.green;
 const BOARD_COLOR:Record<string,number>={shop:0xc2a15a,bench:0x8a6a44,market:0xb98a4a,expedition:0x7fa3b8,forge:0x9d5b40,smelter:0xa2603f,upgrade:0x7d7f95,altar:0x8f7bc4,portal:0x5f8fae};
 const texSize=TEXTURE_SIZE[quality];

 // Batch 16 §A4: every major surface now carries height detail (bump) on top of its albedo, so
 // bark grain, plank fibres, shingle edges, stone cracks and soil clods catch the low sun.
 const sharedWood=surfaceMaterial({kind:'wood',color:0x9a7248,roughness:.78,metalness:.02,repeat:2,size:texSize,envMapIntensity:.7,bump:0.035}),
   barkMat=surfaceMaterial({kind:'bark',color:mix(art.trunk,0x9c8f7a,0.5),roughness:.92,repeat:1,size:texSize,envMapIntensity:.6,bump:0.05}),
   sharedLeaf=applyWind(surfaceMaterial({kind:'leaves',color:mix(art.foliage,art.foliageDeep,0.55),roughness:.84,metalness:.02,repeat:1,size:texSize,envMapIntensity:.55,bump:0.012}),WIND_PRESETS.leaf),
   sharedStone=surfaceMaterial({kind:'rock',color:art.rock,roughness:.8,metalness:.04,repeat:2,size:texSize,envMapIntensity:.8,bump:0.045}),
   roofMat=surfaceMaterial({kind:'roof',color:0xc4644a,roughness:.72,repeat:3,size:texSize,envMapIntensity:.7,bump:0.04}),
   plasterMat=surfaceMaterial({kind:'plaster',color:0xeadcc0,roughness:.9,repeat:2,size:texSize,bump:0.015}),
   trimMat=surfaceMaterial({kind:'wood',color:0x6f4c2e,roughness:.8,repeat:2,size:texSize,bump:0.02}),
   soilMat=surfaceMaterial({kind:'furrow',color:0x8a6440,roughness:.95,repeat:1,size:texSize,bump:0.03}),
   sharedWater=new THREE.MeshPhysicalMaterial({color:art.water,roughness:.07,metalness:.12,transparent:true,opacity:.88,envMapIntensity:1.6,clearcoat:.7,clearcoatRoughness:.14,normalMap:normalTexture('water',128,8)??null,normalScale:new THREE.Vector2(.55,.55)});
 // Batch 13: permanent daylight. No clock, no weather, no phase - one sun, one sky, every session.
 scene.background=skyColorFor(theme);
 // Batch 16: a real sky (dome, drifting clouds, visible sun) and a shader ocean replace the flat
 // background colour and the CPU-animated water plane.
 const sky=createSky(quality);scene.add(sky.group);
 // Batch 21 §4: a cool, thin haze — warm cream fog was what turned the sea into "heaven".
 scene.fog=new THREE.Fog(FOG_COLOR,FOG_NEAR,340);
 const daylight=createDaylight(profile);
 scene.add(daylight.sun,daylight.sun.target,daylight.hemi,daylight.ambient);
 let environment=createEnvironment(renderer,scene,profile);
 // Batch 20 §9: a slightly longer lens (50° vertical) keeps the diorama from stretching at the edges
 // while still fitting the island on a landscape phone.
 const CAMERA_FOV=50;
 const camera=new THREE.PerspectiveCamera(CAMERA_FOV,1,.1,900);
 const island=new THREE.Group();scene.add(island);const base=new THREE.Mesh(new THREE.CylinderGeometry(ISLAND_RADIUS,COAST_SKIRT_RADIUS+0.85,2.5,64,1),new THREE.MeshStandardMaterial({color:new THREE.Color(groundColor).multiplyScalar(.72),roughness:.96}));base.position.y=-1.15;island.add(base);
 // A radial vertex-colored low-poly landform creates continuous rolling elevation.
 const nr=profile.terrainRings,ns=profile.terrainSectors,verts:number[]=[],colors:number[]=[],indices:number[]=[];
 // Batch 18 §3: the land is no longer one flat colour with two tints. Four biome pigments (grass, dry
 // growth, bare soil, shore sand) plus a rock tint are blended per vertex from height, slope, distance
 // from the shore and two octaves of large-scale variation. The detail texture (neutral grey) then
 // supplies the fine grain, so the colour comes from the biome blend and the texture from the map.
 // Batch 20 §2: the five pigments are the theme recipe, so the land stays light and the variation is
 // gentle instead of a darkening pass on top of a dark base.
 const grass=new THREE.Color(art.land),alt=new THREE.Color(art.landAlt),dirt=new THREE.Color(shade(art.path,-0.06));
 const dryGrowth=new THREE.Color(art.dry);
 const shoreSand=new THREE.Color(art.sand);
 const rockTint=new THREE.Color(art.rock);
 const macroNoise=(r:number,a:number)=>Math.min(1,Math.max(0,0.5+0.3*Math.sin(a*3.1+r*0.62)+0.2*Math.sin(a*7.7-r*1.31+1.7)));
 // Batch 17 §1: the landform is normalised by WALK_RADIUS, so the island is 2.7x its old area with the
 // same hill profile and the same metres-per-unit scale.
 const surface=(r:number,a:number)=>{const t=r/WALK_RADIUS;return .23+.88*Math.pow(Math.max(0,1-t),1.45)+.16*Math.sin(t*16+Math.sin(a*2)*.6)*Math.pow(t,1.2)};
 const surfaceAtPoint=(px:number,pz:number)=>surface(Math.min(WALK_RADIUS,Math.hypot(px,pz)),Math.atan2(pz,px));
 // Dirt paths run from the centre to the four bridge coasts of the starter island, as worn ground.
 const pathAngle=(a:number)=>{const step=Math.PI/2;const d=Math.abs(((a%step)+step*1.5)%step-step/2);return d<.13};
 for(let ri=0;ri<=nr;ri++){const r=WALK_RADIUS*ri/nr;for(let si=0;si<ns;si++){const a=si/ns*Math.PI*2,x=Math.cos(a)*r,z=Math.sin(a)*r,y=surface(r,a);verts.push(x,y,z);
   const macro=macroNoise(r,a);
   const slope=.5+.5*Math.cos(a*5+r*.9);
   const dHeight=(surface(Math.min(WALK_RADIUS,r+.4),a)-surface(Math.max(0,r-.4),a))/.8;
   const steep=Math.min(1,Math.abs(dHeight)*2.6);
   let c=grass.clone().lerp(alt,macro*.42);
   c.lerp(dryGrowth,Math.max(0,macro-.62)*1.5);
   c.lerp(rockTint,steep*.4);
   // Batch 23 §2: the grass/sand line is no longer a circle — its width breathes with the angle.
   const shoreWidth=2.2+1.1*Math.sin(a*4.1+0.6)+0.55*Math.sin(a*9.3+1.9);
   const shore=1-Math.min(1,Math.max(0,(WALK_RADIUS-r)/Math.max(0.8,shoreWidth)));
   c.lerp(shoreSand,Math.pow(shore,1.4)*.92);
   // Batch 23 §1: the baked dirt stripe is gone; paths are soft, curved ribbons laid on top. The
   // terrain keeps only a faint worn tint under them, dithered so no straight edge survives.
   const onPath=theme==='green'&&state.islands.activeId==='starter'&&pathAngle(a)&&r>1.6&&r<WALK_RADIUS-0.9;
   if(onPath)c=c.clone().lerp(dirt,.24+0.1*Math.sin(a*31+r*17));
   c=c.clone().multiplyScalar(.97+slope*.07);
   // Baked ambient occlusion: hollows and the drainage ring darken, crests catch the sun.
   const ao=.87+.13*Math.pow(Math.max(0,1-r/WALK_RADIUS),.7);
   c.multiplyScalar(ao);
   colors.push(c.r,c.g,c.b);
   if(ri<nr){const q=ri*ns+si,n=ri*ns+(si+1)%ns,qn=(ri+1)*ns+si,nn=(ri+1)*ns+(si+1)%ns;indices.push(q,n,qn,n,nn,qn)}}}
 const landGeo=new THREE.BufferGeometry();landGeo.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));landGeo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));landGeo.setIndex(indices);landGeo.computeVertexNormals();
 const landMaterial=surfaceMaterial({kind:'detail',color:0xffffff,roughness:.92,metalness:0,repeat:theme==='snow'?9:theme==='desert'?10:12,size:texSize,bump:.02,envMapIntensity:.45});
 landMaterial.vertexColors=true;
 const land=new THREE.Mesh(landGeo,landMaterial);
 land.receiveShadow=true;land.castShadow=false;island.add(land);
 // Batch 20 §5: a real sand beach ring at the island edge. The land's last ring already tints toward
 // sand, but the player was still walking straight off grass into the sea; this annulus is beach you
 // can see from the camera: dry sand inland, wet sand at the waterline, with a gentle wash slope.
 const beachInner=WALK_RADIUS*0.84,beachOuter=COAST_RADIUS;
 {
   const beachRings=11,beachVerts:number[]=[],beachColors:number[]=[],beachIndex:number[]=[];
   const drySand=new THREE.Color(art.sand),wetSand=new THREE.Color(art.wetSand),edgeSand=new THREE.Color(shade(art.wetSand,-0.1));
   // Batch 23 §2: the coast is no longer a perfect circle. Both the grass/sand line and the
   // waterline breathe with the angle, and the beach is wider in some places than others.
   const beachOuterAt=(a:number)=>COAST_RADIUS*(1+0.05*Math.sin(a*3.3+0.7)+0.025*Math.sin(a*7.7+2.1));
   const beachInnerAt=(a:number)=>WALK_RADIUS*(0.815+0.038*Math.sin(a*5.3+1.2)+0.02*Math.sin(a*11.1));
   const beachHeight=(r:number,a:number)=>{
     const inner=surface(WALK_RADIUS,a)+0.02;
     const outer=-0.08;
     const t=Math.min(1,Math.max(0,(r-beachInnerAt(a))/Math.max(0.4,beachOuterAt(a)-beachInnerAt(a))));
     const wash=inner+(outer-inner)*Math.pow(t,0.72);
     return wash+0.025*Math.sin(a*9+r*1.6)*(1-t)+0.012*Math.sin(a*21+r*4.4)*(1-t);
   };
   for(let ri=0;ri<=beachRings;ri+=1){
     const t=ri/beachRings;
     for(let si=0;si<ns;si+=1){
       const a=si/ns*Math.PI*2;
       const inner=beachInnerAt(a),outer=beachOuterAt(a);
       const radius=inner+(outer-inner)*t;
       const px=Math.cos(a)*radius,pz=Math.sin(a)*radius;
       beachVerts.push(px,beachHeight(radius,a),pz);
       // Batch 21 §5: the wet line used to snap in at t>0.72, which drew a pale ring around the
       // whole island. Now the wetness ramps smoothly and is dithered per vertex, so the waterline
       // is an irregular band of damp sand with no visible hoop.
       const grain=Math.sin(a*11.3+radius*7.9)*0.5+Math.sin(a*23.7-radius*13.1)*0.3+Math.sin(a*4.1+radius*3.3)*0.2;
       const wet=Math.pow(t,0.72)*(0.9+0.1*grain)+0.06*Math.sin(a*6.1+t*3.4);
       const c=drySand.clone().lerp(wetSand,Math.min(1,Math.max(0,wet)));
       const dampT=Math.min(1,Math.max(0,(t-0.5)/0.5));const damp=dampT*dampT*(3-2*dampT)*(0.45+0.25*grain);
       c.lerp(edgeSand,Math.min(0.8,Math.max(0,damp)));
       c.multiplyScalar(0.975+0.025*Math.sin(a*5+radius*2)+0.012*grain);
       beachColors.push(c.r,c.g,c.b);
       if(ri<beachRings){
         const q=ri*ns+si,n=ri*ns+(si+1)%ns,qn=(ri+1)*ns+si,nn=(ri+1)*ns+(si+1)%ns;
         beachIndex.push(q,n,qn,n,nn,qn);
       }
     }
   }
   const beachGeo=new THREE.BufferGeometry();
   beachGeo.setAttribute('position',new THREE.Float32BufferAttribute(beachVerts,3));
   beachGeo.setAttribute('color',new THREE.Float32BufferAttribute(beachColors,3));
   beachGeo.setIndex(beachIndex);beachGeo.computeVertexNormals();
   const beachMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:1,metalness:0,flatShading:false});
   const beach=new THREE.Mesh(beachGeo,beachMat);
   beach.receiveShadow=true;beach.name='beach-ring';
   island.add(beach);
   // A few rounded sand pebbles and shells where the beach meets the grass line.
   const shellMat=new THREE.MeshStandardMaterial({color:shade(art.sand,0.22),roughness:.9});
   const pebbleMat=new THREE.MeshStandardMaterial({color:art.rock,roughness:.95});
   for(let i=0;i<14;i+=1){
     const a=(i/14)*Math.PI*2+0.27,r=beachInner+(beachOuter-beachInner)*(0.18+unit(i*3+5)*0.66);
     const px=Math.cos(a)*r,pz=Math.sin(a)*r;
     const shell=i%3===0;
     const mesh=new THREE.Mesh(shell?new THREE.SphereGeometry(0.075+unit(i+2)*0.05,7,5):new THREE.IcosahedronGeometry(0.06+unit(i+7)*0.05,0),shell?shellMat:pebbleMat);
     mesh.position.set(px,beachHeight(r,a)+0.02,pz);
     mesh.scale.set(1,shell?0.55:0.8,1);mesh.rotation.y=unit(i*11)*Math.PI;
     mesh.castShadow=false;mesh.receiveShadow=true;
     island.add(mesh);
   }
 }
 if(theme==='volcanic'){
   // Static lava seams: emissive-only material, no light sources and no animation, so they cost nothing per frame.
   const lavaMat=new THREE.MeshBasicMaterial({map:texture('lava',texSize,2)??null,color:0xff7a2a,toneMapped:false});
   // Batch 23 §6: a seam is a cracked basin — raised charred rim, sunken dark floor, glowing core —
   // instead of a flat orange oval lying on the ground.
   const charMat=new THREE.MeshStandardMaterial({color:0x2a211d,roughness:.95});
   for(let i=0;i<4;i+=1){
     const a=i/4*Math.PI*2+0.6,r=5.2+unit(i*3)*3.4;
     const px=Math.cos(a)*r,pz=Math.sin(a)*r;
     const size=0.8+unit(i+4)*0.9;
     const y=surfaceAtPoint(px,pz);
     const rim=new THREE.Mesh(new THREE.TorusGeometry(size,0.075+size*0.035,6,20),charMat);
     rim.rotation.x=Math.PI/2;rim.position.set(px,y+0.055,pz);rim.castShadow=true;island.add(rim);
     const basin=new THREE.Mesh(new THREE.CircleGeometry(size*0.99,18),charMat);
     basin.rotation.x=-Math.PI/2;basin.position.set(px,y+0.012,pz);island.add(basin);
     const patch=new THREE.Mesh(new THREE.CircleGeometry(size*0.7,16),lavaMat);
     patch.rotation.x=-Math.PI/2;patch.position.set(px,y+0.05,pz);island.add(patch);
   }
 }
 if(theme==='crystal'){
   const crystalMat=new THREE.MeshPhysicalMaterial({map:texture('crystal',texSize,1)??null,color:0xa98ef0,roughness:.16,metalness:.05,clearcoat:.85,clearcoatRoughness:.1,envMapIntensity:1.6,transparent:true,opacity:.92});
   for(let i=0;i<7;i++){const a=i/7*Math.PI*2+0.35,r=6.4+unit(i*5)*3.6;const px=Math.cos(a)*r,pz=Math.sin(a)*r;
     const shard=new THREE.Mesh(new THREE.OctahedronGeometry(0.4+unit(i+2)*0.7,0),crystalMat);shard.position.set(px,surfaceAtPoint(px,pz)+0.55,pz);
     shard.rotation.set(unit(i)*0.3,unit(i+7)*Math.PI,unit(i+3)*0.3);shard.castShadow=true;island.add(shard)}
 }

 const coastColor=art.sand;
 const coast=new THREE.Mesh(new THREE.CylinderGeometry(COAST_RADIUS,COAST_SKIRT_RADIUS,.38,64,1),new THREE.MeshStandardMaterial({color:coastColor,roughness:.92}));coast.position.y=-.05;island.add(coast);
 // Static island identity: frozen pools, cooled lava with a steady glow, wind-cut sandstone.
 const identity=new THREE.Group();island.add(identity);
 const surfaceAtLocal=(px:number,pz:number)=>{const r=Math.min(WALK_RADIUS,Math.hypot(px,pz)),a=Math.atan2(pz,px);return surface(r,a)};
 if(theme==='snow'){const iceMat=new THREE.MeshPhysicalMaterial({color:0xcfe8f4,roughness:.08,metalness:.02,transmission:0,clearcoat:.9,clearcoatRoughness:.06,envMapIntensity:1.5,map:texture('ice',texSize,2)??null});for(const [px,pz,rr] of [[2.4,3.1,1.5],[-3.6,-2.2,1.15],[4.6,-2.8,.9]] as [number,number,number][]){const ice=new THREE.Mesh(new THREE.CircleGeometry(rr,18),iceMat);ice.rotation.x=-Math.PI/2;ice.position.set(px,surfaceAtLocal(px,pz)+.02,pz);identity.add(ice)}}
 if(theme==='volcanic'){const lavaMat=new THREE.MeshStandardMaterial({color:0xff6a2a,emissive:new THREE.Color(0xff4400),emissiveIntensity:.85,roughness:.55});for(const [px,pz,rr] of [[2.8,-3.4,1.3],[-4.2,2.6,1.0],[.4,4.8,.8]] as [number,number,number][]){const rim=new THREE.Mesh(new THREE.CylinderGeometry(rr+.28,rr+.4,.14,16),new THREE.MeshStandardMaterial({color:0x2b2523,roughness:.9}));rim.position.set(px,surfaceAtLocal(px,pz)+.04,pz);identity.add(rim);const lava=new THREE.Mesh(new THREE.CircleGeometry(rr,16),lavaMat);lava.rotation.x=-Math.PI/2;lava.position.set(px,surfaceAtLocal(px,pz)+.09,pz);identity.add(lava)}}
 if(theme==='desert'){const sandMat=new THREE.MeshStandardMaterial({color:0xe6c891,roughness:.85,envMapIntensity:.6});for(const [px,pz] of [[-3.4,2.2],[3.8,1.4],[1.2,-4.4]] as [number,number][]){const dune=new THREE.Mesh(new THREE.SphereGeometry(1.1,18,12),sandMat);dune.scale.set(1.5,.28,1);dune.position.set(px,surfaceAtLocal(px,pz)+.02,pz);identity.add(dune)}}
 if(theme==='crystal'){const gemMat=new THREE.MeshPhysicalMaterial({color:0x9f8cf0,roughness:.12,metalness:.05,clearcoat:.7,envMapIntensity:1.3});for(const [px,pz] of [[-2.8,3.4],[3.2,2.8]] as [number,number][]){for(let i=0;i<3;i++){const shard=new THREE.Mesh(new THREE.OctahedronGeometry(.34+i*.08,0),gemMat);shard.position.set(px+(i-1)*.3,surfaceAtLocal(px,pz)+.28+i*.05,pz+(i%2)*.2);shard.rotation.y=i*.8;shard.castShadow=true;identity.add(shard)}}}
 identity.traverse(o=>{if(o instanceof THREE.Mesh)o.receiveShadow=true});
 /* Ocean is created after the island list below, so its shader knows every shoreline. */

 // Batch 12 section 2: the same six islands in one shared ocean, with walkable bridges between
 // neighbours and a barrier at every locked island's bridge end.
 const worldDecor=new THREE.Group();scene.add(worldDecor);
 // Everything in `decorBatch` is static: islands, bridges, rails. Gates are added to worldDecor
 // directly because they are removed one by one when an island unlocks.
 const decorBatch=new THREE.Group();worldDecor.add(decorBatch);
 const gateGroups=new Map<string,THREE.Group>();
 const islandName=(id:string)=>worldIsland(id)?.name??id;
 // Batch 22 §7: island travel used to blank the screen (and could show the app's portrait layout for a
 // second). A full-screen landscape card names the destination and stays up until the new island has
 // drawn its first frame.
 const showIslandLoading=(id:string)=>{
   islandLoadingPending = true;
   let card=document.querySelector<HTMLElement>('.game-loading');
   if(!card){document.body.insertAdjacentHTML('beforeend',`<div class="game-loading" role="status" aria-live="polite"><div class="game-loading__card"><span class="game-loading__eyebrow">Sailing to</span><strong class="game-loading__name"></strong><span class="game-loading__hint">Building the island…</span><span class="game-loading__dots" aria-hidden="true"><i></i><i></i><i></i></span></div></div>`);card=document.querySelector<HTMLElement>('.game-loading')}
   const name=card?.querySelector<HTMLElement>('.game-loading__name');if(name)name.textContent=islandName(id);
 };
 const hideIslandLoading=()=>{islandLoadingPending=false;document.querySelector<HTMLElement>('.game-loading')?.remove()};
 showIslandLoading(state.islands.activeId);
 document.body.classList.add('is-game-mode');
 const bgPalette:Record<string,number>=Object.fromEntries(Object.entries(THEMES).map(([id,recipe])=>[id,recipe.land]));
 const bgLeaf=new THREE.MeshStandardMaterial({color:themeArt('green').foliageDeep,roughness:.95}),bgWood=new THREE.MeshStandardMaterial({color:themeArt('green').trunk,roughness:.9});
 // Batch 23 §4: neighbour islands used to be smooth discs with three cone trees — from a bridge they
 // read as pale stacked plates. Each one now gets an irregular coast, hills, a sand band, rocks, real
 // tree silhouettes and a landmark you can navigate by.
 for(const bg of backgroundIslands(state)){
   const group=new THREE.Group();group.position.set(bg.offset.x,0,bg.offset.z);
   const bgArt=themeArt(bg.theme);const color=new THREE.Color(bgPalette[bg.theme]??bgPalette.green);if(bg.locked)color.multiplyScalar(.9);
   const phase=unit(bg.offset.x*0.37+bg.offset.z*0.11)*Math.PI*2;
   const coastRadius=(a:number)=>WALK_RADIUS*(1+0.07*Math.sin(a*3+phase)+0.035*Math.sin(a*7+phase*1.7)+0.02*Math.sin(a*13));
   const hillHeight=(r:number,a:number)=>terrainHeight(r,a)*(1+0.45*Math.sin(a*2+phase)*Math.min(1,r/WALK_RADIUS));
   const sand=new THREE.Color(bgArt.sand??0xd8c58c);
   const base=new THREE.Mesh(new THREE.CylinderGeometry(ISLAND_RADIUS,COAST_SKIRT_RADIUS+0.85,2.8,36,1),new THREE.MeshStandardMaterial({color:color.clone().multiplyScalar(.7),roughness:.96}));
   base.position.y=-1.35;group.add(base);
   const rings=18,sectors=52,verts:number[]=[],cols:number[]=[],index:number[]=[];const grass=color,alt=new THREE.Color(bgArt.landAlt);
   for(let ri=0;ri<=rings;ri+=1){
     const t=ri/rings;
     for(let si=0;si<sectors;si+=1){
       const a=si/sectors*Math.PI*2;
       const r=coastRadius(a)*t;
       const py=hillHeight(r*(ri===rings?0.999:1),a);
       verts.push(Math.cos(a)*r,py,Math.sin(a)*r);
       // Grass inland, a sand band at the coast, and a darker rim so the silhouette has an edge.
       let c=Math.sin(r*2+a*7+phase)>.45?alt.clone():grass.clone();
       const beach=Math.max(0,(r-coastRadius(a)*0.84)/(coastRadius(a)*0.16));
       if(beach>0)c.lerp(sand,Math.min(1,beach*1.2));
       if(t>0.97)c.multiplyScalar(.86);
       cols.push(c.r,c.g,c.b);
       if(ri<rings){const q=ri*sectors+si,n=ri*sectors+(si+1)%sectors,qn=(ri+1)*sectors+si,nn=(ri+1)*sectors+(si+1)%sectors;index.push(q,n,qn,n,nn,qn)}
     }
   }
   const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));geo.setAttribute('color',new THREE.Float32BufferAttribute(cols,3));geo.setIndex(index);geo.computeVertexNormals();
   const land=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({vertexColors:true,roughness:.95,flatShading:true}));land.receiveShadow=true;land.castShadow=true;group.add(land);
   // A skirt under the coast hides the cliff edge from a low camera.
   const skirt=new THREE.Mesh(new THREE.CylinderGeometry(WALK_RADIUS*0.99,COAST_SKIRT_RADIUS+0.6,1.9,40,1),new THREE.MeshStandardMaterial({color:sand.clone().multiplyScalar(.82),roughness:1}));
   skirt.position.y=-0.9;group.add(skirt);
   if(!bg.locked){
     const treeSpots=[[-5.2,2.4],[-2.6,5.4],[0.6,4.6],[3.4,4.2],[5.2,-1.2],[3.2,-4.4],[-1.4,-5.2],[-4.6,-3.2],[1.8,0.6],[-0.8,-2.2]];
     treeSpots.forEach(([sx,sz],index)=>{
       const r=Math.hypot(sx,sz),a=Math.atan2(sz,sx);const y=hillHeight(r,a);
       const tall=0.8+unit(index*3.7+bg.offset.x)*0.6;
       const trunk=new THREE.Mesh(new THREE.CylinderGeometry(0.11*tall,0.19*tall,1.5*tall,6),bgWood);
       trunk.position.set(sx,y+0.72*tall,sz);trunk.castShadow=true;group.add(trunk);
       if(index%3===1){
         // A conifer silhouette among the round ones.
         for(let tier=0;tier<3;tier+=1){
           const cone=new THREE.Mesh(new THREE.ConeGeometry((0.85-0.2*tier)*tall,(0.95-0.15*tier)*tall,7),bgLeaf);
           cone.position.set(sx,y+(1.35+tier*0.5)*tall,sz);cone.castShadow=true;group.add(cone);
         }
       }else{
         const crown=new THREE.Mesh(new THREE.IcosahedronGeometry(0.72*tall,1),bgLeaf);
         crown.position.set(sx,y+1.85*tall,sz);crown.scale.y=0.86;crown.castShadow=true;group.add(crown);
         const second=new THREE.Mesh(new THREE.IcosahedronGeometry(0.46*tall,1),bgLeaf);
         second.position.set(sx+0.45*tall,y+1.35*tall,sz-0.2*tall);group.add(second);
       }
     });
     // Coastal rocks break up the waterline.
     for(let rock=0;rock<6;rock+=1){
       const a=phase+rock*1.05,r=coastRadius(a)*0.93;
       const stone=new THREE.Mesh(irregularRockGeometry(0.22+unit(rock+bg.offset.x)*0.26,rock+11,0),sharedStone);
       stone.position.set(Math.cos(a)*r,-0.02+0.1,Math.sin(a)*r);stone.castShadow=true;group.add(stone);
     }
     // A landmark: a small house with a red roof, so islands are distinguishable from a distance.
     const lx=1.6, lz=-1.4;
     const houseY=hillHeight(Math.hypot(lx,lz),Math.atan2(lz,lx));
     const houseBody=new THREE.Mesh(new THREE.BoxGeometry(1.5,1.0,1.3),new THREE.MeshStandardMaterial({color:0xf0e2c6,roughness:.9}));
     houseBody.position.set(lx,houseY+0.5,lz);houseBody.castShadow=true;group.add(houseBody);
     const roof=new THREE.Mesh(new THREE.ConeGeometry(1.25,0.85,4),new THREE.MeshStandardMaterial({color:0xa8483a,roughness:.85}));
     roof.position.set(lx,houseY+1.42,lz);roof.rotation.y=Math.PI/4;roof.castShadow=true;group.add(roof);
   }
   else{
     const marker=new THREE.Mesh(new THREE.TorusGeometry(.8,.09,6,18),new THREE.MeshStandardMaterial({color:0xffd36e,emissive:new THREE.Color(0x3a2a00),roughness:.6}));
     marker.position.set(0,2.4,0);marker.rotation.x=Math.PI/2;group.add(marker);
   }
   decorBatch.add(group);
 }
 const bridgesNow=bridgesFrom(state);
 const lastZ=(az:number,dz:number,t:number)=>az+dz*t;
 const rampMat=new THREE.MeshStandardMaterial({color:0x8a5f3b,roughness:.95});
 for(const bridge of bridgesNow){
   const bridgeGroup=new THREE.Group();bridgeGroup.userData.bridge=`${bridge.from}->${bridge.to}`;
   const dx=bridge.bx-bridge.ax,dz=bridge.bz-bridge.az,length=Math.hypot(dx,dz),angle=Math.atan2(dx,dz),midX=(bridge.ax+bridge.bx)/2,midZ=(bridge.az+bridge.bz)/2;
   // Individual planks with visible gaps and grain, 3.5 m wide, railing 1.1 m high.
   const plankCount=Math.max(6,Math.round((length+0.6)/0.55));
   for(let i=0;i<plankCount;i++){const t=(i+0.5)/plankCount;const plank=new THREE.Mesh(new THREE.BoxGeometry(bridge.width,0.12,0.5),sharedWood);
     plank.position.set(bridge.ax+dx*t,bridge.deckY,lastZ(bridge.az,dz,t));plank.rotation.y=angle;plank.rotation.z=(unit(i+7)-0.5)*0.012;plank.receiveShadow=true;plank.castShadow=true;bridgeGroup.add(plank)}
   const under=new THREE.Mesh(new THREE.BoxGeometry(bridge.width-0.3,0.22,length),trimMat);under.position.set(midX,bridge.deckY-0.16,midZ);under.rotation.y=angle;bridgeGroup.add(under);
   for(const side of [-1,1]){
     const railX=(off:number)=>midX+Math.cos(angle)*side*(bridge.width/2-off);
     const rail=new THREE.Mesh(new THREE.BoxGeometry(.1,.12,length+0.2),trimMat);rail.position.set(railX(0.08),bridge.deckY+BRIDGE.railingHeight,midZ-Math.sin(angle)*side*(bridge.width/2-0.08));rail.rotation.y=angle;bridgeGroup.add(rail);
     const midRail=new THREE.Mesh(new THREE.BoxGeometry(.07,.08,length),trimMat);midRail.position.set(railX(0.08),bridge.deckY+BRIDGE.railingHeight*0.55,midZ-Math.sin(angle)*side*(bridge.width/2-0.08));midRail.rotation.y=angle;bridgeGroup.add(midRail);
     for(let i=0;i<=8;i++){const t=i/8,px=bridge.ax+dx*t+Math.cos(angle)*side*(bridge.width/2-0.08),pz=bridge.az+dz*t-Math.sin(angle)*side*(bridge.width/2-0.08);const post=new THREE.Mesh(new THREE.BoxGeometry(.12,BRIDGE.railingHeight,.12),trimMat);post.position.set(px,bridge.deckY+BRIDGE.railingHeight/2,pz);bridgeGroup.add(post)}
   }
   for(const end of [{x:bridge.ax,z:bridge.az},{x:bridge.bx,z:bridge.bz}]){
     const ramp=new THREE.Mesh(new THREE.BoxGeometry(bridge.width+.3,.14,1.8),rampMat);ramp.position.set(end.x,bridge.deckY-.22,end.z);ramp.rotation.y=angle;bridgeGroup.add(ramp);
   }
   // Batch 20 §6: planks, rails, posts and ramps are one baked geometry per bridge.
   decorBatch.add(bridgeGroup);
   if(bridge.locked){
     const gate=new THREE.Group();const barrierMat=new THREE.MeshStandardMaterial({color:0xff7a6b,transparent:true,opacity:.32,roughness:.4,emissive:new THREE.Color(0x3a0d08)});
     const wall=new THREE.Mesh(new THREE.BoxGeometry(bridge.width+.4,2.1,.14),barrierMat);wall.position.set(bridge.bx,bridge.deckY+1.05,bridge.bz);wall.rotation.y=angle;gate.add(wall);
     for(const side of [-1,1]){const post=new THREE.Mesh(new THREE.BoxGeometry(.16,2.4,.16),new THREE.MeshStandardMaterial({color:0x6d4b33,roughness:.9}));post.position.set(bridge.bx+Math.cos(angle)*side*(bridge.width/2+.2),bridge.deckY+1.2,bridge.bz-Math.sin(angle)*side*(bridge.width/2+.2));gate.add(post)}
     gate.userData.islandId=bridge.to;worldDecor.add(gate);gateGroups.set(bridge.to,gate);
   }
 }
 // Batch 20 §6: all background islands, planks, rails, posts and ramps collapse into a handful of
 // draw calls, because every one of them shares a material and none of them ever moves.
 mergeStaticMeshes(decorBatch,{minGroupSize:2});
 // Procedural low-poly props mirror each owned item, while clearances protect saved placements.
 const placed=state.islands.layouts[state.islands.activeId]??[];const placementGroups=new Map<string,THREE.Group>();const solids:{x:number;z:number;r:number}[]=[];
 const addBox=(g:THREE.Group,w:number,h:number,d:number,y:number,mat:THREE.Material,x=0,z=0)=>{const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;g.add(m);return m};
 const addPlacement=(p:IslandPlacement)=>{const item=catalogueItem(p.itemId);if(!item)return;const ownedLevel=state.inventory.find(entry=>entry.id===p.inventoryId)?.level??1;const g=new THREE.Group(),posX=(p.x-3.5)*1.25,posZ=(p.y-3.5)*1.25,scale=(item.artSize/72)*(1+.10*(Math.max(1,Math.min(3,ownedLevel))-1));g.userData.placementId=p.id;g.userData.level=ownedLevel;const id=item.id;
   // Batch 18 §7-§8: the same builder feeds the scene and the Bag icon, so the icon is the object.
   const accent=item.color==='pink'?0xe58b9a:item.color==='yellow'?0xe8c859:item.color==='blue'?0x70bad0:item.color==='orange'?0xd57a3a:item.color==='sand'?0xc6a06e:0x639454;
   g.add(buildDecorModel(id,scale,decorMaterials(texSize,accent)));
   const elev=surfaceAtPoint(posX,posZ);mergeStaticMeshes(g);g.position.set(posX,elev,posZ);g.traverse(o=>{if(o instanceof THREE.Mesh){o.castShadow=true;o.receiveShadow=true}});island.add(g);placementGroups.set(p.id,g);solids.push({x:posX,z:posZ,r:.62*scale});;};for(const p of placed)addPlacement(p);
 const petGroups=new Map<string,THREE.Group>();const petMotions=new Map<string,PetMotion>();
 const addPetModel=(id:string,tx:number,ty:number)=>{
   if(!petById(id))return;
   // Batch 18 §9: species surfaces (fur / shell / scales, belly, muzzle, eyes) from the shared library.
   const g=buildPetModel(id,texSize);
   const gx=(tx-3.5)*1.25,gz=(ty-3.5)*1.25,gy=surfaceAtPoint(gx,gz);
   g.position.set(gx,gy,gz);
   island.add(g);
   petGroups.set(id,g);
   petMotions.set(id,createPetMotion(g.position.x,g.position.z,id.length*7+1,performance.now()));
 };
 for(const pet of state.pets.placements[state.islands.activeId]??[])addPetModel(pet.petId,pet.x,pet.y);
 // Batch 12: farmland and resource nodes are part of the walkable world, drawn from live state.
 // Shorelines for the ocean shader: the active island plus every visible neighbour.
 const oceanIslands=[{x:0,z:0,r:COAST_RADIUS},...backgroundIslands(state).map(bg=>({x:bg.offset.x,z:bg.offset.z,r:COAST_RADIUS}))];
 const ocean=createOcean({quality,islands:oceanIslands,sunDirection:SUN_DIRECTION,level:OCEAN_Y-0.24,normalMap:waterNormalTexture(quality==='low'?128:256),foamMap:foamTexture(quality==='low'?128:256)});
 scene.add(ocean.mesh);
 const caustics=createCaustics(quality);
 scene.add(caustics.mesh);
 const workGroups:THREE.Object3D[]=[];const cameraBlockers:THREE.Object3D[]=[];
 const surfaceAt=(px:number,pz:number)=>surfaceAtPoint(px,pz);
 const tileSpot=(tx:number,ty:number)=>{const px=(tx-3.5)*1.25,pz=(ty-3.5)*1.25;return {px,pz,y:surfaceAt(px,pz)}};
 const sprout=new THREE.MeshStandardMaterial({color:0x74b95e,roughness:.9}),gold=new THREE.MeshStandardMaterial({color:0xe0b83f,roughness:.85,emissive:new THREE.Color(0x3a2a00)}),carrotMat=new THREE.MeshStandardMaterial({color:0xd9782f,roughness:.85}),pumpkinMat=new THREE.MeshStandardMaterial({color:0xdd7a2c,roughness:.85});
 for(const plot of farmPlots(state,state.islands.activeId)){const {px,pz,y}=tileSpot(plot.x,plot.y);const group=new THREE.Group();const bedRadius=PLOT.diameter/2;
 // Batch 23 §5: a square raised bed with four soil ridges separated by sunk furrows, framed in timber.
 // The old round cylinder read as a brown blob from any distance.
 const bedFrame=new THREE.Mesh(new THREE.BoxGeometry(bedRadius*2.04,PLOT.soilDepth+0.06,bedRadius*2.04),soilMat);
 bedFrame.position.y=(PLOT.soilDepth+0.06)/2-0.03;bedFrame.receiveShadow=true;group.add(bedFrame);
 for(let ridge=0;ridge<4;ridge+=1){
   const ridgeZ=-bedRadius*0.72+ridge*(bedRadius*0.48);
   const row=new THREE.Mesh(new THREE.BoxGeometry(bedRadius*1.78,0.075,bedRadius*0.30),soilMat);
   row.position.set(0,PLOT.soilDepth+0.02,ridgeZ);row.castShadow=true;group.add(row);
   const furrow=new THREE.Mesh(new THREE.BoxGeometry(bedRadius*1.72,0.035,bedRadius*0.12),new THREE.MeshStandardMaterial({color:0x4a3626,roughness:1}));
   furrow.position.set(0,PLOT.soilDepth+0.012,ridgeZ+bedRadius*0.22);group.add(furrow);
 }
 for(const side of [-1,1]){
   const edge=new THREE.Mesh(new THREE.BoxGeometry(bedRadius*2.12,0.09,0.075),trimMat);
   edge.position.set(0,PLOT.soilDepth+0.05,side*bedRadius*1.02);edge.castShadow=true;group.add(edge);
   const edge2=new THREE.Mesh(new THREE.BoxGeometry(0.075,0.09,bedRadius*2.12),trimMat);
   edge2.position.set(side*bedRadius*1.02,PLOT.soilDepth+0.05,0);edge2.castShadow=true;group.add(edge2);
 }
   const rim=new THREE.Mesh(new THREE.TorusGeometry(bedRadius+0.02,0.05,6,24),trimMat);rim.rotation.x=Math.PI/2;rim.position.y=0.02;group.add(rim);
   const status=cropState(plot);
   if(plot.crop&&status.state!=='empty'){
     const ripe=status.state==='ready';
     const material=plot.crop==='carrot'?carrotMat:plot.crop==='pumpkin'?pumpkinMat:ripe?gold:sprout;
     const count=ripe?8:Math.max(2,status.stage+2);
     // Crops grow in the ridges, not in a ring, so the bed reads as a planted row.
     for(let i=0;i<count;i+=1){
       const ridgeIndex=i%4,along=Math.floor(i/4)%2;
       const x=along===0?-bedRadius*0.34:bedRadius*0.34;
       const z=-bedRadius*0.72+ridgeIndex*(bedRadius*0.48);
       const stalk=new THREE.Mesh(new THREE.ConeGeometry((plot.crop==='pumpkin'?.11:.06)*1.35,(ripe?.62:.3+status.stage*.08)*1.35,6),material);
       stalk.position.set(x,(ripe?.42:.2+status.stage*.06)+0.06,z);stalk.castShadow=true;group.add(stalk);
     }
   }mergeStaticMeshes(group);group.position.set(px,y+.02,pz);group.userData.workKey=`plot:${plot.id}`;group.userData.workX=px;group.userData.workZ=pz;workGroups.push(group);island.add(group);solids.push({x:px,z:pz,r:bedRadius*0.75});}
 const nodeGeometry={tree:new THREE.CylinderGeometry(.14,.2,1.3,7),deposit:new THREE.IcosahedronGeometry(.5,0),crystal:new THREE.OctahedronGeometry(.42,0),hole:new THREE.CircleGeometry(.55,16),dig:new THREE.SphereGeometry(.42,9,6)};
 for(const node of positionedNodes(state, state.islands.activeId)){const nodeSpot=nodeWorldPosition(state,node);const px=nodeSpot.x,pz=nodeSpot.z,y=surfaceAtPoint(px,pz);const status=nodeState(state,node);const group=new THREE.Group();group.userData.workKey=`${node.islandId}:${node.id}`;group.userData.workX=px;group.userData.workZ=pz;workGroups.push(group);
   if(node.kind==='tree'){if(status.ready){group.add(buildTree(node.id.length*7+3,2.5,0.16,quality==='low'?0:1));const band=new THREE.Mesh(new THREE.CylinderGeometry(.155,.17,.16,8),gold);band.position.y=.55;group.add(band)}else{const stump=new THREE.Mesh(new THREE.CylinderGeometry(.17,.21,.34,7),sharedWood);stump.position.y=.17;group.add(stump)}}
   else if(node.kind==='deposit'){const rock=new THREE.Mesh(nodeGeometry.deposit,sharedStone);rock.scale.set(1,.72,1);rock.position.y=.3;group.add(rock);if(status.ready){const vein=new THREE.Mesh(new THREE.IcosahedronGeometry(.17,0),gold);vein.position.set(.24,.34,.12);group.add(vein)}}
   else if(node.kind==='crystal'){const glow=new THREE.MeshStandardMaterial({color:0x9fd8ff,emissive:new THREE.Color(0x2b4f8a),emissiveIntensity:.9,roughness:.25});for(let i=0;i<3;i++){const shard=new THREE.Mesh(nodeGeometry.crystal,glow);shard.position.set((i-1)*.24,.34+ i*.06,(i%2)*.12);shard.rotation.y=i*.7;group.add(shard)}}
   else if(node.kind==='hole'){
     // Batch 23 §6: a drilled hole has a snow rim, a shadowed shaft and open water at the bottom.
     const rim=new THREE.Mesh(new THREE.TorusGeometry(0.52,0.075,7,20),new THREE.MeshStandardMaterial({color:0xf2f7f8,roughness:.9}));
     rim.rotation.x=Math.PI/2;rim.position.y=0.05;rim.castShadow=true;group.add(rim);
     const shaft=new THREE.Mesh(new THREE.CylinderGeometry(0.47,0.40,0.34,18),new THREE.MeshStandardMaterial({color:0x27455a,roughness:.85}));
     shaft.position.y=-0.12;group.add(shaft);
     const ice=new THREE.Mesh(nodeGeometry.hole,new THREE.MeshStandardMaterial({color:status.ready?0x123246:0x7fa7ba,roughness:.4,metalness:.1}));
     ice.rotation.x=-Math.PI/2;ice.position.y=-0.26;group.add(ice);
   }
   else if(node.kind==='branch'){for(let i=0;i<3;i++){const stick=new THREE.Mesh(new THREE.CylinderGeometry(.035,.045,.9,5),sharedWood);stick.rotation.z=Math.PI/2.4;stick.rotation.y=i*1.1;stick.position.set(Math.cos(i*2.1)*.12,.1+i*.05,Math.sin(i*2.1)*.12);stick.castShadow=true;group.add(stick)}if(status.ready){const leaf=new THREE.Mesh(new THREE.IcosahedronGeometry(.14,0),sharedLeaf);leaf.position.set(.2,.12,-.1);group.add(leaf)}}
   else if(node.kind==='bush'){const bush=new THREE.Mesh(new THREE.IcosahedronGeometry(.46,1),sharedLeaf);bush.scale.set(1.1,.8,1.1);bush.position.y=.4;bush.castShadow=true;group.add(bush);if(status.ready){const berryMat=new THREE.MeshStandardMaterial({color:0xb63b52,roughness:.5});for(let i=0;i<5;i++){const berry=new THREE.Mesh(new THREE.IcosahedronGeometry(.055,0),berryMat);berry.position.set(Math.cos(i*1.7)*.34,.42+Math.sin(i*2.3)*.16,Math.sin(i*1.7)*.34);group.add(berry)}}}
   else if(node.kind==='vein'){const rock=new THREE.Mesh(nodeGeometry.deposit,sharedStone);rock.scale.set(.9,.6,.9);rock.position.y=.26;group.add(rock);if(status.ready){const ore=new THREE.MeshStandardMaterial({color:0x5b7fb5,metalness:.5,roughness:.4});for(let i=0;i<4;i++){const shard=new THREE.Mesh(new THREE.OctahedronGeometry(.11,0),ore);shard.position.set(Math.cos(i*1.6)*.24,.3+i*.05,Math.sin(i*1.6)*.24);group.add(shard)}}}
   else if(node.kind==='sandstone'){const block=new THREE.Mesh(new THREE.BoxGeometry(.9,.5,.9),new THREE.MeshStandardMaterial({color:0xd8b483,roughness:.95}));block.position.y=.25;block.rotation.y=.3;block.castShadow=true;block.receiveShadow=true;group.add(block);const cap=new THREE.Mesh(new THREE.BoxGeometry(.6,.3,.6),new THREE.MeshStandardMaterial({color:0xcaa271,roughness:.95}));cap.position.set(.1,.62,.05);cap.rotation.y=-.4;cap.castShadow=true;group.add(cap)}
   else {const mound=new THREE.Mesh(nodeGeometry.dig,new THREE.MeshStandardMaterial({color:0xbcc9d3,roughness:1}));mound.scale.set(1,.55,1);mound.position.y=.16;group.add(mound);const post=new THREE.Mesh(new THREE.CylinderGeometry(.03,.03,.5,5),sharedWood);post.position.set(.3,.25,.2);group.add(post)}
   mergeStaticMeshes(group);group.position.set(px,y,pz);group.traverse(o=>{if(o instanceof THREE.Mesh){o.castShadow=true;o.receiveShadow=true}});island.add(group);if(node.kind!=='hole')solids.push({x:px,z:pz,r:.4});}
 for(const station of stationsFor(state.islands.activeId)){
   // Batch 17 §2: shop stations live inside the real shop building, so no floating sign is drawn there.
   if(station.kind==='shop')continue;
   const px=station.x,pz=station.z;const y=surfaceAtPoint(px,pz);const group=new THREE.Group();
   const post=new THREE.Mesh(new THREE.CylinderGeometry(.07,.09,1.1,6),sharedWood);post.position.y=.55;group.add(post);
   const boardMat=new THREE.MeshStandardMaterial({color:BOARD_COLOR[station.kind]??0x8a6a44,roughness:.8});
   const board=new THREE.Mesh(new THREE.BoxGeometry(1.05,.62,.09),boardMat);board.position.y=1.15;group.add(board);
   const icon=new THREE.Mesh(new THREE.IcosahedronGeometry(.11,0),gold);icon.position.set(0,1.15,.08);group.add(icon);
   const base=new THREE.Mesh(new THREE.CylinderGeometry(.42,.46,.12,12),sharedStone);base.position.y=.06;group.add(base);
   group.traverse(o=>{if(o instanceof THREE.Mesh){o.castShadow=true;o.receiveShadow=true}});
   mergeStaticMeshes(group);
   group.position.set(px,y,pz);group.rotation.y=Math.atan2(-px,-pz);
   group.userData.workKey=`station:${station.id}`;group.userData.workX=px;group.userData.workZ=pz;
   workGroups.push(group);island.add(group);solids.push({x:px,z:pz,r:.55});
 }

 // ---------------------------------------------------------------- Batch 17: the living island
 const plan:IslandPlan=islandPlan(state.islands.activeId);
 const palette=paletteFor(plan.theme);
 const buildingMaterials:BuildingMaterials={
   plaster:surfaceMaterial({kind:'plaster',color:palette.plaster,roughness:.9,repeat:2,size:texSize,bump:.015}),
   timber:surfaceMaterial({kind:'wood',color:palette.timber,roughness:.8,repeat:2,size:texSize,bump:.03}),
   roof:surfaceMaterial({kind:'roof',color:palette.roof,roughness:.72,repeat:3,size:texSize,bump:.035}),
   stone:surfaceMaterial({kind:'rock',color:palette.stone,roughness:.85,repeat:2,size:texSize,bump:.04}),
   cloth:new THREE.MeshStandardMaterial({color:palette.cloth,roughness:.95}),
   glass:new THREE.MeshPhysicalMaterial({color:0xa8cadf,roughness:.08,metalness:.1,transparent:true,opacity:.7,envMapIntensity:1.5}),
   glow:new THREE.MeshStandardMaterial({color:0xffc36b,emissive:new THREE.Color(0xff9b3c),emissiveIntensity:.9,roughness:.6}),
   props:propMaterials(texSize)
 };
 // Local -> world helper for a group rotated around Y (three.js convention).
 const localToWorld=(ox:number,oz:number,yawAngle:number,lx:number,lz:number)=>({x:ox+lx*Math.cos(yawAngle)+lz*Math.sin(yawAngle),z:oz-lx*Math.sin(yawAngle)+lz*Math.cos(yawAngle)});

 // The shop: a real building with a counter, shelves, a sign and a keeper.
 const shop=buildShop(plan,buildingMaterials,quality,3);
 const shopY=surfaceAtPoint(plan.shop.x,plan.shop.z);
 shop.group.position.y=shopY;
 mergeStaticMeshes(shop.group);
 island.add(shop.group);cameraBlockers.push(shop.group);
 for(const localZ of [-0.8,1.0]){const spot=localToWorld(plan.shop.x,plan.shop.z,plan.shop.yaw,0,localZ);solids.push({x:spot.x,z:spot.z,r:2.3})}
 const keeperSpot=localToWorld(plan.shop.x,plan.shop.z,plan.shop.yaw,0,shop.keeperSpot.z);
 const keeperNpc=buildNpc('keeper',plan.theme,quality,plan.shop.keeper.length);
 keeperNpc.group.position.set(keeperSpot.x,shopY+0.28,keeperSpot.z);
 // Batch 23 §13: the keeper stands behind the counter, so a small body radius keeps the player from
 // clipping through him while still letting them reach the counter.
 solids.push({x:keeperSpot.x,z:keeperSpot.z,r:.5});
 keeperNpc.group.rotation.y=plan.shop.yaw;
 island.add(keeperNpc.group);
 const shopFront=localToWorld(plan.shop.x,plan.shop.z,plan.shop.yaw,0,2.6);
 shop.group.userData.workKey=`shop:${plan.id}`;shop.group.userData.workX=shopFront.x;shop.group.userData.workZ=shopFront.z;
 keeperNpc.group.userData.workKey=`shop:${plan.id}`;keeperNpc.group.userData.workX=shopFront.x;keeperNpc.group.userData.workZ=shopFront.z;
 workGroups.push(shop.group,keeperNpc.group);

 // The work area and the guide that explains it.
 const workArea=buildWorkArea(plan,buildingMaterials,quality);
 const workY=surfaceAtPoint(plan.work.x,plan.work.z);
 workArea.group.position.y=workY;
 mergeStaticMeshes(workArea.group);
 island.add(workArea.group);cameraBlockers.push(workArea.group);
 solids.push({x:plan.work.x,z:plan.work.z,r:2.2});
 const guideNpc=buildNpc('guide',plan.theme,quality,plan.guide.name.length+2);
 guideNpc.group.position.set(plan.guide.x,surfaceAtPoint(plan.guide.x,plan.guide.z),plan.guide.z);
 guideNpc.group.rotation.y=plan.guide.yaw;
 island.add(guideNpc.group);
 // Batch 23 §13: personal space. The guide and the shop keeper are bodies, not signposts — you stop
 // an arm's length away instead of walking through their chest, which also keeps the prompt readable.
 solids.push({x:plan.guide.x,z:plan.guide.z,r:.78});
 for(const [object,key] of [[workArea.group,`workarea:${plan.id}`],[guideNpc.group,`guide:${plan.id}`]] as [THREE.Object3D,string][]){
   object.userData.workKey=key;
   object.userData.workX=object===workArea.group?plan.work.x:plan.guide.x;
   object.userData.workZ=object===workArea.group?plan.work.z:plan.guide.z;
   workGroups.push(object);
 }
 const npcs:NpcRig[]=[keeperNpc,guideNpc];
 // Batch 19 §6: the bench beside the shop front is a real seat.
 const seats:Seat[]=[shop.bench];

 // Batch 23 §1: worn paths. They used to be straight ribbons with a razor edge. Now each path bows,
 // wanders in width, is layered three times for a soft feathered edge, and drops a few pebbles along it.
 const pathBase=theme==='snow'?0xcfd9df:theme==='desert'?0xd9b982:theme==='volcanic'?0x4d423c:0xb59a6d;
 const pathLayers=[{scale:1.34,opacity:0.22,tint:1.06},{scale:1.1,opacity:0.5,tint:0.98},{scale:0.86,opacity:0.95,tint:0.92}];
 const pebbleSpots:{x:number;z:number;r:number}[]=[];
 const flowerSpots:{x:number;z:number;scale:number}[]=[];
 islandPaths(plan.id,bridgesNow.map(bridge=>({x:bridge.ax,z:bridge.az}))).forEach((path,pathIndex)=>{
   const dx=path.to.x-path.from.x,dz=path.to.z-path.from.z;
   const length=Math.hypot(dx,dz)||1;
   const nx=-dz/length,nz=dx/length;
   // A gentle bow so no path is a ruler-straight line.
   const bow=(unit(pathIndex*7.3+1.7)-0.5)*Math.min(2.6,length*0.22);
   const ctrlX=(path.from.x+path.to.x)/2+nx*bow*2,ctrlZ=(path.from.z+path.to.z)/2+nz*bow*2;
   const pointAt=(t:number)=>({
     x:(1-t)*(1-t)*path.from.x+2*(1-t)*t*ctrlX+t*t*path.to.x,
     z:(1-t)*(1-t)*path.from.z+2*(1-t)*t*ctrlZ+t*t*path.to.z
   });
   const steps=Math.max(14,Math.round(length/0.55));
   for(const layer of pathLayers){
     const positions:number[]=[],colors:number[]=[],indices:number[]=[];
     const base=new THREE.Color(pathBase).multiplyScalar(layer.tint);
     for(let i=0;i<=steps;i+=1){
       const t=i/steps;
       const here=pointAt(t);
       const ahead=pointAt(Math.min(1,t+1/steps));
       const behind=pointAt(Math.max(0,t-1/steps));
       const tx=ahead.x-behind.x,tz=ahead.z-behind.z;
       const tl=Math.hypot(tx,tz)||1;
       const lx=-tz/tl,lz=tx/tl;
       // Width breathes with noise along the path, and the two sides disagree slightly.
       const taper=0.62+0.38*Math.sin(t*Math.PI);
       const wobble=1+0.16*Math.sin(t*9.1+pathIndex*2.1)+0.09*Math.sin(t*23.7+1.3);
       for(const side of [-1,1]){
         const width=(path.width/2)*layer.scale*taper*wobble*(1+side*0.05*Math.sin(t*15.3+pathIndex));
         const px=here.x+lx*width*side,pz=here.z+lz*width*side;
         positions.push(px,surfaceAtPoint(px,pz)+0.028+0.006*Math.sin(t*17+pathIndex*3),pz);
         const shade=0.9+0.1*Math.sin(t*21.7+pathIndex+side);
         colors.push(base.r*shade,base.g*shade,base.b*shade);
       }
       if(i<steps){const a=i*2;indices.push(a,a+1,a+2,a+1,a+3,a+2)}
     }
     const geometry2=new THREE.BufferGeometry();
     geometry2.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
     geometry2.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
     geometry2.setIndex(indices);geometry2.computeVertexNormals();
     const material=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.97,metalness:0,transparent:layer.opacity<1,opacity:layer.opacity,depthWrite:layer.opacity>0.9,polygonOffset:true,polygonOffsetFactor:-2});
     const ribbon=new THREE.Mesh(geometry2,material);
     ribbon.userData.path=true;ribbon.receiveShadow=true;island.add(ribbon);
   }
   // Flower clusters beside the path: two or three colours per island, large petals, never blocking it.
   for(let i=2;i<steps;i+=6){
     if(unit(i*2.3+pathIndex*7.1)<0.45)continue;
     const t=i/steps;const here=pointAt(t);
     const side=unit(i*4.9+pathIndex)>0.5?1:-1;
     const width=(path.width/2)*(1.5+0.5*unit(i*6.1));
     flowerSpots.push({x:here.x+nx*width*side,z:here.z+nz*width*side,scale:0.85+unit(i*8.3)*0.5});
   }
   // Pebbles along the edges: the path looks trodden rather than painted.
   for(let i=1;i<steps;i+=4){
     const t=i/steps;const here=pointAt(t);const width=(path.width/2)*(1.04+0.12*Math.sin(t*9.1));
     const side=i%8===1?-1:1;
     const px=here.x+nx*width*side+(unit(i*3.7+pathIndex)-0.5)*0.18;
     const pz=here.z+nz*width*side+(unit(i*5.1+pathIndex)-0.5)*0.18;
     pebbleSpots.push({x:px,z:pz,r:0.05+unit(i*7.7+pathIndex)*0.06});
   }
 });
 if(pebbleSpots.length){
   const pebbleGroup=new THREE.Group();
   const pebbleMat=new THREE.MeshStandardMaterial({color:shade(art.rock,-0.05),roughness:.95});
   pebbleSpots.forEach((spot,index)=>{
     const pebble=new THREE.Mesh(irregularRockGeometry(spot.r,index+31,0),pebbleMat);
     pebble.position.set(spot.x,surfaceAtPoint(spot.x,spot.z)+spot.r*0.35,spot.z);
     pebble.scale.y=0.7;pebble.receiveShadow=true;
     pebbleGroup.add(pebble);
   });
   mergeStaticMeshes(pebbleGroup);
   island.add(pebbleGroup);
 }

 // Batch 23 §8: planted flowers. Two or three colours per island, big petals, stems with leaves, and
 // groups beside paths, the shop and the house so the ground reads as a garden rather than plain grass.
 {
   const flowerPalettes:Record<string,number[]>={green:[0xf2849f,0xfff2c2,0xf3c451],snow:[0xe4f1f8,0xb9d9ef,0xffffff],desert:[0xf09a45,0xf6d465,0xe2703f],volcanic:[0xff7a45,0xb8442f,0xf2b13a],crystal:[0xb79bf0,0x8fd8e8,0xe7c7f5]};
   const palette=flowerPalettes[theme]??flowerPalettes.green;
   for(let i=0;i<10;i+=1){
     const a=unit(i*3.3+2)*Math.PI*2;
     const r=3.4+unit(i*5.1)*1.1;
     flowerSpots.push({x:plan.shop.x+Math.cos(a)*r,z:plan.shop.z+Math.sin(a)*r,scale:0.9+unit(i*2.7)*0.4});
   }
   for(let i=0;i<6;i+=1){
     const a=unit(i*7.1+11)*Math.PI*2;
     const r=3.0+unit(i*4.3)*0.9;
     flowerSpots.push({x:Math.cos(a)*r,z:Math.sin(a)*r,scale:0.85+unit(i*6.7)*0.35});
   }
   const spots=flowerSpots.filter(spot=>Math.hypot(spot.x,spot.z)>1.4);
   if(spots.length){
     const stemGeometry=new THREE.CylinderGeometry(0.008,0.012,0.22,4);stemGeometry.translate(0,0.11,0);
     const stemMesh=new THREE.InstancedMesh(stemGeometry,new THREE.MeshStandardMaterial({color:0x4c7a3a,roughness:.9}),spots.length);
     const petalGeometry=mergeGeometryList([
       new THREE.SphereGeometry(0.062,7,5).scale(1,0.45,1).translate(0,0.25,0),
       new THREE.SphereGeometry(0.026,6,4).translate(0,0.255,0)
     ])!;
     const headMesh=new THREE.InstancedMesh(petalGeometry,new THREE.MeshStandardMaterial({color:0xffffff,roughness:.8}),spots.length);
     headMesh.instanceColor=new THREE.InstancedBufferAttribute(new Float32Array(spots.length*3),3);
     const dummy=new THREE.Object3D();const colour=new THREE.Color();
     spots.forEach((spot,index)=>{
       const y=surfaceAtPoint(spot.x,spot.z)+0.02;
       dummy.position.set(spot.x,y,spot.z);
       dummy.rotation.y=unit(index*9.1)*Math.PI*2;
       dummy.scale.setScalar(spot.scale);
       dummy.updateMatrix();
       stemMesh.setMatrixAt(index,dummy.matrix);
       headMesh.setMatrixAt(index,dummy.matrix);
       colour.setHex(palette[index%palette.length]);
       headMesh.setColorAt(index,colour);
     });
     stemMesh.instanceMatrix.needsUpdate=true;headMesh.instanceMatrix.needsUpdate=true;
     if(headMesh.instanceColor)headMesh.instanceColor.needsUpdate=true;
     stemMesh.castShadow=false;headMesh.castShadow=false;
     island.add(stemMesh,headMesh);
   }
 }

 // Batch 23 §2: a broken foam fringe that follows the irregular coast and drifts. The ocean shader
 // already tints the shallows, but foam near the sand needs real gaps — this ring supplies them.
 let coastFoam:THREE.Mesh|undefined;
 {
   const foamMap=foamTexture(256);
   if(foamMap){
     const texture=foamMap.clone();
     texture.wrapS=THREE.RepeatWrapping;texture.wrapT=THREE.ClampToEdgeWrapping;
     texture.repeat.set(14,1);texture.needsUpdate=true;
     const outerAt=(a:number)=>COAST_RADIUS*(1+0.05*Math.sin(a*3.3+0.7)+0.025*Math.sin(a*7.7+2.1));
     const segments=72,positions:number[]=[],uvs:number[]=[],indices:number[]=[];
     for(const band of [0,1]){
       for(let i=0;i<segments;i+=1){
         const a=i/segments*Math.PI*2;
         const radius=outerAt(a)+(band===0?-0.35:1.15+0.35*Math.sin(a*9.1));
         positions.push(Math.cos(a)*radius,-0.03+band*0.01,Math.sin(a)*radius);
         uvs.push(i/segments,band);
       }
     }
     for(let i=0;i<segments;i+=1){
       const n=(i+1)%segments;
       indices.push(i,n,segments+i,n,segments+n,segments+i);
     }
     const geometry=new THREE.BufferGeometry();
     geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
     geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
     geometry.setIndex(indices);
     const material=new THREE.MeshBasicMaterial({map:texture,transparent:true,opacity:.62,depthWrite:false,side:THREE.DoubleSide,color:0xf5fbf7});
     coastFoam=new THREE.Mesh(geometry,material);
     coastFoam.name='coast-foam';coastFoam.renderOrder=1;
     island.add(coastFoam);
   }
 }

 // Batch 18: one shared alpha-tested leaf-card material for every canopy card mesh.
 const leafCardMaterial=(()=>{
   if(quality==='low')return undefined;
   const atlas=leafAtlasTexture(quality==='high'?512:256);
   if(!atlas)return undefined;
   const material=new THREE.MeshStandardMaterial({map:atlas,alphaTest:.42,transparent:false,side:THREE.DoubleSide,roughness:.86,metalness:0,envMapIntensity:.5,color:art.foliage,vertexColors:true});
   material.shadowSide=THREE.DoubleSide;
   return applyWind(material,WIND_PRESETS.leaf);
 })();
 // Themed perimeter scenery uses fixed safe positions and skips every saved object clearance.
 // Batch 14 section 4: perimeter vegetation uses the metre bands from scale.ts. Trees are 3-12 m
 /**
  * Batch 15 §9: canopy-first trees. The canopy is built at its final world height first, then the
  * trunk is sized so its top sits 25 % into the canopy volume — no gap, no floating crown, one
  * group, and the trunk is sunk 5 cm into the ground so the island surface never shows daylight.
  */
 // Batch 23 §3: island-specific trees. One green broadleaf on every island was the whole tree line;
 // now snow gets snow-capped conifers, desert gets palms, volcanic gets scorched snags with embers and
 // crystal gets shard trees, and even a green island mixes in a conifer.
 const snowCapMat=new THREE.MeshStandardMaterial({color:0xf1f7f8,roughness:.92,metalness:0});
 const emberMat=new THREE.MeshStandardMaterial({color:0x2f2622,roughness:.94,metalness:0});
 const emberGlowMat=new THREE.MeshBasicMaterial({color:0xff7a35,toneMapped:false});
 const shardMat=new THREE.MeshStandardMaterial({color:0x8f7bd8,roughness:.35,metalness:.1,emissive:new THREE.Color(0x2a1c4d),emissiveIntensity:.7});
 type TreeStyle='broadleaf'|'conifer'|'palm'|'scorched'|'crystal';
 function buildConifer(group:THREE.Group,height:number,trunkR:number,seed:number):void{
   const trunk=new THREE.Mesh(new THREE.CylinderGeometry(trunkR*0.5,trunkR*1.05,height*0.62,8),barkMat);
   trunk.position.y=height*0.31;trunk.castShadow=true;group.add(trunk);
   const tiers=4;
   for(let tier=0;tier<tiers;tier+=1){
     const t=tier/(tiers-1);
     const y=height*(0.34+t*0.52);
     const radius=height*(0.30-0.20*t);
     const cone=new THREE.Mesh(new THREE.ConeGeometry(radius,height*0.34,9),sharedLeaf);
     cone.position.y=y;cone.castShadow=true;group.add(cone);
     const cap=new THREE.Mesh(new THREE.ConeGeometry(radius*0.78,height*0.2,9),snowCapMat);
     cap.position.y=y+height*0.10;cap.castShadow=false;group.add(cap);
   }
   for(let root=0;root<3;root+=1){
     const angle=(root/3)*Math.PI*2+seed*0.3;
     const flare=new THREE.Mesh(new THREE.CylinderGeometry(trunkR*0.5,trunkR*1.5,0.2,6),barkMat);
     flare.position.set(Math.cos(angle)*trunkR*0.5,0.07,Math.sin(angle)*trunkR*0.5);
     flare.rotation.z=Math.cos(angle)*0.3;flare.rotation.x=-Math.sin(angle)*0.3;
     group.add(flare);
   }
 }
 function buildPalm(group:THREE.Group,height:number,trunkR:number,seed:number):void{
   // A leaning trunk built from short segments, so the silhouette is not another pole.
   const lean=0.16+0.1*unit(seed*3.1+2);
   const segments=6;
   let prevX=0;
   for(let i=0;i<segments;i+=1){
     const t0=i/segments,t1=(i+1)/segments;
     const y0=height*0.12+height*0.8*t0,y1=height*0.12+height*0.8*t1;
     const x0=lean*height*t0*t0,x1=lean*height*t1*t1;
     const radius=trunkR*(1.25-0.5*t0);
     const seg=new THREE.Mesh(new THREE.CylinderGeometry(radius*0.9,radius,y1-y0,7),barkMat);
     seg.position.set((x0+x1)/2,(y0+y1)/2,0);
     seg.rotation.z=Math.atan2(x1-x0,y1-y0);
     seg.castShadow=true;group.add(seg);
     prevX=x1;
   }
   const topY=height*0.92;
   for(let frond=0;frond<7;frond+=1){
     const angle=(frond/7)*Math.PI*2+unit(seed+frond)*0.4;
     const leaf=new THREE.Mesh(new THREE.ConeGeometry(height*0.055,height*0.46,4),sharedLeaf);
     leaf.position.set(prevX+Math.cos(angle)*height*0.14,topY+height*0.03,Math.sin(angle)*height*0.14);
     leaf.rotation.z=Math.cos(angle)*0.9;leaf.rotation.x=-Math.sin(angle)*0.9;
     leaf.castShadow=true;group.add(leaf);
   }
   for(let nut=0;nut<3;nut+=1){
     const coconut=new THREE.Mesh(new THREE.IcosahedronGeometry(height*0.035,0),barkMat);
     coconut.position.set(prevX+Math.cos(nut*2.1)*height*0.05,topY-height*0.02,Math.sin(nut*2.1)*height*0.05);
     group.add(coconut);
   }
 }
 function buildScorched(group:THREE.Group,height:number,trunkR:number,seed:number):void{
   const trunk=new THREE.Mesh(new THREE.CylinderGeometry(trunkR*0.35,trunkR*0.95,height*0.86,7),emberMat);
   trunk.position.y=height*0.43;trunk.castShadow=true;group.add(trunk);
   const branches=3+Math.floor(unit(seed*2.3)*3);
   for(let b=0;b<branches;b+=1){
     const t=0.35+0.5*(b/Math.max(1,branches-1));
     const angle=b*2.3+seed*0.2;
     const len=height*(0.16+0.1*unit(seed+b));
     const branch=new THREE.Mesh(new THREE.CylinderGeometry(trunkR*0.14,trunkR*0.3,len,5),emberMat);
     branch.position.set(Math.cos(angle)*len*0.35,height*t,Math.sin(angle)*len*0.35);
     branch.rotation.z=Math.cos(angle)*1.05;branch.rotation.x=-Math.sin(angle)*1.05;
     branch.castShadow=true;group.add(branch);
     // Embers glow at the tips, so a volcanic tree is recognisable at a glance.
     const ember=new THREE.Mesh(new THREE.IcosahedronGeometry(height*0.022,0),emberGlowMat);
     ember.position.set(Math.cos(angle)*len*0.72,height*t+len*0.45,Math.sin(angle)*len*0.72);
     group.add(ember);
   }
   const crown=new THREE.Mesh(canopyShellGeometry(height*0.16,seed+11),sharedLeaf);
   crown.position.y=height*0.95;crown.scale.y=0.55;crown.castShadow=true;group.add(crown);
 }
 function buildCrystalTree(group:THREE.Group,height:number,trunkR:number,seed:number):void{
   const trunk=new THREE.Mesh(new THREE.CylinderGeometry(trunkR*0.45,trunkR*1.0,height*0.72,8),barkMat);
   trunk.position.y=height*0.36;trunk.castShadow=true;group.add(trunk);
   const shards=5;
   for(let shard=0;shard<shards;shard+=1){
     const angle=shard*2.1+seed*0.4;
     const size=height*(0.13+0.07*unit(seed+shard*3));
     const crystal=new THREE.Mesh(new THREE.OctahedronGeometry(size,0),shardMat);
     crystal.position.set(Math.cos(angle)*height*0.16,height*(0.62+0.11*(shard%3)),Math.sin(angle)*height*0.16);
     crystal.rotation.set(unit(seed+shard)*0.5,angle,unit(seed+shard*2)*0.4);
     crystal.scale.y=2.1;crystal.castShadow=true;group.add(crystal);
   }
   const crown=new THREE.Mesh(canopyShellGeometry(height*0.2,seed+5),sharedLeaf);
   crown.position.y=height*0.92;crown.scale.y=0.6;crown.castShadow=true;group.add(crown);
 }
 function buildTree(seed:number,height:number,trunkR:number,detail:number,style:TreeStyle='broadleaf'):THREE.Group{
   const group=new THREE.Group();
   if(style==='conifer'){buildConifer(group,height,trunkR,seed);mergeStaticMeshes(group);return group}
   if(style==='palm'){buildPalm(group,height,trunkR,seed);mergeStaticMeshes(group);return group}
   if(style==='scorched'){buildScorched(group,height,trunkR,seed);mergeStaticMeshes(group);return group}
   if(style==='crystal'){buildCrystalTree(group,height,trunkR,seed);mergeStaticMeshes(group);return group}
   const blobs=canopyOffsets(height,seed);
   let lowest=Infinity,highest=-Infinity;
   const shellRadius=Math.max(...blobs.map(blob=>blob.r));
   blobs.forEach((blob,index) => {
     // Batch 21 §2: the crown is a lumpy, noise-displaced shell, not a sphere. The leaf clusters sit
     // inside its silhouette, so from every angle you see leaves growing out of foliage instead of
     // cards glued onto a ball.
     const shell=new THREE.Mesh(canopyShellGeometry(blob.r*0.86,seed+index*7),sharedLeaf);
     shell.position.set(blob.x,blob.y,blob.z);
     shell.castShadow=true;shell.receiveShadow=false;
     group.add(shell);
     lowest=Math.min(lowest,blob.y-blob.r*0.95);highest=Math.max(highest,blob.y+blob.r*0.95);
   });
   if(leafCardMaterial){
     // A second, smaller cluster pass on the crown's shoulders fills the gaps between shells.
     const cards=new THREE.Mesh(canopyCardGeometry(blobs,seed),leafCardMaterial);
     cards.castShadow=true;cards.receiveShadow=false;group.add(cards);
   }
   const canopyHeight=Math.max(0.4,highest-lowest);
   const trunkTop=lowest+canopyHeight*0.3;
   const trunkHeight=trunkTop+0.05;
   // Tapered trunk: thick at the ground, narrow where it enters the crown.
   const trunk=new THREE.Mesh(new THREE.CylinderGeometry(trunkR*0.5,trunkR*1.12,trunkHeight,9),barkMat);
   trunk.position.y=trunkHeight/2-0.05;trunk.castShadow=true;group.add(trunk);
   // Three root flares, so the tree is planted rather than stuck into the grass.
   for(let root=0;root<3;root+=1){
     const angle=(root/3)*Math.PI*2+seed*0.4;
     const flare=new THREE.Mesh(new THREE.CylinderGeometry(trunkR*0.55,trunkR*1.7,0.26,6),barkMat);
     flare.position.set(Math.cos(angle)*trunkR*0.55,0.09,Math.sin(angle)*trunkR*0.55);
     flare.rotation.z=Math.cos(angle)*0.32;flare.rotation.x=-Math.sin(angle)*0.32;
     flare.castShadow=true;group.add(flare);
   }
   // Branches grow from inside the trunk into the crown, so the canopy is visibly connected.
   const branches=Math.min(4,blobs.length);
   for(let b=0;b<branches;b++){
     const blob=blobs[b];
     const start=new THREE.Vector3(0,Math.max(0.15,trunkTop-0.14),0);
     const end=new THREE.Vector3(blob.x*0.9,blob.y-blob.r*0.22,blob.z*0.9);
     const direction=end.clone().sub(start);
     const length=direction.length();
     if(length<0.12)continue;
     const radius=Math.max(0.026,trunkR*0.46);
     const branch=new THREE.Mesh(new THREE.CylinderGeometry(radius*0.4,radius,length,6),barkMat);
     branch.position.copy(start).addScaledVector(direction,0.5);
     branch.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),direction.clone().normalize());
     branch.castShadow=true;group.add(branch);
   }
   // Batch 20 §6 + 21 §2: shells, cards, trunk, flares and branches bake into a handful of meshes.
   mergeStaticMeshes(group);
   void shellRadius; void detail;
   return group;
 }
 // (trunk + layered canopy), bushes 0.6-1.5 m, rocks 0.3-2 m, and every tree gets its own phase
 // because the wind shader reads world position.
 // Batch 17 §1: scenery fills the larger island. Positions are a deterministic two-ring layout, so
 // the walkable interior keeps a wide open middle and the trees gather toward the shoreline.
 const candidates:(number[])[]=[];
 for(let ring=0;ring<2;ring+=1){const radius=9.4+ring*4.6,count=ring===0?12:16,offset=ring===0?0.26:0.08;
   for(let i=0;i<count;i+=1){const angle=offset+i/count*Math.PI*2;candidates.push([Math.cos(angle)*radius,Math.sin(angle)*radius])}}
 const nearHouse=(px:number,pz:number)=>state.islands.activeId==='starter'&&Math.hypot(px-STARTER_HOUSE.x,pz-STARTER_HOUSE.z)<6.2;
 for(let i=0;i<candidates.length;i++){
   const [tx,tz]=candidates[i] as number[];const px=tx,pz=tz;
   if(Math.hypot(px,pz)<6.2||nearHouse(px,pz)||inApproachZone(px,pz,bridgesNow,1.2)||[plan.shop,plan.guide,plan.work].some(spot=>Math.hypot(px-spot.x,pz-spot.z)<4.6)||placed.some(p=>Math.hypot(px-(p.x-3.5)*1.25,pz-(p.y-3.5)*1.25)<1.9))continue;
   const yy=surfaceAtPoint(px,pz);
   const prop=new THREE.Group();
   const kind=theme==='snow'||theme==='desert'||theme==='volcanic'?(i%4===0?'tree':i%4===2?'rock':'bush'):(i%6===5?'rock':i%4===3?'bush':'tree');
   if(kind==='tree'){
     const size=sceneryTreeSize(i,theme);
     const height=treeHeight(size,i*7+3);
     // Batch 23 §3: style follows the island, with one contrasting tree per few so a single island
     // still shows two silhouettes.
     const style:TreeStyle=theme==='snow'?'conifer':theme==='desert'?(i%4===1?'palm':'conifer'):theme==='volcanic'?'scorched':theme==='crystal'?(i%5===0?'conifer':'crystal'):(i%5===0?'conifer':'broadleaf');
     const tree=buildTree(i*13+5,height,Math.max(0.09,height*0.026),quality==='low'?0:1,style);
     // Batch 21 §2: every tree differs in girth, height and lean, so the tree line stops looking like
     // one tree copied around the island.
     tree.scale.set(0.88+unit(i*17+4)*0.28,0.92+unit(i*19+2)*0.3,0.88+unit(i*23+6)*0.28);
     tree.rotation.z=(unit(i*29+1)-0.5)*0.06;
     tree.rotation.x=(unit(i*31+9)-0.5)*0.06;
     prop.add(tree);
     solids.push({x:px,z:pz,r:collisionRadius('tree',height)});
   }else if(kind==='bush'){
     const h=BUSH_BAND.min+unit(i*3+1)*(BUSH_BAND.max-BUSH_BAND.min);
     for(let b=0;b<3;b++){const blob=new THREE.Mesh(new THREE.IcosahedronGeometry(h*(0.34+b*0.03),1),sharedLeaf);blob.position.set((unit(i+b)-0.5)*h*0.42,h*0.3,b===1?(unit(i+9)-0.5)*h*0.34:0);blob.castShadow=true;blob.scale.y=0.8;prop.add(blob)}
     solids.push({x:px,z:pz,r:collisionRadius('bush',h)});
   }else{
     const radius=ROCK_BAND.min*0.8+unit(i*5+2)*(ROCK_BAND.max*0.35);
     const rock=new THREE.Mesh(irregularRockGeometry(radius,i+17,quality==='low'?0:1),sharedStone);
     rock.position.y=radius*0.45;rock.castShadow=true;rock.receiveShadow=true;prop.add(rock);
     solids.push({x:px,z:pz,r:collisionRadius('rock',radius)});
   }
   if(kind!=='tree')mergeStaticMeshes(prop);
   // Batch 22 §8: a trunk between the camera and the player used to take over the screen. Trees are
   // occluders now, so the spring arm pulls in / lifts over them instead.
   if(kind==='tree')cameraBlockers.push(prop);
   prop.position.set(px,yy,pz);prop.rotation.y=unit(i*11)*Math.PI*2;island.add(prop);
 }
 // Batch 20 §11: the island visibly answers to your habits. Lifetime completions raise a vitality
 // level, which adds wildflowers, then butterflies, then shrubs, then a blossom arch on the far shore.
 // Nothing is ever removed when a habit is missed: the level is derived from a monotonic counter.
 const life=islandLife(state);
 const butterflies:{group:THREE.Group;centre:THREE.Vector3;phase:number;radius:number;height:number}[]=[];
 {
   const clearOf=(px:number,pz:number)=>{
     if(Math.hypot(px,pz)<4.2)return false;
     if([plan.shop,plan.guide,plan.work].some(spot=>Math.hypot(px-spot.x,pz-spot.z)<4.2))return false;
     if(state.islands.activeId==='starter'&&Math.hypot(px-STARTER_HOUSE.x,pz-STARTER_HOUSE.z)<4.0)return false;
     return !solids.some(o=>Math.hypot(px-o.x,pz-o.z)<o.r+0.5);
   };
   if(life.flowers>0){
     const head=new THREE.IcosahedronGeometry(0.055,0).toNonIndexed();head.translate(0,0.19,0);
     const stem=new THREE.CylinderGeometry(0.008,0.013,0.19,4).toNonIndexed();stem.translate(0,0.095,0);
     const petal=new THREE.CylinderGeometry(0.05,0.05,0.018,5).toNonIndexed();petal.translate(0,0.2,0);
     const flowerGeometry=mergeGeometryList([head,petal,stem])!;
     const flowerMaterial=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.85,metalness:0});
     const flowers=new THREE.InstancedMesh(flowerGeometry,flowerMaterial,life.flowers);
     flowers.instanceColor=new THREE.InstancedBufferAttribute(new Float32Array(life.flowers*3),3);
     const dummy=new THREE.Object3D();const colour=new THREE.Color();
     let placed=0;
     for(let i=0;placed<life.flowers&&i<life.flowers*14;i+=1){
       const angle=unit(i*7+3)*Math.PI*2,radius=4.6+unit(i*5+11)*7.2;
       const px=Math.cos(angle)*radius,pz=Math.sin(angle)*radius;
       if(!clearOf(px,pz))continue;
       dummy.position.set(px,surfaceAtPoint(px,pz)-0.01,pz);
       dummy.rotation.y=unit(i*13)*Math.PI*2;
       const scale=0.8+unit(i*3+7)*0.7;
       dummy.scale.set(scale,scale*(0.85+unit(i+5)*0.4),scale);
       dummy.updateMatrix();
       flowers.setMatrixAt(placed,dummy.matrix);
       colour.setHex(placed%3===0?art.flower:placed%3===1?art.flowerAlt:0xffffff);
       flowers.setColorAt(placed,colour);
       placed+=1;
     }
     flowers.count=placed;
     flowers.instanceMatrix.needsUpdate=true;
     if(flowers.instanceColor)flowers.instanceColor.needsUpdate=true;
     flowers.castShadow=false;flowers.receiveShadow=false;
     island.add(flowers);
   }
   // Butterflies: two pivoting wings each, drifting on slow Lissajous paths above the meadow.
   const wingGeometry=new THREE.PlaneGeometry(0.13,0.1);
   for(let i=0;i<life.butterflies;i+=1){
     const group=new THREE.Group();
     const material=new THREE.MeshStandardMaterial({color:i%2===0?art.flower:art.flowerAlt,roughness:.7,side:THREE.DoubleSide,emissive:new THREE.Color(art.flower).multiplyScalar(.12)});
     for(const side of [-1,1]){
       const wing=new THREE.Mesh(wingGeometry,material);
       wing.position.x=side*0.065;wing.rotation.y=side*0.2;
       wing.userData.side=side;
       group.add(wing);
     }
     const angle=(i/life.butterflies)*Math.PI*2+0.4,radius=3.2+(i%3)*1.1;
     const centre=new THREE.Vector3(Math.cos(angle)*(5.2+radius),0,Math.sin(angle)*(5.2+radius));
     centre.y=surfaceAtPoint(centre.x,centre.z)+1.05+i*0.12;
     group.position.copy(centre);
     island.add(group);
     butterflies.push({group,centre,phase:i*1.7,radius:1.1+i*0.18,height:0.35+i*0.05});
   }
   // Shrubs: extra leaf clumps at the shoreline band, so a well-kept island reads fuller.
   for(let i=0;i<life.shrubs;i+=1){
     const angle=(i/life.shrubs)*Math.PI*2+0.9,radius=10.6+(i%2)*1.3;
     const px=Math.cos(angle)*radius,pz=Math.sin(angle)*radius;
     if(!clearOf(px,pz))continue;
     const shrub=new THREE.Group();
     const size=0.42+unit(i+9)*0.22;
     for(let b=0;b<3;b+=1){
       const blob=new THREE.Mesh(new THREE.IcosahedronGeometry(size*(0.8-b*0.12),1),sharedLeaf);
       blob.position.set((b-1)*size*0.42,size*(0.55+b*0.1),(b%2)*size*0.3);
       blob.castShadow=true;
       shrub.add(blob);
     }
     mergeStaticMeshes(shrub);
     shrub.position.set(px,surfaceAtPoint(px,pz),pz);
     shrub.rotation.y=unit(i*11)*Math.PI*2;
     island.add(shrub);
   }
   // The full-vitality reward: a blossom arch on the far shore, visible from the camera.
   if(life.arch){
     const archMat=new THREE.MeshStandardMaterial({color:art.flower,roughness:.8});
     const arch=new THREE.Group();
     const stemMat=new THREE.MeshStandardMaterial({color:art.foliageDeep,roughness:.9});
     for(const side of [-1,1]){
       const post=new THREE.Mesh(new THREE.CylinderGeometry(0.07,0.09,1.9,7),stemMat);
       post.position.set(side*1.05,0.95,0);post.castShadow=true;arch.add(post);
     }
     const curve=new THREE.TorusGeometry(1.05,0.09,6,16,Math.PI);
     const top=new THREE.Mesh(curve,stemMat);top.position.y=1.9;arch.add(top);
     for(let i=0;i<9;i+=1){
       const t=i/8,angle=Math.PI*t;
       const bloom=new THREE.Mesh(new THREE.IcosahedronGeometry(0.11,0),archMat);
       bloom.position.set(Math.cos(angle)*1.05,1.9+Math.sin(angle)*1.05,0);
       arch.add(bloom);
     }
     mergeStaticMeshes(arch);
     arch.position.set(0,surfaceAtPoint(0,-8.4),-8.4);
     arch.rotation.y=Math.PI;
     island.add(arch);
   }
 }

 // Batch 14 sections 5-6: clustered grass blades (not single spikes), denser near the player and
 // simpler in the distance, with the shared wind shader doing the waving on the GPU.
 // Batch 18 §4: grass is alpha-tested cards sampled from a six-clump atlas, split across three
 // InstancedMeshes (one per variant) so the whole field stays at three draw calls. Each instance gets
 // its own tint and the shared wind shader reads world position, so no two tufts sway in phase.
 const grassAtlas=quality==='low'?undefined:grassAtlasTexture(512);
 const grassMaterial=grassAtlas
   ? applyWind(new THREE.MeshStandardMaterial({map:grassAtlas,alphaTest:.42,transparent:false,side:THREE.DoubleSide,roughness:.92,metalness:0,envMapIntensity:.45,color:0xffffff}),WIND_PRESETS.grass)
   : applyWind(new THREE.MeshStandardMaterial({vertexColors:true,roughness:.92,metalness:0,side:THREE.DoubleSide,envMapIntensity:.4}),WIND_PRESETS.grass);
 const grassVariants=grassAtlas?3:1;
 const nearCount=Math.round(profile.grassTufts*0.62),farCount=Math.round(profile.grassTufts*0.38);
 const grassCoverage=theme==='green'?1:theme==='crystal'?0.6:theme==='snow'?0.28:0.04;
 const fields:THREE.InstancedMesh[]=[];
 for(let variant=0;variant<grassVariants;variant+=1){
   const geometry=grassAtlas?grassCardGeometry(variant%GRASS_VARIANTS,0.3,0.5):grassTuftGeometry(quality==='low'?4:quality==='medium'?6:7);
   const mesh=new THREE.InstancedMesh(geometry,grassMaterial,Math.ceil((nearCount+farCount)/grassVariants)+1);
   mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
   fields.push(mesh);
 }
 const grassDummy=new THREE.Object3D();const grassTint=new THREE.Color();
 const usedPerVariant=fields.map(()=>0);
 for(let i=0;i<nearCount+farCount;i++){
   const near=i<nearCount;
   const variant=i%grassVariants;
   const a=unit(i*2.7+1)*Math.PI*2;
   const r=near?0.9+unit(i*3.1)*5.9:7.1+unit(i*3.1)*9.8;
   const gx=Math.cos(a)*r,gz=Math.sin(a)*r;
   if(r>WALK_RADIUS-1.35||placed.some(p=>Math.hypot(gx-(p.x-3.5)*1.25,gz-(p.y-3.5)*1.25)<1.2))continue;
   // Batch 22 §6: grass belongs to green and crystal ground. Desert and volcanic islands had green
   // crossed cards littering bare sand and lava rock; snow keeps a quarter coverage of frost grass.
   if(unit(i*9.13+3)>grassCoverage)continue;
   grassDummy.position.set(gx,surfaceAtPoint(gx,gz)+0.005,gz);
   grassDummy.rotation.y=unit(i*5.3)*Math.PI*2;
   const size=0.82+unit(i*7.7)*0.62;
   grassDummy.scale.set(size,near?size:size*0.88,size);
   grassDummy.updateMatrix();
   const mesh=fields[variant];
   const index=usedPerVariant[variant];
   if(index>=mesh.count)continue;
   mesh.setMatrixAt(index,grassDummy.matrix);
   // Per-instance tint: a little sun-bleached variety, but always green — Batch 21 §5 killed the
   // straw-yellow version the player saw on the lawn.
   const dry=unit(i*13.7);
   grassTint.setRGB(0.82+dry*0.18,0.88+dry*0.14,0.80+dry*0.12);
   if(theme==='snow')grassTint.lerp(new THREE.Color(0xdfe9ea),0.55);
   if(theme==='volcanic')grassTint.lerp(new THREE.Color(0x6b5f52),0.45);
   mesh.setColorAt(index,grassTint);
   usedPerVariant[variant]=index+1;
 }
 for(let v=0;v<fields.length;v+=1){
   const mesh=fields[v];
   mesh.count=usedPerVariant[v];
   mesh.instanceMatrix.needsUpdate=true;
   if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
   mesh.castShadow=false;mesh.receiveShadow=true;mesh.computeBoundingSphere();
   island.add(mesh);
 }
 // Pebbles and small stones break up the flat ground at the normal camera distance.
 {
   const pebbleMaterial=surfaceMaterial({kind:'pebble',color:0xb7b3a5,roughness:.84,metalness:.02,repeat:1,size:texSize,bump:.03,envMapIntensity:.5});
   const count=quality==='low'?20:quality==='medium'?44:72;
   const pebbles=new THREE.InstancedMesh(irregularRockGeometry(0.13,97,0),pebbleMaterial,count);
   const dummy=new THREE.Object3D();let used=0;
   for(let i=0;i<count;i+=1){
     const a=unit(i*3.9+2.2)*Math.PI*2;
     // Half the stones gather along the beach, half scatter inland.
     const r=i%2===0?WALK_RADIUS-1.2-unit(i*1.7)*1.9:3.2+unit(i*2.3)*12.4;
     const px=Math.cos(a)*r,pz=Math.sin(a)*r;
     if(placed.some(p=>Math.hypot(px-(p.x-3.5)*1.25,pz-(p.y-3.5)*1.25)<1.1))continue;
     const scale=0.55+unit(i*5.1)*1.25;
     dummy.position.set(px,surfaceAtPoint(px,pz)+0.03+scale*0.03,pz);
     dummy.rotation.set(unit(i)*0.4,unit(i+3)*Math.PI*2,unit(i+7)*0.4);
     dummy.scale.set(scale,scale*0.72,scale);
     dummy.updateMatrix();
     pebbles.setMatrixAt(used++,dummy.matrix);
   }
   pebbles.count=used;
   pebbles.instanceMatrix.needsUpdate=true;
   pebbles.castShadow=true;pebbles.receiveShadow=true;pebbles.computeBoundingSphere();
   island.add(pebbles);
 }
 // Batch 14 fix: a bridge mouth is the only way off an island, so nothing may stand on one.
 solids.splice(0,solids.length,...pruneApproachObstacles(solids,bridgesNow));
 // Starter landmarks retain a recognizable home, pond, and grove in the free island.
 // Batch 14 section 4: the starter house is a real 7 x 6 m building, 5.5 m to the roof peak,
 // with a 2.15 x 0.95 m door, framed windows, masonry foundation, steps and a tiled gable roof.
 if(state.islands.activeId==='starter'){
   const house=new THREE.Group();
   const wallH=HOUSE.wallHeight,foundation=0.9,halfW=HOUSE.width/2,halfD=HOUSE.depth/2;
   const stoneMat=surfaceMaterial({kind:'rock',color:0xb6b2a4,roughness:.9,repeat:2,size:texSize});
   const glassMat=new THREE.MeshPhysicalMaterial({color:0xa8cadf,roughness:.08,metalness:.1,transparent:true,opacity:.7,envMapIntensity:1.5});
   const doorMat=surfaceMaterial({kind:'wood',color:0x6b4526,roughness:.75,repeat:1,size:texSize});
   addBox(house,HOUSE.width+0.7,foundation+0.8,HOUSE.depth+0.7,foundation-0.4,stoneMat);
   addBox(house,HOUSE.width,wallH,HOUSE.depth,foundation+wallH/2,plasterMat);
   for(const sx of [-1,1])for(const sz of [-1,1])addBox(house,0.26,wallH,0.26,foundation+wallH/2,trimMat,sx*(halfW-0.13),sz*(halfD-0.13));
   // door + frame + threshold step
   const doorZ=halfD+0.01;
   addBox(house,HOUSE.doorWidth,HOUSE.doorHeight,0.1,foundation+HOUSE.doorHeight/2,doorMat,0,doorZ);
   addBox(house,HOUSE.doorWidth+0.18,0.14,0.16,foundation+HOUSE.doorHeight+0.05,trimMat,0,doorZ);
   for(const sx of [-1,1])addBox(house,0.12,HOUSE.doorHeight+0.1,0.16,foundation+HOUSE.doorHeight/2,trimMat,sx*(HOUSE.doorWidth/2+0.06),doorZ);
   // Three stone steps climbing to the 0.9 m plinth.
   addBox(house,HOUSE.doorWidth+1.0,0.28,HOUSE.stepDepth,0.72,stoneMat,0,halfD+HOUSE.stepDepth*0.6);
   addBox(house,HOUSE.doorWidth+0.75,0.3,HOUSE.stepDepth,0.45,stoneMat,0,halfD+HOUSE.stepDepth*1.4);
   addBox(house,HOUSE.doorWidth+0.5,0.34,HOUSE.stepDepth,0.17,stoneMat,0,halfD+HOUSE.stepDepth*2.2);
   // windows: two on the front, one on each gable end, all framed
   const window=(x:number,z:number,ry:number)=>{const frame=new THREE.Group();
     addBox(frame,HOUSE.windowWidth+0.16,HOUSE.windowHeight+0.16,0.08,0,trimMat);
     const pane=new THREE.Mesh(new THREE.BoxGeometry(HOUSE.windowWidth,HOUSE.windowHeight,0.06),glassMat);pane.position.z=0.03;frame.add(pane);
     addBox(frame,0.06,HOUSE.windowHeight,0.1,0,trimMat);
     addBox(frame,HOUSE.windowWidth,0.06,0.1,0,trimMat);
     addBox(frame,HOUSE.windowWidth-0.1,0.08,0.16,0,stoneMat,0,0.06);
     addBox(frame,HOUSE.windowWidth+0.2,0.1,0.22,-HOUSE.windowHeight/2-0.06,trimMat);
     frame.position.set(x,foundation+1.95,z);frame.rotation.y=ry;house.add(frame)};
   window(-2.05,halfD+0.02,0);window(2.05,halfD+0.02,0);
   window(-halfW-0.02,0,Math.PI/2);window(halfW+0.02,0,Math.PI/2);
   // gable roof: two tiled slopes meeting at 5.5 m, with fascia, ridge and gable ends
   const ridgeY=HOUSE.height, eaveY=foundation+wallH;
   const slopeRun=halfD+HOUSE.eaveOverhang;
   const slopeRise=ridgeY-eaveY;
   const slopeLen=Math.hypot(slopeRun,slopeRise);
   const slopeAngle=Math.atan2(slopeRise,slopeRun);
   for(const side of [-1,1]){
     const slope=new THREE.Mesh(new THREE.BoxGeometry(HOUSE.width+HOUSE.eaveOverhang*2,0.16,slopeLen),roofMat);
     slope.position.set(0,(eaveY+ridgeY)/2,side*(slopeRun/2));
     slope.rotation.x=side*slopeAngle;
     slope.castShadow=true;slope.receiveShadow=true;house.add(slope);
   }
   addBox(house,HOUSE.width+HOUSE.eaveOverhang*2,0.16,0.3,ridgeY,roofMat);
   for(const side of [-1,1]){
     addBox(house,HOUSE.width+HOUSE.eaveOverhang*2,0.12,0.12,eaveY,trimMat,0,side*slopeRun);
     const gable=new THREE.Shape();
     gable.moveTo(-halfW,eaveY);gable.lineTo(halfW,eaveY);gable.lineTo(0,ridgeY);gable.closePath();
     const gableMesh=new THREE.Mesh(new THREE.ShapeGeometry(gable),plasterMat);
     gableMesh.position.set(0,0,side*halfD*0.999);gableMesh.rotation.y=side>0?0:Math.PI;house.add(gableMesh);
   }
   addBox(house,0.5,1.0,0.5,ridgeY-0.35,stoneMat,halfW-1.4,-1.1);
   const houseX=STARTER_HOUSE.x,houseZ=STARTER_HOUSE.z;const houseY=surfaceAtPoint(houseX,houseZ);
   house.position.set(houseX,houseY-0.12,houseZ);
   house.rotation.y=starterHouseYaw();
   house.traverse(o=>{if(o instanceof THREE.Mesh){o.castShadow=true;o.receiveShadow=true}});
   island.add(house);cameraBlockers.push(house);
   for(const obstacle of starterObstacles())solids.push({...obstacle});
   // pond with a stony rim and reeds, kept clear of the building
   const pondX=STARTER_POND.x,pondZ=STARTER_POND.z,pondR=STARTER_POND.radius;
   const pond=new THREE.Mesh(new THREE.CircleGeometry(pondR,24),sharedWater);pond.rotation.x=-Math.PI/2;pond.position.set(pondX,surfaceAtPoint(pondX,pondZ)+0.05,pondZ);island.add(pond);
   for(let i=0;i<10;i++){const a=i/10*Math.PI*2,sx=pondX+Math.cos(a)*(pondR+0.25),sz=pondZ+Math.sin(a)*(pondR+0.25);const stone=new THREE.Mesh(irregularRockGeometry(0.22+unit(i)*0.12,i+31,0),sharedStone);stone.position.set(sx,surfaceAtPoint(sx,sz)+0.06,sz);stone.castShadow=true;island.add(stone)}
   
 }
 // Player procedural blue stick figure.
 // Batch 13: no precipitation, seasonal drift or starfield geometry is built.
 // Batch 13: rounded cyan humanoid, 1.80 m tall, posed by the procedural animation rig.
 const rig=buildPlayer(quality);const player=rig.root;scene.add(player);
 // Batch 19 §2: foot IK samples the real terrain, so feet sit on slopes, not on the average height.
 rig.setGroundSampler((sx,sz)=>groundAt(gameState,sx,sz).y);
 const motionState=createMotion();
 // Sitting state: the body settles onto a seat, the controls resume on the first input.
 let seat:Seat|undefined,seatDwell=0,sitOffset=0;
 // Batch 19 §5: work animations pay the claim at their contact marker, once.
 const workQueue=createWorkQueue();
 const claimCallbacks=new Map<number,()=>void>();
 const payClaim=(token:number)=>{const cb=claimCallbacks.get(token);if(!cb)return;claimCallbacks.delete(token);workQueue.remove(token);cb()};
 let workLoopUntil=0,workLoopClip:null|PendingClaim['clip']=null;
 const playWork=(activityId:string,_key:string,onContact:()=>void,phase:'begin'|'claim'='claim')=>{
   const claim:PendingClaim=workQueue.push(activityId,_key,performance.now());
   claimCallbacks.set(claim.token,onContact);
   rig.playClip(claim.clip);
   if(phase==='begin'){
     // A timed activity (a 4 s chop) repeats its single swing for as long as the interaction runs.
     const definition=activityById(activityId);
     workLoopClip=claim.clip;
     workLoopUntil=performance.now()+Math.max(600,(definition?.seconds??1)*1000);
   } else {
     workLoopUntil=0;
     workLoopClip=null;
   }
   return ()=>{if(claimCallbacks.has(claim.token))payClaim(claim.token)};
 };
 let vertical:Vertical=createVertical();
 const contact=new THREE.Mesh(new THREE.CircleGeometry(PLAYER_SPEC.radius*1.15,20),new THREE.MeshBasicMaterial({color:0x11240d,transparent:true,opacity:.34,depthWrite:false}));contact.rotation.x=-Math.PI/2;scene.add(contact);const placementGhost=new THREE.Mesh(new THREE.CylinderGeometry(.38,.38,.05,20),new THREE.MeshBasicMaterial({color:0x35e58a,transparent:true,opacity:.66,depthWrite:false}));placementGhost.visible=false;scene.add(placementGhost);let placementIsValid=false,previewTile={x:0,y:0};const petSpot={x:0,y:0,valid:false};

 // Batch 17 §4: the equipped tool is attached to the right hand and swapped when the bag changes.
 const heldTool=new THREE.Group();heldTool.name='held-tool';rig.handR.add(heldTool);
 let heldSignature='';
 // Batch 22 §1: the hand shows the HELD tool. Tapping Watering Can must take the hoe out of the fist;
 // the old fixed slot priority kept the hoe there no matter what the player tapped.
 const refreshHeldTool=()=>{const primary=heldToolOf(gameState);
   const signature=primary?`${primary.id}:${primary.tier}`:'';
   if(signature===heldSignature)return;
   heldSignature=signature;
   for(const child of [...heldTool.children]){heldTool.remove(child);disposeProp(child)}
   if(!primary)return;
   const model=buildToolModel(primary.slot,primary.tier,propMaterials(texSize));
   model.rotation.set(-0.25,0,0.1);
   heldTool.add(model);
 };
 let gameState=state;let hotbarRefresh:()=>void=()=>{};const mutate=(fn:(s:AppState)=>AppState)=>{gameState=fn(gameState);update(fn);refreshHeldTool();hotbarRefresh()};
 refreshHeldTool();let x=0,z=0,yaw=0,camYaw=0,camPitch=.19,camPitchTarget=.19,camDist=6.6,stickX=0,stickY=0,active=false,frame=0,last=0,selected:string|undefined,interaction:string|undefined;try{const v=JSON.parse(localStorage.getItem(savedKey(state.islands.activeId))||'{}');x=Number.isFinite(v.x)?v.x:0;z=Number.isFinite(v.z)?v.z:0;yaw=Number.isFinite(v.yaw)?v.yaw:0;camYaw=Number.isFinite(v.camYaw)?v.camYaw:0;camPitch=Number.isFinite(v.camPitch)?v.camPitch:.19;camPitchTarget=camPitch}catch{}

 // Batch 12 section 3: crossing a bridge hands the island over; a locked island shows its purchase
 // dialog at the barrier, and unlocking removes the barrier immediately.
 let armedBarrier:string|undefined,dialogIsland:string|undefined;let pixelScale=1,slowFrames=0,fastFrames=0;
 const showGameToast=(message:string)=>{const el=root.querySelector<HTMLElement>('.game-toast');if(!el)return;el.textContent=message;el.dataset.open='true';window.setTimeout(()=>{if(el)el.dataset.open='false'},2800)};
 const switchIsland=(id:string)=>{
   const center=relativeCenter(gameState.islands.activeId,id);
   try{localStorage.setItem(savedKey(id),JSON.stringify({x:x-center.x,z:z-center.z,yaw,camYaw,camPitch}))}catch{}
   mutate(s=>selectIsland(s,id));
   showIslandLoading(id);
   if(restart)restart();else showGameToast(`You are on ${islandName(id)}.`);
 };
 const closeDialog=()=>{root.querySelector('.game-dialog')?.remove();dialogIsland=undefined;if(interaction==='dialog')interaction=undefined};
 const openLockedDialog=(id:string)=>{
   if(dialogIsland||armedBarrier===id||workApiRef.isOpen())return;
   armedBarrier=id;dialogIsland=id;interaction='dialog';
   const definition=islandDefinition(id);const price=definition?.price??0;const coins=gameState.rewards.coins;const unlocked=gameState.islands.unlockedIds.includes(id);const afford=coins>=price;
   const note=unlocked?'This island is already unlocked.':afford?`${(coins-price).toLocaleString()} coins remain after unlocking.`:`You need ${(price-coins).toLocaleString()} more coins. Complete scheduled habits to earn coins.`;
   root.insertAdjacentHTML('beforeend',`<div class="game-dialog" role="dialog" aria-modal="true" aria-label="${islandName(id)} locked"><div class="game-dialog__card"><span class="game-dialog__eyebrow">ISLAND LOCKED</span><h2>${islandName(id)}</h2><p>${definition?.description??''}</p><div class="game-dialog__stats"><span>Price ${price.toLocaleString()} coins</span><span>Balance ${coins.toLocaleString()} coins</span></div><p class="game-dialog__note${afford||unlocked?'':' game-dialog__note--warn'}">${note}</p><div class="game-dialog__actions"><button type="button" class="button button--secondary" data-dialog="cancel">Not now</button><button type="button" class="button button--primary" data-dialog="buy" ${afford&&!unlocked?'':'disabled'}>${afford&&!unlocked?'Unlock island':unlocked?'Unlocked':'Not enough coins'}</button></div></div></div>`);
   const element=root.querySelector<HTMLElement>('.game-dialog')!;
   element.addEventListener('click',event=>{
     const button=(event.target as HTMLElement|null)?.closest<HTMLElement>('[data-dialog]');if(!button)return;
     const action=button.dataset.dialog;
     if(action==='cancel'){closeDialog();return}
     if(action!=='buy')return;
     const before=gameState;mutate(s=>purchaseIsland(s,id));
     if(gameState!==before){gateGroups.get(id)?.remove();gateGroups.delete(id);closeDialog();showGameToast(`${islandName(id)} unlocked. The bridge is open.`)}
     else showGameToast('This island could not be unlocked. Check your coins.');
   });
 };

 const hud=root.querySelector<HTMLElement>('.game-hud')!;const inv=root.querySelector<HTMLElement>('.game-inventory')!;const hotbar=root.querySelector<HTMLElement>('[data-hotbar]')!;const decorations=root.querySelector<HTMLElement>('[data-decorations]');const knob=root.querySelector<HTMLElement>('.game-knob')!;const joystick=root.querySelector<HTMLElement>('.game-joystick')!;const look=root.querySelector<HTMLElement>('.game-look')!;
 const renderInventory=()=>{const everyPlacement=Object.values(gameState.islands.layouts).flat();const entries=gameState.inventory.filter(e=>!everyPlacement.some(p=>p.inventoryId===e.id));inv.innerHTML=entries.length?entries.map(e=>{const it=catalogueItem(e.itemId);return it?`<button data-entry="${e.id}" class="game-item ${selected===e.id?'selected':''}"><img src="${it.artwork}"><span>${it.name}${gameState.inventory.filter(q=>q.itemId===e.itemId).length>1?` · ×${gameState.inventory.filter(q=>q.itemId===e.itemId).length}`:''}</span></button>`:''}).join(''):'<span class="game-empty">No unplaced items</span>';};renderInventory();
  // Batch 21 §3: the bottom bar is the player's real hotbar — every owned tool plus the consumables
 // they have bought — and the decoration strip moved into its own Decorate panel behind a button.
 type HotbarPick = { kind: 'tool' | 'item'; id: string; label: string; emoji: string };
 let hotbarPick: HotbarPick | undefined;
 const consumableCount = (id: string): number => {
   const placedIds = new Set(Object.values(gameState.islands.layouts).flat().map(entry => entry.inventoryId));
   return gameState.inventory.filter(entry => entry.itemId === id && !placedIds.has(entry.id)).length;
 };
 const hotbarPicks = (): HotbarPick[] => {
   const equippedIds = new Set(Object.values(gameState.tools.equipped ?? {}) as string[]);
   const tools = Object.values(gameState.tools.owned ?? {})
     .filter((record): record is NonNullable<typeof record> => Boolean(record))
     .map(record => toolById(record.id))
     .filter((definition): definition is NonNullable<typeof definition> => Boolean(definition))
     .sort((a, b) => Number(equippedIds.has(b.id)) - Number(equippedIds.has(a.id)) || b.tier - a.tier)
     .map(definition => ({ kind: 'tool' as const, id: definition.id, label: definition.name, emoji: toolGlyph(definition.slot, 28) }));
   const consumables = CONSUMABLES
     .map(entry => ({ entry, count: consumableCount(entry.id) }))
     .filter(row => row.count > 0)
     .map(row => ({ kind: 'item' as const, id: row.entry.id, label: `${row.entry.name} ×${row.count}`, emoji: row.entry.emoji }));
   return [...tools, ...consumables];
 };
 const renderHotbar = (): void => {
   if (!hotbar) return;
   const picks = hotbarPicks();
   if (hotbarPick && !picks.some(pick => pick.kind === hotbarPick!.kind && pick.id === hotbarPick!.id)) hotbarPick = undefined;
   // Batch 22 §1: one bright slot only. Supplies are only bright after a tap; tools are bright when
   // they are the tool actually in the player's hand.
   const heldId = heldToolOf(gameState)?.id;
   hotbar.innerHTML = picks.length
     ? picks.map(pick => {
         const active = hotbarPick ? hotbarPick.kind === pick.kind && hotbarPick.id === pick.id : pick.kind === 'tool' && pick.id === heldId;
         const worn = pick.kind === 'tool' && pick.id === heldId;
         return `<button type="button" class="game-slot ${active ? 'is-active' : ''} ${worn ? 'is-equipped' : ''}" data-game-action="hotbar-select" data-kind="${pick.kind}" data-id="${escapeHtml(pick.id)}" aria-label="${escapeHtml(pick.label)}" aria-pressed="${active}">
           <span class="game-slot__icon" aria-hidden="true">${pick.emoji}</span>
           <span class="game-slot__label">${escapeHtml(pick.label)}</span>
         </button>`;
       }).join('')
     : '<span class="game-empty">Buy a tool to fill your bar</span>';
 };
 const selectHotbar = (kind: string, id: string): void => {
   const pick = hotbarPicks().find(entry => entry.kind === kind && entry.id === id);
   if (!pick) return;
   if (pick.kind === 'tool') {
     hotbarPick = undefined;
     if (heldToolOf(gameState)?.id !== pick.id) mutate(state => holdTool(state, pick.id));
     refreshHeldTool();
     floatChip(hud, `${pick.label} in hand`, 'tool');
   } else {
     hotbarPick = pick;
     floatChip(hud, `${pick.emoji} ${pick.label} selected`, 'coins');
   }
   renderHotbar();
 };
 renderHotbar();
 hotbarRefresh=renderHotbar;

const resize=()=>{const w=root.clientWidth,h=root.clientHeight;if(w&&h){renderer.setPixelRatio(Math.min(devicePixelRatio||1,profile.pixelRatioCap));renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix()}};const ro=new ResizeObserver(resize);ro.observe(root);resize();

 inv.addEventListener('click',e=>{const b=(e.target as Element).closest<HTMLButtonElement>('[data-entry]');if(!b)return;selected=b.dataset.entry;renderInventory();placementGhost.visible=true;root.querySelector('.game-place-controls')?.classList.add('show')});let highlighted:THREE.Group|undefined;const raycaster=new THREE.Raycaster();const ndc=new THREE.Vector2();canvas.addEventListener('dblclick',e=>{ndc.x=e.offsetX/canvas.clientWidth*2-1;ndc.y=-(e.offsetY/canvas.clientHeight)*2+1;raycaster.setFromCamera(ndc,camera);raycaster.far=Infinity;const workHit=raycaster.intersectObjects(workGroups,true)[0];if(workHit){let node:THREE.Object3D|undefined=workHit.object;while(node&&!node.userData.workKey)node=node.parent??undefined;const key=node?.userData.workKey as string|undefined;const wx=(node?.userData.workX as number|undefined)??0;const wz=(node?.userData.workZ as number|undefined)??0;if(key&&Math.hypot(x-wx,z-wz)<4.4){interaction=undefined;workApiRef.interact(key);return}}const hit=raycaster.intersectObjects([...placementGroups.values()],true)[0];let object=hit?.object as THREE.Object3D|undefined;while(object&&!object.userData.placementId)object=object.parent??undefined;const id=object?.userData.placementId as string|undefined,group=id?placementGroups.get(id):undefined;if(!group||Math.hypot(x-group.position.x,z-group.position.z)>2.6)return;if(highlighted)highlighted.traverse(o=>{if(o instanceof THREE.Mesh){const m=o.material;if(!Array.isArray(m)&&m instanceof THREE.MeshStandardMaterial)m.emissive.setHex(0)}});highlighted=group;group.traverse(o=>{if(o instanceof THREE.Mesh){const m=o.material;if(!Array.isArray(m)&&m instanceof THREE.MeshStandardMaterial)m.emissive.setHex(0x254c18)}});interaction=id;const picked=gameState.islands.layouts[gameState.islands.activeId]?.find(q=>q.id===id);const pickedName=picked?catalogueItem(picked.itemId)?.name:'Object';const menuTitle=hud.querySelector<HTMLElement>('.game-menu strong');if(menuTitle)menuTitle.textContent=pickedName??'Object';hud.querySelector('.game-menu')?.classList.add('show')});
 const action=(e:Event)=>{const b=(e.target as Element).closest<HTMLElement>('[data-game-action]');if(!b)return;const a=b.dataset.gameAction;if(a==='exit')exit();if(a==='camera-reset'){camYaw=wrapYaw(yaw);camPitch=.19;camPitchTarget=.19;camDist=6.6}if(a==='quality'){saveQuality(nextQuality(quality));if(restart){showIslandLoading(gameState.islands.activeId);restart();return}}
 if(a==='jump'){vertical=pressJump(vertical,performance.now());return}if(a==='hotbar-select'){selectHotbar(b.dataset.kind??'tool',b.dataset.id??'');return}
 if(a==='decorate-toggle'){if(decorations){decorations.hidden=!decorations.hidden;if(!decorations.hidden)renderInventory()}return}
 if(a==='use-tool'){
   // Batch 21 §3: Use follows the selected hotbar slot. A selected seed plants on the nearest free
   // plot (opening the crop chooser); a selected tool runs the tool action through the same claim path.
   if(hotbarPick&&hotbarPick.kind==='item'){
     const target=nearbyTargets(gameState,x,z)[0];
     if(!target){floatChip(hud,'Walk up to a plot first','tool');return}
     if(target.kind==='plot'){workApiRef.interact(`plot:${target.id}`);floatChip(hud,`${hotbarPick.emoji} Choose a seed for this plot`,'coins');return}
     floatChip(hud,`${hotbarPick.label} is used on plots`,'tool');return
   }
   const result=workApiRef.useEquippedTool();floatChip(hud,result.message,'tool');if(result.ok)haptic(12);return
 }
 if(a==='inventory-toggle'){workApiRef.openBag();return}if(a==='help'){const t=root.querySelector('.game-tutorial');t?.classList.remove('is-hidden');window.setTimeout(()=>t?.classList.add('is-hidden'),5500)}if(a==='pet-cancel'){selectedPet=undefined;root.querySelector('.game-pet-controls')?.classList.remove('show')}if(a==='pet-confirm'&&selectedPet&&petSpot.valid){const petId=selectedPet,tx=petSpot.x,ty=petSpot.y;mutate(s=>placePetAt(s,petId,tx,ty));const oldPet=petGroups.get(petId);if(oldPet)island.remove(oldPet);solids.splice(0,solids.length,...solids.filter(q=>!oldPet||Math.hypot(q.x-oldPet.position.x,q.z-oldPet.position.z)>.05));addPetModel(petId,tx,ty);selectedPet=undefined;root.querySelector('.game-pet-controls')?.classList.remove('show')}if(a==='cancel-place'){selected=undefined;placementGhost.visible=false;renderInventory();root.querySelector('.game-place-controls')?.classList.remove('show')}if(a==='place'&&selected){const entry=gameState.inventory.find(q=>q.id===selected);if(entry&&placementIsValid){const newPlacement:IslandPlacement={id:`game-${Date.now()}`,itemId:entry.itemId,inventoryId:entry.id,x:previewTile.x,y:previewTile.y,placedAt:new Date().toISOString()};mutate(s=>placeFromInventory(s,entry.id,previewTile.x,previewTile.y));
addPlacement(newPlacement);placementGhost.visible=false;selected=undefined;renderInventory();root.querySelector('.game-place-controls')?.classList.remove('show')}}if(a==='work-toggle'){if(workApiRef.isOpen())workApiRef.close();else workApiRef.open();interaction=workApiRef.isOpen()?'work':interaction;return}
 if(a==='resume'){hud.querySelector('.game-menu')?.classList.remove('show');interaction=undefined;if(highlighted)highlighted.traverse(o=>{if(o instanceof THREE.Mesh&&o.material instanceof THREE.MeshStandardMaterial)o.material.emissive.setHex(0)});highlighted=undefined}if(a==='relocate'||a==='remove'){const p=(gameState.islands.layouts[gameState.islands.activeId]??[]).find(q=>q.id===interaction);if(p){mutate(s=>liftPlacement(s,p.id));const oldGroup=placementGroups.get(p.id);if(oldGroup){island.remove(oldGroup);placementGroups.delete(p.id)}const oldX=(p.x-3.5)*1.25,oldZ=(p.y-3.5)*1.25;for(let i=solids.length-1;i>=0;i--)if(Math.hypot(solids[i].x-oldX,solids[i].z-oldZ)<.06)solids.splice(i,1);hud.querySelector('.game-menu')?.classList.remove('show');interaction=undefined;selected=undefined;highlighted=undefined;renderInventory()}}};hud.addEventListener('click',action);
 // The button also listens for pointerdown, so a tap launches the jump even if the browser defers
 // the synthesised click (or a swipe-look layer swallowed it). One press is collapsed either way.
 const jumpButton=root.querySelector<HTMLElement>('[data-game-action="jump"]');
 const unbindJump=jumpButton?bindJumpButton(jumpButton,stamp=>{vertical=pressJump(vertical,stamp)}):()=>{};
 // Batch 12: the work drawer, proximity prompt and toasts live inside this same landscape viewer.
 let workApi:GameWorkApi|undefined;
 const workBridge=()=>{const api=wireGameWork(root,{getState:()=>gameState,apply:fn=>{mutate(fn);void 0},playWork,hud,onOpenChange:open=>{interaction=open?'work':undefined;root.classList.toggle('is-working',open);}});workApi=api;return api;};
 const workApiRef:GameWorkApi={player:(px,pz)=>{workApi?.player(px,pz)},interact:key=>{workApi?.interact(key)},useEquippedTool:()=>(workApi?.useEquippedTool()??{ok:false,message:''}),open:()=>workApi?.open(),openBag:()=>workApi?.openBag(),close:()=>workApi?.close(),isOpen:()=>workApi?.isOpen()??false,destroy:()=>{workApi?.destroy();workApi=undefined}};
 workBridge();

 const move=(e:PointerEvent)=>{const rect=joystick.getBoundingClientRect();stickX=Math.max(-1,Math.min(1,(e.clientX-(rect.left+rect.width/2))/(rect.width*.42)));stickY=Math.max(-1,Math.min(1,(e.clientY-(rect.top+rect.height/2))/(rect.height*.42)));knob.style.transform=`translate(${stickX*34}px,${stickY*34}px)`};const jstart=(e:PointerEvent)=>{joystick.setPointerCapture(e.pointerId);active=true;move(e)};const jend=()=>{active=false;stickX=stickY=0;knob.style.transform=''};joystick.addEventListener('pointerdown',jstart);joystick.addEventListener('pointermove',e=>{if(active)move(e)});joystick.addEventListener('pointerup',jend);joystick.addEventListener('pointercancel',jend);
 const tutorial=root.querySelector<HTMLElement>('.game-tutorial');const tutorialTimer=window.setTimeout(()=>tutorial?.classList.add('is-hidden'),6500);let lookX=0,lookY=0,lookStartX=0,lookStartY=0,lookPointerId:number|undefined,lastTap=0;look.addEventListener('pointerdown',e=>{lookPointerId=e.pointerId;lookX=e.clientX;lookY=e.clientY;lookStartX=e.clientX;lookStartY=e.clientY;look.setPointerCapture(e.pointerId)});look.addEventListener('pointerup',e=>{if(lookPointerId===e.pointerId)lookPointerId=undefined;if(Math.hypot(e.clientX-lookStartX,e.clientY-lookStartY)<14){const now=performance.now();if(now-lastTap<360){const rect=canvas.getBoundingClientRect();const ev=new MouseEvent('dblclick',{clientX:e.clientX,clientY:e.clientY});Object.defineProperty(ev,'offsetX',{value:e.clientX-rect.left});Object.defineProperty(ev,'offsetY',{value:e.clientY-rect.top});canvas.dispatchEvent(ev)}lastTap=now}});look.addEventListener('pointermove',e=>{if(lookPointerId!==e.pointerId)return;if(e.buttons){const next=applyLook({yaw:camYaw,pitch:camPitchTarget},e.clientX-lookX,e.clientY-lookY);camYaw=next.yaw;camPitchTarget=next.pitch;lookX=e.clientX;lookY=e.clientY}});look.addEventListener('wheel',e=>{camDist=clampDistance(camDist+e.deltaY*.01)});
 let promptStamp=0;
 let islandReady=false;
 const loop=(now:number)=>{if(!islandReady){islandReady=true;window.setTimeout(hideIslandLoading,120)}frame=requestAnimationFrame(loop);if(document.hidden||now-last<30)return;const dt=Math.min(.04,(now-last)/1000||0);last=now;camPitch+=(camPitchTarget-camPitch)*smoothingFor(dt);tickWind(now/1000);const wantMove=Math.abs(stickX)+Math.abs(stickY)>.08&&!interaction;
 const motionInput=movementVector(wantMove?stickX:0,wantMove?stickY:0,camYaw);
 const moving=motionInput.moving&&!interaction;const magnitude=motionInput.magnitude;let speed=0,turnRate=0;
 if(moving){speed=motionInput.speed;const vx=motionInput.x,vz=motionInput.z;const nx=x+vx*dt*speed,nz=z+vz*dt*speed;
   const blockedStep=(tx:number,tz:number)=>solids.some(o=>Math.hypot(tx-o.x,tz-o.z)<o.r+PLAYER_RADIUS)||!walkableAt(gameState,tx,tz).ok;
   if(!blockedStep(nx,nz)){x=nx;z=nz}else if(!blockedStep(nx,z)){x=nx}else if(!blockedStep(x,nz)){z=nz}
   const beforeYaw=yaw;yaw=turnToward(yaw,motionInput.facing,dt,13);turnRate=wrapAngle(yaw-beforeYaw)/Math.max(dt,1e-4);
   const arrived=enteredIsland(gameState,x,z);if(arrived)switchIsland(arrived);
   const lockedHere=barrierAt(gameState,x,z);if(lockedHere)openLockedDialog(lockedHere);else armedBarrier=undefined}if(!Number.isFinite(x)||!Number.isFinite(z)){x=0;z=0}let ground=groundAt(gameState,x,z);if(!ground.walkable&&ground.blocked!=='locked'){const away=Math.hypot(x,z)||1;const pull=Math.max(0,away-0.9)/away;x*=pull;z*=pull;ground=groundAt(gameState,x,z)}
 const groundY=ground.y;if(!Number.isFinite(x)||!Number.isFinite(z)||!Number.isFinite(groundY)){x=0;z=0;vertical=createVertical()}
 const stepped=stepVertical(vertical,performance.now(),dt,groundY);vertical=stepped.vertical;const jumpState=vertical.jump;const playerY=vertical.y;
 // Batch 19 §6: sitting. Standing still beside a seat settles the body onto it; any move input stands up.
 if(!jumpState.airborne&&!interaction){
   if(!seat){const near=seats.find(s=>Math.hypot(s.x-x,s.z-z)<0.85);if(near&&!moving)seatDwell+=dt;else seatDwell=0;if(near&&seatDwell>0.4){seat=near;x=near.x;z=near.z;yaw=near.yaw}}
   else if(moving||Math.hypot(stickX,stickY)>.08)seat=undefined;
 }
 if(!seat)seatDwell=0;
 motionState.sitting=seat!==undefined;
 stepMotion(motionState,dt,{moving:!seat&&moving,magnitude,speed,turnRate,airborne:jumpState.airborne,sitting:motionState.sitting});
 const seatSurface=seat?groundAt(gameState,seat.x,seat.z).y+seat.height:0;
 const seatDropTarget=seat?seatSurface-rig.profile.legLength+0.02:0;
 sitOffset+=(seatDropTarget-sitOffset)*(1-Math.exp(-(seat?9:7)*dt));
 posePlayer(rig,motionState,dt);
 // Batch 19 §5: contact markers pay work claims; any claim whose marker never arrived is paid by
 // the queue's fallback timer, so a dropped frame cannot lose a reward.
 for(const event of rig.animator.events){for(const token of [...claimCallbacks.keys()]){if(workQueue.resolve(token,event.name))payClaim(token)}}
 for(const claim of workQueue.expired(now))payClaim(claim.token);
 const fwdX=Math.sin(yaw),fwdZ=Math.cos(yaw),sideX=Math.cos(yaw),sideZ=-Math.sin(yaw);
 const slopeAhead=groundAt(gameState,x+fwdX*.35,z+fwdZ*.35).y,slopeBehind=groundAt(gameState,x-fwdX*.35,z-fwdZ*.35).y;
 const slopeRight=groundAt(gameState,x+sideX*.35,z+sideZ*.35).y,slopeLeft=groundAt(gameState,x-sideX*.35,z-sideZ*.35).y;
 player.position.x=x;player.position.z=z;player.rotation.y=yaw;alignToGround(rig,playerY,-Math.atan2(slopeAhead-slopeBehind,.7),Math.atan2(slopeRight-slopeLeft,.7),dt,seat?sitOffset:0);
 const airHeight=Math.max(0,jumpState.height);contact.position.set(x,groundY+.015,z);contact.scale.setScalar(Math.max(.55,1-airHeight*.32));(contact.material as THREE.MeshBasicMaterial).opacity=Math.max(.12,.34-airHeight*.16);
 daylight.sun.position.set(x+SUN_DIRECTION.x*60,groundY+SUN_DIRECTION.y*60,z+SUN_DIRECTION.z*60);
 daylight.sun.target.position.set(x,groundY,z);daylight.sun.target.updateMatrixWorld();if(selectedPet){const gx=x+Math.sin(yaw)*1.3,gz=z+Math.cos(yaw)*1.3;petSpot.x=Math.max(0,Math.min(7,Math.round(gx/1.25+3.5)));petSpot.y=Math.max(0,Math.min(7,Math.round(gz/1.25+3.5)));petSpot.valid=Math.abs(gx)<4.35&&Math.abs(gz)<4.35&&!petPlacementError(gameState,selectedPet,petSpot.x,petSpot.y);placementGhost.visible=true;placementGhost.position.set(gx,groundY+.04,gz);(placementGhost.material as THREE.MeshBasicMaterial).color.setHex(petSpot.valid?0x32e98b:0xff3d52);const petControls=root.querySelector<HTMLElement>('.game-pet-controls');petControls?.classList.toggle('invalid',!petSpot.valid);const petConfirm=petControls?.querySelector<HTMLButtonElement>('[data-game-action=pet-confirm]');if(petConfirm)petConfirm.disabled=!petSpot.valid}else if(selected){const gx=x+Math.sin(yaw)*1.3,gz=z+Math.cos(yaw)*1.3,gr=Math.hypot(gx,gz),ga=Math.atan2(gz,gx),gy=.23+.88*Math.pow(Math.max(0,1-Math.min(11.8,gr)/11.8),1.45)+.16*Math.sin(Math.min(11.8,gr)*1.35+Math.sin(ga*2)*.6)*Math.pow(Math.min(11.8,gr)/11.8,1.2);previewTile={x:Math.max(0,Math.min(7,Math.round(gx/1.25+3.5))),y:Math.max(0,Math.min(7,Math.round(gz/1.25+3.5)))};placementIsValid=Math.abs(gx)<4.35&&Math.abs(gz)<4.35&&!reservedTile(previewTile.x,previewTile.y,gameState.islands.activeId)&&!(gameState.islands.layouts[gameState.islands.activeId]??[]).some(p=>p.x===previewTile.x&&p.y===previewTile.y);placementGhost.visible=true;placementGhost.position.set(gx,gy+.035,gz);(placementGhost.material as THREE.MeshBasicMaterial).color.setHex(placementIsValid?0x32e98b:0xff3d52);const pc=root.querySelector<HTMLElement>('.game-place-controls');pc?.classList.toggle('invalid',!placementIsValid);const label=pc?.querySelector<HTMLElement>('.game-placement-status');if(label)label.textContent=placementIsValid?'Valid spot':'Blocked spot';const placeButton=pc?.querySelector<HTMLButtonElement>('[data-game-action=place]');if(placeButton)placeButton.disabled=!placementIsValid}else if(!selectedPet)placementGhost.visible=false; // No precipitation or leaf animation exists in a permanent daytime world.
if(now-promptStamp>180){promptStamp=now;workApiRef.player(x,z)}
 // A timed activity keeps swinging until its timer elapses, so the body matches the work.
 if(workLoopClip&&now<workLoopUntil&&!rig.animator.clip)rig.playClip(workLoopClip);
 for(const npc of npcs)npc.step(dt,x,z,now/1000);
 // Pets roam inside a safe ring around the player, stop at buildings and never leave the island.
 const petCanStand=(px:number,pz:number)=>walkableAt(gameState,px,pz).ok&&!solids.some(o=>Math.hypot(px-o.x,pz-o.z)<o.r+0.34);
 for(const [petId,petGroup] of petGroups){
   let motion=petMotions.get(petId);
   if(!motion){motion=createPetMotion(petGroup.position.x,petGroup.position.z,petId.length*7+1,now);petMotions.set(petId,motion)}
   motion=stepPet(motion,{x,z},dt,now,petCanStand,petId.length*7+1);
   petMotions.set(petId,motion);
   // Batch 19 §7: the gait is driven by the distance the pet actually travelled this frame, so the
   // paws match the ground and the pet never glides with a fixed hopping tempo.
   const prev=petGroup.userData.lastSpot as {x:number,z:number}|undefined;
   const travelled=prev?Math.hypot(motion.x-prev.x,motion.z-prev.z):0;
   const petSpeed=dt>0?travelled/dt:0;
   petGroup.userData.lastSpot={x:motion.x,z:motion.z};
   const gaitLift=motion.mode==='follow'?Math.max(0,Math.sin(motion.phase))*0.02:0;
   petGroup.position.set(motion.x,surfaceAtPoint(motion.x,motion.z)+gaitLift,motion.z);
   petGroup.rotation.y=motion.heading+Math.PI;
   animatePetModel(petGroup,dt,petSpeed,gaitLift);
 }
 // Batch 20 §11: butterflies drift on their own slow paths and flap out of phase.
 for(const butterfly of butterflies){
   const t=now/1000*0.6+butterfly.phase;
   butterfly.group.position.set(
     butterfly.centre.x+Math.sin(t)*butterfly.radius,
     butterfly.centre.y+Math.sin(t*1.7)*butterfly.height,
     butterfly.centre.z+Math.cos(t*0.8)*butterfly.radius
   );
   butterfly.group.rotation.y=Math.atan2(Math.cos(t)*butterfly.radius, -Math.sin(t*0.8)*butterfly.radius*0.8);
   for(const wing of butterfly.group.children){
     const side=Number(wing.userData.side??1);
     wing.rotation.z=side*Math.sin(now/1000*16+butterfly.phase)*0.85;
   }
 }
 ocean.update(now/1000);caustics.update(now/1000);sky.update(now/1000);
 if(coastFoam){const foamMat=coastFoam.material as THREE.MeshBasicMaterial;const foamMap=foamMat.map;if(foamMap){foamMap.offset.x=(now/1000)*0.013;foamMap.offset.y=Math.sin(now/1500)*0.05}}const target=new THREE.Vector3(x,playerY+1.5,z);const horiz=camDist*Math.cos(camPitch);const cp=new THREE.Vector3(x-Math.sin(camYaw)*horiz,playerY+1.5+camDist*Math.sin(camPitch),z-Math.cos(camYaw)*horiz);const edge=Math.hypot(cp.x,cp.z);if(edge>60){cp.x*=60/edge;cp.z*=60/edge}const camGround=groundAt(gameState,cp.x,cp.z).y;cp.y=Math.max(cp.y,camGround+.6);
     // Batch 22 §8: a real spring arm. When something sits between the player and the camera the arm
     // shortens AND lifts, so the view goes over a trunk instead of jamming into the character's back;
     // if it still ends up closer than 1.5 m the body is hidden for that frame rather than filling the
     // screen with a shoulder.
     const camDirection=cp.clone().sub(target).normalize();raycaster.set(target,camDirection);raycaster.far=camDist;
     const cameraHit=raycaster.intersectObjects([...placementGroups.values(),...cameraBlockers],true)[0];
     if(cameraHit){
       const hitDistance=Math.max(0.9,cameraHit.distance-0.45);
       cp.copy(target).addScaledVector(camDirection,hitDistance);
       cp.y+=Math.max(0,2.4-hitDistance)*0.85;
       cp.y=Math.max(cp.y,camGround+.55);
     }
     const finalDistance=cp.distanceTo(target);
     rig.body.visible=finalDistance>1.5;
     camera.position.lerp(cp,1-Math.pow(.001,dt));camera.lookAt(target);renderer.render(scene,camera);
  // Batch 13 section 10: if the device cannot hold the frame budget, lower the render resolution instead of stuttering.
  if(dt>1/38){slowFrames+=1;fastFrames=0}else if(dt<1/55){fastFrames+=1;slowFrames=Math.max(0,slowFrames-1)}
  if(slowFrames>90&&pixelScale>.7){pixelScale=Math.max(.7,pixelScale-.1);slowFrames=0;renderer.setPixelRatio(Math.min(devicePixelRatio||1,profile.pixelRatioCap)*pixelScale)}
  else if(fastFrames>240&&pixelScale<1){pixelScale=Math.min(1,pixelScale+.05);fastFrames=0;renderer.setPixelRatio(Math.min(devicePixelRatio||1,profile.pixelRatioCap)*pixelScale)}if(Math.floor(now/500)!==Math.floor((now-dt*1000)/500)){try{localStorage.setItem(savedKey(state.islands.activeId),JSON.stringify({x,z,yaw,camYaw,camPitch}))}catch{}}};frame=requestAnimationFrame(loop);
 const visibility=()=>{if(document.hidden)cancelAnimationFrame(frame);else frame=requestAnimationFrame(loop)};document.addEventListener('visibilitychange',visibility);const exitTap=hud.querySelector('[data-game-action="exit"]');void exitTap;
 cleanup=()=>{for(const token of [...claimCallbacks.keys()])payClaim(token);workQueue.clear();clearTimeout(tutorialTimer);workApiRef.destroy();unbindJump();for(const npc of npcs)npc.dispose();disposeProp(heldTool);disposeFoliage();disposePetMaterials();disposeDecorMaterials();sky.dispose();ocean.dispose();caustics.dispose();cancelAnimationFrame(frame);ro.disconnect();document.removeEventListener('visibilitychange',visibility);rig.dispose();environment?.dispose();environment=undefined;daylight.dispose();renderer.dispose();scene.traverse(o=>{if(o instanceof THREE.Mesh||o instanceof THREE.Points){o.geometry.dispose();const m=o.material;if(Array.isArray(m))m.forEach(x=>x.dispose());else m.dispose()}});disposeTextures();try{localStorage.setItem(savedKey(state.islands.activeId),JSON.stringify({x,z,yaw,camYaw,camPitch}))}catch{};hud.removeEventListener('click',action);inv.replaceChildren();
   // A restart keeps the card and the full-bleed body class; leaving the game clears both.
   if(!islandLoadingPending){document.body.classList.remove('is-game-mode');document.querySelector<HTMLElement>('.game-loading')?.remove()}
 };
 return { scene, renderer, player, stop: stopGame3d };
}
