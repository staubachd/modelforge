import { useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type RefObject, type SetStateAction } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, GizmoHelper, GizmoViewport, Html, Line, OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { ModelStats, RenderedPart } from "../openscad/render";
import { plateStride } from "../openscad/layout";
import { edgesFor } from "../openscad/edges";
import { grams, INFILL } from "../openscad/printcheck";
import type { ParamValue } from "../openscad/params";
import type { ParamEffect } from "../openscad/paramProbe";
import type { Spot } from "../openscad/snapshot";
import { rich, t, tn, tx } from "../i18n";

/** Ein Regler mit seiner Nummer (gleich wie im Regler-Bereich) und – sobald ausgewertet – seiner Wirkung. */
export interface ParamMark {
  name: string;
  nr: number;
  label: string;
  effect?: ParamEffect;
}

/** „Regler im Modell“: Nummern am Modell, gelb = was der Regler ändert, orange = Modell mit Probewert. */
export interface ParamMapProps {
  on: boolean;
  onToggle: (on: boolean) => void;
  marks: ParamMark[];
  progress: { done: number; total: number } | null;
  failed: boolean;
  /** Hervorgehoben: überfahrener, sonst gewählter Regler. */
  active: string | null;
  selected: string | null;
  onHover: (name: string | null) => void;
  onSelect: (name: string | null) => void;
}

/** So viele Stellen lassen sich auf einmal markieren. */
export const MAX_SPOTS = 5;

/** „Stelle zeigen“: auf das Modell klicken und Claude im Chat sagen, was dort passieren soll. */
export interface SpotProps {
  on: boolean;
  onToggle: (on: boolean) => void;
  spots: Spot[];
  onAdd: (spot: Omit<Spot, "nr">) => void;
  onRemove: (nr: number) => void;
}

interface Props {
  parts: RenderedPart[];
  stats?: ModelStats;
  buildVolume: [number, number, number];
  busy?: string | null;
  error?: string | null;
  /** Referenzdatei, halbtransparent zum Vergleich eingeblendet. */
  ghost?: THREE.BufferGeometry;
  /** Was eingeblendet ist, z. B. „Referenz“ oder „Version 3“. */
  ghostLabel?: string;
  ghostVisible?: boolean;
  onGhostVisible?: (visible: boolean) => void;
  /** Ändert sich der Schlüssel, wird die Kamera neu auf das Modell ausgerichtet. */
  fitKey: string | number;
  /** Modell noch nicht gerendert: gespeichertes Vorschaubild und „Rendern“-Button zeigen. */
  pending?: { thumbnail?: string; onRender: () => void };
  /** Hinweis neben den Maßen in der Leiste über der Ansicht (z. B. Werkzeug-Warnung). */
  headNote?: ReactNode;
  /** Fußzeile (Versionsleiste) unter der 3D-Ansicht. */
  foot?: ReactNode;
  /** Überhang-Markierung von außen steuern (Druckprüfung im Inspektor). */
  overhang?: boolean;
  onOverhang?: (on: boolean) => void;
  paramMap?: ParamMapProps;
  spotting?: SpotProps;
}

/** Blickrichtungen der Ansichts-Knöpfe (vom Modell zur Kamera). Oben minimal gekippt, sonst kippt OrbitControls. */
const VIEWS = {
  iso: { label: "Iso", title: t("Schrägansicht (Ansicht zurücksetzen)"), dir: [0.75, -1.15, 0.85] },
  top: { label: t("Oben"), title: t("Draufsicht"), dir: [0, -0.001, 1] },
  front: { label: t("Vorne"), title: t("Vorderansicht (von −Y)"), dir: [0, -1, 0] },
  right: { label: t("Rechts"), title: t("Seitenansicht von rechts (+X)"), dir: [1, 0, 0] },
} as const;
type ViewName = keyof typeof VIEWS;

type Axis = 0 | 1 | 2;
const AXES = ["X", "Y", "Z"] as const;

/** Linien-Symbole für die Werkzeugleiste (24er-Raster, Strichstärke 2). */
const ICONS: Record<string, ReactNode> = {
  edges: <path d="M4 8 12 4l8 4v8l-8 4-8-4zM12 12v8M4 8l8 4 8-4" />,
  wire: <path d="M4 4h16v16H4zM4 12h16M12 4v16M4 4l16 16" />,
  overhang: <path d="M4 20h16M7 20V9h11M18 9l-4 6" />,
  section: <path d="M5 4h14v16H5zM3 13h18" />,
  measure: <path d="M3 17 17 3l4 4L7 21zM7 13l2 2M10 10l2 2M13 7l2 2" />,
  spot: <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11zM12 12.3a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6z" />,
  plate: <path d="M3 15l9 4 9-4-9-4zM3 15v2l9 4 9-4v-2" />,
  ghost: <path d="M3 8h12v12H3zM9 3h12v12" strokeDasharray="0" />,
  params: <path d="M4 6h6M14 6h6M4 12h2M10 12h10M4 18h10M18 18h2M12 4v4M8 10v4M16 16v4" />,
};
const Icon = ({ name }: { name: string }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {ICONS[name]}
  </svg>
);

/** `glass`: halbtransparent, damit man von unten durch die Platte auf das Modell schauen kann. */
function BuildPlate({ size, glass }: { size: [number, number, number]; glass: boolean }) {
  const [w, d, h] = size;
  const grid = useMemo(() => {
    const pts: number[] = [];
    for (let x = -w / 2; x <= w / 2 + 0.01; x += 10) pts.push(x, -d / 2, 0, x, d / 2, 0);
    for (let y = -d / 2; y <= d / 2 + 0.01; y += 10) pts.push(-w / 2, y, 0, w / 2, y, 0);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }, [w, d]);
  // Bauraum als dünner Rahmen, damit die Höhe sichtbar wird.
  const volume = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(w, d, h)), [w, d, h]);
  useDisposeOnReplace(grid);
  useDisposeOnReplace(volume);
  return (
    <group>
      {/* Oberseite knapp unter z = 0, sonst flimmert sie mit der Unterseite des Modells (v. a. durchsichtig) */}
      <mesh position={[0, 0, -0.65]} renderOrder={glass ? 1 : 0}>
        <boxGeometry args={[w, d, 1.2]} />
        <meshStandardMaterial key={String(glass)} color="#4a4b4d" roughness={0.95} transparent={glass} opacity={glass ? 0.35 : 1} depthWrite={!glass} />
      </mesh>
      <lineSegments geometry={grid} position={[0, 0, 0.02]}>
        <lineBasicMaterial key={String(glass)} color="#5e6064" transparent={glass} opacity={glass ? 0.5 : 1} />
      </lineSegments>
      <lineSegments geometry={volume} position={[0, 0, h / 2]}>
        <lineBasicMaterial color="#9ba1a7" transparent opacity={0.22} />
      </lineSegments>
      {/* Vorderkante markieren (−Y = vorne, wie in OpenSCAD/Bambu Studio) */}
      <mesh position={[0, -d / 2 - 2, -0.65]}>
        <boxGeometry args={[w, 4, 1.2]} />
        <meshStandardMaterial key={String(glass)} color="#3e444a" transparent={glass} opacity={glass ? 0.5 : 1} />
      </mesh>
    </group>
  );
}

/**
 * Gibt die GPU-Puffer einer Geometrie frei, sobald sie nicht mehr angezeigt wird. R3F macht das
 * bei per Prop übergebenen Geometrien nicht; wird sie später erneut gezeigt, lädt three.js sie neu hoch.
 */
function useDisposeOnReplace(geometry: THREE.BufferGeometry | undefined | null) {
  useEffect(() => () => geometry?.dispose(), [geometry]);
}

const OVERHANG_COS = Math.cos(THREE.MathUtils.degToRad(45)).toFixed(4);

/** Färbt Flächen rot, die steiler als 45° nach unten zeigen und nicht auf dem Bett liegen. */
function overhangShader(shader: THREE.WebGLProgramParametersWithUniforms) {
  const decl = "varying vec3 vOvPos;\nvarying vec3 vOvNormal;\n";
  shader.vertexShader =
    decl +
    shader.vertexShader.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\nvOvPos = (modelMatrix * vec4(position, 1.0)).xyz;\nvOvNormal = normalize(mat3(modelMatrix) * normal);",
    );
  // Unterseiten bekommen kaum Licht → zusätzlich leicht selbstleuchtend, damit das Rot deutlich bleibt.
  const cond = `vOvNormal.z < -${OVERHANG_COS} && vOvPos.z > 0.3`;
  shader.fragmentShader =
    decl +
    shader.fragmentShader
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>\nif (${cond}) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.16, 0.16), 0.85);`,
      )
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\nif (${cond}) totalEmissiveRadiance += vec3(0.35, 0.04, 0.04);`);
}

const isLight = (hex: string) => new THREE.Color(hex).getHSL({ h: 0, s: 0, l: 0 }).l > 0.35;

interface PartView {
  wireframe: boolean;
  edges: boolean;
  overhang: boolean;
  planes: THREE.Plane[];
}

function PartMesh({ geometry, color, view }: { geometry: THREE.BufferGeometry; color: string; view: PartView }) {
  const { wireframe, edges, overhang, planes } = view;
  const edgeGeo = useMemo(() => (edges ? edgesFor(geometry) : null), [geometry, edges]);
  useDisposeOnReplace(geometry);
  useDisposeOnReplace(edgeGeo);
  return (
    <group>
      <mesh geometry={geometry}>
        {/* key: Überhang-Shader braucht ein neu übersetztes Material */}
        <meshStandardMaterial
          key={overhang ? "overhang" : "plain"}
          color={color}
          roughness={0.55}
          metalness={0.05}
          wireframe={wireframe}
          polygonOffset
          polygonOffsetFactor={1}
          polygonOffsetUnits={1}
          clippingPlanes={planes}
          {...(overhang ? { onBeforeCompile: overhangShader } : {})}
        />
      </mesh>
      {planes.length > 0 && !wireframe && (
        // Bei einem Schnitt sieht man durch die offene Seite auf die Innenseiten – kräftig gefärbt
        // wirken sie wie eine Schnittfläche, Wandstärken sind so direkt sichtbar.
        <mesh geometry={geometry}>
          {/* leicht nach vorn versetzt, sonst flimmert die Bodenfläche mit dem Druckbett (beide auf z = 0) */}
          <meshBasicMaterial color="#E0475B" side={THREE.BackSide} clippingPlanes={planes} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-4} />
        </mesh>
      )}
      {edgeGeo && !wireframe && (
        <lineSegments geometry={edgeGeo}>
          <lineBasicMaterial color={isLight(color) ? "#20262d" : "#e3e8ee"} transparent opacity={0.55} clippingPlanes={planes} />
        </lineSegments>
      )}
    </group>
  );
}

/**
 * Vergleich (Referenz oder frühere Version): halbtransparent und durch das Modell hindurch sichtbar,
 * mit orangefarbenen Kanten – sonst verschwindet er, wenn er im aktuellen Modell liegt.
 */
function Ghost({ geometry }: { geometry: THREE.BufferGeometry }) {
  const edges = useMemo(() => edgesFor(geometry), [geometry]);
  useDisposeOnReplace(edges);
  return (
    <group renderOrder={2}>
      <mesh geometry={geometry} renderOrder={2}>
        <meshStandardMaterial color="#FF9F43" transparent opacity={0.3} depthWrite={false} depthTest={false} />
      </mesh>
      <lineSegments geometry={edges} renderOrder={3}>
        <lineBasicMaterial color="#E07A10" transparent opacity={0.9} depthTest={false} />
      </lineSegments>
    </group>
  );
}

const HIGHLIGHT = "#FFD43B";

/** Wirkung eines Reglers: veränderte Flächen gelb (auch verdeckt schwach sichtbar), Probewert orange. */
function ParamHighlight({ effect }: { effect: ParamEffect }) {
  useDisposeOnReplace(effect.changed);
  useDisposeOnReplace(effect.added);
  return (
    <group>
      {effect.changed && (
        <>
          <mesh geometry={effect.changed} renderOrder={4}>
            <meshBasicMaterial color={HIGHLIGHT} transparent opacity={0.85} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-6} />
          </mesh>
          <mesh geometry={effect.changed} renderOrder={4}>
            <meshBasicMaterial color={HIGHLIGHT} transparent opacity={0.18} side={THREE.DoubleSide} depthTest={false} depthWrite={false} />
          </mesh>
        </>
      )}
      {effect.added && <Ghost geometry={effect.added} />}
    </group>
  );
}

/**
 * Nummern der Regler am Modell. Was auf dem Bildschirm zu dicht beieinander läge, wird zu einer
 * Gruppe zusammengefasst – neu berechnet, sobald sich die Ansicht so ändert, dass sich die Gruppen ändern.
 */
function ParamMarkers({ map }: { map: ParamMapProps }) {
  const { camera, size, invalidate } = useThree();
  const items = useMemo(
    () => map.marks.flatMap((m) => (m.effect?.status === "ok" && m.effect.anchor ? [{ m, pos: new THREE.Vector3(...m.effect.anchor) }] : [])),
    [map.marks],
  );
  const [groups, setGroups] = useState<{ items: typeof items; idx: number[][] }>({ items: [], idx: [] });
  const v = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => invalidate(), [items, invalidate]);
  useFrame(() => {
    const DOT = 25; // Breite eines Knopfs samt Abstand
    const out: { x: number; y: number; idx: number[] }[] = [];
    items.forEach((it, i) => {
      v.copy(it.pos).project(camera);
      const x = ((v.x + 1) / 2) * size.width, y = ((1 - v.y) / 2) * size.height;
      const g = out.find((g) => {
        const n = g.idx.length + 1;
        return Math.abs(x - g.x) < (Math.min(n, 5) * DOT) / 2 + DOT / 2 && Math.abs(y - g.y) < (Math.ceil(n / 5) * DOT) / 2 + DOT / 2;
      });
      if (g) g.idx.push(i);
      else out.push({ x, y, idx: [i] });
    });
    const idx = out.map((g) => g.idx);
    if (groups.items !== items || idx.join(";") !== groups.idx.join(";")) setGroups({ items, idx });
  });
  if (groups.items !== items) return null;
  return (
    <>
      {groups.idx.map((g) => {
        const marks = g.map((i) => items[i].m);
        const active = marks.find((m) => m.name === map.active);
        return (
          <Html key={marks[0].name} position={items[g[0]].pos} center zIndexRange={active ? [31, 30] : [29, 10]}>
            <div className="pm-cluster" onPointerLeave={() => map.onHover(null)}>
              {marks.map((m) => (
                <button
                  key={m.name}
                  className={`pm-dot ${map.active === m.name ? "active" : ""} ${map.selected === m.name ? "selected" : ""}`}
                  onPointerEnter={() => map.onHover(m.name)}
                  onClick={() => map.onSelect(map.selected === m.name ? null : m.name)}
                  title={m.label}
                >
                  {m.nr}
                </button>
              ))}
              {active && <span className="pm-label">{active.label}</span>}
            </div>
          </Html>
        );
      })}
    </>
  );
}

export const fmtParam = (v: ParamValue | undefined) =>
  v === undefined ? "" : typeof v === "boolean" ? (v ? t("an") : t("aus")) : typeof v === "number" ? String(v).replace(".", ",") : `„${v}“`;

function ParamNote({ map }: { map: ParamMapProps }) {
  const m = map.marks.find((x) => x.name === map.active);
  if (m) {
    const e = m.effect;
    if (!e) return <span className="tb-note"><b className="pm-nr">{m.nr}</b>{" "}{t("{label}: wird noch ausgewertet …", { label: tx(m.label) })}</span>;
    if (e.status === "none") return <span className="tb-note"><b className="pm-nr">{m.nr}</b>{" "}{t("{label}: keine sichtbare Wirkung am Modell", { label: tx(m.label) })}</span>;
    if (e.status === "error") return <span className="tb-note"><b className="pm-nr">{m.nr}</b>{" "}{t("{label}: Probewert ließ sich nicht rendern", { label: tx(m.label) })}</span>;
    const size = e.sizeDelta
      .map((d, i) => (Math.abs(d) >= 0.05 ? `${AXES[i]} ${d > 0 ? "+" : "−"}${num(Math.abs(d))}` : ""))
      .filter(Boolean)
      .join(", ");
    return (
      <span className="tb-note">
        <b className="pm-nr">{m.nr}</b> {tx(m.label)}:{" "}
        {rich(e.added ? "{yellow} ändert sich, {orange} = mit {to} statt {from}" : "{yellow} ändert sich (mit {to} statt {from})", {
          yellow: <span className="pm-yellow">{t("gelb")}</span>,
          orange: <span className="pm-orange">{t("orange")}</span>,
          to: fmtParam(e.to),
          from: fmtParam(e.from),
        })}
        {size ? ` · ${t("Außenmaß {size} mm", { size })}` : e.share > 0.9 ? ` · ${t("fast das ganze Modell")}` : ""}
      </span>
    );
  }
  const silent = map.marks.filter((x) => x.effect && x.effect.status !== "ok").length;
  return (
    <span className="tb-note">
      {map.failed
        ? t("Regler ließen sich nicht auswerten – rendert das Modell fehlerfrei?")
        : map.progress
          ? t("Regler werden ausgewertet … {progress}", { progress: `${map.progress.done}/${map.progress.total}` })
          : t("Nummer anklicken oder Regler überfahren – gelb zeigt, was sich ändert")}
      {silent > 0 && !map.progress ? ` · ${t("{n} ohne sichtbare Wirkung", { n: silent })}` : ""}
    </span>
  );
}

/** Meldet, ob die Kamera unter dem Druckbett steht – nur beim Wechsel, nicht in jedem Bild. */
function CameraBelow({ onChange }: { onChange: (below: boolean) => void }) {
  const last = useRef<boolean | null>(null);
  useFrame(({ camera }) => {
    const below = camera.position.z < -0.5;
    if (below === last.current) return;
    last.current = below;
    onChange(below);
  });
  return null;
}

function CameraFit({ stats, fitKey, plate, dir }: { stats?: ModelStats; fitKey: string | number; plate: number; dir: readonly number[] }) {
  const { camera, controls, invalidate } = useThree() as unknown as {
    camera: THREE.PerspectiveCamera;
    controls: OrbitControlsImpl | null;
    invalidate: () => void;
  };
  const last = useRef<string | number | null>(null);
  useEffect(() => {
    if (!controls || last.current === fitKey) return;
    last.current = fitKey;
    const min = new THREE.Vector3(...(stats?.min ?? [-plate / 4, -plate / 4, 0]));
    const max = new THREE.Vector3(...(stats?.max ?? [plate / 4, plate / 4, plate / 4]));
    const center = min.clone().add(max).multiplyScalar(0.5);
    const radius = Math.max(max.distanceTo(min) / 2, 10);
    const dist = (radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2))) * 1.15;
    camera.position.copy(center).add(new THREE.Vector3(...dir).normalize().multiplyScalar(dist));
    camera.near = dist / 100;
    camera.far = dist * 50;
    camera.updateProjectionMatrix();
    controls.target.copy(center);
    controls.update();
    invalidate();
  }, [fitKey, stats, controls, camera, plate, dir, invalidate]);
  return null;
}

/** Bei frameloop="demand": neu zeichnen, wenn sich etwas außerhalb von React ändert (z. B. die Schnittebene). */
function RedrawOn({ value }: { value: unknown }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => invalidate(), [value, invalidate]);
  return null;
}

/** Klick auf das Modell: Punkt, Flächenrichtung (zum Betrachter) und getroffene Geometrie. */
interface Pick {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  geometry: THREE.BufferGeometry;
}

/** Meldet Klicks auf sichtbare Flächen des Modells; Drehen und Verschieben der Ansicht zählt nicht. */
function usePick(pickRoot: RefObject<THREE.Group | null>, planes: THREE.Plane[], onPick: (p: Pick) => void) {
  const { camera, gl } = useThree();
  const latest = useRef(onPick);
  latest.current = onPick;
  useEffect(() => {
    const el = gl.domElement;
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => {
      if (!down || !pickRoot.current || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
      const r = el.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, camera);
      // Nur sichtbare Flächen: weggeschnittene Bereiche überspringen, Kantenlinien ignorieren.
      const hit = ray
        .intersectObject(pickRoot.current, true)
        .find((i) => (i.object as THREE.Mesh).isMesh && planes.every((p) => p.distanceToPoint(i.point) >= -1e-3));
      if (!hit) return;
      const point = hit.point.clone();
      const normal = hit.face!.normal.clone();
      // Rückseite getroffen = Klick auf die gefärbte Schnittfläche: Gemeint ist der Punkt in der Schnittebene.
      if (normal.dot(ray.ray.direction) > 0 && planes[0]) {
        if (!ray.ray.intersectPlane(planes[0], point)) return;
        normal.copy(planes[0].normal).negate();
      }
      latest.current({ point, normal, geometry: (hit.object as THREE.Mesh).geometry });
    };
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointerup", onUp);
    return () => {
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointerup", onUp);
    };
  }, [camera, gl, planes, pickRoot]);
}

/** Stellen für Claude markieren: jeder Klick setzt eine Nummer. */
function SpotPick({ pickRoot, planes, parts, onAdd }: { pickRoot: RefObject<THREE.Group | null>; planes: THREE.Plane[]; parts: RenderedPart[]; onAdd: SpotProps["onAdd"] }) {
  usePick(pickRoot, planes, ({ point, normal, geometry }) => {
    const p = parts.find((x) => x.geometry === geometry);
    if (!p) return;
    const plane = planes[0];
    onAdd({
      point,
      normal,
      part: { name: p.name, label: p.label, object: p.object, offset: p.offset },
      cut: plane && { normal: plane.normal.clone(), constant: plane.constant },
    });
  });
  return null;
}

function SpotMarks({ spots, dot, onRemove }: { spots: Spot[]; dot: number; onRemove: (nr: number) => void }) {
  return (
    <group renderOrder={10}>
      {spots.map((s) => (
        <group key={s.nr} position={s.point}>
          <mesh>
            <sphereGeometry args={[dot, 16, 12]} />
            <meshBasicMaterial color="#5dbdc9" depthTest={false} />
          </mesh>
          <Html zIndexRange={[29, 10]}>
            <button className="spot-dot" onClick={() => onRemove(s.nr)} title={t("Markierung {nr} entfernen", { nr: s.nr })}>
              {s.nr}
            </button>
          </Html>
        </group>
      ))}
    </group>
  );
}

/** Messen: zwei Klicks auf das Modell → Abstand. Ein dritter Klick beginnt neu. */
function Measure({
  pickRoot,
  planes,
  points,
  setPoints,
  dot,
}: {
  pickRoot: RefObject<THREE.Group | null>;
  planes: THREE.Plane[];
  points: THREE.Vector3[];
  setPoints: Dispatch<SetStateAction<THREE.Vector3[]>>;
  dot: number;
}) {
  usePick(pickRoot, planes, ({ point }) => setPoints((ps) => (ps.length >= 2 ? [point] : [...ps, point])));

  const [a, b] = points;
  const fmt = (n: number) => n.toFixed(2).replace(".", ",");
  return (
    <group renderOrder={10}>
      {points.map((p, i) => (
        <mesh key={i} position={p}>
          <sphereGeometry args={[dot, 16, 12]} />
          <meshBasicMaterial color="#FFD43B" depthTest={false} />
        </mesh>
      ))}
      {a && b && (
        <>
          <Line points={[a, b]} color="#FFD43B" lineWidth={2} depthTest={false} />
          <Html position={a.clone().add(b).multiplyScalar(0.5)} center>
            <div className="measure-label">
              <strong>{fmt(a.distanceTo(b))} mm</strong>
              <span>
                ΔX {fmt(Math.abs(b.x - a.x))} · ΔY {fmt(Math.abs(b.y - a.y))} · ΔZ {fmt(Math.abs(b.z - a.z))}
              </span>
            </div>
          </Html>
        </>
      )}
    </group>
  );
}

const num = (n: number, d = 1) => n.toFixed(d).replace(".", ",");
const dims = (s: number[]) => s.map((n) => num(n)).join(" × ");

export default function Viewer({
  parts,
  stats,
  ghost,
  ghostLabel = t("Referenz"),
  ghostVisible = true,
  onGhostVisible,
  buildVolume,
  busy,
  error,
  fitKey,
  pending,
  headNote,
  foot,
  overhang: overhangProp,
  onOverhang,
  paramMap,
  spotting,
}: Props) {
  const ghostStats = useMemo<ModelStats | undefined>(() => {
    if (!ghost) return undefined;
    ghost.computeBoundingBox();
    const b = ghost.boundingBox!;
    return { min: b.min.toArray(), max: b.max.toArray(), size: b.getSize(new THREE.Vector3()).toArray(), volume: 0, triangles: 0 };
  }, [ghost]);
  useDisposeOnReplace(ghost);
  const [wireframe, setWireframe] = useState(false);
  const [edges, setEdges] = useState(true);
  const [overhangOwn, setOverhangOwn] = useState(false);
  const overhang = overhangProp ?? overhangOwn;
  const setOverhang = (on: boolean) => (onOverhang ? onOverhang(on) : setOverhangOwn(on));
  // Druckbett: an → durchsichtig → aus. Von unten betrachtet wird es automatisch durchsichtig.
  const [plateMode, setPlateMode] = useState<"solid" | "glass" | "off">("solid");
  const [cameraBelow, setCameraBelow] = useState(false);
  const showPlate = plateMode !== "off";
  const glassPlate = plateMode === "glass" || cameraBelow;
  const [view, setView] = useState<{ name: ViewName; n: number }>({ name: "iso", n: 0 });
  const [section, setSection] = useState<{ axis: Axis; pos: number } | null>(null);
  const [measuring, setMeasuring] = useState(false);
  const [points, setPoints] = useState<THREE.Vector3[]>([]);
  const pickRoot = useRef<THREE.Group>(null);
  const plates = stats?.plates ?? 1;
  const objects = stats?.objects;
  // Bei getrennten Druckobjekten zählt jedes Objekt einzeln, nicht die ganze Anordnung.
  const oversized = (objects ?? (stats ? [{ label: "", size: stats.size }] : [])).filter((o) => o.size.some((s, i) => s > buildVolume[i]));
  const tooBig = oversized.length > 0;
  const hasModel = parts.length > 0 && !!stats;

  // Eine Schnittebene, die beim Verschieben nur verändert wird (kein neues Material nötig).
  const plane = useMemo(() => new THREE.Plane(), []);
  const planes = useMemo(() => (section ? [plane] : []), [section != null, plane]); // eslint-disable-line react-hooks/exhaustive-deps
  if (section) {
    // Weggeschnitten wird die Seite, aus der die passende Ansicht schaut: rechts (+X), vorne (−Y), oben (+Z).
    plane.normal.set(section.axis === 0 ? -1 : 0, section.axis === 1 ? 1 : 0, section.axis === 2 ? -1 : 0);
    plane.constant = section.axis === 1 ? -section.pos : section.pos;
  }
  const partView = useMemo(() => ({ wireframe, edges, overhang, planes }), [wireframe, edges, overhang, planes]);

  // Neues Modell → Messpunkte verwerfen, Schnitt auf den neuen Bereich begrenzen.
  useEffect(() => {
    setPoints([]);
    setSection((s) => (s && stats ? { ...s, pos: Math.min(Math.max(s.pos, stats.min[s.axis]), stats.max[s.axis]) } : s));
  }, [stats]);
  useEffect(() => {
    if (!measuring) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setMeasuring(false);
      setPoints([]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [measuring]);

  const spotOn = !!spotting?.on && hasModel;
  const spots = spotting?.spots ?? [];
  const toggleSpots = (on: boolean) => {
    if (on) {
      setMeasuring(false);
      setPoints([]);
    }
    spotting?.onToggle(on);
  };
  const stopSpots = useRef(toggleSpots);
  stopSpots.current = toggleSpots;
  useEffect(() => {
    if (!spotOn) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && stopSpots.current(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [spotOn]);

  const startSection = (axis: Axis) => stats && setSection({ axis, pos: (stats.min[axis] + stats.max[axis]) / 2 });
  const radius = stats ? Math.max(Math.hypot(...stats.size) / 2, 5) : 50;

  const pmOn = !!paramMap?.on && hasModel;
  const pmEffect = pmOn ? paramMap!.marks.find((m) => m.name === paramMap!.active)?.effect : undefined;
  const hasNotes = (!!section && !!stats) || measuring || (!!ghost && ghostVisible) || overhang || pmOn || spotOn;

  return (
    <div className={`stage ${measuring || spotOn ? "measuring" : ""}`}>
      {/* Leiste über der 3D-Ansicht: Maße und Status links, Ansicht rechts – nichts davon liegt über dem Modell */}
      <div className="stage-bar">
        <div className="stage-info">
          {/* Bei einer Fehlermeldung die Maße des letzten gelungenen Renders ausblenden */}
          {stats && !(error && !busy) && (
            <span className={`stage-dims ${tooBig ? "warn" : ""}`}>
              <strong title={t("ca. {g} g PLA (Schätzung: {basis})", { g: Math.round(grams(stats)), basis: stats.area != null ? t("2 Wände, {infill} % Füllung", { infill: INFILL * 100 }) : t("massiv") })}>
                {objects ? tn(objects.length, "{n} Druckobjekt", "{n} Druckobjekte") : `${dims(stats.size)} mm`}
              </strong>
              {objects?.map((o) => (
                <span key={o.name} className={oversized.includes(o) ? "warn" : ""}>
                  {tx(o.label)} {dims(o.size)}
                  {plates > 1 ? t(", Platte {nr}", { nr: o.plate }) : ""}
                </span>
              ))}
              {plates > 1 && <span className="faint">{t("Vorschau – in Bambu Studio mit „Anordnen“ (A) verteilen")}</span>}
              {!objects && (stats.bodies ?? 1) > 1 && (
                <span className="faint" title={t("Eigene Teile? Claude bitten, sie als Druckobjekte anzulegen")}>
                  {t("{n} getrennte Körper in einem Objekt", { n: stats.bodies })}
                </span>
              )}
              {parts.length > 1 && (
                <span className="legend">
                  {parts.map((p) => (
                    <i key={p.name}>
                      <b style={{ background: p.color }} /> {tx(p.label)}
                    </i>
                  ))}
                </span>
              )}
            </span>
          )}
          {busy && (
            <span className="viewer-busy">
              <span className="spinner" /> {busy}
            </span>
          )}
          {headNote}
        </div>
        <div className="view-toolbar" role="toolbar" aria-label={t("Ansicht")}>
          {(Object.keys(VIEWS) as ViewName[]).map((v) => (
            <button
              key={v}
              className={`vt-text ${view.name === v ? "current" : ""}`}
              onClick={() => setView((s) => ({ name: v, n: s.n + 1 }))}
              title={VIEWS[v].title}
            >
              {VIEWS[v].label}
            </button>
          ))}
          <span className="vt-sep" aria-hidden="true" />
          <button className={edges ? "on" : ""} aria-pressed={edges} aria-label={t("Kantenlinien")} title={t("Kantenlinien")} onClick={() => setEdges(!edges)}>
            <Icon name="edges" />
          </button>
          <button className={wireframe ? "on" : ""} aria-pressed={wireframe} aria-label={t("Drahtgitter")} title={t("Drahtgitter")} onClick={() => setWireframe(!wireframe)}>
            <Icon name="wire" />
          </button>
          <button
            className={overhang ? "on danger" : ""}
            aria-pressed={overhang}
            aria-label={t("Überhänge markieren")}
            title={t("Überhänge steiler als 45° rot markieren")}
            onClick={() => setOverhang(!overhang)}
          >
            <Icon name="overhang" />
          </button>
          <button
            className={section ? "on" : ""}
            aria-pressed={!!section}
            aria-label={t("Schnittansicht")}
            disabled={!hasModel}
            onClick={() => (section ? setSection(null) : startSection(2))}
            title={t("Schnittansicht – Wandstärken und Innenleben prüfen")}
          >
            <Icon name="section" />
          </button>
          <button
            className={measuring ? "on" : ""}
            aria-pressed={measuring}
            aria-label={t("Messen")}
            disabled={!hasModel}
            onClick={() => {
              if (!measuring && spotOn) toggleSpots(false);
              setMeasuring(!measuring);
              setPoints([]);
            }}
            title={t("Abstand messen: zwei Punkte auf dem Modell anklicken (Esc beendet)")}
          >
            <Icon name="measure" />
          </button>
          {spotting && (
            <button
              className={spotOn ? "on spot-on" : ""}
              aria-pressed={spotOn}
              aria-label={t("Stelle zeigen")}
              disabled={!hasModel}
              onClick={() => toggleSpots(!spotOn)}
              title={t("Stelle zeigen: auf das Modell klicken und Claude im Gespräch sagen, was dort anders werden soll (Esc beendet)")}
            >
              <Icon name="spot" />
            </button>
          )}
          <button
            className={plateMode === "solid" ? "on" : plateMode === "glass" ? "half" : ""}
            aria-label={t("Druckbett: {state}", { state: plateMode === "solid" ? t("an") : plateMode === "glass" ? t("durchsichtig") : t("aus") })}
            onClick={() => setPlateMode((m) => (m === "solid" ? "glass" : m === "glass" ? "off" : "solid"))}
            title={t("Druckbett: an → durchsichtig (von unten durch die Platte schauen) → aus. Von unten wird es automatisch durchsichtig.")}
          >
            <Icon name="plate" />
          </button>
          {paramMap && (
            <button
              className={pmOn ? "on pm-on" : ""}
              aria-pressed={pmOn}
              aria-label={t("Regler im Modell zeigen")}
              disabled={!hasModel}
              onClick={() => paramMap.onToggle(!paramMap.on)}
              title={t("Regler im Modell zeigen: welcher Regler welche Stelle verändert")}
            >
              <Icon name="params" />
            </button>
          )}
          {ghost && (
            <button
              className={ghostVisible ? "on ghost-on" : ""}
              aria-pressed={ghostVisible}
              aria-label={t("{ghostLabel} orange einblenden", { ghostLabel })}
              onClick={() => onGhostVisible?.(!ghostVisible)}
              title={t("{ghostLabel} orange einblenden", { ghostLabel })}
            >
              <Icon name="ghost" />
            </button>
          )}
        </div>
      </div>

      {hasNotes && (
        <div className="stage-sub">
          {section && stats && (
            <div className="tb-panel">
              <span>{t("Schnitt")}</span>
              {AXES.map((a, i) => (
                <button key={a} className={section.axis === i ? "active" : ""} onClick={() => startSection(i as Axis)}>
                  {a}
                </button>
              ))}
              <input
                type="range"
                aria-label={t("Lage der Schnittebene")}
                min={stats.min[section.axis]}
                max={stats.max[section.axis]}
                step={Math.max(stats.size[section.axis] / 400, 0.01)}
                value={section.pos}
                onChange={(e) => setSection({ ...section, pos: Number(e.target.value) })}
              />
              <span className="tb-value">{num(section.pos)} mm</span>
            </div>
          )}
          {measuring && <span className="tb-note">{points.length < 2 ? t("Punkt {nr} anklicken …", { nr: points.length + 1 }) : t("Klicken für neue Messung, Esc beendet")}</span>}
          {spotOn && (
            <span className="tb-note">
              {spots.length >= MAX_SPOTS
                ? t("Höchstens {n} Stellen auf einmal", { n: MAX_SPOTS })
                : spots.length
                  ? t("Weitere Stelle anklicken oder links schreiben, was dort anders werden soll")
                  : t("Stelle am Modell anklicken")}
            </span>
          )}
          {ghost && ghostVisible && <span className="tb-note ghost">{t("{ghostLabel} eingeblendet (orange)", { ghostLabel })}</span>}
          {overhang && <span className="tb-note overhang">{t("Rot: Überhang über 45° (braucht ggf. Stützen)")}</span>}
          {pmOn && <ParamNote map={paramMap!} />}
        </div>
      )}
      {error && !busy && <div className="viewer-error">{tx(error)}</div>}

      <div className="stage-view">
        <div className="stage-canvas">
          <Canvas
            camera={{ fov: 40, up: [0, 0, 1], position: [200, -300, 250] }}
            dpr={[1, 2]}
            // Nur zeichnen, wenn sich etwas ändert (Kamera, Modell, Ansicht) – sonst läuft die GPU im Leerlauf mit 60 fps.
            frameloop="demand"
            onCreated={({ gl }) => {
              gl.localClippingEnabled = true;
            }}
          >
            <color attach="background" args={["#24282c"]} />
            <hemisphereLight args={[0xffffff, 0x666d77, 1.3]} />
            <directionalLight position={[150, -200, 300]} intensity={1.6} />
            <directionalLight position={[-200, 150, 120]} intensity={0.5} />
            {showPlate &&
              Array.from({ length: plates }, (_, i) => (
                <group key={i} position={[i * plateStride(buildVolume[0]), 0, 0]}>
                  <BuildPlate size={buildVolume} glass={glassPlate} />
                </group>
              ))}
            <CameraBelow onChange={setCameraBelow} />
            {/* Die Schnittebene wird direkt verändert, ohne dass R3F davon erfährt */}
            <RedrawOn value={section} />
            {showPlate && !glassPlate && hasModel && (
              // ContactShadows arbeitet mit Y nach oben → um X drehen; einmal je Modell berechnet.
              <group rotation={[Math.PI / 2, 0, 0]} position={[(stats.min[0] + stats.max[0]) / 2, (stats.min[1] + stats.max[1]) / 2, 0.05]}>
                <ContactShadows
                  key={parts.map((p) => p.geometry.uuid).join()}
                  frames={1}
                  scale={[stats.size[0] * 1.5 + 20, stats.size[1] * 1.5 + 20]}
                  far={Math.max(stats.size[2], 1)}
                  opacity={0.45}
                  blur={2.2}
                  resolution={512}
                />
              </group>
            )}
            <group ref={pickRoot}>
              {parts.map((p) => (
                <PartMesh key={p.name + p.geometry.uuid} geometry={p.geometry} color={p.color} view={partView} />
              ))}
            </group>
            {ghost && ghostVisible && <Ghost geometry={ghost} />}
            {pmEffect?.status === "ok" && <ParamHighlight effect={pmEffect} />}
            {pmOn && <ParamMarkers map={paramMap!} />}
            {measuring && <Measure pickRoot={pickRoot} planes={planes} points={points} setPoints={setPoints} dot={radius * 0.012} />}
            {spotOn && <SpotPick pickRoot={pickRoot} planes={planes} parts={parts} onAdd={spotting!.onAdd} />}
            {spots.length > 0 && <SpotMarks spots={spots} dot={radius * 0.012} onRemove={spotting!.onRemove} />}
            <OrbitControls makeDefault enableDamping dampingFactor={0.12} />
            <CameraFit
              stats={parts.length ? stats : (ghostStats ?? stats)}
              fitKey={`${fitKey}-${view.n}`}
              plate={buildVolume[0]}
              dir={VIEWS[view.name].dir}
            />
            <GizmoHelper alignment="bottom-right" margin={[52, 52]}>
              <GizmoViewport axisColors={["#E0475B", "#34C27A", "#4C8DFF"]} labelColor="#fff" disabled />
            </GizmoHelper>
          </Canvas>
        </div>
        {pending && !parts.length && !busy && (
          <div className="viewer-pending">
            {pending.thumbnail && <img src={pending.thumbnail} alt="" onError={(e) => (e.currentTarget.style.display = "none")} />}
            <button className="primary" onClick={pending.onRender}>
              {t("Rendern")}
            </button>
          </div>
        )}
        {!parts.length && !ghost && !busy && !error && !pending && (
          <div className="viewer-empty">
            {t("Noch kein Modell")}
            <br />
            {t("beschreibe links, was entstehen soll")}
          </div>
        )}
      </div>

      {foot && <div className="stage-foot">{foot}</div>}
    </div>
  );
}
