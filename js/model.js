/* model.js — 判断の評価モデル（簡易）
 * 各選択肢（シュート／突破／パス）を「得点期待度」（0〜1）で評価する。
 * 実データに基づく統計モデルではなく、学習用に「距離・角度・DFの位置関係」を
 * 分かりやすく反映した教育用モデル。
 */
(function () {
  'use strict';
  const HB = window.HB, V = HB.V, GC = HB.GEO.GC, clamp = HB.clamp;

  const BASE = 0.8;
  const SHOT_TARGETS = [{ x: 8.95, y: 0 }, { x: 10, y: 0 }, { x: 11.05, y: 0 }];
  // ゴール中央からの距離 → 係数
  const DIST_F = [[6, 1], [7, 0.96], [8, 0.88], [9, 0.78], [10, 0.66], [11, 0.5], [12, 0.38], [14, 0.22], [17, 0.1]];
  // 正面からの角度（度）→ 係数
  const ANG_F = [[0, 1], [30, 0.98], [50, 0.9], [65, 0.8], [75, 0.74], [82, 0.62], [90, 0.45]];

  function geom(p) {
    const dx = p.x - GC.x, dy = Math.max(p.y - GC.y, 0.01);
    return { D: Math.hypot(dx, dy), phi: (Math.atan2(Math.abs(dx), dy) * 180) / Math.PI };
  }

  /** サイドからは跳び込んで角度を作れる（空中ならエリア内に入れる） */
  function jumpPoint(p) {
    const g = geom(p);
    if (g.phi < 55) return p;
    const adv = clamp(HB.areaDist(p) - 4.2, 0, 2.0);
    return V.add(p, V.mul(V.norm(V.sub(GC, p)), adv));
  }

  function nearestDef(p, defs) {
    let best = { i: -1, d: 99 };
    defs.forEach((d, i) => {
      const dd = V.dist(d, p);
      if (dd < best.d) best = { i, d: dd };
    });
    return best;
  }

  /** シュートの評価 */
  function shot(p, defs) {
    const jp = jumpPoint(p);
    const g = geom(jp);
    const q = BASE * HB.pwl(DIST_F, g.D) * HB.pwl(ANG_F, g.phi);
    const nearest = nearestDef(p, defs);
    const r = nearest.d;
    // プレッシャー（体を寄せられているか）
    const pf = r < 0.7 ? 0.32 : r < 1.5 ? 0.32 + ((r - 0.7) / 0.8) * 0.43 : r < 3 ? 0.75 + ((r - 1.5) / 1.5) * 0.25 : 1;
    // ブロック（シュートコース上にDFがいるか）
    // シューターは左隅・中央・右隅のうち、最も空いているコースを狙う
    const Dg = V.dist(p, GC);
    let bf = 0, blocker = null;
    for (const tgt of SHOT_TARGETS) {
      const dir = V.norm(V.sub(tgt, p));
      const Dt = V.dist(p, tgt);
      let f = 1, blk = null;
      defs.forEach((d, i) => {
        const rel = V.sub(d, p);
        const s = rel.x * dir.x + rel.y * dir.y;
        if (s < 0.2 || s > Math.min(Dt - 0.5, 6.5)) return;
        const perp = Math.abs(rel.x * dir.y - rel.y * dir.x);
        const w = 1.0;
        if (perp >= w) return;
        const k = s < 1.5 ? 0.62 : s < 3 ? 0.36 : 0.22;
        const fi = 1 - k * (1 - perp / w);
        f *= fi;
        if (!blk || fi < blk.f) blk = { i, s, perp, f: fi };
      });
      if (f > bf) { bf = f; blocker = blk; }
    }
    return { value: q * pf * bf, q, pf, bf, D: Dg, phi: geom(p).phi, nearest, blocker };
  }

  /** ボールが飛んでいる間にDFが受け手へ寄る（最寄り1人＋2人目は半分） */
  function reactDefs(defs, recv, amt) {
    const order = defs.map((d, i) => ({ i, dd: V.dist(d, recv) })).sort((a, b) => a.dd - b.dd);
    const out = defs.map(V.clone);
    const tgt = HB.keepLegal(V.add(recv, V.mul(V.norm(V.sub(GC, recv)), 1.1)), 6.2);
    [[0, 1], [1, 0.45]].forEach(([k, f]) => {
      const o = order[k];
      if (!o || o.dd > 6) return;
      const d = out[o.i];
      const v = V.sub(tgt, d);
      const m = Math.min(V.len(v), amt * f);
      out[o.i] = HB.keepLegal(V.add(d, V.mul(V.norm(v), m)), 6.2);
    });
    return out;
  }

  /** パスの評価 */
  function pass(from, to, defs) {
    const L = V.dist(from, to);
    let surv = 1, inter = null;
    defs.forEach((d, i) => {
      const { d: pd, t } = HB.distToSeg(d, from, to);
      if (t > 0.95) return; // 受け手のすぐ近く＝マーク（受け手の評価で扱う）
      const reach = 0.45 + 0.07 * L * t; // 遠くほど反応する時間がある
      const c = pd < reach ? 0.85 * (1 - pd / reach) : 0;
      if (c > 0) {
        surv *= 1 - c;
        if (!inter || c > inter.c) inter = { i, c };
      }
    });
    const longPen = L > 9 ? Math.min(0.25, (L - 9) * 0.035) : 0;
    surv *= 1 - longPen;
    const rdefs = reactDefs(defs, to, 0.5 + 0.09 * L);
    const recv = shot(to, rdefs);
    // 受けてから打つまでに時間がかかる分（0.9）を割り引く。0.08 は「攻撃を継続できる」価値
    return { value: surv * (0.08 + 0.8 * 0.9 * recv.value), risk: 1 - surv, L, inter, recv };
  }

  /** 方向 dir に進んで、エリア距離が r になる点（maxLen 以内に届かなければ null） */
  function alongDir(p, dir, r, maxLen) {
    if (HB.areaDist(p) <= r) return V.clone(p);
    const far = V.add(p, V.mul(dir, maxLen));
    if (HB.areaDist(far) > r) return null;
    let lo = 0, hi = maxLen;
    for (let i = 0; i < 28; i++) {
      const m = (lo + hi) / 2;
      if (HB.areaDist(V.add(p, V.mul(dir, m))) > r) lo = m;
      else hi = m;
    }
    return V.add(p, V.mul(dir, lo));
  }

  /** 1本の突破コースの評価：保持者とDFの「到達時間の競争」 */
  function driveLine(p, end, defs) {
    const L = V.dist(p, end);
    const vRun = 6.0, vDef = 3.6;
    const t0 = L < 0.5 ? 0.35 : 0.25; // 最初の一歩（ポストは反転）
    let surv = 1, blk = null, gap = 99;
    defs.forEach((d, i) => {
      const { d: pd, t } = HB.distToSeg(d, p, end);
      gap = Math.min(gap, pd);
      const tRun = t0 + (t * L) / vRun;
      const tDef = Math.max(0, pd - 0.8) / vDef; // 0.8m = 腕の届く範囲
      const c = clamp((tRun - tDef + 0.05) / 0.4, 0, 1) * 0.9;
      if (c > 0) {
        surv *= 1 - c;
        if (!blk || c > blk.c) blk = { i, c };
      }
    });
    const endShot = shot(end, defs);
    return { value: surv * endShot.value * 0.95, risk: 1 - surv, end, gap, blk, endShot };
  }

  /** 突破（切り込み）の評価：ゴール方向±50°の範囲で最も空いているギャップを選ぶ */
  function drive(p, defs) {
    const base = Math.atan2(GC.y - p.y, GC.x - p.x);
    let best = null;
    for (let a = -50; a <= 50; a += 10) {
      const ang = base + (a * Math.PI) / 180;
      const dir = { x: Math.cos(ang), y: Math.sin(ang) };
      const end = alongDir(p, dir, 6.5, 6.5);
      if (!end || end.x < 0.4 || end.x > 19.6) continue;
      const r = driveLine(p, end, defs);
      if (!best || r.value > best.value) best = r;
    }
    if (!best) best = driveLine(p, V.clone(p), defs);
    return best;
  }

  /** あるフレームでの全選択肢を評価 */
  function evaluate(frame) {
    const h = frame.holder;
    const p = frame.att[h];
    const defs = frame.def;
    const opts = [];
    const s = shot(p, defs);
    opts.push({ key: 'shot', type: 'shot', label: 'シュート', value: s.value, d: s });
    const dv = drive(p, defs);
    opts.push({ key: 'drive', type: 'drive', label: '突破', value: dv.value, d: dv });
    for (const r of HB.ATT_ROLES) {
      if (r === h) continue;
      const ps = pass(p, frame.att[r], defs);
      opts.push({ key: 'pass:' + r, type: 'pass', to: r, label: 'パス→' + r, value: ps.value, d: ps });
    }
    let best = opts[0];
    for (const o of opts) if (o.value > best.value) best = o;
    const map = {};
    opts.forEach((o) => (map[o.key] = o));
    return { opts, best, map };
  }

  // ------------------------------------------------------------ 解説文の生成
  const pct = (v) => Math.round(v * 100) + '%';
  const angText = (phi) => (phi < 25 ? '正面' : phi < 50 ? 'やや斜め' : phi < 70 ? '斜め' : '角度が小さい位置');
  const dfName = (i) => 'DF' + (i + 1);

  function explain(opt) {
    const n = [];
    if (opt.type === 'shot') {
      const d = opt.d;
      n.push(`ゴールまで約${d.D.toFixed(1)}m（${angText(d.phi)}）`);
      if (d.nearest.d < 1.5) n.push(`${dfName(d.nearest.i)}が${d.nearest.d.toFixed(1)}mまで詰めている（体を寄せられる距離）`);
      else if (d.nearest.d >= 3) n.push(`最寄りのDFまで${d.nearest.d.toFixed(1)}m — プレッシャーなし`);
      if (d.blocker && d.blocker.f < 0.8) n.push(`${dfName(d.blocker.i)}がシュートコース上にいてブロックされやすい`);
      else n.push('シュートコースは空いている');
    } else if (opt.type === 'pass') {
      const d = opt.d;
      let s = `パス距離${d.L.toFixed(1)}m・カットされる危険 ${pct(d.risk)}`;
      if (d.inter && d.inter.c > 0.15) s += `（${dfName(d.inter.i)}がパスコースの近く）`;
      n.push(s);
      const rn = d.recv.nearest;
      const state = rn.d >= 2.5 ? 'フリー' : rn.d < 1.2 ? 'マークされている' : 'やや余裕あり';
      n.push(`受け手（${opt.to}）は${state}（DF対応後の距離 ${rn.d.toFixed(1)}m）`);
      n.push(`受けた後のシュート期待 ${pct(d.recv.value)}`);
    } else if (opt.type === 'drive') {
      const d = opt.d;
      n.push(`一番空いているコースでも、止められる危険 ${pct(d.risk)}` + (d.risk < 0.3 ? '（ギャップが空いている）' : d.risk > 0.7 ? '（DFが先にコースに入れる）' : ''));
      if (d.blk && d.blk.c > 0.3) n.push(`${dfName(d.blk.i)}が先にコースに入れる距離にいる（オフェンスファウルの危険）`);
      n.push(`抜けた後のシュート期待 ${pct(d.endShot.value)}`);
    }
    return n;
  }

  HB.Model = { shot, pass, drive, evaluate, explain, pct };
})();
