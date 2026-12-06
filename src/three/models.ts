import * as THREE from 'three';
import { materialSet, heatMaterial, flowMaterial } from './materials';

export interface Scene3D {
  group: THREE.Group;
  /** Weak point in world coords — HUD + heatmap + crack converge here. */
  weakPoint: THREE.Vector3;
  /** Per-act update: act is 1..5, progress 0..1 within act. */
  update(act: number, progress: number, time: number): void;
  dispose(): void;
}

type BuildFn = () => { group: THREE.Group; weakPoint: THREE.Vector3; update: Scene3D['update'] };

function buildFuselage(): ReturnType<BuildFn> {
  const group = new THREE.Group();
  const weak = new THREE.Vector3(0.9, 0.75, 0.8);

  const r = 1.0;
  const len = 4.0;
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(r, r, len, 48, 1, true),
    materialSet.rivetedSkin,
  );
  barrel.rotation.z = Math.PI / 2;
  group.add(barrel);

  const nose = new THREE.Mesh(
    new THREE.SphereGeometry(r, 48, 32, 0, Math.PI * 2, 0, Math.PI / 2),
    materialSet.rivetedSkin,
  );
  nose.rotation.z = -Math.PI / 2;
  nose.position.x = len / 2;
  group.add(nose);

  const tail = new THREE.Mesh(
    new THREE.ConeGeometry(r, 1.2, 48, 1, true),
    materialSet.rivetedSkin,
  );
  tail.rotation.z = Math.PI / 2;
  tail.position.x = -len / 2 - 0.6;
  group.add(tail);

  // Row of windows along the barrel
  const winGeo = new THREE.CapsuleGeometry(0.13, 0.1, 8, 16);
  winGeo.rotateX(Math.PI / 2);
  const windows: THREE.Mesh[] = [];
  for (let i = -2; i <= 2; i++) {
    const w = new THREE.Mesh(winGeo, materialSet.glass);
    const a = (i / 6) * Math.PI - Math.PI / 2;
    w.position.set(i * 0.7, 0.35, Math.cos(a) * r * 0.98);
    w.lookAt(w.position.clone().multiplyScalar(2));
    group.add(w);
    windows.push(w);
  }
  // Hero window at weak point
  const hero = new THREE.Mesh(
    new THREE.CylinderGeometry(0.34, 0.34, 0.06, 48),
    materialSet.glass,
  );
  hero.rotation.x = Math.PI / 2;
  hero.position.copy(weak);
  group.add(hero);

  const frame = new THREE.Mesh(
    new THREE.TorusGeometry(0.38, 0.05, 12, 48),
    materialSet.brushedAluminum,
  );
  frame.position.copy(weak);
  group.add(frame);

  // Stringers
  const strGeo = new THREE.CylinderGeometry(0.02, 0.02, len * 0.98, 8);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const s = new THREE.Mesh(strGeo, materialSet.darkSteel);
    s.rotation.z = Math.PI / 2;
    s.position.set(0, Math.cos(a) * r * 0.99, Math.sin(a) * r * 0.99);
    group.add(s);
  }

  // Heatmap overlay on the hero frame corner
  const heatPatch = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 24, 16),
    heatMaterial(0),
  );
  heatPatch.position.copy(weak);
  group.add(heatPatch);

  const crack = new THREE.Group();
  crack.position.copy(weak);
  for (let i = 0; i < 5; i++) {
    const seg = new THREE.Mesh(
      new THREE.BoxGeometry(0.02, 0.12 + i * 0.04, 0.02),
      heatMaterial(1),
    );
    seg.rotation.z = (i - 2) * 0.5;
    seg.position.x = i * 0.05;
    crack.add(seg);
  }
  crack.visible = false;
  group.add(crack);

  // Force-flow arcs
  const flowLines: THREE.Mesh[] = [];
  for (let i = 0; i < 5; i++) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-2.4, -0.4 + i * 0.2, 0.4),
      new THREE.Vector3(-0.6, 0.6 + i * 0.12, 0.9),
      weak.clone(),
      new THREE.Vector3(1.6, -0.2 + i * 0.18, 0.6),
      new THREE.Vector3(2.6, 0.1 + i * 0.2, 0.3),
    ]);
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 60, 0.012, 8, false),
      flowMaterial(0),
    );
    flowLines.push(tube);
    group.add(tube);
  }

  const update: Scene3D['update'] = (act, progress, time) => {
    crack.visible = act === 3 && progress > 0.4;
    if (crack.visible) {
      const s = 0.2 + (progress - 0.4) * 1.6;
      crack.scale.setScalar(s);
    }
    const heatAmt = act === 3 ? 0.7 + Math.sin(time * 8) * 0.3 : act === 4 && progress < 0.5 ? 0.5 : act === 2 ? 0.25 : 0;
    (heatPatch.material as THREE.MeshStandardMaterial).emissiveIntensity = heatAmt * 2.4;
    heatPatch.visible = heatAmt > 0.05;
    flowLines.forEach((fl, i) => {
      const m = fl.material as THREE.MeshStandardMaterial;
      if (act === 5) {
        m.emissiveIntensity = 1.6 + Math.sin(time * 4 + i) * 0.6;
        m.opacity = 0.75;
      } else if (act === 2) {
        m.emissiveIntensity = 0.8;
        m.opacity = 0.4;
      } else if (act === 3) {
        m.emissiveIntensity = 1.4;
        m.opacity = 0.5;
        fl.traverse(() => {});
      } else {
        m.opacity = 0;
      }
    });
    const swell = act === 2 ? 1 + 0.015 * Math.sin(time * 2) : 1;
    group.scale.setScalar(swell);
  };

  return { group, weakPoint: weak, update };
}

function buildBridge(): ReturnType<BuildFn> {
  const group = new THREE.Group();
  const weak = new THREE.Vector3(0, 0, 0);
  const span = 6;

  const deck = new THREE.Mesh(new THREE.BoxGeometry(span, 0.15, 1.2), materialSet.weatheredConcrete);
  group.add(deck);

  const towerGeo = new THREE.BoxGeometry(0.25, 2.4, 0.35);
  for (const tx of [-2.2, 2.2]) {
    const t = new THREE.Mesh(towerGeo, materialSet.weatheredConcrete);
    t.position.set(tx, 1.2, 0);
    group.add(t);
  }

  const cableMat = materialSet.steelCable;
  for (let i = -5; i <= 5; i++) {
    if (i === 0) continue;
    for (const side of [-0.5, 0.5]) {
      const from = new THREE.Vector3(i * 0.55, 0.08, side);
      const tx = from.x > 0 ? 2.2 : -2.2;
      const curve = new THREE.LineCurve3(new THREE.Vector3(tx, 2.3, side), from);
      const cableLength = curve.getPoint(0).distanceTo(curve.getPoint(1));
      const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, cableLength, 6), cableMat);
      cable.position.copy(curve.getPoint(0.5));
      cable.lookAt(from);
      cable.rotateX(Math.PI / 2);
      group.add(cable);
    }
  }

  const mainCableCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-2.2, 2.3, 0),
    new THREE.Vector3(-1.1, 0.6, 0),
    new THREE.Vector3(0, 0.25, 0),
    new THREE.Vector3(1.1, 0.6, 0),
    new THREE.Vector3(2.2, 2.3, 0),
  ]);
  const mainCable = new THREE.Mesh(
    new THREE.TubeGeometry(mainCableCurve, 80, 0.03, 8, false),
    materialSet.steelCable,
  );
  group.add(mainCable);

  const heatPatch = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.18, 1.0), heatMaterial(0));
  heatPatch.position.set(0, 0.01, 0);
  group.add(heatPatch);

  const crack = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.04, 0.04), heatMaterial(1));
  crack.position.set(0, 0.09, 0);
  crack.visible = false;
  group.add(crack);

  const flowLines: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-3, 0.05 + i * 0.03, -0.4 + i * 0.25),
      new THREE.Vector3(-1, 0.1, 0),
      weak.clone(),
      new THREE.Vector3(1, 0.1, 0),
      new THREE.Vector3(3, 0.05 + i * 0.03, 0.4 - i * 0.25),
    ]);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 60, 0.012, 8, false), flowMaterial(0));
    flowLines.push(tube);
    group.add(tube);
  }

  const update: Scene3D['update'] = (act, progress, time) => {
    const sway =
      act === 3
        ? Math.sin(time * 6.5) * 0.28 * Math.sin(time * 1.2)
        : act === 2
          ? Math.sin(time * 3) * 0.06
          : act === 5
            ? Math.sin(time * 2) * 0.012
            : Math.sin(time * 2.5) * 0.02;
    deck.rotation.z = sway;
    deck.position.y = Math.sin(time * 4) * Math.abs(sway) * 0.3;
    mainCable.rotation.z = sway * 0.6;
    crack.visible = act === 3 && progress > 0.45;
    (heatPatch.material as THREE.MeshStandardMaterial).emissiveIntensity =
      act === 3 ? 2 + Math.sin(time * 9) : act === 4 ? 1.2 : act === 2 ? 0.6 : 0;
    heatPatch.visible = act >= 2 && act <= 4;
    flowLines.forEach((fl, i) => {
      const m = fl.material as THREE.MeshStandardMaterial;
      if (act === 5) {
        m.emissiveIntensity = 1.6 + Math.sin(time * 4 + i) * 0.6;
        m.opacity = 0.75;
      } else if (act === 2 || act === 3) {
        m.emissiveIntensity = 1.2;
        m.opacity = 0.45;
      } else {
        m.opacity = 0;
      }
    });
  };

  return { group, weakPoint: weak, update };
}

function buildTrain(): ReturnType<BuildFn> {
  const group = new THREE.Group();
  const weak = new THREE.Vector3(1.6, 0.1, 0);

  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.5, 3.2, 16, 32), materialSet.brushedAluminum);
  body.rotation.z = Math.PI / 2;
  body.position.x = -0.4;
  group.add(body);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.6, 32), materialSet.brushedAluminum);
  nose.rotation.z = -Math.PI / 2;
  nose.position.set(2.0, 0, 0);
  group.add(nose);

  const strip = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.08, 0.02), flowMaterial(1));
  strip.position.set(-0.3, 0.1, 0.5);
  group.add(strip);

  const railGeo = new THREE.BoxGeometry(7, 0.06, 0.1);
  for (const rz of [-0.55, 0.55]) {
    const rail = new THREE.Mesh(railGeo, materialSet.darkSteel);
    rail.position.set(0, -0.62, rz);
    group.add(rail);
  }
  const slab = new THREE.Mesh(new THREE.BoxGeometry(7, 0.12, 1.6), materialSet.weatheredConcrete);
  slab.position.y = -0.7;
  group.add(slab);

  // Tunnel mouth
  const tunnel = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 2.4, 32, 1, true), materialSet.weatheredConcrete);
  tunnel.rotation.z = Math.PI / 2;
  tunnel.position.set(3.6, 0.1, 0);
  group.add(tunnel);

  // Pressure wave
  const wave = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.04, 12, 40), heatMaterial(1));
  wave.rotation.y = Math.PI / 2;
  wave.position.set(2.6, 0, 0);
  wave.visible = false;
  group.add(wave);

  const flowLines: THREE.Mesh[] = [];
  for (let i = 0; i < 5; i++) {
    const yy = -0.3 + i * 0.15;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(3.4, yy, -0.8 + i * 0.35),
      new THREE.Vector3(2.4, yy + 0.15, -0.4 + i * 0.2),
      weak.clone(),
      new THREE.Vector3(1.0, yy, 0.3),
      new THREE.Vector3(-1.5, yy, 0.6 - i * 0.3),
    ]);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 60, 0.012, 8, false), flowMaterial(0));
    flowLines.push(tube);
    group.add(tube);
  }

  const update: Scene3D['update'] = (act, progress, time) => {
    const run = act === 2 || act === 3;
    body.position.x = -0.4 + (run ? Math.sin(time * 1.5) * 0.3 : 0);
    nose.position.x = 2.0 + (run ? Math.sin(time * 1.5) * 0.3 : 0);
    wave.visible = act === 3;
    if (act === 3) {
      wave.position.set(2.4 + ((time * 1.6) % 1.4), 0, 0);
      wave.scale.setScalar(0.6 + Math.sin(time * 5) * 0.25);
    }
    flowLines.forEach((fl, i) => {
      const m = fl.material as THREE.MeshStandardMaterial;
      if (act === 5) {
        m.emissiveIntensity = 1.6 + Math.sin(time * 4 + i) * 0.6;
        m.opacity = 0.75;
      } else if (act === 3) {
        m.emissiveIntensity = 1.6;
        m.opacity = 0.55;
      } else if (act === 2) {
        m.emissiveIntensity = 0.8;
        m.opacity = 0.35;
      } else {
        m.opacity = 0;
      }
    });
  };

  return { group, weakPoint: weak, update };
}

function buildTurbine(): ReturnType<BuildFn> {
  const group = new THREE.Group();
  const weak = new THREE.Vector3(0.9, 0.35, 0.3);

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.5, 32), materialSet.darkSteel);
  hub.rotation.x = Math.PI / 2;
  group.add(hub);

  const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 0.12, 48), materialSet.brushedAluminum);
  disc.rotation.x = Math.PI / 2;
  group.add(disc);

  const bladeGeo = new THREE.BoxGeometry(0.9, 0.16, 0.04);
  bladeGeo.translate(0.75, 0, 0);
  const rotor = new THREE.Group();
  for (let i = 0; i < 9; i++) {
    const b = new THREE.Mesh(bladeGeo, materialSet.brushedAluminum);
    b.rotation.z = (i / 9) * Math.PI * 2;
    rotor.add(b);
  }
  rotor.add(disc);
  rotor.add(hub);
  group.add(rotor);

  const heatPatch = new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 14), heatMaterial(0));
  heatPatch.position.copy(weak);
  group.add(heatPatch);

  const crack = new THREE.Group();
  crack.position.copy(weak);
  for (let i = 0; i < 4; i++) {
    const seg = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.1 + i * 0.03, 0.02), heatMaterial(1));
    seg.rotation.z = (i - 1.5) * 0.5;
    seg.position.x = i * 0.04;
    crack.add(seg);
  }
  crack.visible = false;
  group.add(crack);

  const flowLines: THREE.Mesh[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(a) * 2.2, Math.sin(a) * 2.2, 0.5),
      new THREE.Vector3(Math.cos(a) * 1.4, Math.sin(a) * 1.4, 0.2),
      weak.clone(),
      new THREE.Vector3(Math.cos(a + 0.4) * 1.4, Math.sin(a + 0.4) * 1.4, -0.2),
      new THREE.Vector3(Math.cos(a + 0.8) * 2.2, Math.sin(a + 0.8) * 2.2, -0.5),
    ]);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 60, 0.012, 8, false), flowMaterial(0));
    flowLines.push(tube);
    group.add(tube);
  }

  const update: Scene3D['update'] = (act, progress, time) => {
    const spinRate = act === 3 ? 4 : act === 4 ? 1.5 : act === 5 ? 0.9 : 2;
    rotor.rotation.z += spinRate * 0.016;
    crack.visible = act === 3 && progress > 0.4;
    (heatPatch.material as THREE.MeshStandardMaterial).emissiveIntensity =
      act === 3 ? 2.4 + Math.sin(time * 10) : act === 4 && progress < 0.5 ? 1.4 : act === 2 ? 0.7 : 0;
    heatPatch.visible = act >= 2 && act <= 4;
    flowLines.forEach((fl, i) => {
      const m = fl.material as THREE.MeshStandardMaterial;
      if (act === 5) {
        m.emissiveIntensity = 1.6 + Math.sin(time * 4 + i) * 0.6;
        m.opacity = 0.75;
      } else if (act === 2 || act === 3) {
        m.emissiveIntensity = 1.2;
        m.opacity = 0.45;
      } else {
        m.opacity = 0;
      }
    });
  };

  return { group, weakPoint: weak, update };
}

function buildVessel(): ReturnType<BuildFn> {
  const group = new THREE.Group();
  const weak = new THREE.Vector3(0.85, 0.55, 0.4);

  const shell = new THREE.Mesh(new THREE.SphereGeometry(1.1, 48, 32), materialSet.brushedAluminum);
  group.add(shell);

  const water = new THREE.Mesh(new THREE.SphereGeometry(1.02, 32, 24), materialSet.water);
  water.scale.set(0.98, 0.98, 0.98);
  group.add(water);

  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.7, 24), materialSet.darkSteel);
  nozzle.rotation.z = -Math.PI / 4;
  nozzle.position.set(1.05, 0.65, 0.35);
  group.add(nozzle);

  const legs = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.0, 12), materialSet.darkSteel);
    leg.position.set(Math.cos(a) * 0.7, -1.4, Math.sin(a) * 0.7);
    legs.add(leg);
  }
  group.add(legs);

  const heatPatch = new THREE.Mesh(new THREE.SphereGeometry(0.17, 20, 14), heatMaterial(0));
  heatPatch.position.copy(weak);
  group.add(heatPatch);

  const crack = new THREE.Group();
  crack.position.copy(weak);
  for (let i = 0; i < 4; i++) {
    const seg = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.1 + i * 0.04, 0.02), heatMaterial(1));
    seg.rotation.z = (i - 1.5) * 0.5;
    seg.position.x = i * 0.04;
    crack.add(seg);
  }
  crack.visible = false;
  group.add(crack);

  const flowLines: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(a) * 2.2, -1.2, Math.sin(a) * 0.6),
      new THREE.Vector3(Math.cos(a) * 1.5, -0.4, Math.sin(a) * 0.4),
      weak.clone(),
      new THREE.Vector3(Math.cos(a + 0.5) * 1.5, 0.8, Math.sin(a + 0.5) * 0.4),
      new THREE.Vector3(Math.cos(a + 1) * 2.2, 1.4, Math.sin(a + 1) * 0.6),
    ]);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 60, 0.012, 8, false), flowMaterial(0));
    flowLines.push(tube);
    group.add(tube);
  }

  const update: Scene3D['update'] = (act, progress, time) => {
    const swell = act === 2 ? 1 + 0.02 * Math.sin(time * 3) : 1;
    shell.scale.setScalar(swell);
    water.scale.setScalar(swell * 0.96);
    crack.visible = act === 3 && progress > 0.4;
    (heatPatch.material as THREE.MeshStandardMaterial).emissiveIntensity =
      act === 3 ? 2.4 + Math.sin(time * 9) : act === 4 && progress < 0.5 ? 1.4 : act === 2 ? 0.7 : 0;
    heatPatch.visible = act >= 2 && act <= 4;
    flowLines.forEach((fl, i) => {
      const m = fl.material as THREE.MeshStandardMaterial;
      if (act === 5) {
        m.emissiveIntensity = 1.6 + Math.sin(time * 4 + i) * 0.6;
        m.opacity = 0.75;
      } else if (act === 2 || act === 3) {
        m.emissiveIntensity = 1.2;
        m.opacity = 0.45;
      } else {
        m.opacity = 0;
      }
    });
  };

  return { group, weakPoint: weak, update };
}

/**
 * A compact shell with a supercharged V8 dropped into the bay — the “build it
 * the simple way” reel: donor car, crate motor, mounts, fuel/wiring, first start.
 * Step 1 the shell is solid, steps 2–4 it turns into a cutaway so the install
 * reads, step 5 the hood is back on and it spins the tyres.
 */
function buildCar(): ReturnType<BuildFn> {
  const group = new THREE.Group();
  const weak = new THREE.Vector3(1.16, 0.9, 0);

  // Cloned so the shell can go see-through without touching the shared material.
  const shellMat = materialSet.carPaint.clone();
  shellMat.transparent = true;
  shellMat.opacity = 0.96;

  // ---- body shell ---------------------------------------------------------
  const shape = new THREE.Shape();
  shape.moveTo(-2.05, 0.16);
  shape.lineTo(2.02, 0.16);
  shape.lineTo(2.06, 0.6);
  shape.lineTo(1.88, 0.94);
  shape.lineTo(0.6, 1.0);
  shape.lineTo(-0.1, 1.58);
  shape.lineTo(-1.18, 1.62);
  shape.lineTo(-1.9, 1.1);
  shape.lineTo(-2.06, 0.66);
  shape.closePath();

  const bodyGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 1.6,
    bevelEnabled: true,
    bevelThickness: 0.1,
    bevelSize: 0.1,
    bevelSegments: 3,
    curveSegments: 12,
  });
  bodyGeo.translate(0, 0, -0.8);
  const body = new THREE.Mesh(bodyGeo, shellMat);
  group.add(body);

  // Greenhouse: a glass band that sits proud of the shell so windows read.
  const glass = new THREE.Shape();
  glass.moveTo(0.55, 1.0);
  glass.lineTo(-0.1, 1.55);
  glass.lineTo(-1.15, 1.59);
  glass.lineTo(-1.85, 1.1);
  glass.lineTo(-1.8, 1.05);
  glass.lineTo(-1.14, 1.5);
  glass.lineTo(-0.14, 1.46);
  glass.lineTo(0.44, 0.97);
  glass.closePath();
  const glassGeo = new THREE.ExtrudeGeometry(glass, {
    depth: 1.86,
    bevelEnabled: false,
    curveSegments: 8,
  });
  glassGeo.translate(0, 0, -0.93);
  const cabin = new THREE.Mesh(glassGeo, materialSet.glass);
  group.add(cabin);

  // ---- wheels -------------------------------------------------------------
  const wheels: THREE.Group[] = [];
  const rearWheels: THREE.Group[] = [];
  const makeWheel = (x: number, z: number, radius: number, width: number) => {
    const wheel = new THREE.Group();
    const tyre = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width, 30), materialSet.rubber);
    tyre.rotation.x = Math.PI / 2;
    wheel.add(tyre);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.6, radius * 0.6, width * 1.02, 24), materialSet.chrome);
    rim.rotation.x = Math.PI / 2;
    wheel.add(rim);
    for (let i = 0; i < 5; i++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(radius * 0.92, 0.05, width * 0.5), materialSet.darkSteel);
      spoke.rotation.z = (i / 5) * Math.PI * 2;
      wheel.add(spoke);
    }
    wheel.position.set(x, radius, z);
    wheels.push(wheel);
    group.add(wheel);
    return wheel;
  };
  makeWheel(1.33, 0.9, 0.56, 0.34);
  makeWheel(1.33, -0.9, 0.56, 0.34);
  rearWheels.push(makeWheel(-1.33, 0.92, 0.63, 0.44));
  rearWheels.push(makeWheel(-1.33, -0.92, 0.63, 0.44));

  // ---- engine -------------------------------------------------------------
  const engine = new THREE.Group();
  const block = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.52, 0.78), materialSet.darkSteel);
  block.position.set(1.16, 0.62, 0);
  engine.add(block);

  for (const s of [-1, 1]) {
    const bank = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.3, 0.26), materialSet.brushedAluminum);
    bank.position.set(1.16, 0.92, s * 0.26);
    bank.rotation.x = -s * 0.42;
    engine.add(bank);

    for (let i = 0; i < 3; i++) {
      const header = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.52, 10), materialSet.steelCable);
      header.position.set(0.86 + i * 0.24, 0.44, s * 0.44);
      header.rotation.z = 0.35;
      engine.add(header);
    }
  }

  const blower = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.24, 0.58), materialSet.chrome);
  blower.position.set(1.12, 1.06, 0);
  engine.add(blower);

  const pulleys: THREE.Mesh[] = [];
  for (const p of [
    [1.46, 1.06, 0.17],
    [1.46, 0.82, -0.2],
  ]) {
    const pulley = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.1, 18), materialSet.chrome);
    pulley.rotation.x = Math.PI / 2;
    pulley.position.set(p[0], p[1], p[2]);
    engine.add(pulley);
    pulleys.push(pulley);
  }
  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.42, 0.06), materialSet.rubber);
  belt.position.set(1.46, 0.94, -0.02);
  engine.add(belt);

  const heatPatch = new THREE.Mesh(new THREE.SphereGeometry(0.19, 20, 14), heatMaterial(0));
  heatPatch.position.set(1.16, 1.06, 0);
  engine.add(heatPatch);
  group.add(engine);

  // ---- driveline, fuel cell, wing -----------------------------------------
  const driveline = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 2.2, 14), materialSet.steelCable);
  shaft.rotation.z = Math.PI / 2;
  shaft.position.set(-0.1, 0.42, 0);
  driveline.add(shaft);
  const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.8, 14), materialSet.darkSteel);
  axle.rotation.x = Math.PI / 2;
  axle.position.set(-1.33, 0.63, 0);
  driveline.add(axle);
  driveline.visible = false;
  group.add(driveline);

  const cell = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 0.88), materialSet.darkSteel);
  cell.position.set(-1.68, 0.72, 0);
  group.add(cell);

  const fuelLines: THREE.Mesh[] = [];
  for (let i = 0; i < 2; i++) {
    const z = i === 0 ? 0.3 : -0.3;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.68, 0.9, z),
      new THREE.Vector3(-0.9, 1.02, z * 1.1),
      new THREE.Vector3(-0.1, 1.1, z * 0.8),
      new THREE.Vector3(0.86, 0.98, z * 0.5),
      new THREE.Vector3(1.2, 1.02, 0),
    ]);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.022, 8, false), flowMaterial(0));
    fuelLines.push(tube);
    group.add(tube);
  }

  const wing = new THREE.Group();
  for (const z of [-0.52, 0.52]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.34, 0.1), materialSet.darkSteel);
    post.position.set(-2.0, 1.24, z);
    wing.add(post);
  }
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.05, 1.5), materialSet.darkSteel);
  blade.position.set(-2.0, 1.42, 0);
  wing.add(blade);
  wing.visible = false;
  group.add(wing);

  const flames: THREE.Mesh[] = [];
  for (const z of [-0.34, 0.34]) {
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.5, 12), heatMaterial(1));
    flame.rotation.z = Math.PI / 2;
    flame.position.set(-2.18, 0.42, z);
    flame.visible = false;
    flames.push(flame);
    group.add(flame);
  }

  const update: Scene3D['update'] = (act, progress, time) => {
    const ease = progress * progress * (3 - 2 * progress);

    // Solid hero shell on step 1, cutaway while the swap happens, solid again at the end.
    shellMat.opacity = act === 1 ? 0.96 : act === 5 ? 0.9 : 0.4 + Math.sin(time * 2.4) * 0.03;
    shellMat.depthWrite = shellMat.opacity > 0.7;

    // Step 1 is the bare donor; the crate motor swings in and drops on its
    // mounts during step 2, then stays bolted in for the rest of the build.
    engine.visible = act >= 2;
    engine.position.y = act === 2 ? (1 - ease) * 2.6 : 0;
    engine.position.x = act === 2 ? (1 - ease) * -0.45 : 0;
    engine.rotation.z = act === 2 ? (1 - ease) * 0.3 : 0;

    driveline.visible = act >= 3;
    wing.visible = act >= 3;
    wing.scale.setScalar(act === 3 ? 0.6 + ease * 0.4 : 1);
    rearWheels.forEach((w) => {
      w.scale.z = act >= 3 ? 1.3 : 1;
    });

    fuelLines.forEach((line, i) => {
      const m = line.material as THREE.MeshStandardMaterial;
      if (act >= 4) {
        const pulse = 0.5 + Math.sin(time * 5 + i * 1.7) * 0.28;
        m.opacity = 0.4 + pulse * 0.55;
        m.emissiveIntensity = 1.4 + pulse * 1.6;
        line.visible = true;
      } else {
        line.visible = false;
      }
    });

    const heat = heatPatch.material as THREE.MeshStandardMaterial;
    heat.emissiveIntensity = act === 5 ? 3.2 + Math.sin(time * 8) * 0.8 : act >= 2 ? 1.1 : 0.15;
    heatPatch.visible = act >= 2;

    pulleys.forEach((p, i) => {
      p.rotation.z = act === 5 ? time * 14 + i : act === 4 ? time * 2 : 0;
    });

    const spin = act === 5 ? -time * 11 : 0;
    wheels.forEach((w) => {
      w.rotation.z = spin;
    });

    flames.forEach((flame, i) => {
      flame.visible = act === 5 && progress > 0.3;
      if (flame.visible) {
        const kick = 0.7 + Math.abs(Math.sin(time * 13 + i * 2)) * 0.6;
        flame.scale.set(kick, kick * (0.8 + Math.sin(time * 21 + i) * 0.25), kick);
      }
    });
  };

  // ---- detail pack: lights, mirrors, grille, exhaust tips -----------------
  const headlightMat = new THREE.MeshStandardMaterial({
    color: '#f4f7ff',
    emissive: '#cfe3ff',
    emissiveIntensity: 1.6,
    metalness: 0.1,
    roughness: 0.15,
  });
  const taillightMat = new THREE.MeshStandardMaterial({
    color: '#ff2a4b',
    emissive: '#ff2a4b',
    emissiveIntensity: 2.0,
    metalness: 0.1,
    roughness: 0.2,
  });

  for (const z of [-0.58, 0.58]) {
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.06, 20), headlightMat);
    lens.rotation.y = Math.PI / 2;
    lens.position.set(1.98, 0.74, z);
    group.add(lens);
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), headlightMat);
    glow.position.set(1.98, 0.74, z);
    group.add(glow);
  }

  for (const z of [-0.58, 0.58]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.22), taillightMat);
    lamp.position.set(-2.06, 0.86, z);
    group.add(lamp);
  }

  // Grille
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 1.05), materialSet.darkSteel);
  grille.position.set(2.06, 0.58, 0);
  group.add(grille);
  for (let i = 0; i < 6; i++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, 1.0), materialSet.steelCable);
    bar.position.set(2.07, 0.42 + i * 0.06, 0);
    group.add(bar);
  }

  // Side mirrors
  for (const z of [-0.92, 0.92]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.22, 10), materialSet.darkSteel);
    arm.rotation.z = Math.PI / 2;
    arm.position.set(0.55, 1.22, z * 1.05);
    group.add(arm);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.26), materialSet.glass);
    glass.position.set(0.55, 1.22, z * 1.18);
    group.add(glass);
  }

  // Exhaust tips
  for (const z of [-0.34, 0.34]) {
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.07, 0.18, 16), materialSet.chrome);
    tip.rotation.z = Math.PI / 2;
    tip.position.set(-2.12, 0.3, z);
    group.add(tip);
  }

  // License plate
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 0.42), materialSet.brushedAluminum);
  plate.position.set(-2.08, 0.62, 0);
  group.add(plate);

  return { group, weakPoint: weak, update };
}

function buildGeneric(): ReturnType<BuildFn> {
  const group = new THREE.Group();
  const weak = new THREE.Vector3(0.7, 0.6, 0.5);

  const bracket = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.2, 0.4), materialSet.darkSteel);
  group.add(bracket);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.2, 0.6), materialSet.brushedAluminum);
  plate.position.y = 1.2;
  group.add(plate);
  const boltGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.3, 16);
  for (const bx of [-0.9, 0.9]) {
    const bolt = new THREE.Mesh(boltGeo, materialSet.steelCable);
    bolt.position.set(bx, 1.35, 0);
    group.add(bolt);
  }

  const heatPatch = new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 14), heatMaterial(0));
  heatPatch.position.copy(weak);
  group.add(heatPatch);

  const crack = new THREE.Group();
  crack.position.copy(weak);
  for (let i = 0; i < 4; i++) {
    const seg = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.1 + i * 0.03, 0.02), heatMaterial(1));
    seg.rotation.z = (i - 1.5) * 0.5;
    seg.position.x = i * 0.04;
    crack.add(seg);
  }
  crack.visible = false;
  group.add(crack);

  const flowLines: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-2, 1 + i * 0.2, 0.4),
      new THREE.Vector3(-0.5, 0.9, 0.4),
      weak.clone(),
      new THREE.Vector3(1, -0.4, 0.3),
      new THREE.Vector3(2, -1 + i * 0.2, 0.2),
    ]);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 60, 0.012, 8, false), flowMaterial(0));
    flowLines.push(tube);
    group.add(tube);
  }

  const update: Scene3D['update'] = (act, progress, time) => {
    crack.visible = act === 3 && progress > 0.4;
    (heatPatch.material as THREE.MeshStandardMaterial).emissiveIntensity =
      act === 3 ? 2.4 + Math.sin(time * 9) : act === 4 && progress < 0.5 ? 1.4 : act === 2 ? 0.7 : 0;
    heatPatch.visible = act >= 2 && act <= 4;
    flowLines.forEach((fl, i) => {
      const m = fl.material as THREE.MeshStandardMaterial;
      if (act === 5) {
        m.emissiveIntensity = 1.6 + Math.sin(time * 4 + i) * 0.6;
        m.opacity = 0.75;
      } else if (act === 2 || act === 3) {
        m.emissiveIntensity = 1.2;
        m.opacity = 0.45;
      } else {
        m.opacity = 0;
      }
    });
  };

  return { group, weakPoint: weak, update };
}

export function buildMotif(motif: string): Scene3D {
  let built: ReturnType<BuildFn>;
  switch (motif) {
    case 'fuselage': built = buildFuselage(); break;
    case 'bridge': built = buildBridge(); break;
    case 'train': built = buildTrain(); break;
    case 'turbine': built = buildTurbine(); break;
    case 'pressure': built = buildVessel(); break;
    case 'car': built = buildCar(); break;
    default: built = buildGeneric(); break;
  }
  // Normalise every motif to the same on-screen size so one camera rig can
  // frame all of them: centre the build and scale it to a 4.2-unit span.
  const box = new THREE.Box3().setFromObject(built.group);
  const center = new THREE.Vector3();
  box.getCenter(center);
  const size = new THREE.Vector3();
  box.getSize(size);
  const span = Math.max(size.x, size.y, size.z) || 1;

  // Long, low subjects (a car is 5 units long and 2 tall) would overflow the
  // 40° horizontal frame the portrait lens keeps, so they get their own fit.
  const fit: Record<string, number> = { car: 0.64 };

  built.group.position.sub(center);
  const outer = new THREE.Group();
  outer.add(built.group);
  outer.scale.setScalar((5.2 / span) * (fit[motif] ?? 1));

  return {
    group: outer,
    weakPoint: built.weakPoint,
    update: built.update,
    dispose: () => {
      outer.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
        }
      });
    },
  };
}
