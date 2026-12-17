// Tests for camera fitting: a box must end up fully inside the view frustum.
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { fitCamera, measurePartCorners, measureParts } from "../scene/autoFrame";

function corners(box: THREE.Box3): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (const x of [box.min.x, box.max.x])
    for (const y of [box.min.y, box.max.y])
      for (const z of [box.min.z, box.max.z]) out.push(new THREE.Vector3(x, y, z));
  return out;
}

function expectFits(aspect: number, box: THREE.Box3) {
  const camera = new THREE.PerspectiveCamera(35, aspect, 0.01, 100);
  const { position, target } = fitCamera(camera, box, aspect, 1.25);
  camera.position.copy(position);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  for (const c of corners(box)) {
    const p = c.project(camera);
    expect(Math.abs(p.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(p.y)).toBeLessThanOrEqual(1);
  }
  return { position, target };
}

describe("fitCamera", () => {
  it("frames a unit box at aspect 1 with the target at the origin", () => {
    const box = new THREE.Box3(
      new THREE.Vector3(-0.5, -0.5, -0.5),
      new THREE.Vector3(0.5, 0.5, 0.5),
    );
    const { target } = expectFits(1, box);
    expect(target.length()).toBeLessThan(1e-9);
  });

  it("frames a wide box in a tall viewport and an offset box", () => {
    expectFits(0.5, new THREE.Box3(new THREE.Vector3(-3, -0.2, -1), new THREE.Vector3(3, 0.2, 1)));
    expectFits(2, new THREE.Box3(new THREE.Vector3(4, 4, 4), new THREE.Vector3(5, 7, 4.5)));
  });

  it("survives a zero or NaN aspect", () => {
    const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
    const box = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
    for (const aspect of [0, NaN]) {
      const { position } = fitCamera(camera, box, aspect);
      expect(Number.isFinite(position.x + position.y + position.z)).toBe(true);
    }
  });
});

describe("fitCamera fills the view", () => {
  function extent(box: THREE.Box3, aspect: number, spinning = false, turn = 0) {
    const camera = new THREE.PerspectiveCamera(35, aspect, 0.01, 100);
    const { position, target } = fitCamera(camera, box, aspect, 1.12, undefined, { spinning });
    camera.position.copy(position);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    const m = new THREE.Matrix4().makeRotationY(turn);
    let x = 0;
    let y = 0;
    for (const c of corners(box)) {
      const p = c.applyMatrix4(m).project(camera);
      x = Math.max(x, Math.abs(p.x));
      y = Math.max(y, Math.abs(p.y));
    }
    return { x, y };
  }

  it("lets a long, flat object fill a wide viewport", () => {
    const board = new THREE.Box3(
      new THREE.Vector3(-1.2, -0.05, -0.4),
      new THREE.Vector3(1.2, 0.05, 0.4),
    );
    const { x, y } = extent(board, 2.2);
    // One axis is the tight one, and the object reaches near the margin on it.
    expect(Math.max(x, y)).toBeGreaterThan(0.8);
    expect(Math.max(x, y)).toBeLessThanOrEqual(1);
  });

  it("keeps a spinning object in view at every angle", () => {
    const rod = new THREE.Box3(
      new THREE.Vector3(-1.5, -0.1, -0.1),
      new THREE.Vector3(1.5, 0.1, 0.1),
    );
    for (const turn of [0, 0.4, 0.8, 1.2, Math.PI / 2, 2.4]) {
      const { x, y } = extent(rod, 1.6, true, turn);
      expect(x).toBeLessThanOrEqual(1);
      expect(y).toBeLessThanOrEqual(1);
    }
  });
});

describe("measureParts", () => {
  it("measures as if entering parts were at full scale, ignoring the root's spin", () => {
    const root = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2));
    mesh.scale.setScalar(0.001);
    mesh.userData.oui3TargetScale = new THREE.Vector3(1, 1, 1);
    root.add(mesh);
    root.rotation.y = Math.PI / 4;
    const box = measureParts(root);
    expect(box.max.x).toBeCloseTo(1);
    expect(mesh.scale.x).toBeCloseTo(0.001);
    expect(root.rotation.y).toBeCloseTo(Math.PI / 4);
  });

  it("frames a cross-shaped assembly closer with measurePartCorners than with its union AABB", () => {
    const root = new THREE.Group();
    // Two slim perpendicular bars: the union AABB has four big empty corners.
    root.add(new THREE.Mesh(new THREE.BoxGeometry(4, 0.2, 0.3)));
    root.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 4)));
    const box = measureParts(root);
    const pts = measurePartCorners(root);
    const cam = new THREE.PerspectiveCamera(35, 1.8, 0.01, 100);
    const loose = fitCamera(cam, box, 1.8, 1.05);
    const tight = fitCamera(cam, box, 1.8, 1.05, undefined, { points: pts });
    expect(tight.position.length()).toBeLessThan(loose.position.length() * 0.85);
  });
});
