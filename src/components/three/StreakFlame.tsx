'use client';

import { useRef, useMemo } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { cn } from '@/lib/utils/cn';
import { useVisualPreferences } from '@/lib/hooks/useVisualPreferences';

const randomValue = (seed: number) => {
  const value = Math.sin(seed * 12.9898) * 43758.5453;
  return value - Math.floor(value);
};

function FlameParticles({ streakLength = 1 }: { streakLength: number }) {
  const meshRef = useRef<THREE.Points>(null!);
  const materialRef = useRef<THREE.PointsMaterial>(null!);

  // Scale particle count with streak, capped
  const count = Math.min(30 + streakLength * 5, 200);
  // Height proportional to streak
  const height = Math.min(1 + streakLength * 0.15, 5);

  // Color shifts: yellow → orange → red → blue at long streaks
  const flameColor = useMemo(() => {
    if (streakLength >= 30) return '#3B82F6'; // blue
    if (streakLength >= 14) return '#EF4444'; // red
    if (streakLength >= 7) return '#F97316'; // orange
    return '#F59E0B'; // yellow
  }, [streakLength]);

  const { positions, velocities, lifetimes } = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const vel = new Float32Array(count * 3);
    const life = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      // Start at base
      pos[i * 3] = (randomValue(i * 6) - 0.5) * 0.4;
      pos[i * 3 + 1] = randomValue(i * 6 + 1) * height * 0.3;
      pos[i * 3 + 2] = (randomValue(i * 6 + 2) - 0.5) * 0.4;

      vel[i * 3] = (randomValue(i * 6 + 3) - 0.5) * 0.008;
      vel[i * 3 + 1] = randomValue(i * 6 + 4) * 0.02 + 0.01;
      vel[i * 3 + 2] = (randomValue(i * 6 + 5) - 0.5) * 0.008;

      life[i] = randomValue(i * 6 + 6);
    }

    return { positions: pos, velocities: vel, lifetimes: life };
  }, [count, height]);
  const velocitiesRef = useRef(velocities);
  const lifetimesRef = useRef(lifetimes);

  useFrame((state) => {
    if (!meshRef.current) return;
    const t = state.clock.getElapsedTime();
    const posAttr = meshRef.current.geometry.attributes.position;
    const arr = posAttr.array as Float32Array;

    for (let i = 0; i < count; i++) {
      lifetimesRef.current[i] += 0.01;

      if (lifetimesRef.current[i] > 1) {
        lifetimesRef.current[i] = 0;
        arr[i * 3] = (randomValue(i * 2 + 1000) - 0.5) * 0.4;
        arr[i * 3 + 1] = 0;
        arr[i * 3 + 2] = (randomValue(i * 2 + 1001) - 0.5) * 0.4;
      }

      // Flicker with sin
      const flicker = Math.sin(t * 5 + i) * 0.003;
      arr[i * 3] += velocitiesRef.current[i * 3] + flicker;
      arr[i * 3 + 1] += velocitiesRef.current[i * 3 + 1];
      arr[i * 3 + 2] += velocitiesRef.current[i * 3 + 2];
    }
    posAttr.needsUpdate = true;

    // Pulse the opacity
    if (materialRef.current) {
      materialRef.current.opacity = 0.6 + Math.sin(t * 3) * 0.1;
    }
  });

  return (
    <points ref={meshRef}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial
        ref={materialRef}
        size={0.12}
        color={flameColor}
        transparent
        opacity={0.7}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
        sizeAttenuation
      />
    </points>
  );
}

interface StreakFlameProps {
  streakLength: number;
  size?: number;
  className?: string;
}

export default function StreakFlame({
  streakLength,
  size = 80,
  className,
}: StreakFlameProps) {
  const { mounted, isMobile, reducedMotion } = useVisualPreferences();
  if (streakLength <= 0) return null;

  return (
    <div
      style={{ width: size, height: size * 1.5 }}
      className={cn('relative', className)}
    >
      {reducedMotion && (
        <div
          className="absolute inset-x-1/4 bottom-0 rounded-full bg-gradient-to-t from-[#F59E0B]/80 via-[#F97316]/50 to-transparent"
          style={{ height: `${Math.min(35 + streakLength * 4, 100)}%` }}
          aria-hidden="true"
        />
      )}
      {mounted && !reducedMotion && <Canvas
        camera={{ position: [0, 1, 3], fov: 40 }}
        dpr={isMobile ? [1, 1] : [1, 1.25]}
        gl={{ antialias: false, alpha: true }}
        style={{ background: 'transparent' }}
      >
        <FlameParticles streakLength={streakLength} />
      </Canvas>
      }
    </div>
  );
}
