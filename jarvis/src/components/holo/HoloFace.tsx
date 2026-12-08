"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { HoloPersona } from "@/lib/holo/personas";
import type { OrbState, OrbTheme, VolumeSource } from "@/lib/orb/types";
import {
  beamFragmentShader,
  holoFragmentShader,
  holoVertexShader,
  ringFragmentShader,
  ringVertexShader,
} from "./holoShaders";

const FACE_SIZE = 3.4;

// Per-state look, blended smoothly.
interface HoloParams {
  brightness: number;
  glitch: number;
  scan: number;
  tint: number;
  ring: number;
}

const PRESETS: Record<OrbState, HoloParams> = {
  idle: { brightness: 0.75, glitch: 0.05, scan: 0.12, tint: 0, ring: 0.55 },
  listening: { brightness: 0.95, glitch: 0.03, scan: 0.2, tint: 0.15, ring: 0.85 },
  thinking: { brightness: 0.85, glitch: 0.6, scan: 0.6, tint: 0.3, ring: 0.9 },
  speaking: { brightness: 1.05, glitch: 0.08, scan: 0.25, tint: 0.55, ring: 1 },
};

const AUDIO_ATTACK = 28;
const AUDIO_RELEASE = 10;
const STATE_LAMBDA = 3.5;

function damp(current: number, target: number, lambda: number, dt: number) {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function clamp01(v: number) {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}

export interface HoloFaceProps {
  persona: HoloPersona;
  state: OrbState;
  volumes: VolumeSource;
  theme: OrbTheme;
  quality: "low" | "high";
  reducedMotion: boolean;
  onActivate?: () => void;
}

export function HoloFace({
  persona,
  state,
  volumes,
  theme,
  quality,
  reducedMotion,
  onActivate,
}: HoloFaceProps) {
  const groupRef = useRef<THREE.Group>(null);
  const faceRef = useRef<THREE.Mesh>(null);
  const faceMatRef = useRef<THREE.ShaderMaterial>(null);
  const ringMatRef = useRef<THREE.ShaderMaterial>(null);
  const beamMatRef = useRef<THREE.ShaderMaterial>(null);

  // Texture is loaded by hand so it can be configured before it is used.
  const textureRef = useRef<THREE.Texture | null>(null);
  useEffect(() => {
    let disposed = false;
    const tex = new THREE.TextureLoader().load(persona.texture, () => {
      if (!disposed) textureRef.current = tex;
    });
    tex.colorSpace = THREE.NoColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    return () => {
      disposed = true;
      if (textureRef.current === tex) textureRef.current = null;
      tex.dispose();
    };
  }, [persona.texture]);

  const personaRef = useRef(persona);
  const volumesRef = useRef(volumes);
  const stateRef = useRef(state);
  const reducedRef = useRef(reducedMotion);
  useEffect(() => {
    volumesRef.current = volumes;
    personaRef.current = persona;
    stateRef.current = state;
    reducedRef.current = reducedMotion;
  });

  const live = useRef({ params: { ...PRESETS.idle }, input: 0, output: 0, open: 0, clock: 0 });

  const faceUniforms = useMemo(
    () => ({
      uMap: { value: null as THREE.Texture | null },
      uTexel: { value: new THREE.Vector2(1 / 320, 1 / 320) },
      uDepth: { value: 0.18 },
      uTime: { value: 0 },
      uOpen: { value: 0 },
      uMouth: { value: new THREE.Vector2() },
      uMouthHalf: { value: 0.08 },
      uChin: { value: 0.2 },
      uBrightness: { value: 0.8 },
      uGlitch: { value: 0 },
      uScan: { value: 0.12 },
      uColor: { value: new THREE.Color() },
      uHot: { value: new THREE.Color() },
      uTint: { value: 0 },
    }),
    [],
  );
  const ringUniforms = useMemo(
    () => ({ uColor: { value: new THREE.Color() }, uIntensity: { value: 0.5 }, uTime: { value: 0 } }),
    [],
  );
  const beamUniforms = useMemo(
    () => ({ uColor: { value: new THREE.Color() }, uIntensity: { value: 0.5 }, uTime: { value: 0 } }),
    [],
  );

  const segments = quality === "low" ? 64 : 128;

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const l = live.current;
    const reduced = reducedRef.current;
    const st = stateRef.current;

    const inTarget = clamp01(volumesRef.current.getInputVolume());
    const outTarget = clamp01(volumesRef.current.getOutputVolume());
    l.input = damp(l.input, inTarget, inTarget > l.input ? AUDIO_ATTACK : AUDIO_RELEASE, dt);
    l.output = damp(l.output, outTarget, outTarget > l.output ? AUDIO_ATTACK : AUDIO_RELEASE, dt);

    const target = PRESETS[st];
    const p = l.params;
    for (const key of Object.keys(target) as (keyof HoloParams)[]) {
      p[key] = damp(p[key], target[key], STATE_LAMBDA, dt);
    }

    // Mouth follows the agent's voice only while it speaks.
    const openTarget = st === "speaking" ? Math.min(1, l.output * 2.2) : 0;
    l.open = damp(l.open, openTarget, openTarget > l.open ? 30 : 14, dt);
    l.clock += dt;

    const f = faceMatRef.current?.uniforms;
    const r = ringMatRef.current?.uniforms;
    const b = beamMatRef.current?.uniforms;
    if (!f || !r || !b) return;

    // Face texture and mouth landmarks (cheap to assign every frame).
    const tex = textureRef.current;
    f.uMap.value = tex;
    const img = tex?.image as { width?: number; height?: number } | undefined;
    if (img?.width && img?.height) f.uTexel.value.set(1 / img.width, 1 / img.height);
    const per = personaRef.current;
    f.uMouth.value.set(per.mouth[0], per.mouth[1]);
    f.uMouthHalf.value = per.mouthHalfWidth;
    f.uChin.value = per.chinV;

    const listenGlow = st === "listening" ? l.input * 0.35 : 0;
    f.uTime.value = reduced ? 0 : l.clock;
    f.uOpen.value = l.open;
    f.uBrightness.value = p.brightness + listenGlow + l.output * 0.25;
    f.uGlitch.value = reduced ? 0 : p.glitch;
    f.uScan.value = p.scan;
    f.uTint.value = p.tint;

    r.uIntensity.value = p.ring + l.output * 0.6 + listenGlow;
    r.uTime.value = l.clock;
    b.uIntensity.value = p.ring + l.output * 0.5;
    b.uTime.value = l.clock;

    // Slow floating and a gentle turn of the head.
    if (groupRef.current && !reduced) {
      groupRef.current.position.y = Math.sin(l.clock * 0.9) * 0.05;
    }
    if (faceRef.current && !reduced) {
      faceRef.current.rotation.y = Math.sin(l.clock * 0.35) * 0.12;
      faceRef.current.rotation.x = Math.sin(l.clock * 0.27) * 0.04;
    }
  });

  useEffect(() => {
    faceMatRef.current?.uniforms.uColor.value.set(theme.primary);
    faceMatRef.current?.uniforms.uHot.value.set(theme.hot);
    ringMatRef.current?.uniforms.uColor.value.set(theme.glow);
    beamMatRef.current?.uniforms.uColor.value.set(theme.rim);
  }, [theme]);

  return (
    <group ref={groupRef}>
      {/* Light beam rising from the projector. */}
      <mesh position={[0, -0.95, -0.4]} renderOrder={-2}>
        <planeGeometry args={[FACE_SIZE * 1.1, 2.6]} />
        <shaderMaterial
          ref={beamMatRef}
          vertexShader={ringVertexShader}
          fragmentShader={beamFragmentShader}
          uniforms={beamUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </mesh>
      {/* Projector ring, seen in perspective. */}
      <mesh position={[0, -2.2, 0]} rotation={[-Math.PI / 2.35, 0, 0]} renderOrder={-1}>
        <planeGeometry args={[2.6, 2.6]} />
        <shaderMaterial
          ref={ringMatRef}
          vertexShader={ringVertexShader}
          fragmentShader={ringFragmentShader}
          uniforms={ringUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </mesh>
      <mesh
        ref={faceRef}
        position={[0, 0.15, 0]}
        onClick={(e) => {
          e.stopPropagation();
          onActivate?.();
        }}
        onPointerOver={() => {
          if (onActivate) document.body.style.cursor = "pointer";
        }}
        onPointerOut={() => {
          document.body.style.cursor = "";
        }}
      >
        <planeGeometry args={[FACE_SIZE, FACE_SIZE, segments, segments]} />
        <shaderMaterial
          ref={faceMatRef}
          vertexShader={holoVertexShader}
          fragmentShader={holoFragmentShader}
          uniforms={faceUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          side={THREE.DoubleSide}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}
