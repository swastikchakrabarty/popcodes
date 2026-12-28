"use client";

import { Cpu, Database, GitBranch, Layers, Scale, Shield, Wifi, WifiOff } from "lucide-react";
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
  baySubtitle: string;
  pos: [number, number, number];
}[] = [
  {
    id: "registry",
    label: "Registry",
    baySubtitle: "Agent Identities",
    pos: [-3.35, 0.0, -2.25],
  },
  {
    id: "auctions",
    label: "Discovery",
    baySubtitle: "Ranked Bids",
    pos: [3.35, 0.0, -2.25],
  },
  {
    id: "executions",
    label: "Audit",
    baySubtitle: "Scout -> Synth",
    pos: [-3.35, 0.0, 2.25],
  },
  {
    id: "replay",
    label: "Ledger",
    baySubtitle: "Hash Modules",
    pos: [3.35, 0.0, 2.25],
  },
];

function createSoftShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
    grad.addColorStop(0, "rgba(0, 0, 0, 0.65)");
    grad.addColorStop(0.55, "rgba(0, 0, 0, 0.22)");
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
  modeToggle,
  reason = "2D Schematic Mode",
}: AegisMeshWorld3DProps & { modeToggle?: ReactNode; reason?: string }) {
  const hasQuarantineOrFailure =
    frozen ||
    agents.some((a) => a.status === "QUARANTINED" || a.status === "REVOKED") ||
    tasks.some((t) => t.status === "FAILED");

  const brassStroke = frozen ? "#EF4444" : "#C7A978";
  const jadeStroke = hasQuarantineOrFailure ? "#F59E0B" : "#34D399";

  return (
    <div
      data-testid="aegis-world-fallback"
      aria-label={`AegisMesh Hardware Apparatus (${reason})`}
      className={`aegis-bay relative overflow-hidden ${
        compact ? "h-[176px]" : "h-[360px]"
      }`}
    >
      {/* Straight-on isometric brushed champagne chassis + 3-blade bay + 4 perimeter stations */}
      <svg
        viewBox="0 0 880 350"
        preserveAspectRatio="xMidYMid meet"
        className="h-full w-full"
      >
        <defs>
          <radialGradient id="hardwareHalo" cx="50%" cy="48%" r="48%">
            <stop offset="0%" stopColor={brassStroke} stopOpacity="0.14" />
            <stop offset="70%" stopColor="#171B20" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#0B0D10" stopOpacity="0" />
          </radialGradient>
        </defs>

        <rect width="880" height="350" fill="url(#hardwareHalo)" />

        {/* Metallic calibration arcs */}
        <ellipse
          cx="440"
          cy="168"
          rx="290"
          ry="98"
          fill="none"
          stroke={brassStroke}
          strokeOpacity="0.24"
          strokeDasharray="5 5"
        />
        <ellipse
          cx="440"
          cy="168"
          rx="168"
          ry="58"
          fill="none"
          stroke={jadeStroke}
          strokeOpacity="0.22"
        />

        {/* Curved luminous fiber-optic pathways */}
        <path
          d="M 440 168 Q 315 104 206 82"
          fill="none"
          stroke={brassStroke}
          strokeWidth="2"
          strokeOpacity="0.72"
        />
        <path
          d="M 440 168 Q 565 104 674 82"
          fill="none"
          stroke="#C7A978"
          strokeWidth="2"
          strokeOpacity="0.72"
        />
        <path
          d="M 440 168 Q 315 230 206 248"
          fill="none"
          stroke={jadeStroke}
          strokeWidth="2.2"
          strokeOpacity="0.78"
        />
        <path
          d="M 440 168 Q 565 230 674 248"
          fill="none"
          stroke="#C7A978"
          strokeWidth="2"
          strokeOpacity="0.72"
        />

        {/* Dock 1: Registry */}
        <g transform="translate(206, 82)">
          <polygon
            points="0,-24 46,0 0,24 -46,0"
            fill="#171B20"
            stroke="#C7A978"
            strokeWidth="1.5"
          />
          <rect x="-18" y="-20" width="9" height="20" rx="1.5" fill="#34D399" />
          <rect x="-4" y="-28" width="9" height="28" rx="1.5" fill="#C7A978" />
          <rect x="10" y="-15" width="9" height="15" rx="1.5" fill="#F59E0B" />
        </g>

        {/* Dock 2: Discovery */}
        <g transform="translate(674, 82)">
          <polygon
            points="0,-24 46,0 0,24 -46,0"
            fill="#171B20"
            stroke="#C7A978"
            strokeWidth="1.5"
          />
          <rect x="-17" y="-24" width="8" height="24" rx="1.5" fill="#C7A978" />
          <rect x="-4" y="-17" width="8" height="17" rx="1.5" fill="#34D399" />
          <rect x="9" y="-11" width="8" height="11" rx="1.5" fill="#E4C491" />
        </g>

        {/* Dock 3: Audit */}
        <g transform="translate(206, 248)">
          <polygon
            points="0,-24 46,0 0,24 -46,0"
            fill="#171B20"
            stroke={jadeStroke}
            strokeWidth="1.5"
          />
          <circle cx="-18" cy="-4" r="5" fill="#C7A978" />
          <circle cx="0" cy="-12" r="6" fill={jadeStroke} />
          <circle cx="18" cy="-4" r="5" fill="#C7A978" />
        </g>

        {/* Dock 4: Ledger Modules */}
        <g transform="translate(674, 248)">
          <polygon
            points="0,-24 46,0 0,24 -46,0"
            fill="#171B20"
            stroke="#C7A978"
            strokeWidth="1.5"
          />
          <rect x="-16" y="-12" width="32" height="7" rx="1" fill="#0B0D10" stroke="#C7A978" strokeWidth="1" />
          <rect x="-14" y="-22" width="28" height="7" rx="1" fill="#0B0D10" stroke="#34D399" strokeWidth="1" />
        </g>

        {/* Central Citadel Chassis with 3 Vertical Cartridges: Scout | Verifier | Synthesizer */}
        <g transform="translate(440, 168)">
          <rect
            x="-66"
            y="-48"
            width="132"
            height="92"
            rx="10"
            fill="#0B0D10"
            stroke={brassStroke}
            strokeWidth="2.4"
          />
          <rect
            x="-46"
            y="-34"
            width="24"
            height="56"
            rx="3"
            fill="#171B20"
            stroke="#C7A978"
            strokeWidth="1.2"
          />
          <rect x="-37" y="-26" width="6" height="36" rx="1" fill="#C7A978" />
          <text x="-34" y="34" textAnchor="middle" fill="#9AA4B2" fontSize="8" fontFamily="monospace">
            SCOUT
          </text>

          <rect
            x="-12"
            y="-38"
            width="24"
            height="60"
            rx="3"
            fill="#171B20"
            stroke={jadeStroke}
            strokeWidth="1.4"
          />
          <rect x="-3" y="-30" width="6" height="40" rx="1" fill={jadeStroke} />
          <text x="0" y="34" textAnchor="middle" fill="#EEF2F6" fontSize="8" fontFamily="monospace">
            VERIF
          </text>

          <rect
            x="22"
            y="-34"
            width="24"
            height="56"
            rx="3"
            fill="#171B20"
            stroke="#C7A978"
            strokeWidth="1.2"
          />
          <rect x="31" y="-26" width="6" height="36" rx="1" fill="#C7A978" />
          <text x="34" y="34" textAnchor="middle" fill="#9AA4B2" fontSize="8" fontFamily="monospace">
            SYNTH
          </text>
        </g>
      </svg>

      <WorldHudOverlay
        connected={connected}
        frozen={frozen}
        agents={agents}
        tasks={tasks}
        events={events}
        ledgerHead={ledgerHead}
        onSelectStation={onSelectStation}
        compact={compact}
        modeToggle={modeToggle}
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
  modeToggle,
  modeLabel,
}: AegisMeshWorld3DProps & { modeToggle?: ReactNode; modeLabel?: string }) {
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
      <div className="pointer-events-none absolute inset-x-3.5 top-3 flex flex-wrap items-center justify-between gap-2">
        <div className="pointer-events-auto flex flex-wrap items-center gap-2">
          <span
            data-testid="world-uplink-pill"
            className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-xs font-medium ${
              frozen
                ? "border-[#EF4444]/60 bg-[#93000A]/40 text-[#FFB4AB]"
                : connected
                  ? "border-[#34D399]/45 bg-[#0B0D10]/90 text-[#34D399]"
                  : "border-[#F59E0B]/45 bg-[#0B0D10]/90 text-[#F59E0B]"
            }`}
          >
            {connected ? (
              <Wifi className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <WifiOff className="h-3.5 w-3.5 shrink-0 text-[#F59E0B]" />
            )}
            {frozen
              ? "Citadel: Frozen (423)"
              : connected
                ? "Uplink: Live Mesh"
                : "Uplink: Offline"}
          </span>

          {modeLabel && (
            <span className="hidden rounded border border-[#EEF2F6]/10 bg-[#0B0D10]/85 px-2.5 py-1 font-mono text-xs text-[#9AA4B2] sm:inline-flex">
              {modeLabel}
            </span>
          )}
        </div>

        <div className="pointer-events-auto">{modeToggle}</div>
      </div>

      {!compact && (
        <div className="absolute inset-x-3.5 bottom-3">
          <div className="grid w-full grid-cols-2 gap-2.5 sm:grid-cols-4">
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
                  className="group flex items-center justify-between gap-2 rounded-lg border border-[#C7A978]/30 bg-[#0B0D10]/90 px-3 py-2 text-left transition duration-150 hover:border-[#E4C491] hover:bg-[#1F242B]"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0 text-[#C7A978] transition-transform group-hover:scale-105" />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[#EEF2F6]">{st.label}</p>
                      <p className="truncate font-mono text-xs text-[#9AA4B2]">{counts[st.id]}</p>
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
    // Fallback rendered cleanly.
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
  modeToggle,
}: AegisMeshWorld3DProps & { modeToggle?: ReactNode }) {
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

    const width = Math.max(container.clientWidth || 720, 320);
    const height = compact ? 176 : 360;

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
    dom.setAttribute("aria-label", "Interactive 3D Champagne Hardware Network Bay");
    container.innerHTML = "";
    container.appendChild(dom);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, width / height, 0.1, 60);
    camera.position.set(0.0, 5.4, 9.2);

    const controls = new OrbitControls(camera, dom);
    controls.enablePan = false;
    controls.enableZoom = false;
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.minPolarAngle = 0.48;
    controls.maxPolarAngle = 1.12;
    controls.target.set(0, 0.18, 0);
    controls.update();

    // Directional champagne key light + cool jade rim light
    const ambient = new THREE.AmbientLight(0xeef2f6, 0.72);
    scene.add(ambient);

    const champagneKey = new THREE.DirectionalLight(0xe4c491, 2.5);
    champagneKey.position.set(5.5, 8.2, 6.2);
    scene.add(champagneKey);

    const jadeRim = new THREE.DirectionalLight(0x34d399, 1.15);
    jadeRim.position.set(-6.0, 3.2, -5.0);
    scene.add(jadeRim);

    const bayGlow = new THREE.PointLight(0xc7a978, 1.9, 10);
    bayGlow.position.set(0, 1.2, 0.6);
    scene.add(bayGlow);

    // Procedural contact shadow + metallic calibration perimeter rings
    const shadowTex = createSoftShadowTexture();
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(11.4, 11.4),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -0.34;
    scene.add(shadowPlane);

    const buildCalibrationRing = (radius: number, colorHex: number, opacity: number) => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < 64; i++) {
        const a = (i / 64) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * radius, -0.32, Math.sin(a) * radius));
      }
      return new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity }),
      );
    };
    scene.add(buildCalibrationRing(2.25, 0xc7a978, 0.28));
    scene.add(buildCalibrationRing(4.05, 0x34d399, 0.16));

    // Central Citadel Hardware + Brushed Gold Perimeter Halo
    const citadelPivot = new THREE.Group();
    citadelPivot.position.set(0, 0.42, 0);
    scene.add(citadelPivot);

    const haloRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.48, 0.022, 8, 56),
      new THREE.MeshStandardMaterial({
        color: 0xc7a978,
        emissive: 0xc7a978,
        emissiveIntensity: 0.35,
        metalness: 0.92,
        roughness: 0.22,
      }),
    );
    haloRing.rotation.x = Math.PI / 2;
    haloRing.position.y = -0.38;
    citadelPivot.add(haloRing);

    const loader = new GLTFLoader();
    loader.load(
      "/assets/aegis_core.glb",
      (gltf) => {
        if (disposed) return;
        const chassis = gltf.scene;
        chassis.scale.setScalar(1.05);
        citadelPivot.add(chassis);
      },
      undefined,
      () => {},
    );

    // 4 Beveled Hardware Docks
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

      const hit = new THREE.Mesh(
        new THREE.CylinderGeometry(1.18, 1.18, 1.5, 12),
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      hit.position.y = 0.48;
      hit.userData.stationId = meta.id;
      grp.add(hit);
      hitMeshes.push(hit);
    });

    loader.load(
      "/assets/station_pedestal.glb",
      (gltf) => {
        if (disposed) return;
        STATION_META.forEach((meta) => {
          const dock = gltf.scene.clone(true);
          dock.scale.setScalar(0.84);
          dock.position.y = -0.20;
          stationGroups[meta.id].add(dock);
        });
      },
      undefined,
      () => {},
    );

    // Registry Monolith Towers (by live agent lifecycle)
    const registryBars: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const bar = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.56, 0.18),
        new THREE.MeshStandardMaterial({
          color: 0xc7a978,
          emissive: 0xc7a978,
          emissiveIntensity: 0.35,
          metalness: 0.55,
          roughness: 0.3,
        }),
      );
      bar.position.set(Math.cos(a) * 0.44, 0.16, Math.sin(a) * 0.44);
      stationGroups.registry.add(bar);
      registryBars.push(bar);
    }

    // Discovery Floating Bid Cards
    const bidCards: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const card = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 0.08, 0.28),
        new THREE.MeshStandardMaterial({
          color: 0xc7a978,
          emissive: 0xc7a978,
          emissiveIntensity: 0.3,
          metalness: 0.8,
          roughness: 0.24,
        }),
      );
      card.position.set((i - 1.5) * 0.2, 0.22 + i * 0.16, (i % 2 === 0 ? 1 : -1) * 0.18);
      card.rotation.y = 0.28;
      stationGroups.auctions.add(card);
      bidCards.push(card);
    }

    // Audit Station: Scout -> Verifier -> Synthesizer Prisms + Shield Ring
    const scoutNode = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.16, 0),
      new THREE.MeshStandardMaterial({ color: 0xc7a978, emissive: 0xc7a978, emissiveIntensity: 0.5 }),
    );
    scoutNode.position.set(-0.52, 0.32, 0.18);
    const verifierNode = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.20, 0),
      new THREE.MeshStandardMaterial({ color: 0x34d399, emissive: 0x34d399, emissiveIntensity: 0.65 }),
    );
    verifierNode.position.set(0.0, 0.54, -0.1);
    const synthNode = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.16, 0),
      new THREE.MeshStandardMaterial({ color: 0xc7a978, emissive: 0xc7a978, emissiveIntensity: 0.5 }),
    );
    synthNode.position.set(0.52, 0.32, 0.18);
    const attackShield = new THREE.Mesh(
      new THREE.TorusGeometry(0.32, 0.025, 8, 28),
      new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.45 }),
    );
    attackShield.rotation.x = Math.PI / 2;
    attackShield.position.set(0.0, 0.54, -0.1);
    stationGroups.executions.add(scoutNode, verifierNode, synthNode, attackShield);

    // Ledger Stack Modules (using baked ledger_module.glb or fallback slabs)
    const ledgerBlocks: THREE.Object3D[] = [];
    loader.load(
      "/assets/ledger_module.glb",
      (gltf) => {
        if (disposed) return;
        for (let i = 0; i < 4; i++) {
          const blk = gltf.scene.clone(true);
          blk.position.set(0, 0.06 + i * 0.21, 0);
          blk.rotation.y = (i % 2) * 0.18;
          stationGroups.replay.add(blk);
          ledgerBlocks.push(blk);
        }
      },
      undefined,
      () => {},
    );

    // Curved Luminous Brushed-Gold / Jade Conduits + Fiber Optic Pulses
    const pulses: { curve: THREE.CatmullRomCurve3; mesh: THREE.Mesh; phase: number }[] = [];
    STATION_META.forEach((meta, idx) => {
      const start = new THREE.Vector3(meta.pos[0] * 0.2, 0.25, meta.pos[2] * 0.2);
      const mid = new THREE.Vector3(meta.pos[0] * 0.52, 0.92, meta.pos[2] * 0.52);
      const end = new THREE.Vector3(meta.pos[0], 0.2, meta.pos[2]);
      const curve = new THREE.CatmullRomCurve3([start, mid, end]);
      scene.add(
        new THREE.Mesh(
          new THREE.TubeGeometry(curve, 24, 0.018, 6, false),
          new THREE.MeshBasicMaterial({
            color: idx === 2 ? 0x34d399 : 0xc7a978,
            transparent: true,
            opacity: 0.48,
          }),
        ),
      );
      const pulse = new THREE.Mesh(
        new THREE.SphereGeometry(0.055, 8, 8),
        new THREE.MeshBasicMaterial({ color: idx === 2 ? 0x34d399 : 0xffdea9 }),
      );
      scene.add(pulse);
      pulses.push({ curve, mesh: pulse, phase: idx * 0.25 });
    });

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let hoveredStation: DioramaStationId | null = null;
    let pointerDownPos = { x: 0, y: 0 };

    const getStation = (ev: PointerEvent): DioramaStationId | null => {
      const rect = dom.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;
      pointerNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(hitMeshes, false);
      return (hits[0]?.object.userData.stationId as DioramaStationId | undefined) ?? null;
    };

    const onPointerMove = (ev: PointerEvent) => {
      hoveredStation = getStation(ev);
      dom.style.cursor = hoveredStation ? "pointer" : "grab";
    };
    const onPointerDown = (ev: PointerEvent) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY };
    };
    const onPointerUp = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y) < 6) {
        const hit = getStation(ev);
        if (hit) propsRef.current.onSelectStation?.(hit);
      }
    };

    dom.addEventListener("pointermove", onPointerMove);
    dom.addEventListener("pointerdown", onPointerDown);
    dom.addEventListener("pointerup", onPointerUp);

    const onResize = () => {
      if (!renderer || disposed) return;
      const w = Math.max(container.clientWidth || 720, 320);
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

    const syncTelemetry = (t: number) => {
      const live = propsRef.current;
      const standby = !live.connected;
      const isFrozen = live.frozen;
      const hasAttack =
        isFrozen ||
        live.agents.some((a) => a.status === "QUARANTINED" || a.status === "REVOKED") ||
        live.tasks.some((tk) => tk.status === "FAILED");

      bayGlow.color.setHex(isFrozen ? 0xef4444 : standby ? 0xf59e0b : 0xc7a978);
      bayGlow.intensity = standby ? 1.3 + 0.3 * Math.sin(t * 1.4) : 2.0;

      const haloMat = haloRing.material as THREE.MeshStandardMaterial;
      haloMat.emissive.setHex(isFrozen ? 0xef4444 : 0xc7a978);

      registryBars.forEach((bar, idx) => {
        const ag = live.agents[idx];
        const m = bar.material as THREE.MeshStandardMaterial;
        if (!ag || standby) {
          bar.scale.y = 0.62 + 0.14 * Math.sin(t * 1.1 + idx);
          m.color.setHex(0xc7a978);
          m.emissive.setHex(0xc7a978);
        } else {
          bar.scale.y = Math.min(2.1, Math.max(0.45, 0.55 + ag.reputation / 7500));
          if (ag.status === "REVOKED" || ag.status === "QUARANTINED") {
            m.color.setHex(0xef4444);
            m.emissive.setHex(0xef4444);
          } else if (ag.status === "PROBATION") {
            m.color.setHex(0xf59e0b);
            m.emissive.setHex(0xf59e0b);
          } else {
            m.color.setHex(0x34d399);
            m.emissive.setHex(0x34d399);
          }
        }
      });

      const shieldMat = attackShield.material as THREE.MeshBasicMaterial;
      shieldMat.color.setHex(isFrozen ? 0xef4444 : hasAttack ? 0xf59e0b : 0x34d399);
      shieldMat.opacity = hasAttack ? 0.5 + 0.3 * Math.sin(t * 3.5) : 0.35;

      STATION_META.forEach((meta) => {
        const grp = stationGroups[meta.id];
        const targetY = hoveredStation === meta.id ? 0.14 : 0.0;
        grp.position.y += (targetY - grp.position.y) * 0.15;
      });
    };

    syncTelemetry(0);
    renderer.render(scene, camera);

    if (!prefersReducedMotion) {
      const startMs = performance.now();
      const tick = (nowMs: number) => {
        if (disposed || contextLost) return;
        const t = (nowMs - startMs) * 0.001;

        haloRing.rotation.z = t * 0.25;
        bidCards.forEach((c, idx) => {
          c.position.y = 0.24 + idx * 0.16 + Math.sin(t * 1.6 + idx) * 0.03;
        });

        const speed = propsRef.current.connected ? 0.32 : 0.15;
        pulses.forEach((p) => {
          const u = (p.phase + t * speed) % 1;
          p.curve.getPointAt(u, p.mesh.position);
        });

        syncTelemetry(t);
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
        modeToggle={modeToggle}
        reason={contextLost ? "WebGL context restored" : "2D Schematic Mode"}
      />
    );
  }

  return (
    <div
      className={`aegis-bay relative overflow-hidden ${
        compact ? "h-[176px]" : "h-[360px]"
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
        modeToggle={modeToggle}
        modeLabel="3D Hardware Apparatus · Drag to Orbit"
      />
    </div>
  );
}

export function AegisMeshWorld3D(props: AegisMeshWorld3DProps) {
  const [mounted, setMounted] = useState(false);
  const [webglSupported, setWebglSupported] = useState(false);
  const [prefer2D, setPrefer2D] = useState(false);

  useEffect(() => {
    setMounted(true);
    setWebglSupported(!props.forceFallback && detectWebGLSupport());
  }, [props.forceFallback]);

  const modeToggle = webglSupported && !props.forceFallback ? (
    <button
      type="button"
      onClick={() => setPrefer2D((p) => !p)}
      className="inline-flex items-center gap-1.5 rounded border border-[#C7A978]/35 bg-[#0B0D10]/90 px-2.5 py-1 font-mono text-xs text-[#E4C491] hover:border-[#E4C491]"
    >
      <Layers className="h-3.5 w-3.5" />
      {prefer2D ? "Switch to 3D" : "2D Schematic"}
    </button>
  ) : null;

  const fallback = (
    <AegisWorld2DFallback
      {...props}
      modeToggle={modeToggle}
      reason={
        prefer2D
          ? "2D Schematic Mode"
          : props.forceFallback
            ? "Fallback Mode"
            : "2D Schematic Mode"
      }
    />
  );

  if (!mounted || props.forceFallback || !webglSupported || prefer2D) {
    return fallback;
  }

  return (
    <World3DErrorBoundary fallback={fallback}>
      <AegisMeshWorld3DCanvas {...props} modeToggle={modeToggle} />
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
      className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-xs transition ${
        enabled
          ? "border-[#C7A978]/60 bg-[#C7A978]/15 text-[#E4C491]"
          : "border-[#EEF2F6]/12 bg-[#0B0D10]/85 text-[#9AA4B2] hover:text-[#EEF2F6]"
      }`}
    >
      <Cpu className="h-3.5 w-3.5" />
      {enabled ? "Mini 3D: On" : "Mini 3D: Off"}
    </button>
  );
}
