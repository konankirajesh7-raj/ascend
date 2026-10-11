'use client';

import { useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useThemeColors } from '@/lib/hooks/useThemeColors';

export interface HeatmapDay {
  dateStr: string;
  dayName: string;
  total: number;
  completed: number;
  pct: number;
}

/**
 * Same thresholds as the CSS fallback bars so the two readings never disagree:
 * green for a strong day, indigo for half done, amber for started. `null` is a
 * day with nothing scheduled — the caller draws it in the theme's quiet grey.
 */
export function heatmapColor(pct: number, total: number): string | null {
  if (pct >= 80) return '#16A34A';
  if (pct >= 50) return '#4F46E5';
  if (total > 0) return '#D97706';
  return null;
}

const COLUMN_WIDTH = 0.52;
const MAX_HEIGHT = 2.4;
const SPACING = 0.78;

function Column({
  day,
  index,
  count,
  onHover,
  emptyColor,
}: {
  day: HeatmapDay;
  index: number;
  count: number;
  onHover: (index: number | null) => void;
  emptyColor: string;
}) {
  const meshRef = useRef<THREE.Mesh>(null!);
  const [hovered, setHovered] = useState(false);
  const color = useMemo(() => new THREE.Color(heatmapColor(day.pct, day.total) ?? emptyColor), [day.pct, day.total, emptyColor]);

  // An empty day still needs a visible plinth, otherwise the week reads as a gap.
  const targetHeight = Math.max((day.pct / 100) * MAX_HEIGHT, 0.12);
  const x = (index - (count - 1) / 2) * SPACING;

  useFrame(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    mesh.scale.y = THREE.MathUtils.lerp(mesh.scale.y, targetHeight, 0.12);
    mesh.position.y = mesh.scale.y / 2 - MAX_HEIGHT / 2;
    const material = mesh.material as THREE.MeshStandardMaterial;
    material.emissiveIntensity = THREE.MathUtils.lerp(
      material.emissiveIntensity,
      hovered ? 1.5 : 0.55 + (day.pct / 100) * 0.5,
      0.15
    );
  });

  return (
    <mesh
      ref={meshRef}
      position={[x, -MAX_HEIGHT / 2, 0]}
      scale={[1, 0.02, 1]}
      onPointerOver={(event) => {
        event.stopPropagation();
        setHovered(true);
        onHover(index);
      }}
      onPointerOut={() => {
        setHovered(false);
        onHover(null);
      }}
    >
      <boxGeometry args={[COLUMN_WIDTH, 1, COLUMN_WIDTH]} />
      <meshStandardMaterial
        color={color}
        emissive={color}
        emissiveIntensity={0.6}
        roughness={0.28}
        metalness={0.15}
        transparent
        opacity={day.total > 0 ? 0.95 : 0.5}
      />
    </mesh>
  );
}

function Scene({ days, onHover, emptyColor }: { days: HeatmapDay[]; onHover: (index: number | null) => void; emptyColor: string }) {
  return (
    <>
      <ambientLight intensity={0.5} />
      <directionalLight position={[3, 6, 5]} intensity={1.1} />
      <pointLight position={[-4, 2, 3]} intensity={0.5} color="#4F46E5" />
      {days.map((day, index) => (
        <Column
          key={day.dateStr}
          day={day}
          index={index}
          count={days.length}
          onHover={onHover}
          emptyColor={emptyColor}
        />
      ))}
    </>
  );
}

/**
 * The plan's 3D weekly heatmap (P5-08): one glowing column per day whose height
 * lerps to that day's completion rate. The tooltip lives in the DOM rather than
 * inside the canvas so it stays selectable and readable at small sizes.
 *
 * Callers are responsible for the reduced-motion / mobile gate — `WeeklyChart`
 * renders the CSS bars instead in those cases.
 */
export default function WeeklyHeatmap3D({
  days,
  isMobile = false,
}: {
  days: HeatmapDay[];
  isMobile?: boolean;
}) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const hovered = hoveredIndex === null ? null : days[hoveredIndex];
  // Read here, not inside the canvas: React context does not cross into it.
  const { border } = useThemeColors();

  return (
    <div className="relative h-40 w-full">
      <Canvas
        camera={{ position: [0, 1.1, 5.4], fov: 42 }}
        dpr={isMobile ? [1, 1] : [1, 1.5]}
        gl={{ antialias: true, alpha: true }}
        style={{ background: 'transparent' }}
      >
        <Scene days={days} onHover={setHoveredIndex} emptyColor={border} />
      </Canvas>

      {hovered && (
        <div
          className="pointer-events-none absolute top-1 z-20 -translate-x-1/2 whitespace-nowrap rounded-md border border-border bg-surface px-2 py-1 text-[10px] text-fg shadow-pop"
          style={{ left: `${((hoveredIndex! + 0.5) / days.length) * 100}%` }}
        >
          <span className="font-semibold">{hovered.dayName}</span>{' '}
          {hovered.total > 0
            ? `${hovered.completed}/${hovered.total} done (${hovered.pct}%)`
            : 'nothing scheduled'}
        </div>
      )}

      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-between px-1">
        {days.map((day) => (
          <span
            key={day.dateStr}
            className="flex-1 text-center text-[10px] font-medium text-muted"
          >
            {day.dayName}
          </span>
        ))}
      </div>
    </div>
  );
}
