"use client";

import { Component, type ReactNode, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export interface AegisCoreCanvasProps {
  frozen?: boolean;
  connected?: boolean;
  size?: "sm" | "md";
  forceFallback?: boolean;
  className?: string;
}

export function detectWebGLSupport(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return false;
  }
  if (
    typeof WebGL2RenderingContext === "undefined" &&
    typeof WebGLRenderingContext === "undefined"
  ) {
    return false;
  }
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    return Boolean(gl);
  } catch {
    return false;
  }
}

export function AegisCoreFallback({
  frozen = false,
  connected = true,
  reason = "Static hardware shield",
  size = "sm",
}: {
  frozen?: boolean;
  connected?: boolean;
  reason?: string;
  size?: "sm" | "md";
}) {
  const dim = size === "md" ? 58 : 42;
  const chassisGold = frozen ? "#EF4444" : "#C7A978";
  const statusLed = frozen ? "#EF4444" : connected ? "#34D399" : "#F59E0B";
  return (
    <div
      data-testid="aegis-core-fallback"
      aria-label={`Aegis Core emblem fallback (${reason})`}
      title={`AegisMesh Instrument Crest (${reason})`}
      className="relative flex shrink-0 items-center justify-center rounded-lg border border-[#C7A978]/35 bg-[#0B0D10]"
      style={{ width: dim, height: dim }}
    >
      <svg
        width={dim - 10}
        height={dim - 10}
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <rect
          x="5"
          y="7"
          width="38"
          height="34"
          rx="5"
          fill="#171B20"
          stroke={chassisGold}
          strokeWidth="1.75"
        />
        {/* 3 Vertical Agent Blades: Scout | Verifier | Synthesizer */}
        <rect x="11" y="14" width="6" height="20" rx="1.5" fill="#0B0D10" stroke={chassisGold} strokeWidth="1" />
        <rect x="21" y="12" width="6" height="22" rx="1.5" fill="#0B0D10" stroke={chassisGold} strokeWidth="1" />
        <rect x="31" y="14" width="6" height="20" rx="1.5" fill="#0B0D10" stroke={chassisGold} strokeWidth="1" />
        <rect x="13" y="17" width="2" height="12" rx="1" fill="#C7A978" />
        <rect x="23" y="15" width="2" height="15" rx="1" fill={statusLed} />
        <rect x="33" y="17" width="2" height="12" rx="1" fill="#C7A978" />
      </svg>
    </div>
  );
}

interface ErrorBoundaryProps {
  frozen?: boolean;
  connected?: boolean;
  size?: "sm" | "md";
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class AegisCoreErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch() {
    // Recover seamlessly with vector hardware crest.
  }

  render() {
    if (this.state.hasError) {
      return (
        <AegisCoreFallback
          frozen={this.props.frozen}
          connected={this.props.connected}
          size={this.props.size}
          reason="Error boundary recovery"
        />
      );
    }
    return this.props.children;
  }
}

function AegisCoreWebGLCanvas({
  frozen = false,
  connected = true,
  size = "sm",
  className = "",
}: Omit<AegisCoreCanvasProps, "forceFallback">) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const dim = size === "md" ? 58 : 42;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let disposed = false;
    let rafId = 0;
    let renderer: THREE.WebGLRenderer | null = null;
    let loadedGroup: THREE.Object3D | null = null;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 30);
    camera.position.set(0.3, 1.8, 3.6);
    camera.lookAt(0, 0.05, 0);

    const ambient = new THREE.AmbientLight(0xeef2f6, 1.1);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(frozen ? 0xef4444 : 0xe4c491, 2.6);
    keyLight.position.set(3.2, 4.2, 4.0);
    scene.add(keyLight);

    const rimLight = new THREE.PointLight(connected && !frozen ? 0x34d399 : 0xf59e0b, 1.4, 10);
    rimLight.position.set(-2.4, -1.6, 2.4);
    scene.add(rimLight);

    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "low-power",
      });
    } catch {
      setLoadFailed(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(dim, dim);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const dom = renderer.domElement;
    dom.style.width = `${dim}px`;
    dom.style.height = `${dim}px`;
    dom.setAttribute("aria-label", "AegisMesh 3D Cartridge Emblem");
    container.innerHTML = "";
    container.appendChild(dom);

    const handleLost = (ev: Event) => {
      ev.preventDefault();
      setContextLost(true);
      if (rafId) cancelAnimationFrame(rafId);
    };
    const handleRestored = () => {
      setContextLost(false);
    };
    dom.addEventListener("webglcontextlost", handleLost);
    dom.addEventListener("webglcontextrestored", handleRestored);

    const loader = new GLTFLoader();
    loader.load(
      "/assets/aegis_core.glb",
      (gltf) => {
        if (disposed) return;
        loadedGroup = gltf.scene;
        loadedGroup.rotation.set(0.15, -0.35, 0);
        scene.add(loadedGroup);
        renderer?.render(scene, camera);

        if (!prefersReducedMotion) {
          const start = performance.now();
          const tick = (now: number) => {
            if (disposed || contextLost) return;
            const t = (now - start) * 0.001;
            if (loadedGroup) {
              loadedGroup.rotation.y = Math.sin(t * 0.7) * 0.38 - 0.15;
            }
            renderer?.render(scene, camera);
            rafId = requestAnimationFrame(tick);
          };
          rafId = requestAnimationFrame(tick);
        }
      },
      undefined,
      () => {
        if (!disposed) {
          setLoadFailed(true);
        }
      },
    );

    return () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      dom.removeEventListener("webglcontextlost", handleLost);
      dom.removeEventListener("webglcontextrestored", handleRestored);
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
  }, [connected, contextLost, dim, frozen]);

  if (loadFailed || contextLost) {
    return (
      <AegisCoreFallback
        frozen={frozen}
        connected={connected}
        size={size}
        reason={contextLost ? "WebGL context lost" : "GLB unavailable"}
      />
    );
  }

  return (
    <div
      ref={containerRef}
      data-testid="aegis-core-webgl"
      className={`relative shrink-0 overflow-hidden rounded-lg border border-[#C7A978]/35 bg-[#0B0D10] ${className}`}
      style={{ width: dim, height: dim }}
    />
  );
}

export function AegisCoreCanvas({
  frozen = false,
  connected = true,
  size = "sm",
  forceFallback = false,
  className = "",
}: AegisCoreCanvasProps) {
  const [webglReady, setWebglReady] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    setWebglReady(!forceFallback && detectWebGLSupport());
  }, [forceFallback]);

  if (!mounted || forceFallback || !webglReady) {
    return (
      <AegisCoreFallback
        frozen={frozen}
        connected={connected}
        size={size}
        reason={forceFallback ? "Fallback forced" : "WebGL unavailable"}
      />
    );
  }

  return (
    <AegisCoreErrorBoundary frozen={frozen} connected={connected} size={size}>
      <AegisCoreWebGLCanvas
        frozen={frozen}
        connected={connected}
        size={size}
        className={className}
      />
    </AegisCoreErrorBoundary>
  );
}
