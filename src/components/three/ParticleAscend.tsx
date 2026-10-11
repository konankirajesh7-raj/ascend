'use client';

import { useRef, useMemo, useEffect, useState, useCallback } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useVisualPreferences } from '@/lib/hooks/useVisualPreferences';
import Portal from '@/components/ui/Portal';
import { palette } from '@/styles/theme';

const randomValue = (seed: number) => {
  const value = Math.sin(seed * 12.9898) * 43758.5453;
  return value - Math.floor(value);
};

interface ParticleAscendCanvasProps {
  color?: string;
  count?: number;
  duration?: number;
  onComplete?: () => void;
}

function AscendingParticles({
  color = palette.light.primary,
  count = 80,
  duration = 2000,
  onComplete,
}: ParticleAscendCanvasProps) {
  const meshRef = useRef<THREE.Points>(null!);
  const startTime = useRef<number | null>(null);
  const completed = useRef(false);
  const materialRef = useRef<THREE.PointsMaterial>(null!);

  const { positions, velocities, sizes } = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const vel = new Float32Array(count * 3);
    const sz = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      // Start from center with spread
      pos[i * 3] = (randomValue(i * 4) - 0.5) * 2;
      pos[i * 3 + 1] = (randomValue(i * 4 + 1) - 0.5) * 0.5;
      pos[i * 3 + 2] = (randomValue(i * 4 + 2) - 0.5) * 2;

      // Upward velocity with some horizontal spread
      vel[i * 3] = (randomValue(i * 4 + 3) - 0.5) * 0.03;
      vel[i * 3 + 1] = randomValue(i * 4 + 4) * 0.08 + 0.04; // upward
      vel[i * 3 + 2] = (randomValue(i * 4 + 5) - 0.5) * 0.03;

      sz[i] = randomValue(i * 4 + 6) * 0.15 + 0.05;
    }

    return { positions: pos, velocities: vel, sizes: sz };
  }, [count]);
  const velocitiesRef = useRef(velocities);

  useFrame(() => {
    if (!meshRef.current) return;
    const now = Date.now();
    if (startTime.current === null) startTime.current = now;
    const elapsed = now - startTime.current;
    const progress = Math.min(elapsed / duration, 1);

    const posAttr = meshRef.current.geometry.attributes.position;
    const arr = posAttr.array as Float32Array;

    for (let i = 0; i < count; i++) {
      arr[i * 3] += velocitiesRef.current[i * 3];
      arr[i * 3 + 1] += velocitiesRef.current[i * 3 + 1];
      arr[i * 3 + 2] += velocitiesRef.current[i * 3 + 2];

      // Slow down over time
      velocitiesRef.current[i * 3] *= 0.99;
      velocitiesRef.current[i * 3 + 1] *= 0.995;
      velocitiesRef.current[i * 3 + 2] *= 0.99;
    }
    posAttr.needsUpdate = true;

    // Fade out
    if (materialRef.current) {
      materialRef.current.opacity = Math.max(0, 1 - progress * progress);
    }

    if (progress >= 1 && onComplete && !completed.current) {
      completed.current = true;
      onComplete();
    }
  });

  return (
    <points ref={meshRef}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-size" args={[sizes, 1]} />
      </bufferGeometry>
      <pointsMaterial
        ref={materialRef}
        size={0.12}
        color={color}
        transparent
        opacity={1}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
        sizeAttenuation
      />
    </points>
  );
}

interface ParticleAscendProps {
  trigger?: boolean;
  color?: string;
  count?: number;
  duration?: number;
  className?: string;
  onComplete?: () => void;
}

export default function ParticleAscend({
  trigger = true,
  color = palette.light.success,
  count = 80,
  duration = 2000,
  className,
  onComplete,
}: ParticleAscendProps) {
  const [active, setActive] = useState(false);
  const [key, setKey] = useState(0);
  const { mounted, isMobile, reducedMotion } = useVisualPreferences();

  const onCompleteRef = useRef(onComplete);
  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  const finishedRef = useRef(false);
  const handleComplete = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setActive(false);
    onCompleteRef.current?.();
  }, []);

  useEffect(() => {
    if (!trigger) return;
    finishedRef.current = false;
    const start = setTimeout(() => {
      setActive(true);
      setKey((prev) => prev + 1);
    }, 0);
  // Completion normally fires from inside useFrame. If the WebGL context is
  // lost — common on phones under memory pressure — the render loop stops and
  // that never happens, so a timer tears the overlay down regardless.
    const safety = setTimeout(handleComplete, duration + 1000);
    return () => {
      clearTimeout(start);
      clearTimeout(safety);
    };
  }, [trigger, handleComplete, duration]);

  if (!active) return null;

  return (
    // On <body>: a transformed card would otherwise become the containing
    // block of this full-screen layer.
    <Portal>
    <div
      className={`fixed inset-0 pointer-events-none z-50 ${className || ''}`}
    >
      {mounted && reducedMotion && (
        <div className="absolute inset-0 animate-ping bg-[radial-gradient(circle,color-mix(in_srgb,var(--success)_35%,transparent),transparent_45%)]" onAnimationEnd={handleComplete} />
      )}
      {mounted && !reducedMotion && <Canvas
        key={key}
        camera={{ position: [0, 0, 5], fov: 50 }}
        dpr={isMobile ? [1, 1] : [1, 1.25]}
        gl={{ antialias: false, alpha: true }}
        // R3F writes pointer-events:auto inline on the canvas, overriding the
        // wrapper's pointer-events-none — this full-screen overlay would
        // otherwise swallow every tap until it finished.
        style={{ background: 'transparent', pointerEvents: 'none' }}
      >
        <AscendingParticles
          color={color}
          count={count}
          duration={duration}
          onComplete={handleComplete}
        />
      </Canvas>}
    </div>
    </Portal>
  );
}
