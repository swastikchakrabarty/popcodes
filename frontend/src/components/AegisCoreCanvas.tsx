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
  reason = "Static hardware crest",
  size = "sm",
}: {
  frozen?: boolean;
  connected?: boolean;
  reason?: string;
  size?: "sm" | "md";
}) {
  const dim = size === "md" ? 56 : 42;
  const chassisGold = frozen ? "#EF4444" : "#C7A978";
  const statusLed = frozen ? "#EF4444" : connected ? "#34D399" : "#F59E0B";
  return (
    <div
      data-testid="aegis-core-fallback"
      aria-label={`Aegis Core emblem fallback (${reason})`}
      title="AegisMesh Hardware Security Crest"
      className="relative flex shrink-0 items-center justify-center rounded-lg border border-[#C7A978]/45 bg-[#0B0D10] shadow-[inset_0_2px_6px_rgba(0,0,0,0.85)]"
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
          y="5"
          width="38"
          height="38"
          rx="6"
          fill="#17191C"
          stroke={chassisGold}
          strokeWidth="2.2"
        />
        <rect
          x="13"
          y="13"
          width="22"
          height="22"
          rx="3"
          fill="#0B0D10"
          stroke="#DFC38F"
          strokeWidth="1.8"
        />
        <rect x="20" y="20" width="8" height="8" rx="1.5" fill={statusLed} />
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
    // Recover seamlessly with static vector crest.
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

/**
 * Renders the static Blender-exported brushed champagne-gold & jade security crest GLB once
 * with zero continuous animation frames or runtime GPU polling.
 */
function AegisCoreWebGLCanvas({
  frozen = false,
  connected = true,
  size = "sm",
  className = "",
}: Omit<AegisCoreCanvasProps, "forceFallback">) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const dim = size === "md" ? 56 : 42;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;
    let renderer: THREE.WebGLRenderer | null = null;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 30);
    camera.position.set(0.32, 0.25, 2.55);
    camera.lookAt(0, 0, 0);

    const ambient = new THREE.AmbientLight(0xeef2f6, 1.0);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(frozen ? 0xef4444 : 0xdfc38f, 2.8);
    keyLight.position.set(-2.0, 2.6, 3.0);
    scene.add(keyLight);

    const rimLight = new THREE.PointLight(connected && !frozen ? 0x34d399 : 0xf59e0b, 1.2, 8);
    rimLight.position.set(2.0, -1.2, 2.2);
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
    dom.setAttribute("aria-label", "AegisMesh Static 3D Hardware Crest");
    container.innerHTML = "";
    container.appendChild(dom);

    const handleLost = (ev: Event) => {
      ev.preventDefault();
      setContextLost(true);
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
        const crest = gltf.scene;
        crest.rotation.set(0.08, -0.18, 0);
        scene.add(crest);
        renderer?.render(scene, camera);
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
      className={`relative shrink-0 overflow-hidden rounded-lg border border-[#C7A978]/45 bg-[#0B0D10] ${className}`}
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
