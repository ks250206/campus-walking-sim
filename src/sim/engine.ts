import { Container3D, createDefaultGraph3D, PointLight, View3D } from '@pixi/3d';
import type { Pass3D } from '@pixi/3d';
import { FxaaEffect, SsaoEffect } from '@pixi/3d/extras';
import { Application, RendererType } from 'pixi.js';
import type { WebGLRenderer } from 'pixi.js';
import { buildBuildings } from './buildings';
import { findTravelDestinations } from './fastTravel';
import type { TravelDestination } from './fastTravel';
import { CollisionWorld } from './collision';
import type { CampusGate } from './campusGates';
import { campusNote } from './buildingStyles';
import { Heightfield, signedDistanceToPolygon } from './heightfield';
import { gatePoint } from './gateApproach';
import { Player } from './player';
import type { PlayerInput } from './player';
import { buildProps, prepareTerrain } from './props';
import { setFacadeNight } from './facade';
import type { Material3D } from '@pixi/3d';
import { effectiveSamples, MSAA_SAMPLES, resolutionScale } from './settings';
import type { MsaaSamples, Settings, ShadowLevel } from './settings';
import { Sky } from './sky';
import { buildTerrain } from './terrain';
import type { CampusData, Landmark } from './types';
import { buildVegetation } from './vegetation';
import { Decks } from './decks';
import { applyCampusExtras } from './extras';
import { correctMapData } from './mapCorrections';
import { renderMapImage } from './mapImage';
import type { MapImage } from './mapImage';

export interface HudState {
  fps: number;
  x: number;
  z: number;
  /** 方位 (0 = 北、時計回り) */
  heading: number;
  /** 標高 (m) */
  elevation: number;
  place: string;
  /** 現在地の補足 (棟の階数や主な施設) */
  placeNote: string;
  flying: boolean;
  running: boolean;
}

const SHADOW_QUALITY: Record<Exclude<ShadowLevel, 'off'>, 'low' | 'medium' | 'high'> = {
  low: 'low',
  medium: 'medium',
  high: 'high',
};

// 駅側の道路から、入口の車止め越しに構内を見渡す (公式案内の写真6)。
const [spawnX, spawnZ] = gatePoint(-6.7, -0.45);
const [lookX, lookZ] = gatePoint(12, 1.2);
const SPAWN = { x: spawnX, z: spawnZ, yaw: (Math.atan2(spawnX - lookX, spawnZ - lookZ) * 180) / Math.PI };

// Source SDK 2013 の標準 m_yaw / m_pitch は感度1・1カウントあたり 0.022°。
const MOUSE_RADIANS_PER_COUNT = (0.022 * Math.PI) / 180;
const TOUCH_RADIANS_PER_PIXEL = 0.0066;

const nextFrame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));

export class Simulator {
  readonly app: Application;
  readonly view: View3D;
  readonly hf: Heightfield;
  readonly player: Player;
  readonly sky: Sky;
  readonly gates: CampusGate[];
  readonly landmarks: Landmark[] = [];
  readonly travelDestinations: TravelDestination[];
  /** ミニマップ・全体図の下地 */
  readonly map: MapImage;
  onHud: ((state: HudState) => void) | null = null;
  onLockChange: ((locked: boolean) => void) | null = null;

  private readonly keys = new Set<string>();
  private readonly input: PlayerInput = { forward: 0, strafe: 0, run: false, jump: false, up: 0 };
  private settings: Settings;
  private msaaSupport = { standard: [] as MsaaSamples[], hdr: [] as MsaaSamples[] };
  private mode: 'mouse' | 'touch' | null = null;
  private readonly touchInput: PlayerInput = { forward: 0, strafe: 0, run: false, jump: false, up: 0 };
  private touchJumpQueued = false;
  private hudTimer = 0;
  private fpsSmooth = 60;
  private place = '';
  private placeNote = '';
  private placeTimer = 0;
  private showcase = true;
  private showcaseAngle = 0.6;
  private ssao: SsaoEffect | null = null;
  private fxaa: FxaaEffect | null = null;
  private readonly disposers: (() => void)[] = [];
  private readonly campusBoundary: number[][];
  private readonly facadeMaterials: Material3D[];
  private readonly lampMaterial: Material3D;
  private readonly lampPositions: number[];
  /** 近くの街灯だけを本物の光源にする (光源の数を抑えるため) */
  private readonly lampLights: PointLight[] = [];
  private lampTimer = 0;

  private constructor(app: Application, view: View3D, world: Container3D, data: CampusData, settings: Settings, parts: BuiltWorld) {
    this.app = app;
    this.view = view;
    this.settings = settings;
    this.hf = parts.hf;
    this.sky = parts.sky;
    this.player = parts.player;
    this.map = parts.map;
    this.facadeMaterials = parts.facadeMaterials;
    this.lampMaterial = parts.lampMaterial;
    this.lampPositions = parts.lampPositions;
    for (let i = 0; i < 8; i++) {
      const light = new PointLight({ color: 0xffdcae, intensity: 0, range: 17, radius: 0.6 });
      light.visible = false;
      world.addChild(light);
      this.lampLights.push(light);
    }
    this.campusBoundary = data.json.campusBoundary;

    for (const b of data.json.buildings) {
      if (!b.n || !b.c) continue;
      let cx = 0;
      let cz = 0;
      for (let i = 0; i < b.r.length; i += 2) {
        cx += b.r[i];
        cz += b.r[i + 1];
      }
      this.landmarks.push({ name: b.n, x: cx / (b.r.length / 2), z: cz / (b.r.length / 2), ring: b.r });
    }

    this.gates = parts.gates;
    this.travelDestinations = findTravelDestinations(data.json, this.landmarks, this.gates, this.player);

    this.readMsaaSupport();
    this.bindInput();
    this.applySettings(settings, true);
    this.player.applyTo(view.camera);
    app.ticker.add(this.tick);
  }

  static async create(
    host: HTMLElement,
    data: CampusData,
    settings: Settings,
    onProgress: (label: string, ratio: number) => void,
  ): Promise<Simulator> {
    onProgress('描画エンジンを起動中', 0.05);
    const app = new Application();
    await app.init({
      preference: 'webgl',
      resizeTo: host,
      antialias: false,
      autoDensity: true,
      resolution: resolutionScale(settings.resolution, host.clientHeight || window.innerHeight, window.devicePixelRatio || 1),
      backgroundColor: 0xbfd0df,
      powerPreference: 'high-performance',
      hello: false,
    });
    app.canvas.style.display = 'block';
    host.appendChild(app.canvas);

    const view = new View3D({
      autoResize: true,
      // MSAA はシーン用のバッファに適用し、解決済みの色をキャンバスに出力する。
      graph: (renderer, options) =>
        createDefaultGraph3D(renderer, { ...options, composite: options.composite || renderer.view.antialias }).graph,
      toneMapping: 'aces',
      exposure: 1.0,
      shadowQuality: settings.shadows === 'off' ? 'medium' : SHADOW_QUALITY[settings.shadows],
      shadowFilter: 'pcf',
    });
    app.stage.addChild(view);
    view.camera.near = 0.2;
    view.camera.far = 7000;
    view.camera.fov = settings.fov;

    const world = new Container3D({ label: 'world' });
    view.root.addChild(world);

    const json = data.json;
    onProgress('地形を生成中', 0.15);
    await nextFrame();
    const hf = new Heightfield(data.terrain, json.terrain);
    const collision = new CollisionWorld();
    // 現地と合わない地図データ (池の外形など) を先に直す
    correctMapData(json);
    prepareTerrain(json, hf);
    // 地図データに無い通路 (ブリッジ下の通り抜け・トンネル・階段) を補う
    const extras = applyCampusExtras(json, hf);
    const decks = new Decks(json, hf, extras);

    const sky = new Sky(view, world, settings.shadows !== 'off');

    const terrain = buildTerrain(data, hf, 2048);
    world.addChild(terrain.node);

    onProgress('建物を生成中', 0.4);
    await nextFrame();
    const buildings = buildBuildings(data, hf, collision, extras.passages);
    world.addChild(buildings.node);

    onProgress('樹木を配置中', 0.6);
    await nextFrame();
    world.addChild(buildVegetation(data, hf, collision, extras));

    onProgress('道路・設備を配置中', 0.8);
    await nextFrame();
    const props = buildProps(data, hf, collision, decks, extras);
    world.addChild(props.node);

    const b = json.meta.bounds;
    const player = new Player(hf, collision, decks, { minX: b.minX + 4, maxX: b.maxX - 4, minZ: b.minZ + 4, maxZ: b.maxZ - 4 });
    player.teleport(SPAWN.x, SPAWN.z, SPAWN.yaw);

    onProgress('シェーダを準備中', 0.92);
    const sim = new Simulator(app, view, world, data, settings, {
      hf,
      sky,
      player,
      map: renderMapImage(json),
      gates: extras.gates,
      facadeMaterials: buildings.facadeMaterials,
      lampMaterial: props.lampMaterial,
      lampPositions: props.lampPositions,
    });
    // 最初の 1 フレームでシェーダをコンパイルしておく
    await nextFrame();
    await nextFrame();
    onProgress('準備完了', 1);
    return sim;
  }

  // ---------------------------------------------------------------- 設定
  applySettings(settings: Settings, force = false): void {
    const prev = this.settings;
    this.settings = settings;
    const { view, app } = this;

    view.camera.fov = settings.fov;
    if (force || prev.fpsLimit !== settings.fpsLimit) app.ticker.maxFPS = settings.fpsLimit;

    if (force || prev.resolution !== settings.resolution || prev.antialiasing !== settings.antialiasing) this.applyResolution();

    if (force || prev.shadows !== settings.shadows) {
      this.sky.setShadows(settings.shadows !== 'off');
      if (settings.shadows !== 'off') view.shadowQuality = SHADOW_QUALITY[settings.shadows];
    }

    if (force || prev.timeOfDay !== settings.timeOfDay) {
      this.sky.setTime(settings.timeOfDay);
      // 暗くなったら窓明かりと街灯をつける
      const night = this.sky.night;
      for (const m of this.facadeMaterials) setFacadeNight(m, night, 0.45);
      if (this.lampMaterial.emissive) this.lampMaterial.emissive.strength = night * 7;
      for (const light of this.lampLights) {
        light.visible = night > 0.05;
        light.intensity = night * 46;
      }
      this.lampTimer = 0;
    }

    // 見通し距離: 霞の濃さ (およそ 0.6 km 〜 6 km)
    if (force || prev.visibility !== settings.visibility) {
      const range = 600 * 10 ** settings.visibility;
      this.sky.setFogDensity(0.83 / range);
    }

    if (
      force ||
      prev.ambientOcclusion !== settings.ambientOcclusion ||
      prev.antialiasing !== settings.antialiasing ||
      prev.msaaSamples !== settings.msaaSamples
    ) {
      const samples =
        settings.antialiasing === 'msaa'
          ? effectiveSamples(settings.msaaSamples, this.supportedMsaa(settings.ambientOcclusion))
          : undefined;
      if (app.renderer.type === RendererType.WEBGL) {
        app.renderer.view.antialias = samples !== undefined;
        if (samples) (app.renderer as WebGLRenderer).texture.msaaSamples = samples;
      }
      const passes: Pass3D[] = [];
      if (settings.ambientOcclusion && this.canRenderFloat()) {
        this.ssao ??= new SsaoEffect({ radius: 0.9, intensity: 1.1, fadeDistance: [60, 120] });
        passes.push(this.ssao);
      }
      if (settings.antialiasing === 'fxaa') {
        this.fxaa ??= new FxaaEffect();
        passes.push(this.fxaa);
      }
      view.passes = passes;
    }
  }

  supportedMsaa(ambientOcclusion: boolean): readonly MsaaSamples[] {
    return ambientOcclusion && this.canRenderFloat() ? this.msaaSupport.hdr : this.msaaSupport.standard;
  }

  private readMsaaSupport(): void {
    if (this.app.renderer.type !== RendererType.WEBGL) return;
    const { gl } = this.app.renderer as WebGLRenderer;
    if (!gl.getInternalformatParameter) return;
    const counts = (format: number): Int32Array => gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES) ?? new Int32Array();
    const depth = counts(gl.DEPTH24_STENCIL8);
    const color = counts(gl.RGBA8);
    const standard = MSAA_SAMPLES.filter((n) => depth.includes(n) && color.includes(n));
    const hdrColor = this.canRenderFloat() ? counts(gl.RGBA16F) : new Int32Array();
    this.msaaSupport = { standard, hdr: standard.filter((n) => hdrColor.includes(n)) };
  }

  private canRenderFloat(): boolean {
    const renderer = this.app.renderer;
    if (renderer.type !== RendererType.WEBGL) return true;
    return Boolean((renderer as WebGLRenderer).context.extensions.colorBufferFloat);
  }

  private applyResolution(): void {
    const host = this.app.canvas.parentElement;
    const w = host?.clientWidth || window.innerWidth;
    const h = host?.clientHeight || window.innerHeight;
    const scale = resolutionScale(this.settings.resolution, h, window.devicePixelRatio || 1);
    // GPU のテクスチャ上限を超えないようにする
    const renderer = this.app.renderer;
    const gl = renderer.type === RendererType.WEBGL ? (renderer as WebGLRenderer).gl : null;
    const maxDim = gl ? Math.min(8192, gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)) : 8192;
    const safe = Math.min(scale, maxDim / Math.max(w, h));
    this.view.resolution = this.settings.antialiasing === 'ssaa' ? Math.min(safe * 2, maxDim / Math.max(w, h)) : 'inherit';
    this.app.renderer.resize(w, h, safe);
  }

  /** 実際の描画ピクセル数 */
  get renderSize(): { width: number; height: number } {
    return { width: this.app.canvas.width, height: this.app.canvas.height };
  }

  // ---------------------------------------------------------------- 入力
  private bindInput(): void {
    const canvas = this.app.canvas;
    const on = <K extends keyof DocumentEventMap>(
      target: Document | Window | HTMLElement,
      type: K,
      fn: (e: DocumentEventMap[K]) => void,
    ): void => {
      target.addEventListener(type, fn as EventListener);
      this.disposers.push(() => target.removeEventListener(type, fn as EventListener));
    };

    on(canvas, 'webglcontextrestored' as keyof DocumentEventMap, () => {
      this.readMsaaSupport();
      this.applySettings(this.settings, true);
    });
    on(document, 'pointerlockchange', () => {
      if (this.mode === 'touch') return;
      const locked = document.pointerLockElement === canvas;
      this.mode = locked ? 'mouse' : null;
      if (!locked) this.keys.clear();
      this.onLockChange?.(locked);
    });
    on(document, 'mousemove', (e) => {
      if (this.mode !== 'mouse') return;
      this.player.look(e.movementX, e.movementY, this.settings.mouseSensitivity * MOUSE_RADIANS_PER_COUNT, this.settings.invertY);
    });
    on(document, 'keydown', (e) => {
      if (this.mode !== 'mouse') return;
      if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      if (e.repeat) return;
      // ブラウザが Esc を自分で処理しない環境でも、メニューに戻れるようにする
      if (e.code === 'Escape' || e.code === 'KeyP') {
        this.releaseLock();
        return;
      }
      this.keys.add(e.code);
      if (e.code === 'KeyF') this.toggleFlight();
      if (e.code === 'KeyR') this.respawn();
    });
    on(document, 'keyup', (e) => {
      this.keys.delete(e.code);
    });
    on(window, 'blur' as keyof DocumentEventMap, () => this.keys.clear());
    on(window, 'resize' as keyof DocumentEventMap, () => this.applyResolution());
  }

  /** マウスを捕まえて操作を始める (ユーザー操作のイベント内で呼ぶこと) */
  async requestLock(): Promise<void> {
    const canvas = this.app.canvas as HTMLCanvasElement & {
      requestPointerLock(options?: { unadjustedMovement?: boolean }): Promise<void> | void;
    };
    try {
      // 可能なら OS のマウス加速を外した生の移動量を使う
      await canvas.requestPointerLock({ unadjustedMovement: true });
    } catch (error) {
      if (!(error instanceof TypeError || (error instanceof DOMException && error.name === 'NotSupportedError'))) throw error;
      await canvas.requestPointerLock();
    }
  }

  releaseLock(): void {
    if (document.pointerLockElement === this.app.canvas) document.exitPointerLock();
  }

  startTouch(): void {
    this.mode = 'touch';
  }

  stopTouch(): void {
    if (this.mode !== 'touch') return;
    this.mode = null;
    this.clearTouchInput();
  }

  setTouchMovement(strafe: number, forward: number): void {
    this.touchInput.strafe = strafe;
    this.touchInput.forward = forward;
  }

  setTouchAction(action: 'run' | 'jump' | 'down', pressed: boolean): void {
    if (action === 'down') {
      this.touchInput.up = pressed ? -1 : 0;
    } else {
      this.touchInput[action] = pressed;
      // フレーム間に押して離したタップもジャンプとして受け取る。
      if (action === 'jump' && pressed && !this.player.flying) this.touchJumpQueued = true;
    }
  }

  clearTouchInput(): void {
    this.setTouchMovement(0, 0);
    this.touchInput.run = this.touchInput.jump = false;
    this.touchJumpQueued = false;
    this.touchInput.up = 0;
  }

  lookTouch(dx: number, dy: number): void {
    if (this.mode !== 'touch') return;
    this.player.look(dx, dy, this.settings.touchSensitivity * TOUCH_RADIANS_PER_PIXEL, this.settings.invertY);
  }

  toggleFlight(): void {
    this.player.flying = !this.player.flying;
    this.touchJumpQueued = false;
    this.touchInput.up = 0;
  }

  /** タイトル画面用の俯瞰カメラに切り替える */
  setShowcase(enabled: boolean): void {
    this.showcase = enabled;
    if (!enabled) this.player.applyTo(this.view.camera);
  }

  respawn(): void {
    this.player.flying = false;
    this.touchInput.up = 0;
    this.player.teleport(SPAWN.x, SPAWN.z, SPAWN.yaw);
  }

  travelTo(destination: TravelDestination): void {
    this.keys.clear();
    this.clearTouchInput();
    this.player.flying = false;
    this.player.teleport(destination.x, destination.z, destination.yaw);
    this.placeTimer = this.hudTimer = 0;
  }

  teleport(x: number, z: number, yawDeg?: number): void {
    this.player.teleport(x, z, yawDeg ?? (-this.player.yaw * 180) / Math.PI);
  }

  // ---------------------------------------------------------------- 毎フレーム
  private readonly tick = (): void => {
    const ticker = this.app.ticker;
    const dt = Math.min(0.05, ticker.deltaMS / 1000);
    const k = this.keys;
    const input = this.input;
    input.forward = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    input.strafe = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    input.run = k.has('ShiftLeft') || k.has('ShiftRight');
    input.jump = k.has('Space');
    input.up = (k.has('Space') || k.has('KeyE') ? 1 : 0) - (k.has('ControlLeft') || k.has('KeyQ') || k.has('KeyC') ? 1 : 0);

    const p = this.player;
    const camera = this.view.camera;
    if (this.mode === 'touch') {
      const touch = this.touchInput;
      input.forward = touch.forward;
      input.strafe = touch.strafe;
      input.run = touch.run;
      input.jump = touch.jump || this.touchJumpQueued;
      this.touchJumpQueued = false;
      input.up = Number(touch.jump) + touch.up;
    }

    if (this.showcase) {
      // タイトル画面: キャンパスの上空をゆっくり回る
      this.showcaseAngle += dt * 0.035;
      const a = this.showcaseAngle;
      camera.position.set(-10 + Math.sin(a) * 330, 150, -10 + Math.cos(a) * 330);
      camera.lookAt({ x: -10, y: 22, z: -10 });
    } else {
      if (this.mode) p.update(dt, input, this.settings.headBob);
      p.applyTo(camera);
    }
    const cam = camera.position;
    this.sky.update(cam.x, cam.y, cam.z);

    this.lampTimer -= dt;
    if (this.lampTimer <= 0 && this.sky.night > 0.05) {
      this.lampTimer = 0.5;
      this.assignLampLights(cam.x, cam.z);
    }

    this.fpsSmooth += (ticker.FPS - this.fpsSmooth) * 0.05;
    this.hudTimer -= dt;
    this.placeTimer -= dt;
    if (this.placeTimer <= 0) {
      this.placeTimer = 0.4;
      this.place = this.describePlace(p.x, p.z);
      this.placeNote = this.gates.find((g) => g.name === this.place)?.access ?? campusNote(this.place);
    }
    if (this.hudTimer <= 0 && this.onHud) {
      this.hudTimer = 0.1;
      this.onHud({
        fps: Math.round(this.fpsSmooth),
        x: p.x,
        z: p.z,
        heading: p.heading,
        elevation: p.y + 50,
        place: this.place,
        placeNote: this.placeNote,
        flying: p.flying,
        running: input.run && p.speed > 2.5,
      });
    }
  };

  /** カメラに近い街灯から順に、光源を割り当てる */
  private assignLampLights(x: number, z: number): void {
    const pos = this.lampPositions;
    const nearest: { d: number; i: number }[] = [];
    for (let i = 0; i < pos.length; i += 3) {
      const d = (pos[i] - x) ** 2 + (pos[i + 2] - z) ** 2;
      if (d > 140 * 140) continue;
      nearest.push({ d, i });
    }
    nearest.sort((a, b) => a.d - b.d);
    this.lampLights.forEach((light, k) => {
      const hit = nearest[k];
      light.visible = Boolean(hit);
      if (hit) light.position.set(pos[hit.i], pos[hit.i + 1], pos[hit.i + 2]);
    });
  }

  private describePlace(x: number, z: number): string {
    const gate = this.gates.find((g) => Math.hypot(x - g.x, z - g.z) < 10);
    if (gate) return gate.name;
    let best: Landmark | null = null;
    let bestDist = 22;
    for (const l of this.landmarks) {
      if (Math.abs(l.x - x) > 140 || Math.abs(l.z - z) > 140) continue;
      const d = signedDistanceToPolygon(x, z, l.ring);
      if (d < bestDist) {
        bestDist = d;
        best = l;
      }
    }
    if (best) return best.name;
    for (const ring of this.campusBoundary) {
      if (signedDistanceToPolygon(x, z, ring) < 0) return '横浜キャンパス 構内';
    }
    return 'キャンパス周辺';
  }

  /** 開発・検証用: 視点を直接指定する */
  debugView(x: number, z: number, yawDeg: number, pitchDeg = 0, height?: number): void {
    const p = this.player;
    this.showcase = false;
    p.flying = false;
    p.teleport(x, z, yawDeg);
    p.pitch = (pitchDeg * Math.PI) / 180;
    if (height !== undefined) {
      p.flying = true;
      p.y = this.hf.heightAt(x, z) + height;
      p.update(0, this.input, false);
    }
    p.applyTo(this.view.camera);
  }

  destroy(): void {
    this.releaseLock();
    for (const d of this.disposers) d();
    this.app.ticker.remove(this.tick);
    this.app.destroy({ removeView: true }, { children: true, texture: true });
  }
}

interface BuiltWorld {
  gates: CampusGate[];
  hf: Heightfield;
  sky: Sky;
  player: Player;
  map: MapImage;
  facadeMaterials: Material3D[];
  lampMaterial: Material3D;
  lampPositions: number[];
}
