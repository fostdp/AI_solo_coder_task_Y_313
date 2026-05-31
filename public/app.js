class AncientBrickPhysics {
  constructor(cols, rows) {
    this.cols = cols;
    this.rows = rows;
    this.depthMap = [];
    this.chippingMap = [];
    this.stressMap = [];
    this.crackMap = [];
    this.roughnessMap = [];
    this.waterContent = 15;
    this.knifeDepth = 3;
    this.knifeWidth = 8;
    this.reset();
  }

  reset() {
    for (let y = 0; y < this.rows; y++) {
      this.depthMap[y] = new Float32Array(this.cols);
      this.chippingMap[y] = new Float32Array(this.cols);
      this.stressMap[y] = new Float32Array(this.cols);
      this.crackMap[y] = new Float32Array(this.cols);
      this.roughnessMap[y] = new Float32Array(this.cols);
    }
  }

  setWaterContent(w) { this.waterContent = w; }
  setKnifeDepth(d) { this.knifeDepth = d; }
  setKnifeWidth(w) { this.knifeWidth = w; }

  get fractureToughness() {
    const Kic = 0.15 + 0.85 * (this.waterContent - 5) / 25;
    return Math.max(0.15, Math.min(1.0, Kic));
  }

  get hardness() { return Math.max(10, 100 - (this.waterContent - 5) * 3.5); }

  get stressIntensity() { return this.knifeDepth * 1.2; }

  get stressRatio() { return this.stressIntensity / this.fractureToughness; }

  get chippingProbability() {
    const Kr = this.stressRatio;
    if (Kr >= 2.5) return 0.95;
    if (Kr >= 1.0) return 0.3 + (Kr - 1.0) * 0.43;
    return Kr * 0.3;
  }

  get chippingRisk() {
    const Kr = this.stressRatio;
    return Math.min(100, Math.max(0,
      (Kr > 1 ? 40 + (Kr - 1) * 35 : Kr * 40) +
      (this.waterContent < 12 ? (12 - this.waterContent) * 4 : 0) +
      (this.waterContent > 22 ? (this.waterContent - 22) * 3 : 0)
    ));
  }

  get precision() {
    const wf = Math.max(0, 1 - Math.abs(this.waterContent - 15) / 20);
    return Math.max(10, Math.min(100, 60 + wf * 30 - (this.knifeDepth - 1) * 2));
  }

  static chippingRiskAt(water, depth) {
    const Kic = 0.15 + 0.85 * (water - 5) / 25;
    const Kr = (depth * 1.2) / Math.max(0.15, Kic);
    return Math.min(100, Math.max(0,
      (Kr > 1 ? 40 + (Kr - 1) * 35 : Kr * 40) +
      (water < 12 ? (12 - water) * 4 : 0) +
      (water > 22 ? (water - 22) * 3 : 0)
    ));
  }

  static precisionAt(water, depth) {
    const wf = Math.max(0, 1 - Math.abs(water - 15) / 20);
    return Math.max(10, Math.min(100, 60 + wf * 30 - (depth - 1) * 2));
  }

  computeLocalRoughnessIncrement(effectiveDepth, Kratio) {
    const waterBaseline = 0.02 + (1 - this.waterContent / 30) * 0.08;
    const chipRoughness = Kratio > 1.0 ? (Kratio - 1.0) * 0.15 : 0;
    const depthRoughness = effectiveDepth * 0.03;
    return waterBaseline + chipRoughness + depthRoughness;
  }

  carve(mapX, mapY) {
    if (mapY < 0 || mapY >= this.rows || mapX < 0 || mapX >= this.cols) return null;
    const Kic = this.fractureToughness;
    const Kratio = this.stressRatio;
    const effectiveDepth = this.knifeDepth * (0.4 + (this.waterContent / 30) * 0.6);
    const willChip = Math.random() < this.chippingProbability;
    const chipSize = willChip ? (Kratio > 1.5 ? Math.random() * 25 + 10 : Math.random() * 12 + 3) : 0;
    const isFracture = Kratio >= 2.5;
    const radius = Math.ceil(this.knifeWidth / 4);

    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > radius) continue;
        const tx = mapX + dx, ty = mapY + dy;
        if (ty < 0 || ty >= this.rows || tx < 0 || tx >= this.cols) continue;
        const falloff = 1 - dist / radius;
        this.depthMap[ty][tx] = Math.min(1, this.depthMap[ty][tx] + (effectiveDepth / 10) * falloff * 0.3);
        const sc = 1 + this.depthMap[ty][tx] * 2.5;
        this.stressMap[ty][tx] = Math.min(3, this.stressMap[ty][tx] + (this.knifeDepth / 10) * falloff * sc);
        const ri = this.computeLocalRoughnessIncrement(effectiveDepth * falloff, Kratio);
        this.roughnessMap[ty][tx] = Math.min(1, this.roughnessMap[ty][tx] + ri * falloff);
        if (willChip && dist > radius * 0.5) {
          this.chippingMap[ty][tx] = Math.min(1, this.chippingMap[ty][tx] + falloff * 0.3);
          this.roughnessMap[ty][tx] = Math.min(1, this.roughnessMap[ty][tx] + falloff * 0.12);
        }
      }
    }
    if (isFracture) this.propagateCracks(mapX, mapY, Kic);
    this.checkStressFracture(mapX, mapY, radius, Kic);
    return { effectiveDepth, willChip, chipSize, Kratio, isFracture, knifeWidth: this.knifeWidth };
  }

  propagateCracks(ox, oy, Kic) {
    const dirs = [{dx:1,dy:0},{dx:-1,dy:0},{dx:0,dy:1},{dx:0,dy:-1},{dx:1,dy:1},{dx:-1,dy:-1},{dx:1,dy:-1},{dx:-1,dy:1}];
    for (let b = 0; b < 3 + Math.floor(Math.random() * 4); b++) {
      const dir = dirs[Math.floor(Math.random() * dirs.length)];
      let cx = ox, cy = oy;
      for (let s = 0; s < 15 + Math.floor(Math.random() * 25); s++) {
        cx += dir.dx + (Math.random() > 0.5 ? (Math.random() > 0.5 ? 1 : -1) : 0);
        cy += dir.dy + (Math.random() > 0.5 ? (Math.random() > 0.5 ? 1 : -1) : 0);
        if (cy < 0 || cy >= this.rows || cx < 0 || cx >= this.cols) break;
        this.crackMap[cy][cx] = Math.min(1, this.crackMap[cy][cx] + 0.6);
        this.chippingMap[cy][cx] = Math.min(1, this.chippingMap[cy][cx] + 0.3);
        this.roughnessMap[cy][cx] = Math.min(1, this.roughnessMap[cy][cx] + 0.2);
        if (this.stressMap[cy][cx] < Kic) break;
      }
    }
  }

  checkStressFracture(cx, cy, radius, Kic) {
    const r = radius * 3;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const tx = cx + dx, ty = cy + dy;
        if (ty < 0 || ty >= this.rows || tx < 0 || tx >= this.cols) continue;
        if (this.stressMap[ty][tx] > Kic * 2 && Math.random() < 0.15) {
          this.crackMap[ty][tx] = Math.min(1, this.crackMap[ty][tx] + 0.4);
          this.chippingMap[ty][tx] = Math.min(1, this.chippingMap[ty][tx] + 0.15);
          this.roughnessMap[ty][tx] = Math.min(1, this.roughnessMap[ty][tx] + 0.1);
        }
      }
    }
  }

  computeQuantitativeMetrics() {
    let totalDepth = 0, maxDepth = 0, carvedCells = 0;
    let chippedCells = 0, crackedCells = 0, totalCells = this.rows * this.cols;
    let totalRoughness = 0;
    const depthVals = [], roughnessVals = [];
    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        const d = this.depthMap[y][x];
        if (d > 0.01) { carvedCells++; totalDepth += d; if (d > maxDepth) maxDepth = d; depthVals.push(d); }
        if (this.chippingMap[y][x] > 0.1) chippedCells++;
        if (this.crackMap[y][x] > 0.2) crackedCells++;
        const r = this.roughnessMap[y][x];
        if (r > 0.005) { totalRoughness += r; roughnessVals.push(r); }
      }
    }
    const avgDepth = carvedCells > 0 ? totalDepth / carvedCells : 0;
    let Ra = 0, Rz = 0, roughnessRa = 0, avgRoughness = 0;
    if (depthVals.length > 1) { let s = 0; for (const d of depthVals) s += Math.abs(d - avgDepth); Ra = s / depthVals.length; }
    if (depthVals.length > 5) { const sr = [...depthVals].sort((a, b) => a - b); const n = sr.length; Rz = sr.slice(n - 5).reduce((s, v) => s + v, 0) / 5 - sr.slice(0, 5).reduce((s, v) => s + v, 0) / 5; }
    if (roughnessVals.length > 1) { const ar = totalRoughness / roughnessVals.length; let s = 0; for (const r of roughnessVals) s += Math.abs(r - ar); roughnessRa = s / roughnessVals.length; }
    avgRoughness = roughnessVals.length > 0 ? totalRoughness / roughnessVals.length : 0;
    return {
      avgDepth: Math.round(avgDepth * 1000) / 1000, maxDepth: Math.round(maxDepth * 1000) / 1000,
      surfaceRoughness_Ra: Math.round(Ra * 10000) / 10, surfaceRoughness_Rz: Math.round(Rz * 10000) / 10,
      chippingAreaRatio: Math.round((chippedCells / totalCells) * 10000) / 100,
      crackAreaRatio: Math.round((crackedCells / totalCells) * 10000) / 100,
      carvedAreaRatio: Math.round((carvedCells / totalCells) * 10000) / 100,
      roughnessRa: Math.round(roughnessRa * 100000) / 10,
      avgRoughness: Math.round(avgRoughness * 10000) / 10,
      waterContentAtCarve: this.waterContent,
      KicAtCarve: Math.round(this.fractureToughness * 100) / 100
    };
  }

  exportMaps() {
    return {
      depthMap: this.depthMap.map(r => Array.from(r)),
      chippingMap: this.chippingMap.map(r => Array.from(r)),
      stressMap: this.stressMap.map(r => Array.from(r)),
      crackMap: this.crackMap.map(r => Array.from(r)),
      roughnessMap: this.roughnessMap.map(r => Array.from(r))
    };
  }
}

class CarvingAnimator {
  constructor() {
    this.state = 'idle';
    this.carvePoints = [];
    this.currentIdx = 0;
    this.frameCount = 0;
    this.onCarvePoint = null;
    this.onStateChange = null;
    this.speed = 3;
    this.easingFn = CarvingAnimator.EASE_IN_OUT;
    this.prevProgress = 0;
  }

  static EASE_LINEAR = t => t;
  static EASE_IN_OUT = t => t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
  static EASE_OUT = t => 1 - (1 - t) * (1 - t);

  get isRunning() { return this.state === 'carving'; }

  get progress() { return this.carvePoints.length > 0 ? this.currentIdx / this.carvePoints.length : 0; }

  start(points, speed, easing) {
    this.carvePoints = points;
    this.currentIdx = 0;
    this.speed = speed || 3;
    this.easingFn = easing || CarvingAnimator.EASE_IN_OUT;
    this.state = 'carving';
    this.frameCount = 0;
    this.prevProgress = 0;
    if (this.onStateChange) this.onStateChange('carving');
  }

  stop() {
    this.state = 'idle';
    if (this.onStateChange) this.onStateChange('idle');
  }

  tick() {
    if (this.state !== 'carving') return;
    this.frameCount++;
    const p = this.progress;
    const easedSpeed = 1 + this.easingFn(p) * (this.speed - 1);
    const stepsPerFrame = Math.max(1, Math.round(easedSpeed));
    for (let i = 0; i < stepsPerFrame; i++) {
      if (this.currentIdx >= this.carvePoints.length) {
        this.state = 'complete';
        if (this.onStateChange) this.onStateChange('complete');
        return;
      }
      const pt = this.carvePoints[this.currentIdx];
      if (this.onCarvePoint) this.onCarvePoint(pt);
      this.currentIdx++;
    }
    this.prevProgress = p;
  }
}

class ChippingCurveRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.padding = { top: 30, right: 20, bottom: 40, left: 55 };
    this.waterContent = 15;
    this.knifeDepth = 3;
    this.historyPoints = [];
    this.hoverInfo = null;
    this.onHoverUpdate = null;
    this.canvas.addEventListener('mousemove', e => this._handleHover(e));
    this.canvas.addEventListener('mouseleave', () => { this.hoverInfo = null; this.draw(); });
  }

  get plotW() { return this.canvas.width - this.padding.left - this.padding.right; }
  get plotH() { return this.canvas.height - this.padding.top - this.padding.bottom; }

  _handleHover(e) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = this.canvas.width / rect.width, sy = this.canvas.height / rect.height;
    const mx = (e.clientX - rect.left) * sx, my = (e.clientY - rect.top) * sy;
    const p = this.padding;
    if (mx >= p.left && mx <= p.left + this.plotW && my >= p.top && my <= p.top + this.plotH) {
      const water = 5 + ((mx - p.left) / this.plotW) * 25;
      const risk = (1 - (my - p.top) / this.plotH) * 100;
      const bestDepth = [1, 3, 5, 8, 10].reduce((best, d) => {
        const r = AncientBrickPhysics.chippingRiskAt(water, d);
        return Math.abs(r - risk) < Math.abs(best.risk - risk) ? { depth: d, risk: r } : best;
      }, { depth: 1, risk: 999 });
      this.hoverInfo = { water: Math.round(water * 10) / 10, risk: Math.round(risk * 10) / 10, nearestDepth: bestDepth.depth, nearestRisk: Math.round(bestDepth.risk * 10) / 10, mx, my };
      if (this.onHoverUpdate) this.onHoverUpdate(this.hoverInfo);
    } else {
      this.hoverInfo = null;
    }
    this.draw();
  }

  updateParams(water, depth) {
    this.waterContent = water;
    this.knifeDepth = depth;
    this.draw();
  }

  addHistoryPoint(water, risk) {
    this.historyPoints.push({ water, risk });
    if (this.historyPoints.length > 100) this.historyPoints.shift();
  }

  draw() {
    const ctx = this.ctx, W = this.canvas.width, H = this.canvas.height;
    const p = this.padding;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#1a1a2e';
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = 'rgba(46,204,113,0.06)';
    ctx.fillRect(p.left + ((12 - 5) / 25) * this.plotW, p.top, ((20 - 12) / 25) * this.plotW, this.plotH);
    ctx.fillStyle = 'rgba(243,156,18,0.06)';
    const cx1 = p.left + ((8 - 5) / 25) * this.plotW, cw1 = ((12 - 8) / 25) * this.plotW;
    const cx2 = p.left + ((20 - 5) / 25) * this.plotW, cw2 = ((24 - 20) / 25) * this.plotW;
    ctx.fillRect(cx1, p.top, cw1, this.plotH);
    ctx.fillRect(cx2, p.top, cw2, this.plotH);
    ctx.fillStyle = 'rgba(231,76,60,0.06)';
    const dx1 = p.left, dw1 = ((8 - 5) / 25) * this.plotW;
    const dx2 = p.left + ((24 - 5) / 25) * this.plotW, dw2 = ((30 - 24) / 25) * this.plotW;
    ctx.fillRect(dx1, p.top, dw1, this.plotH);
    ctx.fillRect(dx2, p.top, dw2, this.plotH);

    ctx.strokeStyle = '#3a3a5a';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 5; i++) {
      const x = p.left + (this.plotW * i / 5);
      ctx.beginPath(); ctx.moveTo(x, p.top); ctx.lineTo(x, p.top + this.plotH); ctx.stroke();
      ctx.fillStyle = '#707070'; ctx.font = '10px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(`${5 + i * 5}%`, x, p.top + this.plotH + 15);
    }
    for (let i = 0; i <= 5; i++) {
      const y = p.top + this.plotH - (this.plotH * i / 5);
      ctx.beginPath(); ctx.moveTo(p.left, y); ctx.lineTo(p.left + this.plotW, y); ctx.stroke();
      ctx.fillStyle = '#707070'; ctx.font = '10px sans-serif'; ctx.textAlign = 'right';
      ctx.fillText(`${i * 20}`, p.left - 8, y + 4);
    }

    ctx.strokeStyle = '#4a3a2a'; ctx.lineWidth = 2;
    ctx.strokeRect(p.left, p.top, this.plotW, this.plotH);

    const depths = [1, 3, 5, 8, 10];
    const colors = ['#2ecc71', '#3498db', '#f39c12', '#e74c3c', '#9b59b6'];
    depths.forEach((d, idx) => {
      ctx.beginPath();
      ctx.strokeStyle = colors[idx];
      ctx.lineWidth = d === this.knifeDepth ? 3 : 1.5;
      ctx.globalAlpha = d === this.knifeDepth ? 1.0 : 0.4;
      for (let w = 5; w <= 30; w += 0.5) {
        const risk = AncientBrickPhysics.chippingRiskAt(w, d);
        const x = p.left + ((w - 5) / 25) * this.plotW;
        const y = p.top + this.plotH - (risk / 100) * this.plotH;
        if (w === 5) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    });

    const legendX = p.left + 5, legendY = p.top + 8;
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(legendX - 2, legendY - 2, 62, depths.length * 14 + 4);
    ctx.font = '9px sans-serif'; ctx.textAlign = 'left';
    depths.forEach((d, idx) => {
      ctx.fillStyle = colors[idx];
      ctx.fillRect(legendX, legendY + idx * 14, 10, 10);
      ctx.fillStyle = d === this.knifeDepth ? '#ffffff' : '#a0a0a0';
      ctx.font = d === this.knifeDepth ? 'bold 9px sans-serif' : '9px sans-serif';
      ctx.fillText(`${d}mm`, legendX + 14, legendY + 9 + idx * 14);
    });

    const curRisk = AncientBrickPhysics.chippingRiskAt(this.waterContent, this.knifeDepth);
    const dotX = p.left + ((this.waterContent - 5) / 25) * this.plotW;
    const dotY = p.top + this.plotH - (curRisk / 100) * this.plotH;
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(dotX, p.top); ctx.lineTo(dotX, p.top + this.plotH); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(p.left, dotY); ctx.lineTo(p.left + this.plotW, dotY); ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(dotX, dotY, 7, 0, Math.PI * 2);
    ctx.fillStyle = '#fff'; ctx.fill();
    ctx.strokeStyle = '#e74c3c'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.beginPath(); ctx.arc(dotX, dotY, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#e74c3c'; ctx.fill();
    ctx.fillStyle = '#e0e0e0'; ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(`${Math.round(curRisk)}%`, dotX, dotY - 12);

    ctx.globalAlpha = 0.3;
    for (const hp of this.historyPoints) {
      const hx = p.left + ((hp.water - 5) / 25) * this.plotW;
      const hy = p.top + this.plotH - (hp.risk / 100) * this.plotH;
      ctx.beginPath(); ctx.arc(hx, hy, 2, 0, Math.PI * 2);
      ctx.fillStyle = '#1abc9c'; ctx.fill();
    }
    ctx.globalAlpha = 1;

    if (this.hoverInfo) {
      const hi = this.hoverInfo;
      ctx.setLineDash([2, 2]);
      ctx.strokeStyle = 'rgba(255,255,255,0.2)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(hi.mx, p.top); ctx.lineTo(hi.mx, p.top + this.plotH); ctx.stroke();
      ctx.setLineDash([]);
      const tipW = 145, tipH = 48;
      let tipX = hi.mx + 10, tipY = hi.my - tipH - 5;
      if (tipX + tipW > p.left + this.plotW) tipX = hi.mx - tipW - 10;
      if (tipY < p.top) tipY = hi.my + 10;
      ctx.fillStyle = 'rgba(0,0,0,0.8)';
      ctx.beginPath(); ctx.roundRect(tipX, tipY, tipW, tipH, 4); ctx.fill();
      ctx.strokeStyle = 'rgba(189,148,84,0.5)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.roundRect(tipX, tipY, tipW, tipH, 4); ctx.stroke();
      ctx.fillStyle = '#e0e0e0'; ctx.font = '10px sans-serif'; ctx.textAlign = 'left';
      ctx.fillText(`含水率: ${hi.water}%  风险: ${hi.risk}%`, tipX + 8, tipY + 16);
      ctx.fillStyle = '#bd9454';
      ctx.fillText(`最近曲线: ${hi.nearestDepth}mm (${hi.nearestRisk}%)`, tipX + 8, tipY + 32);
    }

    ctx.fillStyle = '#bd9454'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('含水率 — 崩边风险曲线', W / 2, 18);
    ctx.fillStyle = '#707070'; ctx.font = '10px sans-serif';
    ctx.fillText('含水率 (%)', W / 2, H - 3);
    ctx.save(); ctx.translate(12, p.top + this.plotH / 2); ctx.rotate(-Math.PI / 2);
    ctx.fillText('崩边风险 (%)', 0, 0);
    ctx.restore();
  }
}

class BrickCarvingSimulator {
  constructor() {
    this.canvas = document.getElementById('brickCanvas');
    this.ctx = this.canvas.getContext('2d');
    this.width = this.canvas.width;
    this.height = this.canvas.height;
    this.brickArea = { x: 50, y: 50, width: 700, height: 400 };

    const cols = Math.ceil(this.brickArea.width / 2);
    const rows = Math.ceil(this.brickArea.height / 2);
    this.physics = new AncientBrickPhysics(cols, rows);

    this.animator = new CarvingAnimator();
    this.animator.onCarvePoint = pt => {
      this.knifePos = { x: pt.x, y: pt.y };
      this.carveAt(pt.x, pt.y);
    };
    this.animator.onStateChange = state => {
      const msgs = { carving: '自动雕刻中...', idle: '就绪', complete: '自动雕刻完成' };
      document.getElementById('carvingStatus').textContent = msgs[state] || state;
    };

    this.curveCanvas = document.getElementById('curveCanvas');
    this.curveRenderer = new ChippingCurveRenderer(this.curveCanvas);

    this.isCarving = false;
    this.lastPos = null;
    this.knifePos = { x: 0, y: 0 };
    this.particles = [];

    this.textureCache = null;
    this.lastTextureWater = -1;
    this.displayWater = 15;
    this.waterStains = [];
    this.dryMicroCracks = [];
    this.generateWaterStains();
    this.generateDryCracks();

    this.init();
  }

  generateWaterStains() {
    this.waterStains = [];
    const { x, y, width, height } = this.brickArea;
    for (let i = 0; i < 25; i++) {
      this.waterStains.push({
        x: x + Math.random() * width,
        y: y + Math.random() * height,
        rx: 8 + Math.random() * 30,
        ry: 4 + Math.random() * 15,
        angle: Math.random() * Math.PI,
        alpha: 0.02 + Math.random() * 0.06,
        drift: (Math.random() - 0.5) * 0.3
      });
    }
  }

  generateDryCracks() {
    this.dryMicroCracks = [];
    const { x, y, width, height } = this.brickArea;
    for (let i = 0; i < 40; i++) {
      const sx = x + Math.random() * width;
      const sy = y + Math.random() * height;
      const segments = [];
      let cx = sx, cy = sy;
      const segCount = 2 + Math.floor(Math.random() * 4);
      for (let s = 0; s < segCount; s++) {
        const nx = cx + (Math.random() - 0.5) * 20;
        const ny = cy + (Math.random() - 0.5) * 12;
        segments.push({ x1: cx, y1: cy, x2: nx, y2: ny });
        cx = nx; cy = ny;
      }
      this.dryMicroCracks.push({ segments, alpha: 0.1 + Math.random() * 0.3 });
    }
  }

  lerpWater() {
    const target = this.physics.waterContent;
    const diff = target - this.displayWater;
    if (Math.abs(diff) < 0.05) {
      this.displayWater = target;
    } else {
      this.displayWater += diff * 0.08;
    }
    if (Math.abs(this.displayWater - this.lastTextureWater) > 3) {
      this.buildTextureCache();
    }
  }

  updateMetrics() {
    const p = this.physics;
    document.getElementById('precisionBar').style.width = `${p.precision}%`;
    document.getElementById('precisionValue').textContent = `${p.precision}%`;
    document.getElementById('chippingBar').style.width = `${p.chippingRisk}%`;
    document.getElementById('chippingValue').textContent = `${p.chippingRisk}%`;
    const h = p.hardness;
    document.getElementById('hardnessBar').style.width = `${h}%`;
    document.getElementById('hardnessValue').textContent = h > 70 ? '坚硬' : h > 40 ? '中等' : '松软';
    const tEl = document.getElementById('toughnessValue');
    if (tEl) { tEl.textContent = `${p.fractureToughness.toFixed(2)} MPa√m`; const tb = document.getElementById('toughnessBar'); if (tb) tb.style.width = `${p.fractureToughness * 100}%`; }
    const rEl = document.getElementById('roughnessValue');
    if (rEl) { const qm = p.computeQuantitativeMetrics(); rEl.textContent = `${qm.roughnessRa}μm`; const rb = document.getElementById('roughnessBar'); if (rb) rb.style.width = `${Math.min(100, qm.avgRoughness * 200)}%`; }
    if (this.curveRenderer) this.curveRenderer.updateParams(p.waterContent, p.knifeDepth);

    const indicator = document.getElementById('waterIndicator');
    if (indicator) { indicator.style.left = `${((p.waterContent - 5) / 25) * 100}%`; }

    const tipEl = document.getElementById('analysisTip');
    const zoneEl = document.getElementById('tipZone');
    const textEl = document.getElementById('tipText');
    if (tipEl && zoneEl && textEl) {
      const risk = p.chippingRisk;
      tipEl.className = 'analysis-tip';
      if (risk <= 30) {
        tipEl.classList.add('zone-safe');
        zoneEl.textContent = '✅ 安全区';
        textEl.textContent = '当前参数安全，适合精细雕刻';
      } else if (risk <= 60) {
        tipEl.classList.add('zone-caution');
        zoneEl.textContent = '⚠️ 警戒区';
        textEl.textContent = '需控制刻刀深度和速度，注意崩边风险';
      } else {
        tipEl.classList.add('zone-danger');
        zoneEl.textContent = '🚨 危险区';
        textEl.textContent = '崩边风险高，建议提高含水率或降低刻刀深度';
      }
    }
  }

  carveAt(x, y) {
    if (!this.isInBrick(x, y)) return;
    const mapX = Math.floor((x - this.brickArea.x) / 2);
    const mapY = Math.floor((y - this.brickArea.y) / 2);
    const effect = this.physics.carve(mapX, mapY);
    if (effect) this.addParticles(x, y, effect);
    return effect;
  }

  addParticles(x, y, effect) {
    const count = effect.isFracture ? this.physics.knifeWidth * 4 : this.physics.knifeWidth;
    for (let i = 0; i < count; i++) {
      const isFrag = effect.isFracture && Math.random() < 0.4;
      this.particles.push({
        x: x + (Math.random() - 0.5) * (effect.isFracture ? effect.knifeWidth * 3 : effect.knifeWidth),
        y: y + (Math.random() - 0.5) * (effect.isFracture ? effect.knifeWidth * 3 : effect.knifeWidth),
        vx: isFrag ? (Math.random() - 0.5) * 8 : (Math.random() - 0.5) * 3,
        vy: isFrag ? -Math.random() * 6 - 2 : -Math.random() * 3 - 1,
        life: isFrag ? 1.5 : 1, size: isFrag ? Math.random() * 5 + 3 : Math.random() * 3 + 1,
        color: isFrag ? '#6b3a1a' : (effect.willChip ? '#8b4513' : '#a0826d'),
        rotation: isFrag ? Math.random() * Math.PI * 2 : 0,
        rotationSpeed: isFrag ? (Math.random() - 0.5) * 0.3 : 0, isFracture: isFrag
      });
    }
  }

  updateParticles() {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx; p.y += p.vy; p.vy += 0.15; p.life -= 0.02;
      if (p.rotation !== undefined) p.rotation += p.rotationSpeed;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
  }

  isInBrick(x, y) { const b = this.brickArea; return x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height; }

  buildTextureCache() {
    const { x, y, width, height } = this.brickArea;
    const offscreen = document.createElement('canvas');
    offscreen.width = this.width; offscreen.height = this.height;
    const oc = offscreen.getContext('2d');
    const waterFactor = (this.displayWater - 5) / 25;
    oc.globalAlpha = 0.12 + waterFactor * 0.05;
    for (let i = 0; i < 300 + Math.floor(waterFactor * 100); i++) {
      const px = x + Math.random() * width, py = y + Math.random() * height;
      const bright = waterFactor > 0.5;
      oc.fillStyle = Math.random() > 0.5 ? (bright ? '#4a3a2a' : '#5a4a3a') : (bright ? '#806040' : '#a08060');
      oc.beginPath(); oc.arc(px, py, Math.random() * 2.5 + 0.5, 0, Math.PI * 2); oc.fill();
    }
    oc.strokeStyle = '#5a4a3a'; oc.lineWidth = 0.5; oc.globalAlpha = 0.08 + (1 - waterFactor) * 0.06;
    for (let i = 0; i < 15 + Math.floor((1 - waterFactor) * 10); i++) {
      oc.beginPath();
      const sx = x + Math.random() * width, sy = y + Math.random() * height;
      oc.moveTo(sx, sy);
      oc.lineTo(sx + (Math.random() - 0.5) * 80, sy + (Math.random() - 0.5) * 40);
      oc.stroke();
    }
    this.textureCache = offscreen;
    this.lastTextureWater = this.displayWater;
  }

  getWaterColor(water) {
    const dry = { r: 140, g: 105, b: 75 };
    const wet = { r: 110, g: 85, b: 65 };
    const t = (water - 5) / 25;
    return {
      r: Math.round(dry.r + (wet.r - dry.r) * t),
      g: Math.round(dry.g + (wet.g - dry.g) * t),
      b: Math.round(dry.b + (wet.b - dry.b) * t)
    };
  }

  drawBrickBase() {
    const { x, y, width, height } = this.brickArea;
    const c = this.getWaterColor(this.displayWater);
    const g = this.ctx.createLinearGradient(x, y, x, y + height);
    g.addColorStop(0, `rgb(${c.r + 20}, ${c.g + 15}, ${c.b + 10})`);
    g.addColorStop(0.5, `rgb(${c.r}, ${c.g}, ${c.b})`);
    g.addColorStop(1, `rgb(${c.r - 15}, ${c.g - 10}, ${c.b - 5})`);
    this.ctx.fillStyle = g;
    this.ctx.fillRect(x, y, width, height);
  }

  drawWaterStains() {
    const waterFactor = (this.displayWater - 5) / 25;
    if (waterFactor < 0.4) return;
    const intensity = (waterFactor - 0.4) / 0.6;
    for (const stain of this.waterStains) {
      this.ctx.save();
      this.ctx.translate(stain.x, stain.y);
      this.ctx.rotate(stain.angle);
      const g = this.ctx.createRadialGradient(0, 0, 0, 0, 0, stain.rx);
      g.addColorStop(0, `rgba(60,90,120,${stain.alpha * intensity})`);
      g.addColorStop(0.6, `rgba(60,80,100,${stain.alpha * intensity * 0.5})`);
      g.addColorStop(1, 'rgba(60,80,100,0)');
      this.ctx.fillStyle = g;
      this.ctx.beginPath();
      this.ctx.ellipse(0, 0, stain.rx, stain.ry, 0, 0, Math.PI * 2);
      this.ctx.fill();
      this.ctx.restore();
    }
  }

  drawDryMicroCracks() {
    const waterFactor = (this.displayWater - 5) / 25;
    if (waterFactor > 0.4) return;
    const intensity = 1 - waterFactor / 0.4;
    this.ctx.lineCap = 'round';
    for (const crack of this.dryMicroCracks) {
      this.ctx.strokeStyle = `rgba(90,60,35,${crack.alpha * intensity})`;
      this.ctx.lineWidth = 0.5 + intensity * 0.5;
      for (const seg of crack.segments) {
        this.ctx.beginPath();
        this.ctx.moveTo(seg.x1, seg.y1);
        this.ctx.lineTo(seg.x2, seg.y2);
        this.ctx.stroke();
      }
    }
  }

  drawBrick() {
    this.drawBrickBase();
    this.drawDryMicroCracks();
    if (this.textureCache) this.ctx.drawImage(this.textureCache, 0, 0);
    this.drawWaterStains();
    this.drawCarvedDepth();
    this.drawChippingEffects();
    this.drawRoughnessEffects();
    this.drawCrackEffects();
    this.drawDepthShadow();
    this.drawBrickHighlight();
    this.drawBrickBorder();
  }

  drawCarvedDepth() {
    const { x, y } = this.brickArea;
    const dm = this.physics.depthMap;
    for (let my = 0; my < dm.length; my++) {
      for (let mx = 0; mx < dm[0].length; mx++) {
        const d = dm[my][mx];
        if (d > 0.01) {
          const px = x + mx * 2, py = y + my * 2;
          const base = 120 - d * 80;
          this.ctx.fillStyle = `rgb(${base + 30}, ${base + 15}, ${base})`;
          this.ctx.fillRect(px, py, 3, 3);
        }
      }
    }
  }

  drawDepthShadow() {
    const { x, y } = this.brickArea;
    const dm = this.physics.depthMap;
    for (let my = 0; my < dm.length - 1; my++) {
      for (let mx = 0; mx < dm[0].length - 1; mx++) {
        const d = dm[my][mx];
        const dRight = dm[my][mx + 1];
        const dBelow = dm[my + 1] ? dm[my + 1][mx] : 0;
        if (d > 0.05 && (dRight < d * 0.7 || dBelow < d * 0.7)) {
          const px = x + mx * 2, py = y + my * 2;
          this.ctx.fillStyle = `rgba(0,0,0,${Math.min(0.4, d * 0.5)})`;
          this.ctx.fillRect(px + 2, py + 2, 3, 2);
        }
      }
    }
  }

  drawBrickHighlight() {
    const { x, y, width, height } = this.brickArea;
    const g = this.ctx.createLinearGradient(x, y, x, y + height * 0.3);
    g.addColorStop(0, 'rgba(255,255,255,0.06)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    this.ctx.fillStyle = g;
    this.ctx.fillRect(x, y, width, height * 0.3);
  }

  drawChippingEffects() {
    const { x, y } = this.brickArea;
    const cm = this.physics.chippingMap;
    for (let my = 0; my < cm.length; my++) {
      for (let mx = 0; mx < cm[0].length; mx++) {
        const c = cm[my][mx];
        if (c > 0.1) {
          this.ctx.fillStyle = `rgba(60,30,10,${c * 0.5})`;
          this.ctx.beginPath(); this.ctx.arc(x + mx * 2, y + my * 2, 2 + c * 3, 0, Math.PI * 2); this.ctx.fill();
        }
      }
    }
  }

  drawRoughnessEffects() {
    const { x, y } = this.brickArea;
    const rm = this.physics.roughnessMap;
    for (let my = 0; my < rm.length; my++) {
      for (let mx = 0; mx < rm[0].length; mx++) {
        const r = rm[my][mx];
        if (r > 0.05) {
          const px = x + mx * 2, py = y + my * 2;
          const gs = r * 2.5;
          this.ctx.fillStyle = `rgba(90,60,35,${Math.min(0.4, r * 0.6)})`;
          this.ctx.fillRect(px + (Math.random() - 0.5) * gs, py + (Math.random() - 0.5) * gs, 1 + gs, 1 + gs);
        }
      }
    }
  }

  drawCrackEffects() {
    const { x, y } = this.brickArea;
    const cm = this.physics.crackMap;
    this.ctx.lineCap = 'round';
    for (let my = 1; my < cm.length - 1; my++) {
      for (let mx = 1; mx < cm[0].length - 1; mx++) {
        const cr = cm[my][mx];
        if (cr <= 0.2) continue;
        const px = x + mx * 2, py = y + my * 2;
        this.ctx.strokeStyle = `rgba(20,10,5,${Math.min(0.9, cr)})`;
        this.ctx.lineWidth = 1 + cr * 2;
        let hasNb = false;
        const nb = [{nx:mx+1,ny:my},{nx:mx,ny:my+1},{nx:mx+1,ny:my+1},{nx:mx-1,ny:my+1}];
        for (const n of nb) {
          if (n.ny >= 0 && n.ny < cm.length && n.nx >= 0 && n.nx < cm[0].length && cm[n.ny][n.nx] > 0.2) {
            this.ctx.beginPath(); this.ctx.moveTo(px, py); this.ctx.lineTo(x + n.nx * 2, y + n.ny * 2); this.ctx.stroke();
            hasNb = true;
          }
        }
        if (!hasNb) { this.ctx.fillStyle = `rgba(20,10,5,${cr * 0.8})`; this.ctx.fillRect(px - 1, py - 1, 2 + cr * 2, 2 + cr * 2); }
      }
    }
  }

  drawBrickBorder() {
    const { x, y, width: w, height: h } = this.brickArea;
    this.ctx.strokeStyle = '#4a3a2a'; this.ctx.lineWidth = 4; this.ctx.strokeRect(x + 2, y + 2, w - 4, h - 4);
    this.ctx.strokeStyle = 'rgba(255,255,255,0.08)'; this.ctx.lineWidth = 1; this.ctx.strokeRect(x, y, w, h);
  }

  drawKnife() {
    const { x, y } = this.knifePos;
    this.ctx.save(); this.ctx.translate(x, y);
    const angle = this.lastPos ? Math.atan2(y - this.lastPos.y, x - this.lastPos.x) : -Math.PI / 4;
    this.ctx.rotate(angle);
    const hLen = 30, bLen = 40 + this.physics.knifeDepth * 3;
    this.ctx.fillStyle = '#5a3a1a'; this.ctx.fillRect(-hLen, -6, hLen, 12);
    this.ctx.fillStyle = '#3a2a0a'; this.ctx.fillRect(-hLen + 5, -4, 5, 8);
    this.ctx.fillStyle = '#888'; this.ctx.fillRect(-5, -4, 10, 8);
    this.ctx.fillStyle = '#c0c0c0';
    this.ctx.beginPath();
    this.ctx.moveTo(5, -this.physics.knifeWidth / 2);
    this.ctx.lineTo(bLen, -2); this.ctx.lineTo(bLen + 10, 0); this.ctx.lineTo(bLen, 2);
    this.ctx.lineTo(5, this.physics.knifeWidth / 2); this.ctx.closePath(); this.ctx.fill();
    this.ctx.fillStyle = '#e0e0e0';
    this.ctx.beginPath();
    this.ctx.moveTo(5, -this.physics.knifeWidth / 4);
    this.ctx.lineTo(bLen, -1); this.ctx.lineTo(bLen, 0); this.ctx.lineTo(5, 0); this.ctx.closePath(); this.ctx.fill();
    if (this.isCarving || this.animator.isRunning) {
      this.ctx.strokeStyle = 'rgba(255,200,100,0.5)'; this.ctx.lineWidth = 2;
      this.ctx.beginPath(); this.ctx.arc(bLen + 5, 0, 8, 0, Math.PI * 2); this.ctx.stroke();
    }
    this.ctx.restore();
  }

  drawParticles() {
    for (const p of this.particles) {
      this.ctx.globalAlpha = Math.min(1, p.life);
      this.ctx.fillStyle = p.color;
      if (p.isFracture) {
        this.ctx.save(); this.ctx.translate(p.x, p.y); this.ctx.rotate(p.rotation);
        this.ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
        this.ctx.restore();
      } else { this.ctx.beginPath(); this.ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); this.ctx.fill(); }
    }
    this.ctx.globalAlpha = 1;
  }

  draw() {
    this.ctx.clearRect(0, 0, this.width, this.height);
    this.ctx.fillStyle = '#1a1a2e'; this.ctx.fillRect(0, 0, this.width, this.height);
    this.drawBrick(); this.drawParticles(); this.drawKnife();
  }

  update() {
    this.lerpWater();
    this.updateParticles();
    this.animator.tick();
    this.draw();
    requestAnimationFrame(() => this.update());
  }

  clearBrick() {
    this.physics.reset(); this.particles = [];
    document.getElementById('carvingStatus').textContent = '砖面已清除';
  }

  generatePattern(type) {
    const { x, y, width, height } = this.brickArea;
    const cx = x + width / 2, cy = y + height / 2;
    const path = [];
    switch (type) {
      case 'cloud':
        for (let i = 0; i < 5; i++) {
          const cloudX = cx + (Math.random() - 0.5) * width * 0.6;
          const cloudY = cy + (Math.random() - 0.5) * height * 0.6;
          for (let a = 0; a < Math.PI * 2; a += 0.1) {
            const r = 40 + Math.sin(a * 3) * 20 + Math.sin(a * 5) * 10;
            path.push({ x: cloudX + Math.cos(a) * r, y: cloudY + Math.sin(a) * r * 0.6 });
          }
        } break;
      case 'flower':
        for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2;
          for (let t = 0; t <= 1; t += 0.02) { const r = t * 100, w = Math.sin(t * Math.PI * 3) * 10;
            path.push({ x: cx + Math.cos(a) * r + Math.cos(a + Math.PI / 2) * w, y: cy + Math.sin(a) * r + Math.sin(a + Math.PI / 2) * w }); } }
        for (let r = 5; r <= 25; r += 2) for (let a = 0; a < Math.PI * 2; a += 0.1) path.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
        break;
      case 'dragon':
        for (let i = 0; i < 500; i++) { const t = i / 500, px = x + 50 + t * (width - 100), py = cy + Math.sin(t * Math.PI * 4) * 50 + Math.sin(t * Math.PI * 8) * 20;
          path.push({ x: px, y: py }); if (i % 20 === 0) for (let j = 0; j < 5; j++) path.push({ x: px + j * 8, y: py + (j % 2 === 0 ? -15 : 15) }); }
        break;
      case 'geometric':
        for (let ring = 0; ring < 4; ring++) { const sides = 6 + ring * 2, radius = 40 + ring * 45;
          for (let i = 0; i <= sides; i++) { const a = (i / sides) * Math.PI * 2 - Math.PI / 2; path.push({ x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius }); } }
        break;
    }
    return path;
  }

  startAutoCarve(type) {
    const path = this.generatePattern(type);
    const speed = this._carveSpeed || 3;
    this.animator.start(path, speed);
    const names = { cloud: '云纹', flower: '花卉', dragon: '龙纹', geometric: '几何' };
    document.getElementById('carvingStatus').textContent = `正在雕刻: ${names[type] || type}`;
  }

  init() {
    this.buildTextureCache();
    this.setupEventListeners();
    this.updateMetrics();
    this.curveRenderer.draw();
    this.loadPatternDatabase();
    this.update();
  }

  async loadPatternDatabase() {
    try {
      const [dynasties, regions, patterns] = await Promise.all([
        fetch('/api/patterns/dynasties').then(r => r.json()),
        fetch('/api/patterns/regions').then(r => r.json()),
        fetch('/api/patterns').then(r => r.json())
      ]);
      const dFilter = document.getElementById('dynastyFilter');
      const rFilter = document.getElementById('regionFilter');
      if (dFilter) { dynasties.forEach(d => { const opt = document.createElement('option'); opt.value = d; opt.textContent = d; dFilter.appendChild(opt); }); }
      if (rFilter) { regions.forEach(r => { const opt = document.createElement('option'); opt.value = r; opt.textContent = r; rFilter.appendChild(opt); }); }
      this.renderPatternList(patterns);
    } catch (e) {}
  }

  renderPatternList(patterns) {
    const list = document.getElementById('patternList');
    if (!list) return;
    list.innerHTML = '';
    if (!patterns || patterns.length === 0) {
      list.innerHTML = '<p style="color:#707070;text-align:center;font-size:0.85em">暂无数据</p>';
      return;
    }
    patterns.forEach(p => {
      const riskClass = p.chipping_risk_level === '高' ? 'high' : (p.chipping_risk_level === '中' ? 'mid' : 'low');
      const item = document.createElement('div');
      item.className = 'pattern-list-item';
      item.innerHTML = `
        <div class="pli-name">${p.name}</div>
        <div class="pli-meta">
          <span>${p.dynasty}</span>
          <span>${p.region || '未知'}</span>
          <span class="risk-tag ${riskClass}">${p.chipping_risk_level}风险</span>
        </div>
        <div class="pli-desc">${p.description}</div>
        <div class="pli-range">推荐含水: ${p.typical_water_range}% | 推荐刀深: ${p.typical_depth_range}mm</div>`;
      item.addEventListener('click', () => this.applyPatternParams(p));
      list.appendChild(item);
    });
  }

  applyPatternParams(pattern) {
    const waterRange = pattern.typical_water_range.split('-').map(Number);
    const depthRange = pattern.typical_depth_range.split('-').map(Number);
    const water = Math.round((waterRange[0] + waterRange[1]) / 2);
    const depth = Math.round(((depthRange[0] + depthRange[1]) / 2) * 2) / 2;
    this.physics.setWaterContent(water);
    this.physics.setKnifeDepth(depth);
    document.getElementById('waterContent').value = water;
    document.getElementById('waterValue').textContent = `${water}%`;
    document.getElementById('knifeDepth').value = depth;
    document.getElementById('depthValue').textContent = `${depth}mm`;
    this.updateMetrics();
    document.getElementById('carvingStatus').textContent = `已应用: ${pattern.name} (${pattern.dynasty})`;
  }

  setupEventListeners() {
    this.canvas.addEventListener('mousemove', e => this.handleMouseMove(e));
    this.canvas.addEventListener('mousedown', e => this.handleMouseDown(e));
    this.canvas.addEventListener('mouseup', () => this.handleMouseUp());
    this.canvas.addEventListener('mouseleave', () => this.handleMouseUp());

    document.getElementById('waterContent').addEventListener('input', e => {
      this.physics.setWaterContent(parseFloat(e.target.value));
      document.getElementById('waterValue').textContent = `${this.physics.waterContent}%`;
      this.updateMetrics();
    });
    document.getElementById('knifeDepth').addEventListener('input', e => {
      this.physics.setKnifeDepth(parseFloat(e.target.value));
      document.getElementById('depthValue').textContent = `${this.physics.knifeDepth}mm`;
      this.updateMetrics();
    });
    document.getElementById('knifeWidth').addEventListener('input', e => {
      this.physics.setKnifeWidth(parseInt(e.target.value));
      document.getElementById('widthValue').textContent = `${this.physics.knifeWidth}px`;
    });
    document.getElementById('carveSpeed').addEventListener('input', e => {
      this._carveSpeed = parseInt(e.target.value);
      this.animator.speed = this._carveSpeed;
      const speeds = ['极慢', '慢速', '中速', '快速', '极快'];
      document.getElementById('speedValue').textContent = speeds[this._carveSpeed - 1];
    });

    document.getElementById('clearBtn').addEventListener('click', () => this.clearBrick());
    document.getElementById('saveBtn').addEventListener('click', () => this.showSaveModal());
    document.getElementById('loadBtn').addEventListener('click', () => this.showHistoryModal());
    document.getElementById('autoCarveBtn').addEventListener('click', () => this.startAutoCarve('cloud'));
    document.querySelectorAll('.pattern-btn').forEach(btn => btn.addEventListener('click', () => this.startAutoCarve(btn.dataset.pattern)));
    document.getElementById('confirmSave').addEventListener('click', () => this.saveSnapshot());
    document.getElementById('cancelSave').addEventListener('click', () => this.hideModal('snapshotModal'));
    document.getElementById('closeHistory').addEventListener('click', () => this.hideModal('historyModal'));

    document.getElementById('dynastyFilter').addEventListener('change', () => this.filterPatterns());
    document.getElementById('regionFilter').addEventListener('change', () => this.filterPatterns());
  }

  async filterPatterns() {
    const dynasty = document.getElementById('dynastyFilter').value;
    const region = document.getElementById('regionFilter').value;
    try {
      const params = new URLSearchParams();
      if (dynasty) params.set('dynasty', dynasty);
      if (region) params.set('region', region);
      const url = `/api/patterns${params.toString() ? '?' + params.toString() : ''}`;
      const patterns = await fetch(url).then(r => r.json());
      this.renderPatternList(patterns);
    } catch (e) {}
  }

  handleMouseMove(e) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = this.canvas.width / rect.width, sy = this.canvas.height / rect.height;
    this.knifePos.x = (e.clientX - rect.left) * sx;
    this.knifePos.y = (e.clientY - rect.top) * sy;
    document.getElementById('mousePos').textContent = `位置: (${Math.round(this.knifePos.x)}, ${Math.round(this.knifePos.y)})`;
    if (this.isCarving && this.lastPos) {
      const dist = Math.hypot(this.knifePos.x - this.lastPos.x, this.knifePos.y - this.lastPos.y);
      const steps = Math.max(1, Math.floor(dist / 3));
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        this.carveAt(this.lastPos.x + (this.knifePos.x - this.lastPos.x) * t, this.lastPos.y + (this.knifePos.y - this.lastPos.y) * t);
      }
      document.getElementById('carvingStatus').textContent = '雕刻中...';
    }
    this.lastPos = { x: this.knifePos.x, y: this.knifePos.y };
  }

  handleMouseDown(e) {
    if (e.button === 0) { this.isCarving = true; this.carveAt(this.knifePos.x, this.knifePos.y); document.getElementById('carvingStatus').textContent = '开始雕刻'; }
  }

  handleMouseUp() {
    if (this.isCarving) {
      this.isCarving = false;
      this.saveParams();
      this.curveRenderer.addHistoryPoint(this.physics.waterContent, this.physics.chippingRisk);
      document.getElementById('carvingStatus').textContent = '雕刻暂停';
    }
  }

  showSaveModal() { document.getElementById('snapshotModal').classList.remove('hidden'); }
  showHistoryModal() { this.loadHistory(); document.getElementById('historyModal').classList.remove('hidden'); }
  hideModal(id) { document.getElementById(id).classList.add('hidden'); }

  async saveParams() {
    const p = this.physics;
    try { await fetch('/api/params', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ water_content: p.waterContent, knife_depth: p.knifeDepth, precision_score: p.precision, chipping_risk: p.chippingRisk }) }); } catch (e) {}
  }

  async saveSnapshot() {
    const name = document.getElementById('snapshotName').value || '未命名砖雕';
    const imageData = this.canvas.toDataURL('image/png');
    const qm = this.physics.computeQuantitativeMetrics();
    const maps = this.physics.exportMaps();
    try {
      const res = await fetch('/api/snapshots', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name, image_data: imageData, water_content: this.physics.waterContent, knife_depth: this.physics.knifeDepth,
          carving_data: { ...maps, quantitativeMetrics: qm },
          avg_depth: qm.avgDepth, max_depth: qm.maxDepth,
          roughness_ra: qm.surfaceRoughness_Ra, roughness_rz: qm.surfaceRoughness_Rz,
          chipping_area_ratio: qm.chippingAreaRatio, crack_area_ratio: qm.crackAreaRatio,
          roughness_map_avg: qm.avgRoughness, roughness_local_ra: qm.roughnessRa,
          water_at_carve: qm.waterContentAtCarve, kic_at_carve: qm.KicAtCarve
        })
      });
      const result = await res.json();
      if (result.success) { document.getElementById('carvingStatus').textContent = `快照 "${name}" 已保存`; this.hideModal('snapshotModal'); }
    } catch (e) { document.getElementById('carvingStatus').textContent = '保存失败'; }
  }

  async loadHistory() {
    try {
      const res = await fetch('/api/snapshots'); const snaps = await res.json();
      const list = document.getElementById('historyList'); list.innerHTML = '';
      if (snaps.length === 0) { list.innerHTML = '<p style="color:#a0a0a0;text-align:center;grid-column:span 2">暂无历史作品</p>'; return; }
      snaps.forEach(s => {
        const item = document.createElement('div'); item.className = 'history-item';
        const na = v => v != null ? v : 'N/A';
        item.innerHTML = `<h4>${s.name}</h4><div class="history-item-info">
          <p>含水: ${na(s.water_content)}% | 刀深: ${na(s.knife_depth)}mm</p>
          <p>粗糙Ra: ${na(s.roughness_ra)}μm | 崩边: ${na(s.chipping_area_ratio)}%</p>
          <p>KIC: ${na(s.kic_at_carve)} | ${new Date(s.created_at).toLocaleString()}</p>
          </div><button class="delete-btn" data-id="${s.id}">删除</button>`;
        item.querySelector('.delete-btn').addEventListener('click', e => { e.stopPropagation(); this.deleteSnapshot(s.id); });
        list.appendChild(item);
      });
    } catch (e) {}
  }

  async deleteSnapshot(id) {
    if (confirm('确定要删除这个作品吗？')) { try { await fetch(`/api/snapshots/${id}`, { method: 'DELETE' }); this.loadHistory(); } catch (e) {} }
  }
}

document.addEventListener('DOMContentLoaded', () => { new BrickCarvingSimulator(); });
