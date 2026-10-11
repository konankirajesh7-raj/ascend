'use client';

import { useRef, useEffect, useMemo } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { cn } from '@/lib/utils/cn';
import { useVisualPreferences } from '@/lib/hooks/useVisualPreferences';
import { useThemeColors } from '@/lib/hooks/useThemeColors';

interface ProgressRing3DProps {
  percentage: number;
  color?: string;
  size?: number;
  className?: string;
}

function Ring({ percentage, color, track }: { percentage: number; color: string; track: string }) {
  const meshRef = useRef<THREE.Mesh>(null!);
  const materialRef = useRef<THREE.ShaderMaterial>(null!);

  useFrame((state) => {
    if (meshRef.current) {
      meshRef.current.rotation.z -= 0.01;
      meshRef.current.rotation.x = Math.sin(state.clock.getElapsedTime() * 0.5) * 0.1;
      meshRef.current.rotation.y = Math.cos(state.clock.getElapsedTime() * 0.5) * 0.1;
    }
    
    if (materialRef.current) {
      // Smoothly animate the uniform
      materialRef.current.uniforms.uProgress.value = THREE.MathUtils.lerp(
        materialRef.current.uniforms.uProgress.value,
        percentage / 100,
        0.05
      );
    }
  });

  const uniforms = useMemo(() => ({
    uProgress: { value: 0 },
    uColor: { value: new THREE.Color(color) },
    uBgColor: { value: new THREE.Color(track) }
  }), [color, track]);

  useEffect(() => {
    uniforms.uColor.value.set(color);
    uniforms.uBgColor.value.set(track);
  }, [color, track, uniforms]);

  return (
    <mesh ref={meshRef}>
      <torusGeometry args={[2, 0.3, 32, 100]} />
      <shaderMaterial
        ref={materialRef}
        transparent
        uniforms={uniforms}
        vertexShader={`
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `}
        fragmentShader={`
          uniform float uProgress;
          uniform vec3 uColor;
          uniform vec3 uBgColor;
          varying vec2 vUv;
          
          void main() {
            // vUv.x goes from 0 to 1 around the torus
            float fill = step(vUv.x, uProgress);
            vec3 finalColor = mix(uBgColor, uColor, fill);
            
            // Add some glow to the filled part
            float glow = fill * pow(vUv.y * (1.0 - vUv.y) * 4.0, 2.0) * 0.5;
            finalColor += uColor * glow;
            
            gl_FragColor = vec4(finalColor, 0.9);
          }
        `}
      />
    </mesh>
  );
}

export default function ProgressRing3D({
  percentage,
  color: colorProp,
  size = 200,
  className
}: ProgressRing3DProps) {
  const { mounted, isMobile, reducedMotion } = useVisualPreferences();
  const clampedPercentage = THREE.MathUtils.clamp(percentage, 0, 100);
  // Read out here: React context does not cross into the canvas.
  const theme = useThemeColors();
  const color = colorProp ?? theme.primary;

  return (
    <div style={{ width: size, height: size }} className={cn('relative', className)} role="img" aria-label={`${Math.round(clampedPercentage)}% complete`}>
      <div
        className="absolute inset-2 rounded-full"
        style={{
          background: `conic-gradient(${color} ${clampedPercentage}%, var(--surface-3) ${clampedPercentage}% 100%)`,
          mask: 'radial-gradient(farthest-side, transparent calc(100% - 12px), #000 calc(100% - 11px))',
          WebkitMask: 'radial-gradient(farthest-side, transparent calc(100% - 12px), #000 calc(100% - 11px))',
        }}
      />
      {mounted && !reducedMotion && (
        <Canvas camera={{ position: [0, 0, 5], fov: 50 }} dpr={isMobile ? [1, 1] : [1, 1.5]}>
          <ambientLight intensity={0.5} />
          <directionalLight position={[5, 5, 5]} intensity={1} />
          <Ring percentage={clampedPercentage} color={color} track={theme.border} />
        </Canvas>
      )}
    </div>
  );
}
