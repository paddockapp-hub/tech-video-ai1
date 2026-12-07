import * as THREE from 'three';
import { materialSet, heatMaterial, flowMaterial, bodyPaint } from './materials';

export interface Scene3D {
  group: THREE.Group;
  /** Weak point in world coords — HUD + heatmap + crack converge here. */
  weakPoint: THREE.Vector3;
  /** Five close-up anchors (normalised world coords), one per act. */
  focus: THREE.Vector3[];
  /** World Y of the model's lowest point, so the stage floor can meet it. */
  floorY: number;
  /** World footprint (larger of X/Z span) for the contact shadow. */
  footprint: number;
  /** Per-act update: act is 1..5, progress 0..1 within act. */
  update(act: number, progress: number, time: number): void;
  dispose(): void;
}

type BuildFn = () => { group: THREE.Group; weakPoint: THREE.Vector3; update: Scene3D['update'] };

export interface MotifOptions {
  /** Colour for the load-flow / fix accents. */
  accent?: string;
  /** Colour for the heat / crack / failure accents. */
  alert?: string;
  /** Seeded 0..1 variety: subject rotation. */
  variant?: number;
  /** Topic-derived body paint for vehicles. */
  paint?: string;
}

// ---- shared building blocks ------------------------------------------------

function heatBlob(at: THREE.Vector3, size = 0.18): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(size, 24, 16), heatMaterial(0));
  mesh.position.copy(at);
  return mesh;
}

function crackCluster(weak: THREE.Vector3, count = 5, unit = 0.11): THREE.Group {
  const crack = new THREE.Group();
  crack.position.copy(weak);
  for (let i = 0; i < count; i++) {
    const seg = new THREE.Mesh(
      new THREE.BoxGeometry(0.02, unit + i * 0.035, 0.02),
      heatMaterial(1),
    );
    seg.rotation.z = (i - (count - 1) / 2) * 0.48;
    seg.position.x = i * 0.042;
    crack.add(seg);
  }
  crack.visible = false;
  return crack;
}

function flowTube(points: THREE.Vector3[], radius = 0.012): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points);
  return new THREE.Mesh(new THREE.TubeGeometry(curve, 64, radius, 8, false), flowMaterial(0));
}

function pulseHeat(patch: THREE.Mesh, act: number, progress: number, time: number): void {
  const m = patch.material as THREE.MeshStandardMaterial;
  const amount =
    act === 3 ? 0.7 + Math.sin(time * 8) * 0.3 : act === 4 && progress < 0.5 ? 0.5 : act === 2 ? 0.3 : 0;
  m.emissiveIntensity = amount * 2.4;
  patch.visible = amount > 0.05;
}

function pulseFlow(lines: THREE.Mesh[], act: number, time: number): void {
  lines.forEach((line, i) => {
    const m = line.material as THREE.MeshStandardMaterial;
    if (act === 5) {
      m.emissiveIntensity = 1.6 + Math.sin(time * 4 + i) * 0.6;
      m.opacity = 0.75;
    } else if (act === 3) {
      m.emissiveIntensity = 1.5;
      m.opacity = 0.55;
    } else if (act === 2) {
      m.emissiveIntensity = 0.9;
      m.opacity = 0.4;
    } else {
      m.opacity = 0;
    }
  });
}

/** Flat lifting surface: chord along X, span along -Z, thickness along Y. */
function wingMesh(
  span: number,
  rootChord: number,
  tipChord: number,
  sweep: number,
  thickness: number,
  material: THREE.Material,
): THREE.Mesh {
  const s = new THREE.Shape();
  s.moveTo(rootChord * 0.5, 0);
  s.lineTo(tipChord * 0.5 - sweep, span);
  s.lineTo(-tipChord * 0.5 - sweep, span);
  s.lineTo(-rootChord * 0.5, 0);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: thickness, bevelEnabled: false, curveSegments: 8 });
  geo.translate(0, 0, -thickness / 2);
  geo.rotateX(-Math.PI / 2);
  return new THREE.Mesh(geo, material);
}

/** Vertical fin: chord along X, height along Y, thickness along Z. */
function finMesh(
  rootChord: number,
  height: number,
  rake: number,
  thickness: number,
  material: THREE.Material,
): THREE.Mesh {
  const s = new THREE.Shape();
  s.moveTo(rootChord * 0.5, 0);
  s.lineTo(rootChord * 0.08 + rake, height);
  s.lineTo(-rootChord * 0.3 + rake, height);
  s.lineTo(-rootChord * 0.5, 0);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: thickness, bevelEnabled: false, curveSegments: 8 });
  geo.translate(0, 0, -thickness / 2);
  return new THREE.Mesh(geo, material);
}

interface LoftSection {
  x: number;
  halfW: number;
  bottom: number;
  top: number;
}

/**
 * Lofts a body from a handful of cross-sections. Each section is a rounded
 * superellipse, so the result has shoulders and a tapered nose instead of the
 * flat slab sides an extruded profile gives you.
 */
function loftGeometry(
  sections: LoftSection[],
  ring: number,
  flatten: number,
  pickMaterial?: (ny: number) => number,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  const faceMats: number[] = [];
  const yc: number[] = [];

  for (const s of sections) {
    const centre = (s.top + s.bottom) / 2;
    const half = (s.top - s.bottom) / 2;
    yc.push(centre);
    for (let i = 0; i < ring; i++) {
      const a = (i / ring) * Math.PI * 2;
      const c = Math.cos(a);
      const sn = Math.sin(a);
      const z = s.halfW * Math.sign(c || 1) * Math.pow(Math.abs(c), flatten);
      const y = centre + half * Math.sign(sn || 1) * Math.pow(Math.abs(sn), flatten);
      positions.push(s.x, y, z);
    }
  }

  for (let si = 0; si < sections.length - 1; si++) {
    for (let i = 0; i < ring; i++) {
      const i2 = (i + 1) % ring;
      const a = si * ring + i;
      const b = si * ring + i2;
      const c = (si + 1) * ring + i;
      const d = (si + 1) * ring + i2;
      indices.push(a, c, b, b, c, d);
      const ny = Math.sin(((i + 0.5) / ring) * Math.PI * 2);
      const m = pickMaterial ? pickMaterial(ny) : 0;
      faceMats.push(m, m);
    }
  }

  // End caps: a fan from the section centre, so the nose and tail close.
  for (const end of [0, sections.length - 1]) {
    const s = sections[end];
    const centreIndex = positions.length / 3;
    positions.push(s.x, yc[end], 0);
    for (let i = 0; i < ring; i++) {
      const i2 = (i + 1) % ring;
      const a = end * ring + i;
      const b = end * ring + i2;
      // Rear cap faces -X, front cap faces +X.
      if (end === 0) indices.push(centreIndex, a, b);
      else indices.push(centreIndex, b, a);
      faceMats.push(0, 0);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Contiguous runs of the same material become draw groups.
  let start = 0;
  for (let i = 1; i <= faceMats.length; i++) {
    if (i === faceMats.length || faceMats[i] !== faceMats[start]) {
      geo.addGroup(start * 3, (i - start) * 3, faceMats[start]);
      start = i;
    }
  }
  return geo;
}

function skinMaterial(): THREE.MeshStandardMaterial {
  const mat = materialSet.rivetedSkin.clone();
  mat.side = THREE.DoubleSide;
  return mat;
}

// ---- aircraft --------------------------------------------------------------

function buildFuselage(): ReturnType<BuildFn> {
  const group = new THREE.Group();
  const weak = new THREE.Vector3(0.85, 0.72, 0.86);

  const skin = skinMaterial();
  const r = 0.92;
  const len = 4.4;

  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(r, r, len, 56, 1, true),
    materialSet.rivetedSkin,
  );
  barrel.rotation.z = Math.PI / 2;
  group.add(barrel);

  const nose = new THREE.Mesh(
    new THREE.SphereGeometry(r, 56, 36, 0, Math.PI * 2, 0, Math.PI / 2),
    materialSet.rivetedSkin,
  );
  nose.rotation.z = -Math.PI / 2;
  nose.position.x = len / 2;
  group.add(nose);

  const tailCone = new THREE.Mesh(
    new THREE.ConeGeometry(r, 2.2, 56, 1, true),
    materialSet.rivetedSkin,
  );
  tailCone.rotation.z = Math.PI / 2;
  tailCone.position.x = -len / 2 - 1.1;
  group.add(tailCone);

  // ---- wings: the silhouette that makes it read as an airliner -------------
  const wings = new THREE.Group();
  const wing = wingMesh(3.3, 2.5, 0.9, 0.85, 0.14, skin);
  wing.position.set(0.5, -0.18, 0);
  wing.rotation.z = 0.05;
  wings.add(wing);
  const wingMirror = wing.clone();
  wingMirror.scale.z = -1;
  wings.add(wingMirror);
  group.add(wings);

  const hStab = wingMesh(1.25, 1.05, 0.45, 0.42, 0.1, skin);
  hStab.position.set(-2.3, 0.12, 0);
  group.add(hStab);
  const hStabMirror = hStab.clone();
  hStabMirror.scale.z = -1;
  group.add(hStabMirror);

  const fin = finMesh(1.7, 1.5, 0.55, 0.12, skin);
  fin.position.set(-2.55, 0.5, 0);
  group.add(fin);

  // Engines under the wings with chrome intakes.
  const engineMat = materialSet.brushedAluminum;
  for (const z of [-1.35, 1.35]) {
    const nacelle = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.26, 1.1, 28), engineMat);
    nacelle.rotation.z = Math.PI / 2;
    nacelle.position.set(0.55, -0.55, z);
    group.add(nacelle);

    const intake = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.045, 12, 32), materialSet.chrome);
    intake.rotation.y = Math.PI / 2;
    intake.position.set(1.11, -0.55, z);
    group.add(intake);

    const fan = new THREE.Mesh(new THREE.CircleGeometry(0.26, 28), materialSet.darkSteel);
    fan.rotation.y = Math.PI / 2;
    fan.position.set(1.08, -0.55, z);
    group.add(fan);

    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.16, 0.1), materialSet.darkSteel);
    pylon.position.set(0.7, -0.32, z);
    group.add(pylon);
  }

  // Cabin windows + cockpit glass.
  const winGeo = new THREE.BoxGeometry(0.16, 0.2, 0.05);
  for (let i = -4; i <= 4; i++) {
    for (const z of [-1, 1]) {
      const w = new THREE.Mesh(winGeo, materialSet.glass);
      w.position.set(i * 0.42, 0.22, z * r * 0.99);
      group.add(w);
    }
  }
  const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.42, 24, 16), materialSet.glass);
  cockpit.scale.set(1.1, 0.55, 0.8);
  cockpit.position.set(1.85, 0.38, 0);
  group.add(cockpit);

  // Livery stripe.
  for (const z of [-1, 1]) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(len * 0.86, 0.06, 0.03), materialSet.darkSteel);
    stripe.position.set(0.1, -0.2, z * r * 0.995);
    group.add(stripe);
  }

  // Hero window at the weak point.
  const hero = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.08, 48), materialSet.glass);
  hero.rotation.x = Math.PI / 2;
  hero.position.copy(weak);
  group.add(hero);

  const frame = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.045, 12, 48), materialSet.chrome);
  frame.position.copy(weak);
  group.add(frame);

  const heatPatch = heatBlob(weak, 0.16);
  group.add(heatPatch);
  const crack = crackCluster(weak, 5, 0.1);
  group.add(crack);

  const flowLines: THREE.Mesh[] = [];
  for (let i = 0; i < 5; i++) {
    const line = flowTube([
      new THREE.Vector3(-2.6, -0.35 + i * 0.18, 0.35),
      new THREE.Vector3(-0.8, 0.5 + i * 0.1, 0.85),
      weak.clone(),
      new THREE.Vector3(1.5, -0.15 + i * 0.15, 0.7),
      new THREE.Vector3(2.7, 0.1 + i * 0.15, 0.25),
    ]);
    flowLines.push(line);
    group.add(line);
  }

  const update: Scene3D['update'] = (act, progress, time) => {
    crack.visible = act === 3 && progress > 0.4;
    if (crack.visible) crack.scale.setScalar(0.5 + (progress - 0.4) * 1.6);
    pulseHeat(heatPatch, act, progress, time);
    pulseFlow(flowLines, act, time);
    const swell = act === 2 ? 1 + 0.012 * Math.sin(time * 2) : 1;
    group.scale.setScalar(swell);
  };

  return { group, weakPoint: weak, update };
}

// ---- cable-stayed / suspension bridge --------------------------------------

function buildBridge(): ReturnType<BuildFn> {
  const group = new THREE.Group();
  const weak = new THREE.Vector3(0, 0.1, 0);
  const span = 6.4;

  const deckGroup = new THREE.Group();
  const deck = new THREE.Mesh(new THREE.BoxGeometry(span, 0.16, 1.5), materialSet.weatheredConcrete);
  deckGroup.add(deck);

  // Truss girders under the deck + railings + lane markings.
  for (const z of [-0.55, 0.55]) {
    const girder = new THREE.Mesh(new THREE.BoxGeometry(span, 0.22, 0.1), materialSet.darkSteel);
    girder.position.set(0, -0.2, z);
    deckGroup.add(girder);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(span, 0.05, 0.04), materialSet.steelCable);
    rail.position.set(0, 0.3, z);
    deckGroup.add(rail);
    for (let i = -6; i <= 6; i++) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.3, 0.04), materialSet.steelCable);
      post.position.set(i * 0.48, 0.16, z);
      deckGroup.add(post);
    }
  }
  for (let i = -6; i <= 6; i++) {
    const dash = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.02, 0.07), materialSet.brushedAluminum);
    dash.position.set(i * 0.48, 0.09, 0);
    deckGroup.add(dash);
  }
  group.add(deckGroup);

  // Twin-legged towers with cross braces.
  for (const tx of [-2.3, 2.3]) {
    for (const tz of [-0.62, 0.62]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.0, 0.24), materialSet.weatheredConcrete);
      leg.position.set(tx, 1.5, tz);
      group.add(leg);
    }
    const brace = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 1.5), materialSet.weatheredConcrete);
    brace.position.set(tx, 2.55, 0);
    group.add(brace);
    const midBrace = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 1.5), materialSet.weatheredConcrete);
    midBrace.position.set(tx, 1.5, 0);
    group.add(midBrace);
  }

  const cableGroup = new THREE.Group();
  for (const z of [-0.62, 0.62]) {
    const mainCableCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-2.3, 2.9, z),
      new THREE.Vector3(-1.2, 0.85, z),
      new THREE.Vector3(0, 0.45, z),
      new THREE.Vector3(1.2, 0.85, z),
      new THREE.Vector3(2.3, 2.9, z),
    ]);
    const mainCable = new THREE.Mesh(
      new THREE.TubeGeometry(mainCableCurve, 96, 0.035, 8, false),
      materialSet.steelCable,
    );
    cableGroup.add(mainCable);

    // Vertical hangers from the cable to the deck.
    for (let i = -5.5; i <= 5.5; i += 0.5) {
      if (Math.abs(i) < 0.35) continue;
      const t = (i + 2.3) / 4.6;
      if (t < 0 || t > 1) continue;
      const point = mainCableCurve.getPoint(t);
      const height = Math.max(point.y - 0.16, 0.15);
      const hanger = new THREE.Mesh(
        new THREE.CylinderGeometry(0.011, 0.011, height, 6),
        materialSet.steelCable,
      );
      hanger.position.set(point.x, 0.16 + height / 2, z);
      cableGroup.add(hanger);
    }
  }
  group.add(cableGroup);

  const heatPatch = heatBlob(new THREE.Vector3(0, 0.12, 0), 0.28);
  heatPatch.scale.set(1.6, 0.5, 2.4);
  group.add(heatPatch);
  const crack = crackCluster(new THREE.Vector3(0, 0.1, 0), 4, 0.07);
  crack.rotation.x = -Math.PI / 2;
  group.add(crack);

  const flowLines: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const line = flowTube([
      new THREE.Vector3(-3.1, 0.12 + i * 0.03, -0.4 + i * 0.25),
      new THREE.Vector3(-1.2, 0.16, 0),
      weak.clone(),
      new THREE.Vector3(1.2, 0.16, 0),
      new THREE.Vector3(3.1, 0.12 + i * 0.03, 0.4 - i * 0.25),
    ]);
    flowLines.push(line);
    group.add(line);
  }

  const update: Scene3D['update'] = (act, progress, time) => {
    const sway =
      act === 3
        ? Math.sin(time * 6.5) * 0.22 * Math.sin(time * 1.2)
        : act === 2
          ? Math.sin(time * 3) * 0.05
          : act === 5
            ? Math.sin(time * 2) * 0.012
            : Math.sin(time * 2.5) * 0.018;
    deckGroup.rotation.z = sway;
    deckGroup.position.y = Math.sin(time * 4) * Math.abs(sway) * 0.3;
    cableGroup.rotation.z = sway * 0.6;
    crack.visible = act === 3 && progress > 0.45;
    pulseHeat(heatPatch, act, progress, time);
    pulseFlow(flowLines, act, time);
  };

  return { group, weakPoint: weak, update };
}

// ---- high-speed train ------------------------------------------------------

function buildTrain(): ReturnType<BuildFn> {
  const group = new THREE.Group();
  const weak = new THREE.Vector3(1.85, 0.05, 0);

  const train = new THREE.Group();

  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.52, 3.4, 18, 40),
    materialSet.brushedAluminum,
  );
  body.rotation.z = Math.PI / 2;
  body.position.x = -0.45;
  train.add(body);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.52, 1.8, 40), materialSet.brushedAluminum);
  nose.rotation.z = -Math.PI / 2;
  nose.position.set(2.1, 0, 0);
  train.add(nose);

  const windshield = new THREE.Mesh(new THREE.SphereGeometry(0.42, 24, 16), materialSet.glass);
  windshield.scale.set(1.2, 0.62, 0.86);
  windshield.position.set(2.05, 0.24, 0);
  train.add(windshield);

  // Window band + doors along both sides.
  for (const z of [-1, 1]) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.24, 0.05), materialSet.glass);
    band.position.set(-0.35, 0.28, z * 0.5);
    train.add(band);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.07, 0.04), materialSet.darkSteel);
    stripe.position.set(-0.2, -0.16, z * 0.505);
    train.add(stripe);

    for (const dx of [-1.55, 0.75]) {
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 0.03), materialSet.darkSteel);
      door.position.set(dx, 0.02, z * 0.505);
      train.add(door);
    }
  }

  // Roof aircon + pantograph.
  const aircon = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.12, 0.6), materialSet.darkSteel);
  aircon.position.set(-1.4, 0.54, 0);
  train.add(aircon);

  const panto = new THREE.Group();
  for (const z of [-0.22, 0.22]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.8, 8), materialSet.steelCable);
    arm.position.set(-0.2, 0.85, z);
    arm.rotation.z = 0.5;
    panto.add(arm);
  }
  const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.04, 0.5), materialSet.chrome);
  shoe.position.set(-0.05, 1.18, 0);
  panto.add(shoe);
  train.add(panto);

  // Bogies with wheels.
  for (const bx of [-1.55, 1.0]) {
    const bogie = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.22, 0.9), materialSet.darkSteel);
    bogie.position.set(bx, -0.52, 0);
    train.add(bogie);
    for (const dx of [-0.3, 0.3]) {
      for (const z of [-0.52, 0.52]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.1, 20), materialSet.rubber);
        wheel.rotation.x = Math.PI / 2;
        wheel.position.set(bx + dx, -0.66, z);
        train.add(wheel);
      }
    }
  }

  group.add(train);

  // Track, slab and tunnel mouth.
  for (const rz of [-0.5, 0.5]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.07, 0.1), materialSet.chrome);
    rail.position.set(0, -0.82, rz);
    group.add(rail);
  }
  const slab = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.14, 2.2), materialSet.weatheredConcrete);
  slab.position.y = -0.92;
  group.add(slab);

  const tunnel = new THREE.Mesh(
    new THREE.CylinderGeometry(1.2, 1.2, 2.6, 40, 1, true),
    materialSet.weatheredConcrete,
  );
  tunnel.rotation.z = Math.PI / 2;
  tunnel.position.set(4.0, 0.05, 0);
  group.add(tunnel);

  const wave = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.04, 12, 40), heatMaterial(1));
  wave.rotation.y = Math.PI / 2;
  wave.position.set(2.7, 0, 0);
  wave.visible = false;
  group.add(wave);

  const heatPatch = heatBlob(weak, 0.13);
  group.add(heatPatch);
  const crack = crackCluster(weak, 4, 0.08);
  crack.rotation.y = Math.PI / 2;
  group.add(crack);

  const flowLines: THREE.Mesh[] = [];
  for (let i = 0; i < 5; i++) {
    const yy = -0.28 + i * 0.14;
    const line = flowTube([
      new THREE.Vector3(3.7, yy, -0.7 + i * 0.32),
      new THREE.Vector3(2.6, yy + 0.12, -0.35 + i * 0.2),
      weak.clone(),
      new THREE.Vector3(1.0, yy, 0.3),
      new THREE.Vector3(-1.6, yy, 0.55 - i * 0.28),
    ]);
    flowLines.push(line);
    group.add(line);
  }

  const update: Scene3D['update'] = (act, progress, time) => {
    const run = act === 2 || act === 3;
    train.position.x = run ? Math.sin(time * 1.5) * 0.22 : 0;
    wave.visible = act === 3;
    if (act === 3) {
      wave.position.set(2.4 + ((time * 1.6) % 1.4), 0, 0);
      wave.scale.setScalar(0.6 + Math.sin(time * 5) * 0.25);
    }
    crack.visible = act === 3 && progress > 0.45;
    pulseHeat(heatPatch, act, progress, time);
    pulseFlow(flowLines, act, time);
  };

  return { group, weakPoint: weak, update };
}

// ---- turbine rotor ---------------------------------------------------------

function buildTurbine(): ReturnType<BuildFn> {
  const group = new THREE.Group();
  const weak = new THREE.Vector3(0.92, 0.34, 0.22);

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 0.56, 32), materialSet.darkSteel);
  hub.rotation.x = Math.PI / 2;
  group.add(hub);

  const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 0.1, 56), materialSet.brushedAluminum);
  disc.rotation.x = Math.PI / 2;
  group.add(disc);

  // Tapered, twisted blades.
  const rotor = new THREE.Group();
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(-0.13, 0.1);
  bladeShape.lineTo(0.13, 0.12);
  bladeShape.lineTo(0.07, 1.0);
  bladeShape.lineTo(-0.05, 1.0);
  bladeShape.closePath();
  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.045,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.01,
    bevelSegments: 1,
  });

  for (let i = 0; i < 14; i++) {
    const pivot = new THREE.Group();
    pivot.rotation.z = (i / 14) * Math.PI * 2;
    const blade = new THREE.Mesh(bladeGeo, materialSet.brushedAluminum);
    blade.rotation.y = 0.42;
    blade.position.set(0, 0.42, 0);
    pivot.add(blade);
    rotor.add(pivot);
  }
  rotor.add(disc);
  rotor.add(hub);
  group.add(rotor);

  // Casing + stator vanes so it reads as an engine module, not a fan disc.
  const casing = new THREE.Mesh(
    new THREE.CylinderGeometry(1.32, 1.32, 0.5, 64, 1, true),
    materialSet.darkSteel,
  );
  casing.rotation.x = Math.PI / 2;
  casing.position.z = -0.02;
  group.add(casing);
  for (const z of [0.24, -0.28]) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.32, 0.035, 10, 64), materialSet.chrome);
    rim.position.z = z;
    group.add(rim);
  }
  for (let i = 0; i < 18; i++) {
    const vane = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.24, 0.5), materialSet.steelCable);
    const a = (i / 18) * Math.PI * 2;
    vane.position.set(Math.cos(a) * 1.18, Math.sin(a) * 1.18, -0.35);
    vane.rotation.z = a + 0.5;
    group.add(vane);
  }

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 1.5, 20), materialSet.chrome);
  shaft.rotation.x = Math.PI / 2;
  shaft.position.z = -0.75;
  group.add(shaft);

  const base = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.14, 1.1), materialSet.darkSteel);
  base.position.set(0, -1.6, -0.3);
  group.add(base);
  for (const x of [-0.8, 0.8]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 0.5), materialSet.darkSteel);
    strut.position.set(x, -1.32, -0.1);
    group.add(strut);
  }

  const heatPatch = heatBlob(weak, 0.14);
  group.add(heatPatch);
  const crack = crackCluster(weak, 4, 0.09);
  crack.rotation.y = -0.5;
  group.add(crack);

  const flowLines: THREE.Mesh[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const line = flowTube([
      new THREE.Vector3(Math.cos(a) * 2.3, Math.sin(a) * 2.3, 0.6),
      new THREE.Vector3(Math.cos(a) * 1.4, Math.sin(a) * 1.4, 0.25),
      weak.clone(),
      new THREE.Vector3(Math.cos(a + 0.4) * 1.4, Math.sin(a + 0.4) * 1.4, -0.25),
      new THREE.Vector3(Math.cos(a + 0.8) * 2.3, Math.sin(a + 0.8) * 2.3, -0.6),
    ]);
    flowLines.push(line);
    group.add(line);
  }

  const update: Scene3D['update'] = (act, progress, time) => {
    const spinRate = act === 3 ? 4 : act === 4 ? 1.5 : act === 5 ? 0.9 : 2;
    rotor.rotation.z += spinRate * 0.016;
    crack.visible = act === 3 && progress > 0.4;
    pulseHeat(heatPatch, act, progress, time);
    pulseFlow(flowLines, act, time);
  };

  return { group, weakPoint: weak, update };
}

// ---- pressure vessel -------------------------------------------------------

function buildVessel(): ReturnType<BuildFn> {
  const group = new THREE.Group();
  const weak = new THREE.Vector3(0.7, 0.95, 0.35);

  const shellGroup = new THREE.Group();

  const shell = new THREE.Mesh(
    new THREE.CylinderGeometry(1.0, 1.0, 2.4, 56, 1, false),
    materialSet.brushedAluminum,
  );
  shell.rotation.z = Math.PI / 2;
  shellGroup.add(shell);

  // Dished heads.
  for (const side of [-1, 1]) {
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(1.0, 48, 28, 0, Math.PI * 2, 0, Math.PI / 2),
      materialSet.brushedAluminum,
    );
    head.rotation.z = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    head.scale.set(1, 0.55, 1);
    head.position.x = side * 1.2;
    shellGroup.add(head);
  }

  // Reinforcing rings + weld seams.
  for (const x of [-0.8, 0, 0.8]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.005, 0.022, 10, 56), materialSet.darkSteel);
    ring.rotation.y = Math.PI / 2;
    ring.position.x = x;
    shellGroup.add(ring);
  }

  // Nozzles with flanges.
  const topNozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.62, 24), materialSet.darkSteel);
  topNozzle.position.set(0.48, 1.18, 0);
  shellGroup.add(topNozzle);
  const topFlange = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.07, 24), materialSet.chrome);
  topFlange.position.set(0.48, 1.5, 0);
  shellGroup.add(topFlange);

  const sideNozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.8, 20), materialSet.darkSteel);
  sideNozzle.rotation.z = Math.PI / 2;
  sideNozzle.position.set(1.55, 0.4, 0.2);
  shellGroup.add(sideNozzle);
  const sideFlange = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.06, 20), materialSet.chrome);
  sideFlange.rotation.z = Math.PI / 2;
  sideFlange.position.set(1.93, 0.4, 0.2);
  shellGroup.add(sideFlange);

  // Saddles.
  for (const x of [-0.7, 0.7]) {
    const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 1.5), materialSet.darkSteel);
    saddle.position.set(x, -1.05, 0);
    shellGroup.add(saddle);
  }
  const base = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.14, 1.7), materialSet.weatheredConcrete);
  base.position.y = -1.36;
  shellGroup.add(base);

  const water = new THREE.Mesh(
    new THREE.CylinderGeometry(0.94, 0.94, 2.3, 40),
    materialSet.water,
  );
  water.rotation.z = Math.PI / 2;
  shellGroup.add(water);

  group.add(shellGroup);

  const heatPatch = heatBlob(weak, 0.16);
  group.add(heatPatch);
  const crack = crackCluster(weak, 4, 0.09);
  crack.rotation.x = Math.PI / 2;
  group.add(crack);

  const flowLines: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const line = flowTube([
      new THREE.Vector3(Math.cos(a) * 2.3, -1.2, Math.sin(a) * 0.55),
      new THREE.Vector3(Math.cos(a) * 1.45, -0.35, Math.sin(a) * 0.4),
      weak.clone(),
      new THREE.Vector3(Math.cos(a + 0.5) * 1.45, 0.75, Math.sin(a + 0.5) * 0.4),
      new THREE.Vector3(Math.cos(a + 1) * 2.3, 1.35, Math.sin(a + 1) * 0.55),
    ]);
    flowLines.push(line);
    group.add(line);
  }

  const update: Scene3D['update'] = (act, progress, time) => {
    const swell = act === 2 ? 1 + 0.018 * Math.sin(time * 3) : 1;
    shellGroup.scale.setScalar(swell);
    crack.visible = act === 3 && progress > 0.4;
    pulseHeat(heatPatch, act, progress, time);
    pulseFlow(flowLines, act, time);
  };

  return { group, weakPoint: weak, update };
}

// ---- supercharged muscle car ----------------------------------------------

function buildCar(paint?: string): ReturnType<BuildFn> {
  const group = new THREE.Group();
  const weak = new THREE.Vector3(1.16, 0.9, 0);

  const shellMat = bodyPaint(paint);
  shellMat.transparent = true;
  shellMat.opacity = 0.96;

  // ---- body shell ---------------------------------------------------------
  // Shoulders flare at the axles, waist pulls in at the doors, nose tapers:
  // the silhouette reads as a car from any three-quarter angle.
  const bodySections: LoftSection[] = [
    { x: -2.10, halfW: 0.68, bottom: 0.34, top: 0.9 },
    { x: -1.96, halfW: 0.82, bottom: 0.28, top: 1.0 },
    { x: -1.62, halfW: 0.9, bottom: 0.26, top: 1.04 },
    { x: -1.3, halfW: 0.96, bottom: 0.24, top: 1.06 },
    { x: -0.85, halfW: 0.92, bottom: 0.26, top: 1.06 },
    { x: 0.05, halfW: 0.9, bottom: 0.26, top: 1.02 },
    { x: 0.8, halfW: 0.93, bottom: 0.26, top: 0.96 },
    { x: 1.32, halfW: 0.97, bottom: 0.26, top: 0.92 },
    { x: 1.82, halfW: 0.88, bottom: 0.3, top: 0.84 },
    { x: 2.05, halfW: 0.76, bottom: 0.36, top: 0.76 },
    { x: 2.14, halfW: 0.62, bottom: 0.44, top: 0.68 },
  ];
  const body = new THREE.Mesh(loftGeometry(bodySections, 48, 0.6), shellMat);
  group.add(body);

  // Greenhouse: glass round the sides, painted roof on top.
  const cabinSections: LoftSection[] = [
    { x: -1.62, halfW: 0.44, bottom: 0.98, top: 1.04 },
    { x: -1.36, halfW: 0.55, bottom: 0.98, top: 1.2 },
    { x: -1.02, halfW: 0.6, bottom: 0.98, top: 1.32 },
    { x: -0.4, halfW: 0.61, bottom: 0.98, top: 1.35 },
    { x: 0.14, halfW: 0.57, bottom: 0.98, top: 1.24 },
    { x: 0.5, halfW: 0.46, bottom: 0.98, top: 1.04 },
  ];

  const cabin = new THREE.Mesh(
    loftGeometry(cabinSections, 40, 0.7, (ny) => (ny > 0.55 ? 0 : 1)),
    [shellMat, materialSet.glass],
  );
  group.add(cabin);

  // Lights, grille, mirrors.
  const headMat = new THREE.MeshStandardMaterial({
    color: '#eaf4ff',
    emissive: '#cfe8ff',
    emissiveIntensity: 0.7,
    roughness: 0.25,
    metalness: 0.2,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: '#ff2d3a',
    emissive: '#ff2d3a',
    emissiveIntensity: 0.9,
    roughness: 0.4,
  });
  for (const z of [-0.52, 0.52]) {
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.16, 0.4), headMat);
    head.position.set(2.04, 0.76, z);
    group.add(head);

    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.42), tailMat);
    tail.position.set(-2.06, 0.82, z);
    group.add(tail);

    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.1, 0.14), shellMat);
    mirror.position.set(0.42, 1.22, z > 0 ? 0.96 : -0.96);
    group.add(mirror);
  }

  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.3, 1.0), materialSet.darkSteel);
  grille.position.set(2.06, 0.5, 0);
  group.add(grille);
  for (let i = -2; i <= 2; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.28, 0.03), materialSet.chrome);
    slat.position.set(2.09, 0.5, i * 0.19);
    group.add(slat);
  }
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 1.7), materialSet.darkSteel);
  splitter.position.set(1.96, 0.24, 0);
  group.add(splitter);
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 1.5), materialSet.darkSteel);
  diffuser.position.set(-2.0, 0.32, 0);
  group.add(diffuser);

  // ---- wheels -------------------------------------------------------------
  const rearWheels: THREE.Group[] = [];
  const makeWheel = (x: number, z: number, radius: number, width: number) => {
    const wheel = new THREE.Group();
    const side = Math.sign(z) || 1;

    // Tyre: a cylinder with a rounded sidewall, not a doughnut.
    const tyre = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, width, 36, 1, false),
      materialSet.rubber,
    );
    tyre.rotation.x = Math.PI / 2;
    wheel.add(tyre);
    for (const face of [-1, 1]) {
      const shoulder = new THREE.Mesh(
        new THREE.TorusGeometry(radius * 0.93, radius * 0.09, 8, 32),
        materialSet.rubber,
      );
      shoulder.position.z = face * width * 0.5;
      wheel.add(shoulder);
    }

    // Five-spoke rim with a dark barrel and a brake disc behind it.
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.66, radius * 0.62, width * 0.9, 28, 1, true),
      materialSet.darkSteel,
    );
    barrel.rotation.x = Math.PI / 2;
    wheel.add(barrel);

    const faceZ = side * width * 0.46;
    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.2, radius * 0.2, width * 0.5, 20),
      materialSet.chrome,
    );
    hub.rotation.x = Math.PI / 2;
    hub.position.z = faceZ;
    wheel.add(hub);

    for (let i = 0; i < 5; i++) {
      const spoke = new THREE.Mesh(
        new THREE.BoxGeometry(radius * 1.05, 0.05, width * 0.16),
        materialSet.chrome,
      );
      spoke.position.z = faceZ * 0.86;
      spoke.rotation.z = (i / 5) * Math.PI * 2;
      wheel.add(spoke);
    }

    const brake = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.52, radius * 0.52, width * 0.3, 24),
      materialSet.darkSteel,
    );
    brake.rotation.x = Math.PI / 2;
    brake.position.z = -side * width * 0.1;
    wheel.add(brake);

    wheel.position.set(x, radius, z);
    group.add(wheel);
    return wheel;
  };
  makeWheel(1.32, 0.88, 0.5, 0.28);
  makeWheel(1.32, -0.88, 0.5, 0.28);
  rearWheels.push(makeWheel(-1.3, 0.88, 0.55, 0.32));
  rearWheels.push(makeWheel(-1.3, -0.88, 0.55, 0.32));

  // ---- interior (reads through the cutaway shell) -------------------------
  const interior = new THREE.Group();
  for (const z of [-0.34, 0.34]) {
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 0.4), materialSet.rubber);
    seat.position.set(-0.55, 0.92, z);
    interior.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.5, 0.4), materialSet.rubber);
    back.position.set(-0.8, 1.12, z);
    interior.add(back);
  }
  const dash = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 1.3), materialSet.darkSteel);
  dash.position.set(0.02, 0.98, 0);
  interior.add(dash);
  const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.022, 8, 20), materialSet.rubber);
  wheelRim.position.set(0.16, 1.02, 0.34);
  wheelRim.rotation.y = Math.PI / 2;
  interior.add(wheelRim);
  group.add(interior);

  // ---- engine -------------------------------------------------------------
  const engine = new THREE.Group();
  const block = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.52, 0.78), materialSet.darkSteel);
  block.position.set(1.16, 0.64, 0);
  engine.add(block);

  for (const s of [-1, 1]) {
    const bank = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.3, 0.26), materialSet.brushedAluminum);
    bank.position.set(1.16, 0.94, s * 0.26);
    bank.rotation.x = -s * 0.42;
    engine.add(bank);

    for (let i = 0; i < 3; i++) {
      const header = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.52, 10), materialSet.steelCable);
      header.position.set(0.86 + i * 0.24, 0.46, s * 0.44);
      header.rotation.z = 0.35;
      engine.add(header);
    }
  }

  const blower = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.24, 0.58), materialSet.chrome);
  blower.position.set(1.12, 1.08, 0);
  engine.add(blower);
  const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.4), materialSet.darkSteel);
  scoop.position.set(1.12, 1.22, 0);
  engine.add(scoop);

  for (const p of [
    [1.46, 1.08, 0.17],
    [1.46, 0.84, -0.2],
  ]) {
    const pulley = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.1, 18), materialSet.chrome);
    pulley.rotation.x = Math.PI / 2;
    pulley.position.set(p[0], p[1], p[2]);
    engine.add(pulley);
  }
  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.42, 0.06), materialSet.rubber);
  belt.position.set(1.46, 0.96, -0.02);
  engine.add(belt);

  const engineHeat = heatBlob(new THREE.Vector3(1.12, 1.08, 0), 0.19);
  engine.add(engineHeat);
  group.add(engine);

  // ---- driveline, fuel cell, wing ----------------------------------------
  const driveline = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 2.2, 14), materialSet.steelCable);
  shaft.rotation.z = Math.PI / 2;
  shaft.position.set(-0.1, 0.44, 0);
  driveline.add(shaft);
  const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.8, 14), materialSet.darkSteel);
  axle.rotation.x = Math.PI / 2;
  axle.position.set(-1.33, 0.64, 0);
  driveline.add(axle);
  driveline.visible = false;
  group.add(driveline);

  const cell = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 0.88), materialSet.darkSteel);
  cell.position.set(-1.68, 0.74, 0);
  group.add(cell);

  const fuelLines: THREE.Mesh[] = [];
  for (let i = 0; i < 2; i++) {
    const z = i === 0 ? 0.3 : -0.3;
    const line = flowTube(
      [
        new THREE.Vector3(-1.68, 0.92, z),
        new THREE.Vector3(-0.9, 1.04, z * 1.1),
        new THREE.Vector3(-0.1, 1.12, z * 0.8),
        new THREE.Vector3(0.86, 1.0, z * 0.5),
        new THREE.Vector3(1.2, 1.04, 0),
      ],
      0.022,
    );
    fuelLines.push(line);
    group.add(line);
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
    flame.position.set(-2.18, 0.44, z);
    flame.visible = false;
    flames.push(flame);
    group.add(flame);
  }

  const heatPatch = heatBlob(weak, 0.19);
  group.add(heatPatch);

  const update: Scene3D['update'] = (act, progress, time) => {
    const ease = progress * progress * (3 - 2 * progress);

    shellMat.opacity = act === 1 ? 0.96 : act === 5 ? 0.9 : 0.3;
    shellMat.depthWrite = shellMat.opacity > 0.7;

    interior.visible = act > 1 && act < 5;

    engine.visible = act >= 2;
    engine.position.y = act === 2 ? (1 - ease) * 1.6 : 0;
    engine.position.x = act === 2 ? (1 - ease) * -0.45 : 0;
    engine.rotation.z = act === 2 ? (1 - ease) * 0.3 : 0;

    driveline.visible = act >= 3;
    wing.visible = act >= 3;
    wing.scale.setScalar(act === 3 ? 0.6 + ease * 0.4 : 1);
    rearWheels.forEach((w) => {
      w.scale.z = act >= 3 ? 1.28 : 1;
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

    pulseHeat(engineHeat, act, progress, time);
    pulseHeat(heatPatch, act, progress, time);

    flames.forEach((flame) => {
      flame.visible = act === 5 && progress > 0.45;
      if (flame.visible) flame.scale.setScalar(0.7 + Math.sin(time * 22) * 0.25);
    });

    if (act === 5 && progress > 0.4) {
      const shake = Math.sin(time * 26) * 0.012;
      group.rotation.z = shake;
      group.position.y = 0;
    } else {
      group.rotation.z = 0;
      group.position.y = 0;
    }
  };

  return { group, weakPoint: weak, update };
}

// ---- generic engineering specimen -----------------------------------------

function buildGeneric(): ReturnType<BuildFn> {
  const group = new THREE.Group();
  const weak = new THREE.Vector3(0.75, 0.55, 0.45);

  const base = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.16, 1.5), materialSet.darkSteel);
  base.position.y = -1.05;
  group.add(base);

  const web = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.0, 0.5), materialSet.darkSteel);
  group.add(web);
  for (const y of [-1.6, 1.05]) {
    const flange = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.9), materialSet.brushedAluminum);
    flange.position.y = y;
    group.add(flange);
  }

  // Gusseted bracket at the load path.
  const bracket = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.9, 0.34), materialSet.brushedAluminum);
  bracket.position.set(1.05, 0.45, 0);
  group.add(bracket);

  const gussetShape = new THREE.Shape();
  gussetShape.moveTo(0, 0);
  gussetShape.lineTo(0.7, 0);
  gussetShape.lineTo(0, 0.55);
  gussetShape.closePath();
  const gussetGeo = new THREE.ExtrudeGeometry(gussetShape, { depth: 0.1, bevelEnabled: false });
  for (const z of [-0.4, 0.4]) {
    const gusset = new THREE.Mesh(gussetGeo, materialSet.darkSteel);
    gusset.position.set(0.35, -0.05, z);
    group.add(gusset);
  }

  const boltGeo = new THREE.CylinderGeometry(0.07, 0.07, 0.4, 14);
  for (const bx of [-1.2, -0.4, 1.4]) {
    for (const bz of [-0.6, 0.6]) {
      const bolt = new THREE.Mesh(boltGeo, materialSet.chrome);
      bolt.rotation.x = Math.PI / 2;
      bolt.position.set(bx, 0.05, bz);
      group.add(bolt);
    }
  }

  const heatPatch = heatBlob(weak, 0.16);
  group.add(heatPatch);
  const crack = crackCluster(weak, 4, 0.1);
  group.add(crack);

  const flowLines: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const line = flowTube([
      new THREE.Vector3(-2, 0.9 + i * 0.18, 0.4),
      new THREE.Vector3(-0.5, 0.85, 0.4),
      weak.clone(),
      new THREE.Vector3(1.2, -0.3, 0.3),
      new THREE.Vector3(2.1, -0.9 + i * 0.2, 0.2),
    ]);
    flowLines.push(line);
    group.add(line);
  }

  const update: Scene3D['update'] = (act, progress, time) => {
    crack.visible = act === 3 && progress > 0.4;
    pulseHeat(heatPatch, act, progress, time);
    pulseFlow(flowLines, act, time);
  };

  return { group, weakPoint: weak, update };
}

// ---- assembly --------------------------------------------------------------

const STATIC_MATERIALS = new Set<THREE.Material>(Object.values(materialSet));

export function buildMotif(motif: string, options: MotifOptions = {}): Scene3D {
  let built: ReturnType<BuildFn>;
  switch (motif) {
    case 'fuselage': built = buildFuselage(); break;
    case 'bridge': built = buildBridge(); break;
    case 'train': built = buildTrain(); break;
    case 'turbine': built = buildTurbine(); break;
    case 'pressure': built = buildVessel(); break;
    case 'car': built = buildCar(options.paint); break;
    default: built = buildGeneric(); break;
  }

  const variant = options.variant ?? 0.5;
  const accent = new THREE.Color(options.accent ?? '#00F0FF');
  const alert = new THREE.Color(options.alert ?? '#FF2A4B');
  const accentHex = accent.getHex();
  const alertHex = alert.getHex();
  const stockCyan = new THREE.Color('#00F0FF').getHex();
  const stockCrimson = new THREE.Color('#FF2A4B').getHex();

  // Recolour the emissive accents (heat + load flow) into the topic palette.
  const recoloured: THREE.MeshStandardMaterial[] = [];
  built.group.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mat = obj.material;
    if (!(mat instanceof THREE.MeshStandardMaterial)) return;
    const emissive = mat.emissive.getHex();
    if (emissive !== stockCyan && emissive !== stockCrimson) return;
    if (emissive === stockCyan && accentHex === stockCyan) return;
    if (emissive === stockCrimson && alertHex === stockCrimson) return;
    const clone = mat.clone();
    const target = emissive === stockCrimson ? alert : accent;
    clone.color.copy(target);
    clone.emissive.copy(target);
    obj.material = clone;
    recoloured.push(clone);
  });

  // A seeded three-quarter turn so each topic is presented from its own angle.
  built.group.rotation.y += (variant - 0.5) * 0.4;

  // Normalise every motif to the same on-screen size so one camera rig frames
  // them all: centre the build and scale it to a 5.2-unit span.
  const box = new THREE.Box3().setFromObject(built.group);
  const center = new THREE.Vector3();
  box.getCenter(center);
  const size = new THREE.Vector3();
  box.getSize(size);
  const span = Math.max(size.x, size.y, size.z) || 1;

  const fit: Record<string, number> = {
    car: 0.8,
    fuselage: 1.0,
    bridge: 0.94,
    train: 0.88,
    turbine: 0.98,
    pressure: 0.92,
  };

  built.group.position.sub(center);
  const outer = new THREE.Group();
  outer.add(built.group);
  const scale = (5.2 / span) * (fit[motif] ?? 1);
  outer.scale.setScalar(scale);

  // Close-up anchors for the camera push-in: which part of the subject each act
  // leans in on. Act 3 and 4 land on the actual weak point, so the failure and
  // the crack are inspected exactly where the narration names them.
  const localToFocus = (p: THREE.Vector3) =>
    p
      .clone()
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), (variant - 0.5) * 0.4)
      .sub(center)
      .multiplyScalar(scale);
  const ex = size.x * scale;
  const ey = size.y * scale;
  const ez = size.z * scale;
  const alongX = ex >= ez;
  const lead = alongX
    ? new THREE.Vector3(ex * 0.25, ey * 0.1, 0)
    : new THREE.Vector3(0, ey * 0.1, ez * 0.25);
  const flank = alongX
    ? new THREE.Vector3(0, ey * 0.04, ez * 0.26)
    : new THREE.Vector3(ex * 0.26, ey * 0.04, 0);
  const crest = new THREE.Vector3(0, ey * 0.3, 0);
  const weakFocus = localToFocus(built.weakPoint);
  const focus = [lead, flank, weakFocus, weakFocus, crest];

  // The bbox is centred on the origin, so the lowest point is exactly half the
  // scaled height below it. The stage uses this to put the floor under the
  // subject instead of leaving it hovering over the backdrop.
  const floorY = -(size.y * scale) / 2;
  const footprint = Math.max(size.x, size.z) * scale;

  return {
    group: outer,
    weakPoint: built.weakPoint,
    focus,
    floorY,
    footprint,
    update: built.update,
    dispose: () => {
      outer.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          const mat = obj.material as THREE.Material | THREE.Material[];
          const list = Array.isArray(mat) ? mat : [mat];
          list.forEach((m) => {
            if (m && !STATIC_MATERIALS.has(m)) m.dispose();
          });
        }
      });
      recoloured.forEach((m) => m.dispose());
    },
  };
}
