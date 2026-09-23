'use client';

import { useRef, useMemo, useEffect, useState, useCallback } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useVisualPreferences } from '@/lib/hooks/useVisualPreferences';

const randomValue = (seed: number) => {
  const value = Math.sin(seed * 12.9898) * 43758.5453;
  return value - Math.floor(value);
};

const rarityColors: Record<string, string[]> = {
  common: ['#3B82F6', '#6366F1'],
  rare: ['#8B5CF6', '#A855F7'],
  epic: ['#F59E0B', '#EF4444'],
  legendary: ['#FFD700', '#FF6B6B', '#A855F7'],
};

function ExplosionParticles({
  rarity = 'common',
  count = 120,
  onComplete,
}: {
  rarity?: string;
  count?: number;
  onComplete?: () => void;
}) {
  const meshRef = useRef<THREE.Points>(null!);
  const materialRef = useRef<THREE.PointsMaterial>(null!);
  const startTime = useRef<number | null>(null);
  const completed = useRef(false);
  const duration = 3000;

  const colors = rarityColors[rarity] || rarityColors.common;

  const { positions, velocities, particleColors } = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const vel = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const palette = colors.map((c) => new THREE.Color(c));

    for (let i = 0; i < count; i++) {
      // All start at center
      pos[i * 3] = 0;
      pos[i * 3 + 1] = 0;
      pos[i * 3 + 2] = 0;

      // Explode outward in all directions
      const theta = randomValue(i * 4) * Math.PI * 2;
      const phi = Math.acos(2 * randomValue(i * 4 + 1) - 1);
      const speed = randomValue(i * 4 + 2) * 0.12 + 0.04;

      vel[i * 3] = Math.sin(phi) * Math.cos(theta) * speed;
      vel[i * 3 + 1] = Math.sin(phi) * Math.sin(theta) * speed;
      vel[i * 3 + 2] = Math.cos(phi) * speed;

      const c = palette[Math.floor(randomValue(i * 4 + 3) * palette.length)];
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }

    return { positions: pos, velocities: vel, particleColors: col };
  }, [count, colors]);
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

      // Apply gravity-like deceleration
      velocitiesRef.current[i * 3] *= 0.98;
      velocitiesRef.current[i * 3 + 1] *= 0.98;
      velocitiesRef.current[i * 3 + 1] -= 0.0005; // subtle gravity
      velocitiesRef.current[i * 3 + 2] *= 0.98;
    }
    posAttr.needsUpdate = true;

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
        <bufferAttribute attach="attributes-color" args={[particleColors, 3]} />
      </bufferGeometry>
      <pointsMaterial
        ref={materialRef}
        size={0.15}
        vertexColors
        transparent
        opacity={1}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
        sizeAttenuation
      />
    </points>
  );
}

interface BadgeExplosionProps {
  trigger: boolean;
  rarity?: 'common' | 'rare' | 'epic' | 'legendary';
  className?: string;
  onComplete?: () => void;
}

export default function BadgeExplosion({
  trigger,
  rarity = 'common',
  className,
  onComplete,
}: BadgeExplosionProps) {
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
    const safety = setTimeout(handleComplete, 4000);
    return () => {
      clearTimeout(start);
      clearTimeout(safety);
    };
  }, [trigger, handleComplete]);

  if (!active) return null;

  const count = rarity === 'legendary' ? 200 : rarity === 'epic' ? 150 : 120;

  return (
    <div
      className={`fixed inset-0 pointer-events-none z-50 ${className || ''}`}
    >
      {mounted && reducedMotion && (
        <div className="absolute inset-0 animate-ping bg-[radial-gradient(circle,rgba(255,215,0,0.35),transparent_45%)]" onAnimationEnd={handleComplete} />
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
        <ExplosionParticles
          rarity={rarity}
          count={count}
          onComplete={handleComplete}
        />
      </Canvas>}
    </div>
  );
}
