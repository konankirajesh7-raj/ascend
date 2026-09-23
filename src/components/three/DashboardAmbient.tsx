'use client';

import { useRef, useMemo } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useVisualPreferences } from '@/lib/hooks/useVisualPreferences';

const randomValue = (seed: number) => {
  const value = Math.sin(seed * 12.9898) * 43758.5453;
  return value - Math.floor(value);
};

function DotGrid({ count = 400 }: { count?: number }) {
  const meshRef = useRef<THREE.Points>(null!);

  const { positions, sizes } = useMemo(() => {
    const cols = Math.floor(Math.sqrt(count));
    const rows = Math.ceil(count / cols);
    const spacing = 1.2;
    const pos = new Float32Array(cols * rows * 3);
    const sz = new Float32Array(cols * rows);

    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const idx = i * rows + j;
        pos[idx * 3] = (i - cols / 2) * spacing;
        pos[idx * 3 + 1] = (j - rows / 2) * spacing;
        pos[idx * 3 + 2] = 0;
        sz[idx] = randomValue(idx) * 0.3 + 0.1;
      }
    }

    return { positions: pos, sizes: sz };
  }, [count]);

  useFrame((state) => {
    if (!meshRef.current) return;
    const t = state.clock.getElapsedTime();
    const posAttr = meshRef.current.geometry.attributes.position;
    const arr = posAttr.array as Float32Array;
    const total = arr.length / 3;

    for (let i = 0; i < total; i++) {
      // Subtle wave effect
      const x = arr[i * 3];
      const y = arr[i * 3 + 1];
      arr[i * 3 + 2] = Math.sin(x * 0.5 + t * 0.3) * Math.cos(y * 0.5 + t * 0.2) * 0.3;
    }
    posAttr.needsUpdate = true;
  });

  return (
    <points ref={meshRef}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-size" args={[sizes, 1]} />
      </bufferGeometry>
      <pointsMaterial
        size={0.05}
        color="#FF6B6B"
        transparent
        opacity={0.12}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
        sizeAttenuation
      />
    </points>
  );
}

interface DashboardAmbientProps {
  className?: string;
}

export default function DashboardAmbient({ className }: DashboardAmbientProps) {
  const { mounted, isMobile, reducedMotion } = useVisualPreferences();

  return (
    <div className={`absolute inset-0 pointer-events-none ${className || ''}`} aria-hidden="true">
      <div className="absolute inset-0 opacity-40 [background-image:linear-gradient(rgba(255,107,107,0.08)_1px,transparent_1px),linear-gradient(90deg,rgba(255,107,107,0.08)_1px,transparent_1px)] [background-size:44px_44px]" />
      {/*
        pointerEvents below must be set on the canvas itself: React Three Fiber
        writes `pointer-events: auto` inline for its own event system, which
        overrode this wrapper's `pointer-events-none`. The canvas is fixed and
        full-screen, so it was swallowing every click on the sidebar — only
        <main> escaped, because it carries z-10.
      */}
      {mounted && !reducedMotion && (
        <Canvas camera={{ position: [0, 0, 15], fov: 50 }} dpr={isMobile ? [1, 1] : [1, 1.25]} gl={{ antialias: false, alpha: true }} style={{ background: 'transparent', pointerEvents: 'none' }}>
          <DotGrid count={isMobile ? 144 : 400} />
        </Canvas>
      )}
    </div>
  );
}
