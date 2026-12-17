/* core.js — 幾何ユーティリティとコート描画
 * 座標系（メートル）: x = 0〜20（左サイドライン→右サイドライン）
 *                     y = 0 がゴールライン、y が大きいほどセンターライン側
 * 攻撃側はゴール（画面上）に向かって攻める。画面左 = 攻撃側から見て左。
 */
(function () {
  'use strict';
  const HB = (window.HB = window.HB || {});

  const V = {
    add: (a, b) => ({ x: a.x + b.x, y: a.y + b.y }),
    sub: (a, b) => ({ x: a.x - b.x, y: a.y - b.y }),
    mul: (a, k) => ({ x: a.x * k, y: a.y * k }),
    len: (a) => Math.hypot(a.x, a.y),
    dist: (a, b) => Math.hypot(a.x - b.x, a.y - b.y),
    norm: (a) => {
      const l = Math.hypot(a.x, a.y) || 1;
      return { x: a.x / l, y: a.y / l };
    },
    lerp: (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }),
    clone: (a) => ({ x: a.x, y: a.y }),
  };
  HB.V = V;

  const clamp = (HB.clamp = (v, a, b) => Math.max(a, Math.min(b, v)));
  const GEO = (HB.GEO = { W: 20, PL: { x: 8.5, y: 0 }, PR: { x: 11.5, y: 0 }, GC: { x: 10, y: 0 } });

  HB.ATT_ROLES = ['LW', 'LB', 'CB', 'RB', 'RW', 'PV'];

  /** 点 p と線分 ab の距離 */
  HB.distToSeg = function (p, a, b) {
    const abx = b.x - a.x, aby = b.y - a.y;
    const L2 = abx * abx + aby * aby;
    let t = L2 ? ((p.x - a.x) * abx + (p.y - a.y) * aby) / L2 : 0;
    t = clamp(t, 0, 1);
    const c = { x: a.x + abx * t, y: a.y + aby * t };
    return { d: V.dist(p, c), t, c };
  };

  /** ゴールエリアラインからの距離（6mライン = 両ポストを結ぶ線分から6mの集合） */
  HB.areaDist = (p) => HB.distToSeg(p, GEO.PL, GEO.PR).d;

  /** p をゴールエリア基準の距離 r の線上へ投影 */
  HB.projectToArea = function (p, r) {
    const s = HB.distToSeg(p, GEO.PL, GEO.PR);
    let dir = V.sub(p, s.c);
    if (V.len(dir) < 1e-6) dir = { x: 0, y: 1 };
    dir = V.norm(dir);
    if (dir.y < 0.05) dir = V.norm({ x: dir.x, y: 0.05 });
    return { x: s.c.x + dir.x * r, y: s.c.y + dir.y * r };
  };

  /** コート内かつゴールエリア外（距離 r 以上）に収める */
  HB.keepLegal = function (p, r) {
    let q = { x: clamp(p.x, 0.35, 19.65), y: clamp(p.y, 0.35, 19.5) };
    if (HB.areaDist(q) < r) q = HB.projectToArea(q, r);
    q.x = clamp(q.x, 0.35, 19.65);
    q.y = Math.max(0.35, q.y);
    return q;
  };

  /** from からゴール中央へ向かう直線上で、エリア距離が r になる点 */
  HB.alongToArea = function (from, r) {
    if (HB.areaDist(from) <= r) return HB.projectToArea(from, r);
    const dir = V.norm(V.sub(GEO.GC, from));
    let lo = 0, hi = V.dist(from, GEO.GC);
    for (let i = 0; i < 32; i++) {
      const m = (lo + hi) / 2;
      if (HB.areaDist(V.add(from, V.mul(dir, m))) > r) lo = m;
      else hi = m;
    }
    return V.add(from, V.mul(dir, lo));
  };

  /** 区分線形補間 */
  HB.pwl = function (pts, x) {
    if (x <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) {
      if (x <= pts[i][0]) {
        const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
        return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
      }
    }
    return pts[pts.length - 1][1];
  };

  /** シード付き乱数 */
  HB.mulberry32 = function (a) {
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  HB.ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

  /** GK の位置：ボールとゴール中央を結ぶ線上、ゴールラインから約1m */
  HB.gkPos = function (ball) {
    const dir = V.norm(V.sub(ball, GEO.GC));
    const p = V.add(GEO.GC, V.mul(dir, 1.1));
    return { x: clamp(p.x, 8.7, 11.3), y: Math.max(0.45, p.y) };
  };

  /** 期待度(0〜) → 色 */
  HB.valueColor = function (v, alpha) {
    const h = clamp(v / 0.6, 0, 1) * 120;
    return `hsla(${h.toFixed(0)}, 85%, 52%, ${alpha == null ? 1 : alpha})`;
  };

  // ---------------------------------------------------------------- 描画
  /** ハーフコート座標 → 全面コート座標（右側のゴールを攻める向き） */
  HB.halfToFull = (p) => ({ x: 40 - p.y, y: p.x });
  HB.fullToHalf = (p) => ({ x: p.y, y: 40 - p.x });

  const VIEWS = {
    half: { x0: -1, x1: 21, y0: -1.8, y1: 15.6 },
    full: { x0: -1.6, x1: 41.6, y0: -1.3, y1: 21.3 },
  };

  class Court {
    constructor(canvas) {
      this.c = canvas;
      this.ctx = canvas.getContext('2d');
      this.mode = 'half';      // 表示: half / full
      this.mapHalf = false;    // true: 描画関数に渡す点はハーフ座標（全面表示時に変換する）
      this.view = VIEWS.half;
      this.k = 1;              // 選手・文字の拡大率
      this.resize();
      window.addEventListener('resize', () => this.resize());
    }
    /** mode: 'half' | 'full'。full かつ mapHalf=true ならハーフ座標の点を全面に配置 */
    setView(mode, mapHalf) {
      const changed = mode !== this.mode;
      this.mode = mode;
      this.mapHalf = mode === 'full' && !!mapHalf;
      this.view = VIEWS[mode];
      this.k = mode === 'full' ? 1.45 : 1;
      if (changed) this.resize();
    }
    resize() {
      const parent = this.c.parentElement;
      const maxW = this.mode === 'full' ? 1000 : 780;
      const w = Math.max(280, Math.min(parent.clientWidth, maxW));
      const vw = this.view.x1 - this.view.x0, vh = this.view.y1 - this.view.y0;
      const h = (w * vh) / vw;
      const dpr = window.devicePixelRatio || 1;
      this.c.style.width = w + 'px';
      this.c.style.height = h + 'px';
      this.c.width = Math.round(w * dpr);
      this.c.height = Math.round(h * dpr);
      this.css = w / vw;
      this.s = this.css * dpr;
    }
    X(x) { return (x - this.view.x0) * this.s; }
    Y(y) { return (y - this.view.y0) * this.s; }
    /** 点（ハーフ座標または全面座標）→ キャンバス座標 */
    P(p) {
      const q = this.mapHalf ? HB.halfToFull(p) : p;
      return [this.X(q.x), this.Y(q.y)];
    }
    /** マウス位置 → ワールド座標（mapHalf 時はハーフ座標で返す） */
    toWorld(clientX, clientY) {
      const r = this.c.getBoundingClientRect();
      const q = { x: (clientX - r.left) / this.css + this.view.x0, y: (clientY - r.top) / this.css + this.view.y0 };
      return this.mapHalf ? HB.fullToHalf(q) : q;
    }

    drawCourt() {
      if (this.mode === 'full') return this.drawFullCourt();
      const ctx = this.ctx, s = this.s;
      const X = (x) => this.X(x), Y = (y) => this.Y(y);
      const yEnd = this.view.y1;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#121a24';
      ctx.fillRect(0, 0, this.c.width, this.c.height);
      ctx.fillStyle = '#2a63a0';
      ctx.fillRect(X(0), Y(0), 20 * s, yEnd * s);
      ctx.save();
      ctx.beginPath();
      ctx.rect(X(0), Y(0), 20 * s, yEnd * s);
      ctx.clip();
      ctx.beginPath();
      ctx.moveTo(X(2.5), Y(0));
      ctx.arc(X(8.5), Y(0), 6 * s, Math.PI, Math.PI / 2, true);
      ctx.lineTo(X(11.5), Y(6));
      ctx.arc(X(11.5), Y(0), 6 * s, Math.PI / 2, 0, true);
      ctx.closePath();
      ctx.fillStyle = '#d4913d';
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = Math.max(1.5, 0.08 * s);
      ctx.stroke();
      ctx.setLineDash([0.45 * s, 0.3 * s]);
      ctx.beginPath();
      ctx.arc(X(8.5), Y(0), 9 * s, Math.PI, Math.PI / 2, true);
      ctx.lineTo(X(11.5), Y(9));
      ctx.arc(X(11.5), Y(0), 9 * s, Math.PI / 2, 0, true);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = Math.max(1.5, 0.08 * s);
      ctx.beginPath();
      ctx.moveTo(X(9.5), Y(7)); ctx.lineTo(X(10.5), Y(7));
      ctx.moveTo(X(9.92), Y(4)); ctx.lineTo(X(10.08), Y(4));
      ctx.stroke();
      ctx.lineWidth = Math.max(2, 0.1 * s);
      ctx.beginPath();
      ctx.moveTo(X(0), Y(yEnd)); ctx.lineTo(X(0), Y(0)); ctx.lineTo(X(20), Y(0)); ctx.lineTo(X(20), Y(yEnd));
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(X(8.5), Y(-1), 3 * s, 1 * s);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 8.5; x <= 11.5001; x += 0.3) { ctx.moveTo(X(x), Y(-1)); ctx.lineTo(X(x), Y(0)); }
      for (let y = -1; y <= 0.001; y += 0.25) { ctx.moveTo(X(8.5), Y(y)); ctx.lineTo(X(11.5), Y(y)); }
      ctx.stroke();
      ctx.lineWidth = Math.max(3, 0.14 * s);
      ctx.strokeStyle = '#e53935';
      ctx.setLineDash([0.2 * s, 0.2 * s]);
      ctx.beginPath();
      ctx.moveTo(X(8.5), Y(-1)); ctx.lineTo(X(8.5), Y(0)); ctx.lineTo(X(11.5), Y(0)); ctx.lineTo(X(11.5), Y(-1));
      ctx.stroke();
      ctx.setLineDash([]);
      const save = this.mapHalf; this.mapHalf = false;
      this.text({ x: 19.3, y: 6.25 }, '6m', { size: 0.42, color: 'rgba(255,255,255,0.6)' });
      this.text({ x: 19.3, y: 9.3 }, '9m', { size: 0.42, color: 'rgba(255,255,255,0.6)' });
      this.mapHalf = save;
    }

    /** 全面コート（40m×20m、横向き） */
    drawFullCourt() {
      const ctx = this.ctx, s = this.s;
      const X = (x) => this.X(x), Y = (y) => this.Y(y);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#121a24';
      ctx.fillRect(0, 0, this.c.width, this.c.height);
      ctx.fillStyle = '#2a63a0';
      ctx.fillRect(X(0), Y(0), 40 * s, 20 * s);
      const lw = Math.max(1.5, 0.1 * s);
      // side: +1 = 右ゴール（x=40）、-1 = 左ゴール（x=0）
      const goalArea = (side, r, fill, dash) => {
        const gx = side > 0 ? 40 : 0;
        ctx.save();
        ctx.beginPath();
        ctx.rect(X(0), Y(0), 40 * s, 20 * s);
        ctx.clip();
        ctx.beginPath();
        if (side > 0) {
          ctx.moveTo(X(gx), Y(8.5 - r));
          ctx.arc(X(gx), Y(8.5), r * s, -Math.PI / 2, Math.PI, true);
          ctx.lineTo(X(gx - r), Y(11.5));
          ctx.arc(X(gx), Y(11.5), r * s, Math.PI, Math.PI / 2, true);
        } else {
          ctx.moveTo(X(gx), Y(8.5 - r));
          ctx.arc(X(gx), Y(8.5), r * s, -Math.PI / 2, 0, false);
          ctx.lineTo(X(gx + r), Y(11.5));
          ctx.arc(X(gx), Y(11.5), r * s, 0, Math.PI / 2, false);
        }
        if (fill) { ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); }
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = lw;
        if (dash) ctx.setLineDash([0.45 * s, 0.3 * s]);
        ctx.stroke();
        ctx.restore();
      };
      for (const side of [-1, 1]) {
        goalArea(side, 6, '#d4913d', false);
        goalArea(side, 9, null, true);
        const gx = side > 0 ? 40 : 0;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.moveTo(X(gx - side * 7), Y(9.5)); ctx.lineTo(X(gx - side * 7), Y(10.5));
        ctx.moveTo(X(gx - side * 4), Y(9.92)); ctx.lineTo(X(gx - side * 4), Y(10.08));
        ctx.stroke();
        // ゴール
        const nx = side > 0 ? 40 : -1;
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        ctx.fillRect(X(nx), Y(8.5), 1 * s, 3 * s);
        ctx.lineWidth = Math.max(3, 0.16 * s);
        ctx.strokeStyle = '#e53935';
        ctx.setLineDash([0.2 * s, 0.2 * s]);
        ctx.beginPath();
        ctx.moveTo(X(gx + side), Y(8.5)); ctx.lineTo(X(gx), Y(8.5)); ctx.lineTo(X(gx), Y(11.5)); ctx.lineTo(X(gx + side), Y(11.5));
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // 外枠・センターライン・交代ライン
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = Math.max(2, 0.12 * s);
      ctx.strokeRect(X(0), Y(0), 40 * s, 20 * s);
      ctx.beginPath();
      ctx.moveTo(X(20), Y(0)); ctx.lineTo(X(20), Y(20));
      ctx.moveTo(X(15.5), Y(19.6)); ctx.lineTo(X(15.5), Y(20.4));
      ctx.moveTo(X(24.5), Y(19.6)); ctx.lineTo(X(24.5), Y(20.4));
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(X(20), Y(10), 0.12 * s, 0, Math.PI * 2);
      ctx.fillStyle = '#fff';
      ctx.fill();
    }

    line(a, b, o = {}) {
      const ctx = this.ctx, s = this.s;
      const [ax, ay] = this.P(a), [bx, by] = this.P(b);
      ctx.save();
      ctx.globalAlpha = o.alpha == null ? 1 : o.alpha;
      ctx.strokeStyle = o.color || '#fff';
      ctx.lineWidth = (o.width || 0.08) * s * Math.sqrt(this.k);
      ctx.lineCap = 'round';
      if (o.dash) ctx.setLineDash(o.dash.map((d) => d * s * this.k));
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      ctx.restore();
    }

    arrow(a, b, o = {}) {
      if (V.dist(a, b) < 0.05) return;
      this.line(a, b, o);
      const ctx = this.ctx;
      const [ax, ay] = this.P(a), [bx, by] = this.P(b);
      const L = Math.hypot(bx - ax, by - ay) || 1;
      const ux = (bx - ax) / L, uy = (by - ay) / L;
      const hl = (o.head || 0.45) * this.s * this.k;
      const cx = bx - ux * hl, cy = by - uy * hl;
      const nx = -uy * hl * 0.55, ny = ux * hl * 0.55;
      ctx.save();
      ctx.globalAlpha = o.alpha == null ? 1 : o.alpha;
      ctx.fillStyle = o.color || '#fff';
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(cx + nx, cy + ny);
      ctx.lineTo(cx - nx, cy - ny);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ellipse(c, rx, ry, fill) {
      const ctx = this.ctx;
      const [x, y] = this.P(c);
      const [a, b] = this.mapHalf ? [ry, rx] : [rx, ry];
      ctx.save();
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.ellipse(x, y, a * this.s, b * this.s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    poly(pts, fill) {
      const ctx = this.ctx;
      ctx.save();
      ctx.fillStyle = fill;
      ctx.beginPath();
      pts.forEach((p, i) => {
        const [x, y] = this.P(p);
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    text(p, str, o = {}) {
      const ctx = this.ctx, s = this.s;
      const size = (o.size || 0.45) * this.k;
      ctx.save();
      ctx.font = `${o.weight || 700} ${Math.max(9, size * s)}px system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif`;
      ctx.textAlign = o.align || 'center';
      ctx.textBaseline = 'middle';
      const [x, y] = this.P(p);
      if (o.bg) {
        const w = ctx.measureText(str).width + 0.3 * s * this.k;
        const h = Math.max(9, size * s) * 1.5;
        ctx.fillStyle = o.bg;
        const bx = o.align === 'left' ? x - 0.15 * s : o.align === 'right' ? x - w + 0.15 * s : x - w / 2;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(bx, y - h / 2, w, h, 0.15 * s);
        else ctx.rect(bx, y - h / 2, w, h);
        ctx.fill();
      }
      ctx.fillStyle = o.color || '#fff';
      ctx.fillText(str, x, y);
      ctx.restore();
    }

    /** 画面上で固定位置に文字（全面・ハーフ共通。p は表示座標） */
    label(p, str, o = {}) {
      const save = this.mapHalf;
      this.mapHalf = false;
      this.text(p, str, o);
      this.mapHalf = save;
    }

    player(p, label, kind, o = {}) {
      const ctx = this.ctx, s = this.s;
      const [x, y] = this.P(p);
      const r = 0.5 * s * this.k;
      ctx.save();
      ctx.globalAlpha = o.dim ? 0.4 : 1;
      if (o.highlight) {
        const pulse = 1.55 + 0.12 * Math.sin(performance.now() / 220);
        ctx.beginPath();
        ctx.arc(x, y, r * pulse, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,224,102,0.25)';
        ctx.fill();
        ctx.lineWidth = 0.08 * s * this.k;
        ctx.strokeStyle = '#ffe066';
        ctx.stroke();
      }
      const fill = o.fill || (kind === 'att' ? '#e5483b' : kind === 'gk' ? '#f6cf3a' : '#f3f5f8');
      const stroke = kind === 'att' ? '#7a1c14' : kind === 'gk' ? '#7a5d00' : '#1b2a44';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = 0.07 * s * this.k;
      ctx.strokeStyle = o.selected ? '#4fc3f7' : stroke;
      if (o.selected) ctx.lineWidth = 0.16 * s * this.k;
      ctx.stroke();
      ctx.fillStyle = o.textColor || (kind === 'att' ? '#fff' : '#14213d');
      ctx.font = `800 ${Math.max(8, (label.length > 1 ? 0.4 : 0.52) * s * this.k)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x, y + 0.02 * s);
      ctx.restore();
    }

    ball(p, offset = true) {
      const ctx = this.ctx, s = this.s;
      const q = offset ? { x: p.x + 0.38, y: p.y - 0.38 } : p;
      const [x, y] = this.P(q);
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, 0.22 * s * this.k, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd43b';
      ctx.fill();
      ctx.lineWidth = 0.05 * s * this.k;
      ctx.strokeStyle = '#3d2c00';
      ctx.stroke();
      ctx.restore();
    }

    /** 自由線（作戦ボードのペン） */
    path(pts, o = {}) {
      if (pts.length < 2) return;
      const ctx = this.ctx;
      ctx.save();
      ctx.strokeStyle = o.color || '#fff';
      ctx.lineWidth = (o.width || 0.1) * this.s * Math.sqrt(this.k);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (o.dash) ctx.setLineDash(o.dash.map((d) => d * this.s * this.k));
      ctx.beginPath();
      pts.forEach((p, i) => {
        const [x, y] = this.P(p);
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      ctx.stroke();
      ctx.restore();
      if (o.arrow) {
        // 末尾から少し戻った点を向きの基準にする
        const end = pts[pts.length - 1];
        let k = pts.length - 2;
        while (k > 0 && V.dist(pts[k], end) < 0.8) k--;
        this.arrow(pts[k], end, { color: o.color, width: 0.001, head: 0.5 });
      }
    }
  }
  HB.Court = Court;
})();
