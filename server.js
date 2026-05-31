const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const app = express();
const PORT = 3012;

app.use(cors());
app.use(bodyParser.json({ limit: '10mb' }));
app.use(express.static('public'));

const db = new sqlite3.Database('./brick_carving.db');

db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS process_params (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    water_content REAL NOT NULL,
    knife_depth REAL NOT NULL,
    precision_score REAL,
    chipping_risk REAL,
    fracture_toughness REAL,
    session_id INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT,
    image_data TEXT NOT NULL,
    water_content REAL,
    knife_depth REAL,
    carving_data TEXT,
    avg_depth REAL,
    max_depth REAL,
    roughness_ra REAL,
    roughness_rz REAL,
    chipping_area_ratio REAL,
    crack_area_ratio REAL,
    roughness_map_avg REAL,
    roughness_local_ra REAL,
    water_at_carve REAL,
    kic_at_carve REAL,
    dynasty TEXT,
    pattern_type TEXT,
    region TEXT,
    session_id INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS carving_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_name TEXT,
    water_start REAL,
    water_end REAL,
    knife_depth_start REAL,
    knife_depth_end REAL,
    total_carve_strokes INTEGER DEFAULT 0,
    final_precision REAL,
    final_chipping_risk REAL,
    final_roughness_ra REAL,
    final_kic REAL,
    dynasty TEXT,
    region TEXT,
    pattern_type TEXT,
    notes TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS ancient_patterns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    dynasty TEXT NOT NULL,
    region TEXT,
    category TEXT,
    description TEXT,
    typical_water_range TEXT,
    typical_depth_range TEXT,
    chipping_risk_level TEXT,
    cultural_notes TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  const migrations = [
    'ALTER TABLE process_params ADD COLUMN fracture_toughness REAL',
    'ALTER TABLE process_params ADD COLUMN session_id INTEGER',
    'ALTER TABLE snapshots ADD COLUMN avg_depth REAL',
    'ALTER TABLE snapshots ADD COLUMN max_depth REAL',
    'ALTER TABLE snapshots ADD COLUMN roughness_ra REAL',
    'ALTER TABLE snapshots ADD COLUMN roughness_rz REAL',
    'ALTER TABLE snapshots ADD COLUMN chipping_area_ratio REAL',
    'ALTER TABLE snapshots ADD COLUMN crack_area_ratio REAL',
    'ALTER TABLE snapshots ADD COLUMN roughness_map_avg REAL',
    'ALTER TABLE snapshots ADD COLUMN roughness_local_ra REAL',
    'ALTER TABLE snapshots ADD COLUMN water_at_carve REAL',
    'ALTER TABLE snapshots ADD COLUMN kic_at_carve REAL',
    'ALTER TABLE snapshots ADD COLUMN dynasty TEXT',
    'ALTER TABLE snapshots ADD COLUMN pattern_type TEXT',
    'ALTER TABLE snapshots ADD COLUMN region TEXT',
    'ALTER TABLE snapshots ADD COLUMN session_id INTEGER'
  ];
  migrations.forEach(sql => db.run(sql, () => {}));

  db.get('SELECT COUNT(*) as cnt FROM ancient_patterns', [], (err, row) => {
    if (!err && (!row || row.cnt === 0)) {
      const patterns = [
        ['祥云纹', '明清', '徽州', '云纹', '寓意吉祥如意，常见于门楼照壁', '12-20', '2-5', '低', '云纹是徽州砖雕经典题材，需浅刻与浮雕结合'],
        ['牡丹花卉', '明清', '徽州', '花卉', '富贵花开，层次丰富', '14-22', '3-6', '低', '花卉纹饰需中深雕刻，花瓣层次需含水适中'],
        ['双龙戏珠', '明清', '北京', '龙纹', '皇家建筑专属，气势磅礴', '10-18', '5-10', '中', '龙纹深雕需谨慎控制含水，避免角部崩边'],
        ['万字回纹', '唐宋', '中原', '几何', '连绵不断，规矩严整', '8-16', '2-4', '中', '几何纹路需精确实直，干砖更利线条清晰'],
        ['福寿双全', '明清', '江南', '吉祥', '蝙蝠寿桃组合，民间喜用', '12-20', '3-7', '低', '吉祥纹饰多用浅浮雕，适合初学者练习'],
        ['松鹤延年', '明清', '徽州', '禽鸟', '松树仙鹤，寓意长寿', '14-22', '4-8', '中', '羽毛细节需精细雕刻，含水率不宜过低'],
        ['莲花纹', '唐', '敦煌', '花卉', '佛教题材，庄严典雅', '12-18', '3-6', '低', '莲花瓣需圆润流畅，中等含水率最佳'],
        ['瑞兽纹', '汉', '中原', '兽纹', '辟邪镇宅，古朴苍劲', '8-14', '6-10', '高', '汉砖质地粗犷，深切需注意崩边风险'],
        ['八宝纹', '明清', '北京', '吉祥', '佛教八宝，法轮法螺等', '10-18', '3-6', '中', '八种器物各有细节，需稳定含水率'],
        ['博古纹', '明清', '江南', '器物', '鼎彝瓶炉，文人雅趣', '12-20', '2-5', '低', '器物造型规整，浅刻浮雕为主']
      ];
      const stmt = db.prepare(
        `INSERT INTO ancient_patterns (name, dynasty, region, category, description, typical_water_range, typical_depth_range, chipping_risk_level, cultural_notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      patterns.forEach(p => stmt.run(p));
      stmt.finalize();
    }
  });
});

function computeChippingRisk(water, depth) {
  const Kic = 0.15 + 0.85 * (water - 5) / 25;
  const Kr = (depth * 1.2) / Math.max(0.15, Kic);
  return Math.min(100, Math.max(0,
    (Kr > 1 ? 40 + (Kr - 1) * 35 : Kr * 40) +
    (water < 12 ? (12 - water) * 4 : 0) +
    (water > 22 ? (water - 22) * 3 : 0)
  ));
}

function computeChippingAnalysis(water, depth) {
  const Kic = Math.max(0.15, 0.15 + 0.85 * (water - 5) / 25);
  const K = depth * 1.2;
  const Kr = K / Kic;
  const risk = computeChippingRisk(water, depth);
  let zone, recommendation;
  if (risk <= 30) { zone = 'safe'; recommendation = '当前参数安全，适合精细雕刻'; }
  else if (risk <= 60) { zone = 'caution'; recommendation = '需控制刻刀深度和速度，注意崩边'; }
  else { zone = 'danger'; recommendation = '崩边风险高，建议提高含水率或降低刻刀深度'; }
  const confidenceLow = Math.max(0, risk - (10 + Kr * 5));
  const confidenceHigh = Math.min(100, risk + (10 + Kr * 5));
  return { risk: Math.round(risk * 10) / 10, Kic: Math.round(Kic * 100) / 100, K, Kr: Math.round(Kr * 100) / 100, zone, recommendation, confidenceInterval: [Math.round(confidenceLow * 10) / 10, Math.round(confidenceHigh * 10) / 10] };
}

app.get('/api/params', (req, res) => {
  const limit = Math.min(200, parseInt(req.query.limit) || 50);
  const sessionId = req.query.session_id;
  let sql = 'SELECT * FROM process_params';
  const params = [];
  if (sessionId) { sql += ' WHERE session_id = ?'; params.push(sessionId); }
  sql += ' ORDER BY created_at DESC LIMIT ?';
  params.push(limit);
  db.all(sql, params, (err, rows) => {
    if (err) { res.status(500).json({ error: err.message }); } else { res.json(rows); }
  });
});

app.post('/api/params', (req, res) => {
  const { water_content, knife_depth, precision_score, chipping_risk, fracture_toughness, session_id } = req.body;
  db.run(
    `INSERT INTO process_params (water_content, knife_depth, precision_score, chipping_risk, fracture_toughness, session_id) VALUES (?, ?, ?, ?, ?, ?)`,
    [water_content, knife_depth, precision_score, chipping_risk, fracture_toughness || null, session_id || null],
    function(err) {
      if (err) { res.status(500).json({ error: err.message }); } else { res.json({ id: this.lastID, success: true }); }
    }
  );
});

app.get('/api/params/trace', (req, res) => {
  const sessionId = req.query.session_id;
  if (!sessionId) { return res.status(400).json({ error: 'session_id is required' }); }
  db.all(
    `SELECT id, water_content, knife_depth, precision_score, chipping_risk, fracture_toughness, created_at
     FROM process_params WHERE session_id = ? ORDER BY created_at ASC`,
    [sessionId],
    (err, rows) => {
      if (err) { return res.status(500).json({ error: err.message }); }
      const waterTrend = rows.map(r => r.water_content);
      const riskTrend = rows.map(r => r.chipping_risk);
      const precisionTrend = rows.map(r => r.precision_score);
      const avgWater = waterTrend.reduce((s, v) => s + v, 0) / waterTrend.length || 0;
      const avgRisk = riskTrend.reduce((s, v) => s + v, 0) / riskTrend.length || 0;
      const avgPrecision = precisionTrend.reduce((s, v) => s + v, 0) / precisionTrend.length || 0;
      res.json({
        session_id: sessionId,
        dataPoints: rows,
        count: rows.length,
        summary: {
          avgWaterContent: Math.round(avgWater * 10) / 10,
          avgChippingRisk: Math.round(avgRisk * 10) / 10,
          avgPrecision: Math.round(avgPrecision * 10) / 10,
          waterRange: waterTrend.length > 0 ? [Math.min(...waterTrend), Math.max(...waterTrend)] : [0, 0],
          riskRange: riskTrend.length > 0 ? [Math.min(...riskTrend), Math.max(...riskTrend)] : [0, 0]
        }
      });
    }
  );
});

app.get('/api/analysis/chipping', (req, res) => {
  const targetWater = parseFloat(req.query.water);
  const targetDepth = parseFloat(req.query.depth);
  const waterRange = [];
  for (let w = 5; w <= 30; w += 1) {
    const entry = { water_content: w, depths: {} };
    [1, 3, 5, 8, 10].forEach(d => {
      entry.depths[d] = Math.round(computeChippingRisk(w, d) * 10) / 10;
    });
    waterRange.push(entry);
  }

  const zones = {
    safe: { range: '12-20%', description: '崩边风险较低，适合精细雕刻', color: '#2ecc71' },
    caution: { range: '8-12% 或 20-24%', description: '崩边风险中等，需控制刻刀深度', color: '#f39c12' },
    danger: { range: '5-8% 或 24-30%', description: '崩边风险极高，古建修复需特别注意', color: '#e74c3c' }
  };

  const currentAnalysis = (targetWater != null && targetDepth != null)
    ? computeChippingAnalysis(targetWater, targetDepth)
    : null;

  db.all('SELECT water_content, knife_depth, chipping_risk FROM process_params ORDER BY created_at DESC LIMIT 100', (err, rows) => {
    res.json({
      chippingCurve: waterRange,
      riskZones: zones,
      historicalData: rows || [],
      currentAnalysis,
      model: {
        KIC_dry: 0.15,
        KIC_wet: 1.0,
        stressFactor: 1.2,
        description: '断裂韧性KIC与含水量线性相关，应力强度因子K=depth×1.2，崩边风险=K/KIC的分段函数'
      }
    });
  });
});

app.get('/api/analysis/stats', (req, res) => {
  db.get(`SELECT COUNT(*) as total,
    AVG(water_content) as avg_water,
    AVG(knife_depth) as avg_depth,
    AVG(chipping_risk) as avg_chipping_risk,
    AVG(precision_score) as avg_precision,
    MIN(chipping_risk) as min_chipping,
    MAX(chipping_risk) as max_chipping
  FROM process_params`, (err, row) => {
    if (err) { res.status(500).json({ error: err.message }); } else { res.json(row); }
  });
});

app.get('/api/sessions', (req, res) => {
  db.all('SELECT * FROM carving_sessions ORDER BY created_at DESC LIMIT 30', (err, rows) => {
    if (err) { res.status(500).json({ error: err.message }); } else { res.json(rows); }
  });
});

app.post('/api/sessions', (req, res) => {
  const { session_name, water_start, knife_depth_start, dynasty, region, pattern_type, notes } = req.body;
  db.run(
    `INSERT INTO carving_sessions (session_name, water_start, knife_depth_start, dynasty, region, pattern_type, notes) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [session_name || '未命名会话', water_start || null, knife_depth_start || null, dynasty || null, region || null, pattern_type || null, notes || null],
    function(err) {
      if (err) { res.status(500).json({ error: err.message }); } else { res.json({ id: this.lastID, success: true }); }
    }
  );
});

app.put('/api/sessions/:id', (req, res) => {
  const { water_end, knife_depth_end, total_carve_strokes, final_precision, final_chipping_risk, final_roughness_ra, final_kic, notes } = req.body;
  db.run(
    `UPDATE carving_sessions SET water_end=?, knife_depth_end=?, total_carve_strokes=?, final_precision=?, final_chipping_risk=?, final_roughness_ra=?, final_kic=?, notes=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`,
    [water_end || null, knife_depth_end || null, total_carve_strokes || 0, final_precision || null, final_chipping_risk || null, final_roughness_ra || null, final_kic || null, notes || null, req.params.id],
    function(err) {
      if (err) { res.status(500).json({ error: err.message }); } else { res.json({ success: this.changes > 0 }); }
    }
  );
});

app.get('/api/patterns', (req, res) => {
  const dynasty = req.query.dynasty;
  const region = req.query.region;
  const category = req.query.category;
  let sql = 'SELECT * FROM ancient_patterns WHERE 1=1';
  const params = [];
  if (dynasty) { sql += ' AND dynasty = ?'; params.push(dynasty); }
  if (region) { sql += ' AND region = ?'; params.push(region); }
  if (category) { sql += ' AND category = ?'; params.push(category); }
  sql += ' ORDER BY dynasty, name';
  db.all(sql, params, (err, rows) => {
    if (err) { res.status(500).json({ error: err.message }); } else { res.json(rows); }
  });
});

app.get('/api/patterns/dynasties', (req, res) => {
  db.all('SELECT DISTINCT dynasty FROM ancient_patterns ORDER BY dynasty', [], (err, rows) => {
    if (err) { res.status(500).json({ error: err.message }); } else { res.json(rows.map(r => r.dynasty)); }
  });
});

app.get('/api/patterns/regions', (req, res) => {
  db.all('SELECT DISTINCT region FROM ancient_patterns WHERE region IS NOT NULL ORDER BY region', [], (err, rows) => {
    if (err) { res.status(500).json({ error: err.message }); } else { res.json(rows.map(r => r.region)); }
  });
});

app.get('/api/snapshots', (req, res) => {
  db.all(
    `SELECT id, name, water_content, knife_depth,
            avg_depth, max_depth, roughness_ra, roughness_rz,
            chipping_area_ratio, crack_area_ratio,
            roughness_map_avg, roughness_local_ra, water_at_carve, kic_at_carve,
            dynasty, pattern_type, region, session_id,
            created_at FROM snapshots ORDER BY created_at DESC LIMIT 20`,
    (err, rows) => { if (err) { res.status(500).json({ error: err.message }); } else { res.json(rows); } }
  );
});

app.get('/api/snapshots/:id', (req, res) => {
  db.get('SELECT * FROM snapshots WHERE id = ?', [req.params.id], (err, row) => {
    if (err) { res.status(500).json({ error: err.message }); }
    else if (row) { res.json(row); }
    else { res.status(404).json({ error: 'Snapshot not found' }); }
  });
});

app.post('/api/snapshots', (req, res) => {
  const { name, image_data, water_content, knife_depth, carving_data,
          avg_depth, max_depth, roughness_ra, roughness_rz,
          chipping_area_ratio, crack_area_ratio,
          roughness_map_avg, roughness_local_ra, water_at_carve, kic_at_carve,
          dynasty, pattern_type, region, session_id } = req.body;
  db.run(
    `INSERT INTO snapshots (name, image_data, water_content, knife_depth, carving_data,
       avg_depth, max_depth, roughness_ra, roughness_rz,
       chipping_area_ratio, crack_area_ratio,
       roughness_map_avg, roughness_local_ra, water_at_carve, kic_at_carve,
       dynasty, pattern_type, region, session_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [name || '未命名砖雕', image_data, water_content, knife_depth,
     JSON.stringify(carving_data),
     avg_depth || null, max_depth || null, roughness_ra || null, roughness_rz || null,
     chipping_area_ratio || null, crack_area_ratio || null,
     roughness_map_avg || null, roughness_local_ra || null, water_at_carve || null, kic_at_carve || null,
     dynasty || null, pattern_type || null, region || null, session_id || null],
    function(err) {
      if (err) { res.status(500).json({ error: err.message }); } else { res.json({ id: this.lastID, success: true }); }
    }
  );
});

app.delete('/api/snapshots/:id', (req, res) => {
  db.run('DELETE FROM snapshots WHERE id = ?', [req.params.id], function(err) {
    if (err) { res.status(500).json({ error: err.message }); } else { res.json({ success: this.changes > 0 }); }
  });
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`古代砖雕工艺模拟应用运行在 http://localhost:${PORT}`);
});
