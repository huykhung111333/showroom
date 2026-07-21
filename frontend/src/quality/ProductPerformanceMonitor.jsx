import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { recordProduct3dEvent } from "../monitoring";

export function ProductPerformanceMonitor({ active = true, capabilityBucket, generation, onFrameWindow, tier }) {
  const samplesRef = useRef([]);
  useFrame((_, delta) => {
    if (!active) return;
    const samples = samplesRef.current;
    samples.push(Math.min(delta * 1000, 1000));
    if (samples.length < 120) return;
    samples.sort((a, b) => a - b);
    const p95 = samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.95))];
    samplesRef.current = [];
    onFrameWindow?.(p95);
    recordProduct3dEvent("product3d.frame_time", { capability_bucket: capabilityBucket, generation, result: "p95", tier }, p95);
  });
  return null;
}
