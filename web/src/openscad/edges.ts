import * as THREE from "three";

/** Ab diesem Winkel (Grad) zwischen zwei Flächen wird eine Kante gezeichnet. */
const EDGE_ANGLE = 30;

const cache = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/**
 * Kantenlinien eines Modellteils (für Viewer und Kontrollbilder), je Geometrie nur einmal berechnet.
 * Die Linien-Geometrie lebt so lange wie die Teil-Geometrie; die GPU-Puffer gibt der jeweilige Nutzer frei.
 */
export function edgesFor(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  let e = cache.get(geometry);
  if (!e) cache.set(geometry, (e = new THREE.EdgesGeometry(geometry, EDGE_ANGLE)));
  return e;
}
