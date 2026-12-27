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
  reason = "Static vector shield",
  size = "sm",
}: {
  frozen?: boolean;
  connected?: boolean;
  reason?: string;
  size?: "sm" | "md";
}) {
  const dim = size === "md" ? 60 : 42;
  const strokePrimary = frozen ? "#f87171" : connected ? "#f5b971" : "#d99242";
  const strokeSecondary = frozen ? "#fbbf24" : connected ? "#34d399" : "#9f8e7e";
  return (
    <div
      data-testid="aegis-core-fallback"
      aria-label={`Aegis Core emblem fallback (${reason})`}
      title={`AegisMesh Trust Core (${reason})`}
      className="relative flex shrink-0 items-center justify-center rounded-xl border border-[rgba(255,232,198,0.14)] bg-[#141210]/85 shadow-inner"
      style={{ width: dim, height: dim }}
    >
      <svg
        width={dim - 10}
        height={dim - 10}
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <polygon
          points="24,4 41,14 41,34 24,44 7,34 7,14"
          stroke={strokePrimary}
          strokeWidth="1.75"
          fill="#1d1b19"
        />
        <ellipse
          cx="24"
          cy="24"
          rx="16"
          ry="7.5"
          transform="rotate(-28 24 24)"
          stroke={strokeSecondary}
          strokeWidth="1.25"
          strokeOpacity="0.85"
        />
        <polygon
          points="24,13 33,24 24,35 15,24"
          fill={strokePrimary}
          fillOpacity="0.24"
          stroke={strokePrimary}
          strokeWidth="1.5"
        />
        <circle cx="37" cy="17" r="2.2" fill={strokeSecondary} />
        <circle cx="11" cy="31" r="2.2" fill={strokeSecondary} />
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
    // Graceful degradation handled cleanly via static fallback UI.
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

  const dim = size === "md" ? 60 : 42;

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
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 30);
    camera.position.set(0, 0.18, 4.2);

    const ambient = new THREE.AmbientLight(0xffddb8, 1.05);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(frozen ? 0xf87171 : 0xf5b971, 2.4);
    keyLight.position.set(3.2, 4.0, 4.5);
    scene.add(keyLight);

    const rimLight = new THREE.PointLight(connected && !frozen ? 0x34d399 : 0xfbbf24, 1.7, 12);
    rimLight.position.set(-2.6, -2.2, 2.4);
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
    dom.setAttribute("aria-label", "AegisMesh 3D Citadel Emblem");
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
        loadedGroup.rotation.set(0.28, -0.35, 0.05);
        scene.add(loadedGroup);
        renderer?.render(scene, camera);

        if (!prefersReducedMotion) {
          let last = performance.now();
          const tick = (now: number) => {
            if (disposed || contextLost) return;
            const dt = Math.min(0.05, (now - last) / 1000);
            last = now;
            if (loadedGroup) {
              loadedGroup.rotation.y += dt * (frozen ? 0.18 : 0.48);
              loadedGroup.rotation.x = 0.26 + Math.sin(now * 0.0011) * 0.05;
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
      className={`relative shrink-0 overflow-hidden rounded-xl border border-[rgba(255,232,198,0.14)] bg-[#141210]/85 ${className}`}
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
