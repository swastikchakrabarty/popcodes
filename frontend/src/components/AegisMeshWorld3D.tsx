"use client";

import { Cpu, Database, GitBranch, Scale, Shield, Wifi, WifiOff } from "lucide-react";
import { Component, type ReactNode, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import type { EventView, Head, Listing, TaskSpec } from "@/lib/types";
import { detectWebGLSupport } from "./AegisCoreCanvas";
import { shortHash } from "./StatusBadges";

export type DioramaStationId = "registry" | "auctions" | "executions" | "replay";

export interface AegisMeshWorld3DProps {
  connected: boolean;
  frozen: boolean;
  agents: Listing[];
  tasks: TaskSpec[];
  events: EventView[];
  ledgerHead: Head | null;
  onSelectStation?: (station: DioramaStationId) => void;
  forceFallback?: boolean;
  compact?: boolean;
}

const STATION_META: {
  id: DioramaStationId;
  label: string;
  subtitle: string;
  pos: [number, number, number];
}[] = [
  {
    id: "registry",
    label: "Registry Vault",
    subtitle: "Agent Identities & Leases",
    pos: [-3.2, 0.0, -2.35],
  },
  {
    id: "auctions",
    label: "Discovery Arena",
    subtitle: "Ranked Auctions & Bids",
    pos: [3.2, 0.0, -2.35],
  },
  {
    id: "executions",
    label: "Audit DAG Bridge",
    subtitle: "Scout -> Verifier -> Memo",
    pos: [-3.2, 0.0, 2.35],
  },
  {
    id: "replay",
    label: "Hash-Chained Ledger",
    subtitle: "Tamper-Evident Blocks",
    pos: [3.2, 0.0, 2.35],
  },
];

function createSoftShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
    grad.addColorStop(0, "rgba(0, 0, 0, 0.52)");
    grad.addColorStop(0.55, "rgba(0, 0, 0, 0.18)");
    grad.addColorStop(1, "rgba(0, 0, 0, 0.0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function AegisWorld2DFallback({
  connected,
  frozen,
  agents,
  tasks,
  events,
  ledgerHead,
  onSelectStation,
  compact = false,
  reason = "2D Isometric Fallback",
}: AegisMeshWorld3DProps & { reason?: string }) {
  const quarantinedOrFailed =
    frozen ||
    agents.some((a) => a.status === "QUARANTINED" || a.status === "REVOKED") ||
    tasks.some((t) => t.status === "FAILED");

  const ringStroke = frozen ? "#f87171" : connected ? "#f5b971" : "#d99242";
  const jadeStroke = quarantinedOrFailed ? "#fbbf24" : "#34d399";

  return (
    <div
      data-testid="aegis-world-fallback"
      aria-label={`AegisMesh 3D World Fallback (${reason})`}
      className={`relative overflow-hidden rounded-2xl border border-[rgba(255,232,198,0.12)] bg-[#141210]/70 ${
        compact ? "h-[168px]" : "h-[330px]"
      }`}
    >
      {/* Subtle warm isometric SVG world illustration */}
      <svg
        viewBox="0 0 800 340"
        preserveAspectRatio="xMidYMid meet"
        className="h-full w-full opacity-95"
      >
        <defs>
          <radialGradient id="citadelGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={ringStroke} stopOpacity="0.28" />
            <stop offset="70%" stopColor="#d97706" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#0b0a09" stopOpacity="0" />
          </radialGradient>
        </defs>

        <rect width="800" height="340" fill="url(#citadelGlow)" />

        {/* Subtle isometric ground rings */}
        <ellipse
          cx="400"
          cy="176"
          rx="270"
          ry="96"
          fill="none"
          stroke={ringStroke}
          strokeOpacity="0.18"
          strokeDasharray="6 6"
        />
        <ellipse
          cx="400"
          cy="176"
          rx="155"
          ry="56"
          fill="none"
          stroke={jadeStroke}
          strokeOpacity="0.22"
        />

        {/* Bezier data conduits from central citadel to 4 isometric stations */}
        <path
          d="M 400 176 Q 290 120 190 92"
          fill="none"
          stroke={ringStroke}
          strokeWidth="1.8"
          strokeOpacity="0.65"
        />
        <path
          d="M 400 176 Q 510 120 610 92"
          fill="none"
          stroke="#f5b971"
          strokeWidth="1.8"
          strokeOpacity="0.65"
        />
        <path
          d="M 400 176 Q 290 232 190 258"
          fill="none"
          stroke={jadeStroke}
          strokeWidth="2"
          strokeOpacity="0.7"
        />
        <path
          d="M 400 176 Q 510 232 610 258"
          fill="none"
          stroke="#f5b971"
          strokeWidth="1.8"
          strokeOpacity="0.65"
        />

        {/* Station 1: Registry Vault */}
        <g transform="translate(190, 92)">
          <polygon
            points="0,-24 44,0 0,24 -44,0"
            fill="#1d1b19"
            stroke="#f5b971"
            strokeOpacity="0.65"
          />
          <rect x="-18" y="-22" width="10" height="22" rx="2" fill="#34d399" fillOpacity="0.85" />
          <rect x="-4" y="-30" width="10" height="30" rx="2" fill="#f5b971" fillOpacity="0.9" />
          <rect x="10" y="-16" width="10" height="16" rx="2" fill="#fbbf24" fillOpacity="0.85" />
        </g>

        {/* Station 2: Discovery Arena */}
        <g transform="translate(610, 92)">
          <polygon
            points="0,-24 44,0 0,24 -44,0"
            fill="#1d1b19"
            stroke="#f5b971"
            strokeOpacity="0.65"
          />
          <rect x="-16" y="-26" width="8" height="26" rx="2" fill="#f5b971" />
          <rect x="-3" y="-18" width="8" height="18" rx="2" fill="#34d399" />
          <rect x="10" y="-12" width="8" height="12" rx="2" fill="#d99242" />
        </g>

        {/* Station 3: Audit DAG Bridge */}
        <g transform="translate(190, 258)">
          <polygon
            points="0,-24 44,0 0,24 -44,0"
            fill="#1d1b19"
            stroke={jadeStroke}
            strokeOpacity="0.7"
          />
          <circle cx="-18" cy="-4" r="5" fill="#f5b971" />
          <circle cx="0" cy="-12" r="6" fill={jadeStroke} />
          <circle cx="18" cy="-4" r="5" fill="#f5b971" />
        </g>

        {/* Station 4: Hash-Chained Ledger */}
        <g transform="translate(610, 258)">
          <polygon
            points="0,-24 44,0 0,24 -44,0"
            fill="#1d1b19"
            stroke="#f5b971"
            strokeOpacity="0.65"
          />
          <polygon points="0,-16 14,-8 0,0 -14,-8" fill="#f5b971" />
          <polygon points="0,-26 14,-18 0,-10 -14,-18" fill="#34d399" fillOpacity="0.88" />
        </g>

        {/* Central Citadel Core Emblem */}
        <g transform="translate(400, 176)">
          <polygon
            points="0,-42 36,-21 36,21 0,42 -36,21 -36,-21"
            fill="#1d1b19"
            stroke={ringStroke}
            strokeWidth="2.4"
          />
          <ellipse
            cx="0"
            cy="0"
            rx="46"
            ry="18"
            transform="rotate(-24)"
            fill="none"
            stroke="#d99242"
            strokeWidth="1.6"
          />
          <ellipse
            cx="0"
            cy="0"
            rx="34"
            ry="14"
            transform="rotate(28)"
            fill="none"
            stroke={jadeStroke}
            strokeWidth="1.4"
          />
          <polygon
            points="0,-18 15,0 0,18 -15,0"
            fill={ringStroke}
            fillOpacity="0.32"
            stroke={ringStroke}
            strokeWidth="1.6"
          />
        </g>
      </svg>

      {/* Interactive HUD Overlay */}
      <WorldHudOverlay
        connected={connected}
        frozen={frozen}
        agents={agents}
        tasks={tasks}
        events={events}
        ledgerHead={ledgerHead}
        onSelectStation={onSelectStation}
        compact={compact}
        modeLabel={reason}
      />
    </div>
  );
}

function WorldHudOverlay({
  connected,
  frozen,
  agents,
  tasks,
  events,
  ledgerHead,
  onSelectStation,
  compact,
  modeLabel,
}: AegisMeshWorld3DProps & { modeLabel?: string }) {
  const counts: Record<DioramaStationId, string> = {
    registry: connected ? `${agents.length} agents` : "standby",
    auctions: connected ? `${tasks.length} tasks` : "standby",
    executions: connected
      ? `${tasks.filter((t) => t.status === "COMPLETED").length} audited`
      : "standby",
    replay: connected
      ? ledgerHead
        ? `#${ledgerHead.sequence_number} · ${shortHash(ledgerHead.event_hash)}`
        : `${events.length} evts`
      : "standby",
  };

  return (
    <>
      {/* Top-left subtle status pill (standby instead of ugly red error wall when offline) */}
      <div className="pointer-events-none absolute left-3.5 top-3 flex flex-wrap items-center gap-2">
        <span
          data-testid="world-uplink-pill"
          className={`pointer-events-auto inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[11px] font-medium backdrop-blur-md ${
            frozen
              ? "border-[#f87171]/50 bg-[#3a1614]/80 text-[#fecaca]"
              : connected
                ? "border-[#34d399]/45 bg-[#102920]/75 text-[#6ee7b7]"
                : "border-[#f5b971]/45 bg-[#292017]/80 text-[#ffddb8]"
          }`}
        >
          {connected ? (
            <Wifi className="h-3 w-3 shrink-0" />
          ) : (
            <WifiOff className="h-3 w-3 shrink-0 text-[#f5b971]" />
          )}
          {frozen
            ? "Citadel: Frozen (423)"
            : connected
              ? "Uplink: Live Mesh"
              : "Uplink: Offline"}
        </span>

        {modeLabel && (
          <span className="hidden rounded-full border border-[rgba(255,232,198,0.12)] bg-[#141210]/70 px-2.5 py-1 font-mono text-[10px] text-[#9f8e7e] sm:inline-flex">
            {modeLabel}
          </span>
        )}
      </div>

      {/* Bottom clickable station dock for instant navigation + accessibility */}
      {!compact && (
        <div className="absolute inset-x-3 bottom-3 flex flex-wrap items-center justify-between gap-2">
          <div className="grid w-full grid-cols-2 gap-2 sm:grid-cols-4">
            {STATION_META.map((st) => {
              const Icon =
                st.id === "registry"
                  ? Shield
                  : st.id === "auctions"
                    ? Scale
                    : st.id === "executions"
                      ? GitBranch
                      : Database;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => onSelectStation?.(st.id)}
                  className="group flex items-center justify-between gap-2 rounded-xl border border-[rgba(255,232,198,0.12)] bg-[#141210]/75 px-3 py-2 text-left backdrop-blur-md transition duration-150 hover:border-[#f5b971]/55 hover:bg-[#1d1b19]/90"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <Icon className="h-3.5 w-3.5 shrink-0 text-[#f5b971] transition-transform group-hover:scale-110" />
                    <div className="min-w-0">
                      <p className="truncate text-[11px] font-semibold text-[#e8e1dd]">
                        {st.label}
                      </p>
                      <p className="truncate font-mono text-[10px] text-[#9f8e7e]">
                        {counts[st.id]}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}

class World3DErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch() {
    // Recover seamlessly with 2D isometric diagram.
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

function AegisMeshWorld3DCanvas({
  connected,
  frozen,
  agents,
  tasks,
  events,
  ledgerHead,
  onSelectStation,
  compact = false,
}: AegisMeshWorld3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [webglFailed, setWebglFailed] = useState(false);

  const propsRef = useRef({
    connected,
    frozen,
    agents,
    tasks,
    events,
    ledgerHead,
    onSelectStation,
  });
  propsRef.current = {
    connected,
    frozen,
    agents,
    tasks,
    events,
    ledgerHead,
    onSelectStation,
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let disposed = false;
    let rafId = 0;
    let renderer: THREE.WebGLRenderer | null = null;

    const width = Math.max(container.clientWidth || 640, 320);
    const height = compact ? 168 : 330;

    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "low-power",
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const dom = renderer.domElement;
    dom.style.width = "100%";
    dom.style.height = `${height}px`;
    dom.style.display = "block";
    dom.setAttribute("aria-label", "Interactive 3D Isometric AegisMesh World");
    container.innerHTML = "";
    container.appendChild(dom);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 60);
    camera.position.set(0.0, 5.2, 8.6);

    const controls = new OrbitControls(camera, dom);
    controls.enablePan = false;
    controls.enableZoom = false;
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.minPolarAngle = 0.45;
    controls.maxPolarAngle = 1.15;
    controls.target.set(0, 0.2, 0);
    controls.update();

    // Lighting: warm directional key light + cool jade rim light
    const ambient = new THREE.AmbientLight(0xffddb8, 0.72);
    scene.add(ambient);

    const warmKey = new THREE.DirectionalLight(0xf5b971, 2.35);
    warmKey.position.set(5.5, 8.0, 6.2);
    scene.add(warmKey);

    const jadeRim = new THREE.DirectionalLight(0x34d399, 1.25);
    jadeRim.position.set(-6.0, 3.0, -5.0);
    scene.add(jadeRim);

    const coreLight = new THREE.PointLight(0xf5b971, 2.1, 10);
    coreLight.position.set(0, 0.9, 0);
    scene.add(coreLight);

    // Baked procedural soft contact shadow plane + architectural orbit rings
    const shadowTex = createSoftShadowTexture();
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(11, 11),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -0.35;
    scene.add(shadowPlane);

    const buildOrbitRing = (radius: number, colorHex: number, opacity: number) => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < 64; i++) {
        const a = (i / 64) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * radius, -0.33, Math.sin(a) * radius));
      }
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity });
      return new THREE.LineLoop(geo, mat);
    };
    scene.add(buildOrbitRing(2.2, 0xf5b971, 0.22));
    scene.add(buildOrbitRing(3.95, 0x34d399, 0.14));

    // Central Citadel Core + counter-rotating dynamic halo rings
    const citadelPivot = new THREE.Group();
    citadelPivot.position.set(0, 0.65, 0);
    scene.add(citadelPivot);

    const haloOuter = new THREE.Mesh(
      new THREE.TorusGeometry(1.52, 0.025, 8, 48),
      new THREE.MeshStandardMaterial({
        color: 0xf5b971,
        emissive: 0xd99242,
        emissiveIntensity: 0.75,
        metalness: 0.88,
        roughness: 0.2,
      }),
    );
    haloOuter.rotation.x = Math.PI / 2.4;
    citadelPivot.add(haloOuter);

    const haloInner = new THREE.Mesh(
      new THREE.TorusGeometry(1.18, 0.02, 8, 40),
      new THREE.MeshStandardMaterial({
        color: 0x34d399,
        emissive: 0x34d399,
        emissiveIntensity: 0.65,
        metalness: 0.85,
        roughness: 0.24,
      }),
    );
    haloInner.rotation.x = -Math.PI / 2.8;
    haloInner.rotation.y = Math.PI / 5;
    citadelPivot.add(haloInner);

    let glbCitadel: THREE.Object3D | null = null;
    const loader = new GLTFLoader();
    loader.load(
      "/assets/aegis_core.glb",
      (gltf) => {
        if (disposed) return;
        glbCitadel = gltf.scene;
        glbCitadel.scale.setScalar(0.88);
        citadelPivot.add(glbCitadel);
      },
      undefined,
      () => {
        // Fallback procedural crystal if asset fails cleanly
        const fallbackCrystal = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.65, 0),
          new THREE.MeshStandardMaterial({
            color: 0xf5b971,
            emissive: 0xd99242,
            emissiveIntensity: 0.7,
            metalness: 0.75,
            roughness: 0.2,
          }),
        );
        citadelPivot.add(fallbackCrystal);
      },
    );

    // Build 4 Orbiting Isometric Stations + Raycast Hit Spheres
    const stationGroups: Record<DioramaStationId, THREE.Group> = {
      registry: new THREE.Group(),
      auctions: new THREE.Group(),
      executions: new THREE.Group(),
      replay: new THREE.Group(),
    };
    const hitMeshes: THREE.Mesh[] = [];

    STATION_META.forEach((meta) => {
      const grp = stationGroups[meta.id];
      grp.position.set(meta.pos[0], meta.pos[1], meta.pos[2]);
      grp.userData.stationId = meta.id;
      scene.add(grp);

      const hitBox = new THREE.Mesh(
        new THREE.CylinderGeometry(1.15, 1.15, 1.5, 12),
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      hitBox.position.y = 0.5;
      hitBox.userData.stationId = meta.id;
      grp.add(hitBox);
      hitMeshes.push(hitBox);
    });

    loader.load(
      "/assets/station_pedestal.glb",
      (gltf) => {
        if (disposed) return;
        STATION_META.forEach((meta) => {
          const clone = gltf.scene.clone(true);
          clone.scale.setScalar(0.82);
          clone.position.y = -0.22;
          stationGroups[meta.id].add(clone);
        });
      },
      undefined,
      () => {},
    );

    // Station 1: Registry Vault Monolith Towers (up to 6 compact prism bars)
    const registryBars: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2;
      const bar = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.55, 0.18),
        new THREE.MeshStandardMaterial({
          color: 0xf5b971,
          emissive: 0xd99242,
          emissiveIntensity: 0.45,
          metalness: 0.35,
          roughness: 0.3,
        }),
      );
      bar.position.set(Math.cos(angle) * 0.42, 0.15, Math.sin(angle) * 0.42);
      stationGroups.registry.add(bar);
      registryBars.push(bar);
    }

    // Station 2: Discovery Arena (floating bid cards + tiered bars)
    const auctionCards: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const card = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 0.08, 0.28),
        new THREE.MeshStandardMaterial({
          color: 0xf5b971,
          emissive: 0xf5b971,
          emissiveIntensity: 0.35,
          transparent: true,
          opacity: 0.85,
          roughness: 0.2,
        }),
      );
      card.position.set((i - 1.5) * 0.22, 0.25 + i * 0.16, (i % 2 === 0 ? 1 : -1) * 0.18);
      card.rotation.y = 0.35;
      stationGroups.auctions.add(card);
      auctionCards.push(card);
    }

    // Station 3: Audit DAG Bridge (scout -> verifier -> synthesizer prism triad + shield ring)
    const dagMatAmber = new THREE.MeshStandardMaterial({
      color: 0xf5b971,
      emissive: 0xf5b971,
      emissiveIntensity: 0.65,
    });
    const dagMatJade = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x34d399,
      emissiveIntensity: 0.75,
    });
    const scoutNode = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), dagMatAmber);
    scoutNode.position.set(-0.55, 0.32, 0.2);
    const verifierNode = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), dagMatJade);
    verifierNode.position.set(0.0, 0.56, -0.1);
    const synthNode = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), dagMatAmber.clone());
    synthNode.position.set(0.55, 0.32, 0.2);
    const retryShield = new THREE.Mesh(
      new THREE.TorusGeometry(0.32, 0.025, 8, 28),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.55 }),
    );
    retryShield.rotation.x = Math.PI / 2;
    retryShield.position.set(0, 0.56, -0.1);
    stationGroups.executions.add(scoutNode, verifierNode, synthNode, retryShield);

    // Station 4: Hash-Chained Ledger (stacking crystal blocks)
    const ledgerBlocks: THREE.Mesh[] = [];
    for (let i = 0; i < 5; i++) {
      const blk = new THREE.Mesh(
        new THREE.BoxGeometry(0.52 - i * 0.05, 0.14, 0.52 - i * 0.05),
        new THREE.MeshStandardMaterial({
          color: 0xd99242,
          emissive: 0xf5b971,
          emissiveIntensity: 0.38,
          transparent: true,
          opacity: 0.88,
          metalness: 0.55,
          roughness: 0.22,
        }),
      );
      blk.position.set(0, 0.06 + i * 0.19, 0);
      blk.rotation.y = i * 0.25;
      stationGroups.replay.add(blk);
      ledgerBlocks.push(blk);
    }

    // Bezier Conduits connecting Citadel <-> 4 Stations + animated light packets
    const packetData: { curve: THREE.CatmullRomCurve3; mesh: THREE.Mesh; phase: number }[] = [];
    STATION_META.forEach((meta, idx) => {
      const start = new THREE.Vector3(0, 0.55, 0);
      const mid = new THREE.Vector3(meta.pos[0] * 0.5, 1.05, meta.pos[2] * 0.5);
      const end = new THREE.Vector3(meta.pos[0], 0.28, meta.pos[2]);
      const curve = new THREE.CatmullRomCurve3([start, mid, end]);
      const conduitGeo = new THREE.TubeGeometry(curve, 24, 0.018, 6, false);
      const conduitMat = new THREE.MeshBasicMaterial({
        color: idx === 2 ? 0x34d399 : 0xf5b971,
        transparent: true,
        opacity: 0.42,
      });
      scene.add(new THREE.Mesh(conduitGeo, conduitMat));

      const packet = new THREE.Mesh(
        new THREE.SphereGeometry(0.06, 8, 8),
        new THREE.MeshBasicMaterial({ color: idx === 2 ? 0x34d399 : 0xffddb8 }),
      );
      scene.add(packet);
      packetData.push({ curve, mesh: packet, phase: idx * 0.25 });
    });

    // Raycaster & Mouse Parallax
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let hoveredStation: DioramaStationId | null = null;
    let pointerDownPos = { x: 0, y: 0 };

    const getStationFromEvent = (ev: PointerEvent): DioramaStationId | null => {
      const rect = dom.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;
      pointerNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(hitMeshes, false);
      return (hits[0]?.object.userData.stationId as DioramaStationId | undefined) ?? null;
    };

    const onPointerMove = (ev: PointerEvent) => {
      hoveredStation = getStationFromEvent(ev);
      dom.style.cursor = hoveredStation ? "pointer" : "grab";
    };
    const onPointerDown = (ev: PointerEvent) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY };
    };
    const onPointerUp = (ev: PointerEvent) => {
      const dist = Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y);
      if (dist < 6) {
        const hit = getStationFromEvent(ev);
        if (hit) propsRef.current.onSelectStation?.(hit);
      }
    };

    dom.addEventListener("pointermove", onPointerMove);
    dom.addEventListener("pointerdown", onPointerDown);
    dom.addEventListener("pointerup", onPointerUp);

    const onResize = () => {
      if (!renderer || disposed) return;
      const w = Math.max(container.clientWidth || 640, 320);
      camera.aspect = w / height;
      camera.updateProjectionMatrix();
      renderer.setSize(w, height);
    };
    window.addEventListener("resize", onResize);

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      setContextLost(true);
      if (rafId) cancelAnimationFrame(rafId);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };
    dom.addEventListener("webglcontextlost", onContextLost);
    dom.addEventListener("webglcontextrestored", onContextRestored);

    const updateTelemetryVisuals = (tSec: number) => {
      const live = propsRef.current;
      const standby = !live.connected;
      const isFrozen = live.frozen;
      const hasAlert =
        isFrozen ||
        live.agents.some((a) => a.status === "QUARANTINED" || a.status === "REVOKED") ||
        live.tasks.some((tk) => tk.status === "FAILED");

      // Core color & pulse tied to live frozen/standby telemetry
      coreLight.color.setHex(isFrozen ? 0xf87171 : standby ? 0xd99242 : 0xf5b971);
      coreLight.intensity = standby ? 1.55 + Math.sin(tSec * 1.4) * 0.35 : 2.25;

      const outerMat = haloOuter.material as THREE.MeshStandardMaterial;
      outerMat.emissive.setHex(isFrozen ? 0xf87171 : 0xd99242);

      // Update Registry bars from live agent lifecycles
      registryBars.forEach((bar, idx) => {
        const ag = live.agents[idx];
        const m = bar.material as THREE.MeshStandardMaterial;
        if (!ag || standby) {
          bar.scale.y = 0.6 + 0.15 * Math.sin(tSec * 1.2 + idx);
          m.color.setHex(0xd99242);
          m.emissive.setHex(0xd99242);
        } else {
          const targetH = Math.min(2.2, Math.max(0.45, 0.6 + ag.reputation / 7000));
          bar.scale.y = targetH;
          if (ag.status === "REVOKED" || ag.status === "QUARANTINED") {
            m.color.setHex(0xf87171);
            m.emissive.setHex(0xf87171);
          } else if (ag.status === "PROBATION") {
            m.color.setHex(0xfbbf24);
            m.emissive.setHex(0xfbbf24);
          } else {
            m.color.setHex(0x34d399);
            m.emissive.setHex(0x34d399);
          }
        }
      });

      // Retry / Canary failure ring pulse on Audit DAG station
      const shieldMat = retryShield.material as THREE.MeshBasicMaterial;
      shieldMat.color.setHex(isFrozen ? 0xf87171 : hasAlert ? 0xfbbf24 : 0x34d399);
      shieldMat.opacity = hasAlert ? 0.55 + 0.3 * Math.sin(tSec * 4) : 0.3;

      // Subtle hover elevation on hovered station
      STATION_META.forEach((meta) => {
        const g = stationGroups[meta.id];
        const targetY = hoveredStation === meta.id ? 0.16 : 0.0;
        g.position.y += (targetY - g.position.y) * 0.15;
      });

      // Ledger blocks glow intensity bound to active sequence count
      const seq = live.ledgerHead?.sequence_number ?? 0;
      ledgerBlocks.forEach((blk, idx) => {
        const active = !standby && idx <= (seq % 5);
        const bm = blk.material as THREE.MeshStandardMaterial;
        bm.emissive.setHex(active ? 0x34d399 : 0xd99242);
        bm.emissiveIntensity = active ? 0.75 : 0.28;
      });
    };

    updateTelemetryVisuals(0);
    renderer.render(scene, camera);

    if (!prefersReducedMotion) {
      const startMs = performance.now();
      const tick = (nowMs: number) => {
        if (disposed || contextLost) return;
        const t = (nowMs - startMs) * 0.001;

        haloOuter.rotation.z = t * 0.38;
        haloInner.rotation.z = -t * 0.52;
        if (glbCitadel) {
          glbCitadel.rotation.y = t * 0.32;
          citadelPivot.position.y = 0.65 + Math.sin(t * 1.4) * 0.06;
        }

        auctionCards.forEach((card, i) => {
          card.position.y = 0.26 + i * 0.16 + Math.sin(t * 1.8 + i) * 0.035;
        });

        // Traveling light packets along curved Bezier conduits
        const speed = propsRef.current.connected ? 0.34 : 0.16;
        packetData.forEach((pk) => {
          const u = (pk.phase + t * speed) % 1;
          pk.curve.getPointAt(u, pk.mesh.position);
        });

        updateTelemetryVisuals(t);
        controls.update();
        renderer?.render(scene, camera);
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener("resize", onResize);
      dom.removeEventListener("pointermove", onPointerMove);
      dom.removeEventListener("pointerdown", onPointerDown);
      dom.removeEventListener("pointerup", onPointerUp);
      dom.removeEventListener("webglcontextlost", onContextLost);
      dom.removeEventListener("webglcontextrestored", onContextRestored);
      controls.dispose();
      shadowTex.dispose();
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        if (mesh.material) {
          if (Array.isArray(mesh.material)) {
            mesh.material.forEach((m) => m.dispose());
          } else {
            mesh.material.dispose();
          }
        }
      });
      renderer?.dispose();
      container.innerHTML = "";
    };
  }, [compact, contextLost]);

  if (webglFailed || contextLost) {
    return (
      <AegisWorld2DFallback
        connected={connected}
        frozen={frozen}
        agents={agents}
        tasks={tasks}
        events={events}
        ledgerHead={ledgerHead}
        onSelectStation={onSelectStation}
        compact={compact}
        reason={contextLost ? "WebGL context restored fallback" : "2D Isometric Mode"}
      />
    );
  }

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border border-[rgba(255,232,198,0.12)] bg-[#141210]/65 shadow-inner ${
        compact ? "h-[168px]" : "h-[330px]"
      }`}
    >
      <div ref={mountRef} data-testid="aegis-world-webgl" className="h-full w-full" />
      <WorldHudOverlay
        connected={connected}
        frozen={frozen}
        agents={agents}
        tasks={tasks}
        events={events}
        ledgerHead={ledgerHead}
        onSelectStation={onSelectStation}
        compact={compact}
        modeLabel="3D Isometric WebGL · Drag to Orbit"
      />
    </div>
  );
}

export function AegisMeshWorld3D(props: AegisMeshWorld3DProps) {
  const [mounted, setMounted] = useState(false);
  const [webglSupported, setWebglSupported] = useState(false);

  useEffect(() => {
    setMounted(true);
    setWebglSupported(!props.forceFallback && detectWebGLSupport());
  }, [props.forceFallback]);

  const fallback = (
    <AegisWorld2DFallback
      {...props}
      reason={props.forceFallback ? "Reduced / Fallback Mode" : "2D Isometric Mode"}
    />
  );

  if (!mounted || props.forceFallback || !webglSupported) {
    return fallback;
  }

  return (
    <World3DErrorBoundary fallback={fallback}>
      <AegisMeshWorld3DCanvas {...props} />
    </World3DErrorBoundary>
  );
}

export function MiniDioramaToggle({
  enabled,
  onToggle,
}: {
  enabled: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[11px] transition ${
        enabled
          ? "border-[#f5b971]/55 bg-[#f5b971]/15 text-[#ffddb8]"
          : "border-[rgba(255,232,198,0.12)] bg-[#141210]/70 text-[#9f8e7e] hover:text-[#e8e1dd]"
      }`}
    >
      <Cpu className="h-3.5 w-3.5" />
      {enabled ? "Mini 3D: On" : "Mini 3D: Off"}
    </button>
  );
}

