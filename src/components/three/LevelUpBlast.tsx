'use client';

import { useRef, useMemo, useEffect, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Text } from '@react-three/drei';
import * as THREE from 'three';
import { useVisualPreferences } from '@/lib/hooks/useVisualPreferences';

const randomValue = (seed: number) => {
  const value = Math.sin(seed * 12.9898) * 43758.5453;
  return value - Math.floor(value);
};

function ExpandingRing() {
  const meshRef = useRef<THREE.Mesh>(null!);
  const materialRef = useRef<THREE.MeshBasicMaterial>(null!);
  const startTime = useRef<number | null>(null);

  useFrame(() => {
    if (!meshRef.current) return;
    const now = Date.now();
    if (startTime.current === null) startTime.current = now;
    const elapsed = (now - startTime.current) / 1000;
    const scale = 1 + elapsed * 4;
    meshRef.current.scale.set(scale, scale, 1);

    if (materialRef.current) {
      materialRef.current.opacity = Math.max(0, 1 - elapsed / 2);
    }
  });

  return (
    <mesh ref={meshRef}>
      <torusGeometry args={[1, 0.05, 16, 64]} />
      <meshBasicMaterial
        ref={materialRef}
        color="#FFD700"
        transparent
        opacity={1}
        blending={THREE.AdditiveBlending}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

function ShowerParticles({ count = 200 }: { count: number }) {
  const meshRef = useRef<THREE.Points>(null!);
  const materialRef = useRef<THREE.PointsMaterial>(null!);
  const startTime = useRef<number | null>(null);

  const { positions, velocities, particleColors } = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const vel = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);

    const colors = [
      new THREE.Color('#FFD700'),
      new THREE.Color('#FF6B6B'),
      new THREE.Color('#6C63FF'),
      new THREE.Color('#00D4FF'),
      new THREE.Color('#10B981'),
      new THREE.Color('#A855F7'),
    ];

    for (let i = 0; i < count; i++) {
      pos[i * 3] = 0;
      pos[i * 3 + 1] = 0;
      pos[i * 3 + 2] = 0;

      const angle = randomValue(i * 4) * Math.PI * 2;
      const elevation = (randomValue(i * 4 + 1) - 0.3) * Math.PI;
      const speed = randomValue(i * 4 + 2) * 0.15 + 0.05;

      vel[i * 3] = Math.cos(angle) * Math.cos(elevation) * speed;
      vel[i * 3 + 1] = Math.sin(elevation) * speed + 0.02;
      vel[i * 3 + 2] = Math.sin(angle) * Math.cos(elevation) * speed;

      const c = colors[Math.floor(randomValue(i * 4 + 3) * colors.length)];
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }

    return { positions: pos, velocities: vel, particleColors: col };
  }, [count]);
  const velocitiesRef = useRef(velocities);

  useFrame(() => {
    if (!meshRef.current) return;
    const now = Date.now();
    if (startTime.current === null) startTime.current = now;
    const elapsed = (now - startTime.current) / 1000;
    const posAttr = meshRef.current.geometry.attributes.position;
    const arr = posAttr.array as Float32Array;

    for (let i = 0; i < count; i++) {
      arr[i * 3] += velocitiesRef.current[i * 3];
      arr[i * 3 + 1] += velocitiesRef.current[i * 3 + 1];
      arr[i * 3 + 2] += velocitiesRef.current[i * 3 + 2];

      velocitiesRef.current[i * 3] *= 0.98;
      velocitiesRef.current[i * 3 + 1] -= 0.001; // gravity
      velocitiesRef.current[i * 3 + 1] *= 0.98;
      velocitiesRef.current[i * 3 + 2] *= 0.98;
    }
    posAttr.needsUpdate = true;

    if (materialRef.current) {
      materialRef.current.opacity = Math.max(0, 1 - (elapsed / 3) * (elapsed / 3));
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
        size={0.12}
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

function LevelText({ level }: { level: number }) {
  const meshRef = useRef<THREE.Group>(null!);
  const startTime = useRef<number | null>(null);

  useFrame(() => {
    if (!meshRef.current) return;
    const now = Date.now();
    if (startTime.current === null) startTime.current = now;
    const elapsed = (now - startTime.current) / 1000;

    // Scale up with bounce
    const scale = Math.min(elapsed * 3, 1) * (1 + Math.max(0, 0.3 - elapsed) * 2);
    meshRef.current.scale.set(scale, scale, scale);

    // Fade out in last second
    meshRef.current.children.forEach((child) => {
      if ((child as THREE.Mesh).material) {
        const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
        if (elapsed > 2) {
          mat.opacity = Math.max(0, 1 - (elapsed - 2));
        }
      }
    });
  });

  return (
    <group ref={meshRef}>
      <Text
        fontSize={1.5}
        color="#FFD700"
        anchorX="center"
        anchorY="middle"

        material-transparent
        material-opacity={1}
      >
        {`LEVEL ${level}`}
      </Text>
      <Text
        fontSize={0.5}
        color="#FFFFFF"
        anchorX="center"
        anchorY="middle"
        position={[0, -1.2, 0]}

        material-transparent
        material-opacity={0.8}
      >
        LEVEL UP!
      </Text>
    </group>
  );
}

interface LevelUpBlastProps {
  trigger: boolean;
  level: number;
  onComplete?: () => void;
}

export default function LevelUpBlast({
  trigger,
  level,
  onComplete,
}: LevelUpBlastProps) {
  const [active, setActive] = useState(false);
  const [key, setKey] = useState(0);
  const { mounted, isMobile, reducedMotion } = useVisualPreferences();

  // Held in a ref: callers pass an inline arrow, and depending on it directly
  // restarted the animation — and its 3s timer — on every parent re-render.
  const onCompleteRef = useRef(onComplete);
  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    if (!trigger) return;
    const timer = setTimeout(() => {
      setActive(true);
      setKey((prev) => prev + 1);
    }, 0);

    const completionTimer = setTimeout(() => {
      setActive(false);
      onCompleteRef.current?.();
    }, 3000);

    return () => {
      clearTimeout(timer);
      clearTimeout(completionTimer);
    };
  }, [trigger]);

  if (!active || !mounted) return null;

  // Plan line 297: every 3D effect degrades gracefully. This is the plan's
  // heaviest effect, so reduced-motion gets a static card instead of a canvas.
  if (reducedMotion) {
    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center pointer-events-none">
        <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
        <div className="relative rounded-2xl border border-[#FFD700]/40 bg-[#FFD700]/10 px-10 py-8 text-center backdrop-blur-md">
          <p className="text-4xl font-extrabold text-[#FFD700]">LEVEL {level}</p>
          <p className="mt-2 text-sm font-semibold tracking-wider text-white/80">LEVEL UP!</p>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[100] pointer-events-none">
      {/* Dark overlay */}
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm animate-[fadeIn_0.3s_ease-out]" />

      <Canvas
        key={key}
        camera={{ position: [0, 0, 8], fov: 50 }}
        dpr={[1, 1.5]}
        gl={{ antialias: false, alpha: true }}
        // R3F writes pointer-events:auto inline; without this the full-screen
        // overlay blocks every tap for its three seconds.
        style={{ background: 'transparent', pointerEvents: 'none' }}
      >
        <ExpandingRing />
        <ShowerParticles count={isMobile ? 80 : 200} />
        <LevelText level={level} />
      </Canvas>
    </div>
  );
}
