'use client';

import { useRef, useMemo } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Sphere } from '@react-three/drei';
import * as THREE from 'three';
import { useVisualPreferences } from '@/lib/hooks/useVisualPreferences';

const randomValue = (seed: number) => {
  const value = Math.sin(seed * 12.9898) * 43758.5453;
  return value - Math.floor(value);
};

interface AuthBackgroundProps {
  colorShift?: 'violet' | 'cyan';
}

function BokehSpheres({ colorShift = 'violet' }: { colorShift?: 'violet' | 'cyan' }) {
  const groupRef = useRef<THREE.Group>(null!);
  
  const spheres = useMemo(() => {
    return Array.from({ length: 8 }).map((_, i) => ({
      position: [
        (randomValue(i * 4 + 1) - 0.5) * 15,
        (randomValue(i * 4 + 2) - 0.5) * 15,
        (randomValue(i * 4 + 3) - 0.5) * 10 - 5
      ] as [number, number, number],
      scale: randomValue(i * 4 + 4) * 2 + 1,
      speed: randomValue(i * 4 + 5) * 0.2 + 0.1,
    }));
  }, []);

  useFrame((state) => {
    const t = state.clock.getElapsedTime();
    if (groupRef.current) {
      groupRef.current.rotation.y = t * 0.05;
      groupRef.current.rotation.x = Math.sin(t * 0.02) * 0.1;
    }
  });

  const baseColor = colorShift === 'violet' ? '#6C63FF' : '#00D4FF';
  const altColor = colorShift === 'violet' ? '#A855F7' : '#64FFDA';

  return (
    <group ref={groupRef}>
      {spheres.map((s, i) => (
        <Sphere key={i} position={s.position} scale={s.scale} args={[1, 32, 32]}>
          <meshBasicMaterial 
            color={i % 2 === 0 ? baseColor : altColor}
            transparent
            opacity={0.15}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </Sphere>
      ))}
    </group>
  );
}

export default function AuthBackground({ colorShift }: AuthBackgroundProps) {
  const { mounted, isMobile, reducedMotion } = useVisualPreferences();

  return (
    <div className="absolute inset-0 w-full h-full -z-10 bg-[#0A0A1A]">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(108,99,255,0.2),transparent_45%),radial-gradient(circle_at_80%_80%,rgba(0,212,255,0.12),transparent_40%)]" />
      {mounted && !reducedMotion && (
        <Canvas camera={{ position: [0, 0, 10], fov: 50 }} dpr={isMobile ? [1, 1] : [1, 1.5]}>
          <BokehSpheres colorShift={colorShift} />
        </Canvas>
      )}
    </div>
  );
}
