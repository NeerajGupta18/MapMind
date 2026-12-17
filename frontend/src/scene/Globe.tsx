import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import type { FeatureCollection, MultiPolygon, Polygon } from "geojson";
import * as THREE from "three";
import { feature } from "topojson-client";
import type { Topology } from "topojson-specification";
import land from "world-atlas/land-110m.json";
import type { City } from "../lib/api";

const R = 2;
export function toVec(lat: number, lon: number, r = R) {
  const phi = ((90 - lat) * Math.PI) / 180;
  const theta = ((lon + 180) * Math.PI) / 180;
  return new THREE.Vector3(-r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(theta));
}

/** Rasterises Natural Earth land polygons once, so each dot can ask "am I on land?". */
function landMask() {
  const W = 720, H = 360;
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const geo = feature(land as unknown as Topology, (land as unknown as Topology).objects.land) as unknown as FeatureCollection;
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  for (const f of geo.features) {
    const g = f.geometry as MultiPolygon | Polygon;
    const polys = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
    for (const poly of polys) for (const ring of poly) {
      ring.forEach(([lon, lat], k) => (k ? ctx.lineTo : ctx.moveTo).call(ctx, ((lon! + 180) / 360) * W, ((90 - lat!) / 180) * H));
      ctx.closePath();
    }
  }
  ctx.fill("evenodd");
  const data = ctx.getImageData(0, 0, W, H).data;
  return (lat: number, lon: number) => data[(Math.min(H - 1, Math.floor(((90 - lat) / 180) * H)) * W + Math.min(W - 1, Math.floor(((lon + 180) / 360) * W))) * 4]! > 0;
}

/** Evenly spread dots: bright on land, faint over the sea. */
function Dots() {
  const [landPts, seaPts] = useMemo(() => {
    const isLand = landMask();
    const n = 12000, golden = Math.PI * (3 - Math.sqrt(5));
    const l: number[] = [], s: number[] = [];
    for (let i = 0; i < n; i++) {
      const y = 1 - (i / (n - 1)) * 2, rad = Math.sqrt(1 - y * y), t = golden * i;
      const x = Math.cos(t) * rad, z = Math.sin(t) * rad;
      const lat = (Math.asin(y) * 180) / Math.PI;
      const lon = ((Math.atan2(z, -x) * 180) / Math.PI) - 180;
      const lonN = ((lon + 540) % 360) - 180;
      if (isLand(lat, lonN)) l.push(x * R, y * R, z * R);
      else if (i % 7 === 0) s.push(x * R, y * R, z * R);
    }
    return [new Float32Array(l), new Float32Array(s)];
  }, []);
  return (
    <>
      <points><bufferGeometry><bufferAttribute attach="attributes-position" args={[landPts, 3]} /></bufferGeometry><pointsMaterial size={0.03} color="#5eead4" /></points>
      <points><bufferGeometry><bufferAttribute attach="attributes-position" args={[seaPts, 3]} /></bufferGeometry><pointsMaterial size={0.018} color="#0f766e" transparent opacity={0.6} /></points>
    </>
  );
}

function Pin({ city, active, busy, onPick }: { city: City; active: boolean; busy: boolean; onPick: () => void }) {
  const pos = useMemo(() => toVec(city.lat, city.lon, R * 1.01), [city]);
  const ring = useRef<THREE.Mesh>(null);
  const [hover, setHover] = useState(false);
  const q = useMemo(() => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), pos.clone().normalize()), [pos]);
  useFrame(({ clock }) => {
    if (!ring.current) return;
    const t = (clock.elapsedTime * (busy && active ? 1.6 : 0.8)) % 1;
    ring.current.scale.setScalar(1 + t * (active ? 3 : 1.6));
    (ring.current.material as THREE.MeshBasicMaterial).opacity = (1 - t) * (active ? 0.9 : 0.35);
  });
  const color = active ? "#fbbf24" : hover ? "#ffffff" : "#34d399";
  return (
    <group position={pos} quaternion={q}>
      <mesh onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick(); }}
        onPointerOver={(e) => { e.stopPropagation(); setHover(true); document.body.style.cursor = "pointer"; }}
        onPointerOut={() => { setHover(false); document.body.style.cursor = ""; }}>
        <circleGeometry args={[0.13, 16]} />
        <meshBasicMaterial transparent opacity={0} />
      </mesh>
      <mesh position={[0, 0, 0.01]}><circleGeometry args={[active ? 0.055 : 0.04, 20]} /><meshBasicMaterial color={color} /></mesh>
      <mesh ref={ring} position={[0, 0, 0.005]}><ringGeometry args={[0.05, 0.065, 32]} /><meshBasicMaterial color={color} transparent opacity={0.4} side={THREE.DoubleSide} /></mesh>
    </group>
  );
}

function Earth({ cities, active, busy, onPick, motion }: { cities: City[]; active: string | null; busy: boolean; onPick: (c: City) => void; motion: boolean }) {
  const group = useRef<THREE.Group>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const spin = useRef({ x: 0.35, y: 0, vy: motion ? 0.12 : 0 });
  const target = useRef<{ x: number; y: number } | null>(null);
  const { gl } = useThree();

  useEffect(() => {
    const c = cities.find((x) => x.name === active);
    if (!c) return;
    const v = toVec(c.lat, 0);
    target.current = { y: -((c.lon + 90) * Math.PI) / 180, x: Math.atan2(v.y, Math.hypot(v.x, v.z)) * 0.8 };
  }, [active, cities]);

  useEffect(() => {
    const el = gl.domElement;
    const coarse = matchMedia("(pointer: coarse)").matches;
    if (coarse) { el.style.touchAction = "pan-y"; return; }
    const down = (e: PointerEvent) => { drag.current = { x: e.clientX, y: e.clientY }; target.current = null; };
    const move = (e: PointerEvent) => {
      if (!drag.current) return;
      spin.current.y += (e.clientX - drag.current.x) * 0.006;
      spin.current.x = Math.max(-1, Math.min(1, spin.current.x + (e.clientY - drag.current.y) * 0.004));
      drag.current = { x: e.clientX, y: e.clientY };
    };
    const up = () => { drag.current = null; };
    el.addEventListener("pointerdown", down); addEventListener("pointermove", move); addEventListener("pointerup", up);
    return () => { el.removeEventListener("pointerdown", down); removeEventListener("pointermove", move); removeEventListener("pointerup", up); };
  }, [gl]);

  useFrame((_, d) => {
    const s = spin.current;
    if (target.current) {
      // Turn the globe so the chosen city faces the viewer.
      const diff = Math.atan2(Math.sin(target.current.y - s.y), Math.cos(target.current.y - s.y));
      s.y += diff * Math.min(1, d * 3);
      s.x += (target.current.x - s.x) * Math.min(1, d * 3);
    } else if (!drag.current) s.y += s.vy * d;
    if (group.current) { group.current.rotation.y = s.y; group.current.rotation.x = s.x; }
  });

  return (
    <group ref={group}>
      <mesh><sphereGeometry args={[R * 0.985, 64, 64]} /><meshBasicMaterial color="#06201c" /></mesh>
      <Dots />
      {cities.map((c) => <Pin key={c.name} city={c} active={c.name === active} busy={busy} onPick={() => onPick(c)} />)}
    </group>
  );
}

export default function Globe(props: { cities: City[]; active: string | null; busy: boolean; onPick: (c: City) => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);
  const [motion, setMotion] = useState(true);
  useEffect(() => {
    setMotion(!matchMedia("(prefers-reduced-motion: reduce)").matches);
    const io = new IntersectionObserver(([e]) => setVisible(e!.isIntersecting));
    if (wrap.current) io.observe(wrap.current);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={wrap} className="relative size-full">
      <div className="absolute inset-[12%] rounded-full bg-emerald-400/10 blur-3xl" />
      <Canvas dpr={[1, 1.75]} frameloop={visible ? "always" : "never"} camera={{ position: [0, 0, 6.2], fov: 42 }} gl={{ antialias: true, alpha: true }}>
        <Earth {...props} motion={motion} />
      </Canvas>
    </div>
  );
}
