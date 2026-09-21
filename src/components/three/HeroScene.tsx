'use client';

import { useRef, useMemo, useCallback, useEffect } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Float, Icosahedron, Octahedron, Torus } from '@react-three/drei';
import * as THREE from 'three';
import { useVisualPreferences } from '@/lib/hooks/useVisualPreferences';

const randomValue = (seed: number) => {
  const value = Math.sin(seed * 12.9898) * 43758.5453;
  return value - Math.floor(value);
};

// Particle field with 500+ ascending particles
function ParticleField({ count = 500 }: { count?: number }) {
  const meshRef = useRef<THREE.Points>(null!);

  const { positions, velocities, colors } = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const vel = new Float32Array(count);
    const col = new Float32Array(count * 3);

    const colorPalette = [
      new THREE.Color('#6C63FF'),
      new THREE.Color('#00D4FF'),
      new THREE.Color('#A855F7'),
    ];

    for (let i = 0; i < count; i++) {
      pos[i * 3] = (randomValue(i * 4) - 0.5) * 30;
      pos[i * 3 + 1] = (randomValue(i * 4 + 1) - 0.5) * 30;
      pos[i * 3 + 2] = (randomValue(i * 4 + 2) - 0.5) * 20 - 5;
      vel[i] = randomValue(i * 4 + 3) * 0.02 + 0.005;

      const c = colorPalette[Math.floor(randomValue(i * 4 + 4) * colorPalette.length)];
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }

    return { positions: pos, velocities: vel, colors: col };
  }, [count]);
  const velocitiesRef = useRef(velocities);

  useFrame(() => {
    if (!meshRef.current) return;
    const posAttr = meshRef.current.geometry.attributes.position;
    const arr = posAttr.array as Float32Array;

    for (let i = 0; i < count; i++) {
      arr[i * 3 + 1] += velocitiesRef.current[i]; // ascending
      if (arr[i * 3 + 1] > 15) {
        arr[i * 3 + 1] = -15;
        arr[i * 3] = (randomValue(i * 2 + 1000) - 0.5) * 30;
        arr[i * 3 + 2] = (randomValue(i * 2 + 1001) - 0.5) * 20 - 5;
      }
    }
    posAttr.needsUpdate = true;
  });

  return (
    <points ref={meshRef}>
      <bufferGeometry>
        <bufferAttribute
          attach="attributes-position"
          args={[positions, 3]}
        />
        <bufferAttribute
          attach="attributes-color"
          args={[colors, 3]}
        />
      </bufferGeometry>
      <pointsMaterial
        size={0.08}
        vertexColors
        transparent
        opacity={0.6}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
        sizeAttenuation
      />
    </points>
  );
}

// Floating 3D shapes — slowly orbiting
function FloatingShapes() {
  const groupRef = useRef<THREE.Group>(null!);

  useFrame((state) => {
    const t = state.clock.getElapsedTime();
    if (groupRef.current) {
      groupRef.current.rotation.y = t * 0.05;
    }
  });

  return (
    <group ref={groupRef}>
      <Float speed={1.5} rotationIntensity={0.5} floatIntensity={1}>
        <Icosahedron args={[1.2, 1]} position={[-4, 2, -3]}>
          <meshBasicMaterial
            color="#6C63FF"
            transparent
            opacity={0.15}
            wireframe
          />
        </Icosahedron>
      </Float>

      <Float speed={1} rotationIntensity={0.4} floatIntensity={0.8}>
        <Torus args={[1.5, 0.3, 16, 50]} position={[5, -1, -4]}>
          <meshBasicMaterial
            color="#00D4FF"
            transparent
            opacity={0.12}
            wireframe
          />
        </Torus>
      </Float>

      <Float speed={2} rotationIntensity={0.6} floatIntensity={1.2}>
        <Octahedron args={[0.8]} position={[2, 3, -2]}>
          <meshBasicMaterial
            color="#A855F7"
            transparent
            opacity={0.18}
            wireframe
          />
        </Octahedron>
      </Float>

      <Float speed={1.2} rotationIntensity={0.3} floatIntensity={0.6}>
        <Icosahedron args={[0.6, 0]} position={[-3, -3, -5]}>
          <meshBasicMaterial
            color="#FF6B6B"
            transparent
            opacity={0.1}
            wireframe
          />
        </Icosahedron>
      </Float>
    </group>
  );
}

// Mouse-follow parallax camera
function CameraRig() {
  const { camera } = useThree();
  const cameraRef = useRef(camera);
  const mouseRef = useRef({ x: 0, y: 0 });

  const handleMouseMove = useCallback((e: { clientX: number; clientY: number }) => {
    mouseRef.current.x = (e.clientX / window.innerWidth - 0.5) * 2;
    mouseRef.current.y = (e.clientY / window.innerHeight - 0.5) * 2;
  }, []);

  // Register/cleanup mouse listener
  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.addEventListener('mousemove', handleMouseMove);
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('mousemove', handleMouseMove);
      }
    };
  }, [handleMouseMove]);

  useFrame(() => {
    cameraRef.current.position.x = THREE.MathUtils.lerp(cameraRef.current.position.x, mouseRef.current.x * 0.5, 0.02);
    cameraRef.current.position.y = THREE.MathUtils.lerp(cameraRef.current.position.y, -mouseRef.current.y * 0.3, 0.02);
    cameraRef.current.lookAt(0, 0, 0);
  });

  return null;
}

interface HeroSceneProps {
  className?: string;
  particleCount?: number;
}

export default function HeroScene({ className, particleCount = 500 }: HeroSceneProps) {
  const { mounted, isMobile, reducedMotion } = useVisualPreferences();
  const count = isMobile ? Math.floor(particleCount * 0.35) : particleCount;

  return (
    <div className={`absolute inset-0 pointer-events-none ${className || ''}`} aria-hidden="true">
      {(!mounted || reducedMotion) && (
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,rgba(108,99,255,0.24),transparent_42%),radial-gradient(circle_at_80%_20%,rgba(0,212,255,0.12),transparent_35%)]" />
      )}
      {mounted && !reducedMotion && (
      <Canvas
        camera={{ position: [0, 0, 10], fov: 50 }}
        dpr={isMobile ? [1, 1] : [1, 1.5]}
        gl={{ antialias: false, alpha: true }}
        style={{ background: 'transparent' }}
      >
        <ParticleField count={count} />
        <FloatingShapes />
        <CameraRig />
      </Canvas>
      )}
    </div>
  );
}
