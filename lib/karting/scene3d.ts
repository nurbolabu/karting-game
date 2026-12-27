import * as THREE from 'three';
import type { BuiltTrack, DecoRect } from './tracks';

// ---------- procedural canvas textures ----------
function canvasTex(w: number, h: number, draw: (x: CanvasRenderingContext2D) => void, repeat = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); if (x) draw(x);
  const t = new THREE.CanvasTexture(c);
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = 4; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function noise(x: CanvasRenderingContext2D, w: number, h: number, n: number, alpha: number) {
  for (let i = 0; i < n; i++) {
    x.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    x.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
}

export function grassTexture(base: string, alt: string) {
  return canvasTex(512, 512, x => {
    x.fillStyle = base; x.fillRect(0, 0, 512, 512);
    x.globalAlpha = 0.35; x.fillStyle = alt; x.fillRect(0, 0, 256, 512);
    x.globalAlpha = 0.18; x.fillRect(256, 256, 256, 256); x.globalAlpha = 1;
    noise(x, 512, 512, 9000, 0.07);
  });
}
export function pavementTexture(base: string) {
  return canvasTex(512, 512, x => {
    x.fillStyle = base; x.fillRect(0, 0, 512, 512);
    x.strokeStyle = 'rgba(0,0,0,0.25)'; x.lineWidth = 3;
    for (let i = 0; i <= 4; i++) {
      x.beginPath(); x.moveTo(i * 128, 0); x.lineTo(i * 128, 512); x.stroke();
      x.beginPath(); x.moveTo(0, i * 128); x.lineTo(512, i * 128); x.stroke();
    }
    noise(x, 512, 512, 5000, 0.06);
  });
}
export function asphaltTexture(base = '#4a4d54', edge = 'rgba(245,245,245,0.95)', line = 'rgba(255,217,74,0.9)') {
  return canvasTex(256, 256, x => {
    x.fillStyle = base; x.fillRect(0, 0, 256, 256);
    noise(x, 256, 256, 6000, 0.09);
    x.fillStyle = edge;
    x.fillRect(8, 0, 7, 256); x.fillRect(241, 0, 7, 256);
    x.fillStyle = line;
    x.fillRect(124, 18, 8, 110);
  });
}
export function snowTexture() {
  return canvasTex(512, 512, x => {
    x.fillStyle = '#e8f0f7'; x.fillRect(0, 0, 512, 512);
    x.globalAlpha = 0.5; x.fillStyle = '#d3e2ee';
    x.fillRect(0, 0, 256, 512); x.fillRect(256, 256, 256, 256); x.globalAlpha = 1;
    for (let i = 0; i < 2600; i++) {
      x.fillStyle = Math.random() > 0.6 ? 'rgba(255,255,255,0.9)' : 'rgba(170,195,220,0.5)';
      x.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
    }
  });
}
export function sandTexture() {
  return canvasTex(512, 512, x => {
    x.fillStyle = '#d9a35f'; x.fillRect(0, 0, 512, 512);
    x.globalAlpha = 0.35; x.fillStyle = '#c68f47'; x.fillRect(0, 256, 512, 256); x.globalAlpha = 1;
    for (let i = 0; i < 60; i++) {
      x.strokeStyle = 'rgba(160,110,55,0.25)'; x.lineWidth = 3;
      x.beginPath();
      const y = Math.random() * 512;
      x.moveTo(0, y); x.bezierCurveTo(170, y - 18, 340, y + 18, 512, y - 8); x.stroke();
    }
    noise(x, 512, 512, 8000, 0.07);
  });
}
export function checkerTexture() {
  return canvasTex(256, 96, x => {
    const s = 32;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 8; c++) {
      x.fillStyle = (r + c) % 2 ? '#141414' : '#f5f5f5';
      x.fillRect(c * s, r * s, s, s);
    }
  }, false);
}
export function buildingSideTexture() {
  return canvasTex(256, 256, x => {
    x.fillStyle = '#8b8f98'; x.fillRect(0, 0, 256, 256);
    for (let r = 0; r < 8; r++) for (let c = 0; c < 6; c++) {
      x.fillStyle = Math.random() > 0.35 ? '#cfe6ff' : '#5b6068';
      x.fillRect(14 + c * 40, 14 + r * 30, 26, 18);
    }
    noise(x, 256, 256, 1500, 0.05);
  });
}
export function roofTexture() {
  return canvasTex(256, 256, x => {
    x.fillStyle = '#6e727b'; x.fillRect(0, 0, 256, 256);
    x.fillStyle = '#7c808a'; x.fillRect(30, 30, 80, 60); x.fillRect(150, 140, 70, 50);
    x.fillStyle = '#565b63'; x.fillRect(160, 40, 50, 50);
    noise(x, 256, 256, 2500, 0.07);
  });
}

// ---------- track scene ----------
function ribbonGeometry(track: BuiltTrack, halfW: number, y: number, vScale: number, curbBands = false, cAhex = '#d42b2b', cBhex = '#f2f2f2') {
  const { samples } = track;
  const n = samples.length;
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  const cA = new THREE.Color(cAhex), cB = new THREE.Color(cBhex);
  for (let i = 0; i < n; i++) {
    const s = samples[i];
    pos.push(s.x - s.nx * halfW, y, s.y - s.ny * halfW, s.x + s.nx * halfW, y, s.y + s.ny * halfW);
    uv.push(0, s.s / vScale, 1, s.s / vScale);
    const band = Math.floor(s.s / 34) % 2 === 0;
    const c = band ? cA : cB;
    col.push(c.r, c.g, c.b, c.r, c.g, c.b);
  }
  const segs = track.def.closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = i * 2, b = i * 2 + 1, c2 = ((i + 1) % n) * 2, d = ((i + 1) % n) * 2 + 1;
    idx.push(a, b, c2, b, d, c2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (curbBands) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function ribbonStrip(track: BuiltTrack, offset: number, stripHalf: number, y: number, mat: THREE.Material) {
  const { samples } = track;
  const n = samples.length;
  const pos: number[] = [], idx: number[] = [];
  for (let i = 0; i < n; i++) {
    const s = samples[i];
    pos.push(s.x + s.nx * (offset - stripHalf), y, s.y + s.ny * (offset - stripHalf));
    pos.push(s.x + s.nx * (offset + stripHalf), y, s.y + s.ny * (offset + stripHalf));
  }
  const segs = track.def.closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = i * 2, b = i * 2 + 1, c = ((i + 1) % n) * 2, d = ((i + 1) % n) * 2 + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.receiveShadow = true;
  return m;
}

export function buildTrackScene(track: BuiltTrack, deco: DecoRect[]): THREE.Scene {
  const scene = new THREE.Scene();
  const amb = track.def.ambience;
  scene.background = new THREE.Color(
    amb === 'night' ? '#0a0f1e' : amb === 'snow' ? '#b8d4ec' : amb === 'desert' ? '#e8b877' : amb === 'rain' ? '#7d9a88' : '#2e7d32',
  );
  if (amb === 'rain') scene.fog = new THREE.Fog(0x8fae9d, 1500, 3300);
  if (amb === 'snow') scene.fog = new THREE.Fog(0xdcebf5, 2200, 4400);
  const { minX, minY, maxX, maxY } = track.bbox;
  const pad = 900;

  // ground
  const groundTex = amb === 'snow' ? snowTexture()
    : amb === 'desert' ? sandTexture()
    : amb === 'night' ? pavementTexture('#141a29')
    : grassTexture(track.def.theme.bg, track.def.theme.bgAlt);
  const gw = maxX - minX + pad * 2, gd = maxY - minY + pad * 2;
  groundTex.repeat.set(gw / 520, gd / 520);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(gw, gd),
    new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.set((minX + maxX) / 2, 0, (minY + maxY) / 2);
  ground.receiveShadow = true;
  scene.add(ground);

  // curbs under road on corners (red/white bands by length)
  const curb = new THREE.Mesh(
    ribbonGeometry(track, track.def.width / 2 + 16, 0.25, 1, true, track.def.theme.curbA, track.def.theme.curbB),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
  );
  curb.receiveShadow = true;
  scene.add(curb);

  // asphalt ribbon with edge lines + centre dashes baked into texture
  const roadTex = amb === 'night' ? asphaltTexture('#33363f', 'rgba(125,211,252,0.95)', 'rgba(165,243,252,0.95)')
    : amb === 'snow' ? asphaltTexture('#67707e', 'rgba(255,255,255,0.95)', 'rgba(219,234,254,0.95)')
    : amb === 'rain' ? asphaltTexture('#363b44', 'rgba(217,242,230,0.9)', 'rgba(167,243,208,0.9)')
    : amb === 'desert' ? asphaltTexture('#4c4438', 'rgba(245,230,200,0.95)', 'rgba(255,233,176,0.9)')
    : asphaltTexture();
  const road = new THREE.Mesh(
    ribbonGeometry(track, track.def.width / 2, 0.5, 110),
    new THREE.MeshStandardMaterial({ map: roadTex, roughness: amb === 'rain' ? 0.35 : 0.95, metalness: amb === 'rain' ? 0.15 : 0 }),
  );
  road.receiveShadow = true;
  scene.add(road);

  if (amb === 'night') {
    const glowMat = new THREE.MeshBasicMaterial({ color: '#22d3ee' });
    const hw = track.def.width / 2;
    scene.add(ribbonStrip(track, -(hw - 10), 4, 0.85, glowMat));
    scene.add(ribbonStrip(track, hw - 10, 4, 0.85, glowMat));
    // floodlight poles with light pools
    const poleGeo = new THREE.CylinderGeometry(1.8, 2.6, 66, 8);
    const poleMat = new THREE.MeshStandardMaterial({ color: '#3a4152', roughness: 0.6, metalness: 0.5 });
    const headMat = new THREE.MeshBasicMaterial({ color: '#eaf6ff' });
    const poolGeo = new THREE.CircleGeometry(88, 20); poolGeo.rotateX(-Math.PI / 2);
    const poolMat = new THREE.MeshBasicMaterial({ color: '#7dd3fc', transparent: true, opacity: 0.09, depthWrite: false });
    for (let i = 0; i < track.samples.length; i += 17) {
      const s = track.samples[i];
      const side = i % 34 === 0 ? 1 : -1;
      const lat = side * (track.def.width / 2 + 58);
      const px = s.x + s.nx * lat, py = s.y + s.ny * lat;
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.set(px, 33, py); pole.castShadow = true; scene.add(pole);
      const head = new THREE.Mesh(new THREE.BoxGeometry(13, 5, 4), headMat);
      head.position.set(px - s.nx * side * 5, 67, py - s.ny * side * 5);
      head.rotation.y = -Math.atan2(s.ty, s.tx); scene.add(head);
      const pool = new THREE.Mesh(poolGeo, poolMat);
      pool.position.set(px - s.nx * side * 34, 0.9, py - s.ny * side * 34);
      pool.renderOrder = 1; scene.add(pool);
    }
  }
  if (amb === 'snow') {
    // Festive garland: glowing bulbs along BOTH edges of the whole loop (instanced)
    const bulbGeo = new THREE.SphereGeometry(2.6, 8, 8);
    const bulbColors = ['#ff4757', '#2ed573', '#ffa502', '#54a0ff', '#ffd94a'];
    const perColor: { x: number; y: number; z: number }[][] = bulbColors.map(() => []);
    let bi = 0;
    for (let i = 0; i < track.samples.length; i += 9) {
      const s = track.samples[i];
      for (const side of [-1, 1]) {
        const lat = side * (track.def.width / 2 + 22);
        perColor[bi++ % bulbColors.length].push({ x: s.x + s.nx * lat, y: 11, z: s.y + s.ny * lat });
      }
    }
    const dummy = new THREE.Object3D();
    bulbColors.forEach((c, ci) => {
      const inst = new THREE.InstancedMesh(bulbGeo, new THREE.MeshBasicMaterial({ color: c }), perColor[ci].length);
      perColor[ci].forEach((pos, idx) => { dummy.position.set(pos.x, pos.y, pos.z); dummy.updateMatrix(); inst.setMatrixAt(idx, dummy.matrix); });
      scene.add(inst);
    });
    // Warm lamp pools along the track (fake light spill on snow)
    const poleGeoS = new THREE.CylinderGeometry(1.4, 2.2, 52, 8);
    const poleMatS = new THREE.MeshStandardMaterial({ color: '#2c3444', roughness: 0.6, metalness: 0.5 });
    const headMatS = new THREE.MeshBasicMaterial({ color: '#ffd9a0' });
    const poolGeoS = new THREE.CircleGeometry(78, 20); poolGeoS.rotateX(-Math.PI / 2);
    const poolMatS = new THREE.MeshBasicMaterial({ color: '#ffb85c', transparent: true, opacity: 0.07, depthWrite: false });
    for (let i = 0; i < track.samples.length; i += 24) {
      const s = track.samples[i];
      const side = i % 48 === 0 ? 1 : -1;
      const lat = side * (track.def.width / 2 + 48);
      const px = s.x + s.nx * lat, py = s.y + s.ny * lat;
      const pole = new THREE.Mesh(poleGeoS, poleMatS);
      pole.position.set(px, 26, py); pole.castShadow = true; scene.add(pole);
      const head = new THREE.Mesh(new THREE.SphereGeometry(4.5, 10, 8), headMatS);
      head.position.set(px, 53, py); scene.add(head);
      const pool = new THREE.Mesh(poolGeoS, poolMatS);
      pool.position.set(px - s.nx * side * 26, 0.9, py - s.ny * side * 26);
      pool.renderOrder = 1; scene.add(pool);
    }
  }
  // start / finish lines
  const checker = checkerTexture();
  const lineMat = new THREE.MeshStandardMaterial({ map: checker, roughness: 0.8 });
  const addLine = (smp: { x: number; y: number; tx: number; ty: number; nx: number; ny: number }) => {
    const geo = new THREE.PlaneGeometry(track.def.width, 36);
    geo.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, lineMat);
    m.rotation.y = Math.atan2(-smp.ny, smp.nx);
    m.position.set(smp.x, 0.8, smp.y);
    m.receiveShadow = true;
    scene.add(m);
  };
  addLine(track.samples[0]);
  if (!track.def.closed) addLine(track.samples[track.samples.length - 1]);

  // tire stacks on corner entries/exits
  const tireGeo = new THREE.CylinderGeometry(13, 13, 9, 18);
  const tireMatA = new THREE.MeshStandardMaterial({ color: '#24262a', roughness: 0.9 });
  const tireMatB = new THREE.MeshStandardMaterial({ color: '#c22e2e', roughness: 0.8 });
  let stackN = 0;
  for (let i = 0; i < track.samples.length; i += 26) {
    const s = track.samples[i];
    if (s.cornerSpeed > 430) continue;
    const side = i % 52 === 0 ? 1 : -1;
    const lat = side * (track.def.width / 2 + 42);
    const grp = new THREE.Group();
    for (let k = 0; k < 3; k++) {
      const t = new THREE.Mesh(tireGeo, k === 1 ? tireMatB : tireMatA);
      t.position.y = 5 + k * 9; t.castShadow = true; t.receiveShadow = true;
      grp.add(t);
    }
    grp.position.set(s.x + s.nx * lat, 0, s.y + s.ny * lat);
    scene.add(grp);
    if (++stackN > 60) break;
  }

  // decorations: city buildings or trees
  if (amb === 'night') {
    const side = buildingSideTexture(), roof = roofTexture();
    const sideMat = amb === 'night'
      ? new THREE.MeshStandardMaterial({ map: side, emissive: '#ffb85c', emissiveMap: side, emissiveIntensity: 0.55, roughness: 0.85 })
      : new THREE.MeshStandardMaterial({ map: side, roughness: 0.85 });
    const roofMat = new THREE.MeshStandardMaterial({ map: roof, roughness: 0.95 });
    for (const d of deco) {
      const h = 45 + d.shade * 110;
      const b = new THREE.Mesh(
        new THREE.BoxGeometry(d.w, h, d.h),
        [sideMat, sideMat, roofMat, roofMat, sideMat, sideMat],
      );
      b.position.set(d.x, h / 2, d.y);
      b.castShadow = true; b.receiveShadow = true;
      scene.add(b);
    }
  } else if (amb === 'snow') {
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#5d4230', roughness: 1 });
    const pineMats = [0x245c3a, 0x2e6b44, 0x1e4d33].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 1 }));
    const snowMat = new THREE.MeshStandardMaterial({ color: '#f4f9ff', roughness: 0.9 });
    const coneGeo = new THREE.ConeGeometry(15, 20, 10);
    const trunkGeo2 = new THREE.CylinderGeometry(2.5, 4, 10, 8);
    deco.forEach((d, di) => {
      const g = new THREE.Group();
      if (d.shade < 0.16 && di % 3 === 0) {
        const s1 = new THREE.Mesh(new THREE.SphereGeometry(9, 14, 12), snowMat); s1.position.y = 8; s1.castShadow = true; g.add(s1);
        const s2 = new THREE.Mesh(new THREE.SphereGeometry(6, 14, 12), snowMat); s2.position.y = 21; s2.castShadow = true; g.add(s2);
        const carrot = new THREE.Mesh(new THREE.ConeGeometry(1.8, 7, 8), new THREE.MeshStandardMaterial({ color: '#f97316' }));
        carrot.rotation.x = Math.PI / 2; carrot.position.set(0, 21, 8); g.add(carrot);
      } else {
        const trunk = new THREE.Mesh(trunkGeo2, trunkMat); trunk.position.y = 5; trunk.castShadow = true; g.add(trunk);
        const lm = pineMats[Math.floor(d.shade * 3) % 3];
        const sc = 0.85 + d.shade * 0.6;
        for (let k = 0; k < 3; k++) {
          const cone = new THREE.Mesh(coneGeo, lm);
          cone.position.y = 16 + k * 10; cone.scale.setScalar(sc * (1 - k * 0.22));
          cone.castShadow = true; g.add(cone);
        }
        const cap = new THREE.Mesh(new THREE.ConeGeometry(6, 8, 10), snowMat);
        cap.position.y = 40; cap.scale.setScalar(sc); g.add(cap);
      }
      g.position.set(d.x, 0, d.y);
      g.rotation.y = d.shade * Math.PI * 2;
      scene.add(g);
    });
  } else if (amb === 'desert') {
    const rockMat = new THREE.MeshStandardMaterial({ color: '#8a6a4e', roughness: 1, flatShading: true });
    const rockMat2 = new THREE.MeshStandardMaterial({ color: '#75583e', roughness: 1, flatShading: true });
    const cactusMat = new THREE.MeshStandardMaterial({ color: '#3d7a44', roughness: 0.9 });
    for (const d of deco) {
      const g = new THREE.Group();
      if (d.shade < 0.45) {
        const main = new THREE.Mesh(new THREE.CylinderGeometry(4, 4.6, 26, 10), cactusMat);
        main.position.y = 13; main.castShadow = true; g.add(main);
        const top = new THREE.Mesh(new THREE.SphereGeometry(4, 10, 8), cactusMat); top.position.y = 26; g.add(top);
        for (const s of [-1, 1]) {
          const armH = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 9, 8), cactusMat);
          armH.rotation.z = Math.PI / 2; armH.position.set(s * 7, 17, 0); g.add(armH);
          const armV = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.6, 11, 8), cactusMat);
          armV.position.set(s * 11, 21, 0); armV.castShadow = true; g.add(armV);
        }
      } else {
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(9 + d.shade * 13, 0), d.shade > 0.7 ? rockMat2 : rockMat);
        rock.position.y = 6; rock.scale.y = 0.62; rock.rotation.set(d.shade * 2, d.shade * 5, 0);
        rock.castShadow = true; rock.receiveShadow = true; g.add(rock);
      }
      g.position.set(d.x, 0, d.y);
      g.rotation.y = d.shade * Math.PI * 2;
      scene.add(g);
    }
  } else if (amb === 'rain') {
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#6b5138', roughness: 1 });
    const frondMat = new THREE.MeshStandardMaterial({ color: '#2f7a4d', roughness: 1 });
    const frondMat2 = new THREE.MeshStandardMaterial({ color: '#3c8f5c', roughness: 1 });
    const puddleMat = new THREE.MeshStandardMaterial({ color: '#a8c8dc', transparent: true, opacity: 0.5, roughness: 0.15 });
    deco.forEach((d, di) => {
      const g = new THREE.Group();
      const lean = 0.14 + d.shade * 0.12;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 4.2, 34, 8), trunkMat);
      trunk.position.y = 17; trunk.rotation.z = lean; trunk.castShadow = true; g.add(trunk);
      const topX = -Math.sin(lean) * 17, topY = 34;
      for (let k = 0; k < 6; k++) {
        const frond = new THREE.Mesh(new THREE.BoxGeometry(24, 1.1, 4.5), k % 2 ? frondMat : frondMat2);
        const ang = (k / 6) * Math.PI * 2 + d.shade;
        frond.position.set(topX + Math.cos(ang) * 10, topY - 1 - (k % 3), Math.sin(ang) * 10);
        frond.rotation.y = -ang; frond.rotation.z = -0.18;
        frond.castShadow = true; g.add(frond);
      }
      g.position.set(d.x, 0, d.y);
      scene.add(g);
      if (di % 3 === 0) {
        const pg = new THREE.CircleGeometry(26 + d.shade * 34, 18); pg.rotateX(-Math.PI / 2);
        const puddle = new THREE.Mesh(pg, puddleMat);
        puddle.position.set(d.x + 40, 0.85, d.y + 25);
        puddle.scale.set(1.4, 1, 0.8); puddle.renderOrder = 1;
        scene.add(puddle);
      }
    });
  } else {
    const trunkGeo = new THREE.CylinderGeometry(3, 5, 16, 8);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#6b4a2b', roughness: 1 });
    const leafMats = [0x2f7a2e, 0x3c8f3a, 0x27692a].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 1 }));
    const leafGeo = new THREE.IcosahedronGeometry(17, 1);
    for (const d of deco) {
      const g = new THREE.Group();
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.y = 8; trunk.castShadow = true; g.add(trunk);
      const lm = leafMats[Math.floor(d.shade * 3) % 3];
      const s1 = 0.8 + d.shade * 0.7;
      const c1 = new THREE.Mesh(leafGeo, lm);
      c1.position.y = 26; c1.scale.setScalar(s1); c1.castShadow = true; g.add(c1);
      const c2 = new THREE.Mesh(leafGeo, lm);
      c2.position.set(11, 20, 6); c2.scale.setScalar(s1 * 0.65); c2.castShadow = true; g.add(c2);
      g.position.set(d.x, 0, d.y);
      scene.add(g);
    }
  }

  if (amb === 'snow') {
    const cxT = (minX + maxX) / 2, czT = (minY + maxY) / 2;
    const treeG = new THREE.Group();
    const trunkM = new THREE.MeshStandardMaterial({ color: '#5d4230', roughness: 1 });
    const trunkT = new THREE.Mesh(new THREE.CylinderGeometry(6, 9, 30, 10), trunkM);
    trunkT.position.y = 15; trunkT.castShadow = true; treeG.add(trunkT);
    const pineM = new THREE.MeshStandardMaterial({ color: '#1e5233', roughness: 1 });
    const snowM = new THREE.MeshStandardMaterial({ color: '#eaf3fb', roughness: 0.9 });
    const tiers = 5;
    for (let k = 0; k < tiers; k++) {
      const r = 78 - k * 12, h = 34;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h, 14), pineM);
      cone.position.y = 34 + k * 24; cone.castShadow = true; treeG.add(cone);
      const rim = new THREE.Mesh(new THREE.ConeGeometry(r * 0.72, 10, 14), snowM);
      rim.position.y = 34 + k * 24 + 13; treeG.add(rim);
    }
    // glowing ornaments spiralling the tree
    const ornGeo = new THREE.SphereGeometry(3.4, 10, 8);
    const ornMats = ['#ff4757', '#ffd94a', '#54a0ff', '#2ed573'].map(c => new THREE.MeshBasicMaterial({ color: c }));
    for (let i = 0; i < 64; i++) {
      const f = i / 64, yy = 40 + f * 108, rr = 74 - f * 48, ang = i * 2.4;
      const o = new THREE.Mesh(ornGeo, ornMats[i % 4]);
      o.position.set(Math.cos(ang) * rr, yy, Math.sin(ang) * rr);
      treeG.add(o);
    }
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(11), new THREE.MeshBasicMaterial({ color: '#ffd94a' }));
    star.position.y = 172; treeG.add(star);
    treeG.position.set(cxT, 0, czT);
    scene.add(treeG);
    // gift boxes around the tree
    const giftCols = ['#e63950', '#2e86de', '#f5a623', '#7bc96f'];
    for (let i = 0; i < 9; i++) {
      const ang = (i / 9) * Math.PI * 2 + 0.4;
      const gx = cxT + Math.cos(ang) * (110 + (i % 3) * 26), gz = czT + Math.sin(ang) * (110 + (i % 3) * 26);
      const s = 13 + (i % 3) * 4;
      const gm = new THREE.MeshStandardMaterial({ color: giftCols[i % 4], roughness: 0.55 });
      const box = new THREE.Mesh(new THREE.BoxGeometry(s, s * 0.75, s), gm);
      box.position.set(gx, s * 0.37, gz); box.rotation.y = ang; box.castShadow = true; scene.add(box);
      const rib = new THREE.Mesh(new THREE.BoxGeometry(s * 1.04, s * 0.79, s * 0.24), new THREE.MeshBasicMaterial({ color: '#ffe9a8' }));
      rib.position.copy(box.position); rib.rotation.y = ang; scene.add(rib);
    }
  }

  // lights
  const lightCfg = {
    day:    { sky: 0xcfe8ff, gnd: 0x3d6b34, hi: 1.15, sun: 0xfff2d8, si: 2.4 },
    night:  { sky: 0x33415e, gnd: 0x0d1322, hi: 0.75, sun: 0xbcd4ff, si: 0.85 },
    snow:   { sky: 0xeaf4ff, gnd: 0xa8bfd4, hi: 1.35, sun: 0xffffff, si: 2.45 },
    desert: { sky: 0xffd9a8, gnd: 0x9c6b3a, hi: 1.05, sun: 0xffb066, si: 2.7 },
    rain:   { sky: 0xaebfae, gnd: 0x2e4a3a, hi: 0.95, sun: 0xdfeee2, si: 1.35 },
  }[amb];
  const hemi = new THREE.HemisphereLight(lightCfg.sky, lightCfg.gnd, lightCfg.hi);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(lightCfg.sun, lightCfg.si);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -650; sun.shadow.camera.right = 650;
  sun.shadow.camera.top = 650; sun.shadow.camera.bottom = -650;
  sun.shadow.camera.far = 2600;
  sun.shadow.bias = -0.0004;
  scene.add(sun); scene.add(sun.target);
  return scene;
}

// ---------- kart model (faces +X, length ~40) ----------
export interface KartMesh {
  group: THREE.Group;
  frontAxles: THREE.Group[];
  wheels: THREE.Mesh[];
  brakeMats: THREE.MeshStandardMaterial[];
  marker?: THREE.Object3D;
}

export function createKartMesh(colorHex: string, isPlayer: boolean): KartMesh {
  // F1-style open-wheel болид facing +X (length ~56 with wings)
  const paint = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.32, metalness: 0.3 });
  const carbon = new THREE.MeshStandardMaterial({ color: '#15161a', roughness: 0.55, metalness: 0.35 });
  const darkMetal = new THREE.MeshStandardMaterial({ color: '#2c2f36', roughness: 0.45, metalness: 0.65 });
  const white = new THREE.MeshStandardMaterial({ color: '#f4f6f8', roughness: 0.4 });
  const group = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = group) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
    parent.add(m); return m;
  };

  // floor & diffuser
  add(new THREE.BoxGeometry(46, 2, 24), carbon, -2, 3.5, 0);
  const diffuser = add(new THREE.BoxGeometry(12, 2, 20), carbon, -27, 6, 0);
  diffuser.rotation.z = 0.32;
  for (const sz of [-8, -4, 0, 4, 8]) add(new THREE.BoxGeometry(10, 5, 1), carbon, -28, 7, sz);

  // monocoque + long nose
  add(new THREE.BoxGeometry(26, 7, 12), paint, -6, 8, 0);
  const nose = add(new THREE.BoxGeometry(24, 4.5, 6), paint, 16, 7.5, 0);
  nose.rotation.z = -0.06;
  add(new THREE.BoxGeometry(10, 2, 6.5), carbon, 26, 6, 0); // nose tip / thumb
  add(new THREE.BoxGeometry(22, 1.4, 3), white, 15, 10, 0); // livery stripe on nose
  add(new THREE.BoxGeometry(18, 1.4, 8), white, -8, 12.2, 0); // stripe over survival cell

  // sidepods with inlets
  for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(18, 6.5, 6), paint, -6, 7, s * 10);
    add(new THREE.BoxGeometry(2, 4.5, 4.5), carbon, 3.5, 7.5, s * 10); // inlet mouth
    add(new THREE.BoxGeometry(10, 1.5, 5), carbon, -14, 9, s * 10); // cooling louvres area
  }

  // cockpit, driver, halo
  add(new THREE.BoxGeometry(13, 5, 10), carbon, 0, 11, 0);
  const helmetMat = new THREE.MeshStandardMaterial({ color: isPlayer ? '#ffffff' : colorHex, roughness: 0.22, metalness: 0.15 });
  const helmet = add(new THREE.SphereGeometry(5.6, 22, 18), helmetMat, 0, 14.5, 0);
  helmet.scale.set(1.12, 0.92, 0.92);
  add(new THREE.BoxGeometry(3.5, 2.2, 8), new THREE.MeshStandardMaterial({ color: '#0a0a0c', roughness: 0.25, metalness: 0.4 }), 4.5, 14.5, 0); // visor
  add(new THREE.BoxGeometry(6, 3, 9), darkMetal, -5, 14, 0); // seat/headrest sides hint
  // Halo: flattened ring over cockpit + front pillar
  const halo = add(new THREE.TorusGeometry(8, 1.5, 10, 28), carbon, 0.5, 17.5, 0);
  halo.rotation.x = Math.PI / 2;
  halo.scale.set(1.25, 1, 0.78);
  const haloPillar = add(new THREE.BoxGeometry(9, 1.6, 2.2), carbon, 7, 15.5, 0);
  haloPillar.rotation.z = -0.5;
  // mirrors
  for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(1, 3, 1), carbon, 6, 14, s * 8);
    add(new THREE.BoxGeometry(3, 2, 3.5), paint, 6.5, 16, s * 8.5);
  }

  // airbox + engine cover + shark fin
  add(new THREE.BoxGeometry(10, 6, 6), paint, -10, 16, 0);
  add(new THREE.BoxGeometry(3, 3.5, 4), carbon, -5.5, 16.5, 0); // intake mouth
  add(new THREE.BoxGeometry(4, 2.5, 2.2), new THREE.MeshStandardMaterial({ color: '#ff7a1a', roughness: 0.4 }), -8, 20, 0); // T-cam
  const fin = add(new THREE.BoxGeometry(20, 7, 1.2), paint, -17, 15, 0);
  fin.rotation.z = 0.18;
  add(new THREE.BoxGeometry(14, 5, 7), paint, -16, 10, 0); // engine cover sides
  add(new THREE.BoxGeometry(6, 5, 8), darkMetal, -20, 10, 0); // gearbox/exhaust area
  const exhaust = add(new THREE.CylinderGeometry(2, 2.4, 4, 12), darkMetal, -24, 11, 0);
  exhaust.rotation.z = Math.PI / 2;

  // front wing: two elements + endplates
  add(new THREE.BoxGeometry(7, 1.2, 34), carbon, 27, 3, 0);
  const fw2 = add(new THREE.BoxGeometry(5, 1.1, 30), paint, 25.5, 5.5, 0);
  fw2.rotation.z = 0.22;
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(8, 5, 1.2), paint, 27, 5, s * 16.5);

  // rear wing: main plane, flap, endplates, pillar — tall F1 style
  add(new THREE.BoxGeometry(3, 2, 24), carbon, -27, 20, 0);
  const rwFlap = add(new THREE.BoxGeometry(4, 1.6, 23), paint, -29, 24, 0);
  rwFlap.rotation.z = 0.35;
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(7, 9, 1.2), paint, -28, 21, s * 11.8);
  add(new THREE.BoxGeometry(6, 10, 2.5), carbon, -25, 14, 0); // swan-neck pillar

  // rear crash structure + rain/brake light
  const brakeMats: THREE.MeshStandardMaterial[] = [];
  const bm = new THREE.MeshStandardMaterial({ color: '#550000', emissive: '#ff1a1a', emissiveIntensity: 0.25, roughness: 0.4 });
  brakeMats.push(bm);
  add(new THREE.BoxGeometry(2, 5, 3), bm, -26, 9, 0);

  // suspension arms (thin) front & rear
  const armGeo = new THREE.CylinderGeometry(0.55, 0.55, 13, 6);
  const mkArm = (x: number, z: number, len: number, rz: number, ry: number) => {
    const a = new THREE.Mesh(armGeo, carbon);
    a.position.set(x, 8, z); a.rotation.z = rz; a.rotation.y = ry;
    a.scale.y = len / 13; a.castShadow = true; group.add(a);
  };
  for (const s of [-1, 1]) {
    mkArm(19, s * 9, 14, 0.5, s * 1.25); mkArm(12, s * 9, 14, -0.5, s * 1.25);
    mkArm(-11, s * 9, 14, 0.45, s * 1.25); mkArm(-19, s * 9, 14, -0.45, s * 1.25);
    // brake ducts
    add(new THREE.BoxGeometry(8, 6, 2.4), carbon, 17, 7, s * 12.5);
    add(new THREE.BoxGeometry(8, 6, 2.4), carbon, -16, 7, s * 12.5);
  }

  // open wheels: slick tires with rims & covers (front set steers)
  const tireGeo = new THREE.CylinderGeometry(7.5, 7.5, 6.5, 24);
  const rimGeo = new THREE.CylinderGeometry(4.2, 4.2, 7, 18);
  const tireMat = new THREE.MeshStandardMaterial({ color: '#131316', roughness: 0.92 });
  const rimMat = new THREE.MeshStandardMaterial({ color: '#c9ced6', roughness: 0.3, metalness: 0.75 });
  const coverMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.35, metalness: 0.3 });
  const wheels: THREE.Mesh[] = [];
  const frontAxles: THREE.Group[] = [];
  const mkWheel = (x: number, z: number, front: boolean) => {
    const holder = new THREE.Group();
    holder.position.set(x, 7.5, z);
    const spinG = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, tireMat); tire.rotation.x = Math.PI / 2; tire.castShadow = true;
    const rim = new THREE.Mesh(rimGeo, rimMat); rim.rotation.x = Math.PI / 2;
    const cover = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 4.4, 0.8, 18), coverMat);
    cover.rotation.x = Math.PI / 2; cover.position.z = z > 0 ? 3.4 : -3.4;
    spinG.add(tire); spinG.add(rim); spinG.add(cover);
    holder.add(spinG);
    group.add(holder);
    wheels.push(spinG as unknown as THREE.Mesh);
    if (front) frontAxles.push(holder);
  };
  mkWheel(-16, -14.5, false); mkWheel(-16, 14.5, false);
  mkWheel(17, -14, true); mkWheel(17, 14, true);

  // Player start marker: a white bobbing arrow over the kart with a 'ВЫ'
  // label above it. Shown only at the start of an online race (KartGame
  // toggles visibility); timetrial never shows it. No ground ring.
  let marker: THREE.Object3D | undefined;
  if (isPlayer) {
    marker = new THREE.Group();
    const arrowMat = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 1.5, roughness: 0.35 });
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(13, 24, 4), arrowMat);
    arrow.rotation.x = Math.PI; arrow.position.y = 178; arrow.rotation.y = Math.PI / 4;
    const cnv = document.createElement('canvas'); cnv.width = 256; cnv.height = 128;
    const cx = cnv.getContext('2d');
    if (cx) {
      cx.font = '900 82px system-ui, -apple-system, sans-serif';
      cx.textAlign = 'center'; cx.textBaseline = 'middle';
      cx.lineWidth = 14; cx.strokeStyle = '#ffffff';
      cx.strokeText('ВЫ', 128, 66);
      cx.fillStyle = '#ff2d55'; cx.fillText('ВЫ', 128, 66);
    }
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cnv), transparent: true, depthTest: false }));
    label.scale.set(58, 29, 1); label.position.y = 238;
    marker.add(arrow, label);
    marker.visible = false;
    group.add(marker);
  }

  return { group, frontAxles, wheels, brakeMats, marker };
}
