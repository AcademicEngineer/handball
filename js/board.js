/* board.js — 全面コートの作戦ボード（マグネットボード風）
 * 座標は全面コート座標（x = 0〜40、y = 0〜20）。赤チームは右のゴールを攻める。
 */
(function () {
  'use strict';
  const HB = window.HB, V = HB.V;
  const F = HB.halfToFull;
  const STORE_KEY = 'hb-board-v1';

  const A_ROLES = ['LW', 'LB', 'CB', 'RB', 'RW', 'PV'];
  const off = (p) => ({ x: p.x + 0.5, y: p.y - 0.5 }); // ボールは選手の少し横に置く

  function makePieces(att, def, gkA, gkB) {
    const P = [];
    P.push({ id: 'A-GK', team: 'A', label: 'GK', kind: 'gk', ...gkA });
    A_ROLES.forEach((r) => P.push({ id: 'A-' + r, team: 'A', label: r, kind: 'att', ...att[r] }));
    P.push({ id: 'B-GK', team: 'B', label: 'GK', kind: 'gk', ...gkB });
    def.forEach((p, i) => P.push({ id: 'B-' + (i + 1), team: 'B', label: String(i + 1), kind: 'def', ...p }));
    return P;
  }

  const halfAtt = (o) => { const r = {}; for (const k of A_ROLES) r[k] = F(o[k]); return r; };
  const halfDef = (arr) => arr.map((p) => F(HB.projectToArea(p, 6.4)));
  const defLine = (arr) => arr.map((p) => F(p));

  const PRESETS = {
    set60: {
      name: 'セット攻撃 vs 6:0',
      desc: '6人が6mライン沿いに並ぶ最も基本的な守り方。',
      build() {
        const att = halfAtt(HB.BASE.att);
        return { pieces: makePieces(att, halfDef(HB.BASE.def), { x: 1.4, y: 10 }, { x: 39, y: 10 }), ball: off(att.CB), paths: [] };
      },
    },
    set51: {
      name: 'セット攻撃 vs 5:1',
      desc: '5人が6mライン、1人が前（9m付近）に出てセンターを邪魔する守り方。',
      build() {
        const att = halfAtt(HB.BASE.att);
        const def = [
          HB.projectToArea({ x: 2.3, y: 3.0 }, 6.4), HB.projectToArea({ x: 5.0, y: 5.3 }, 6.4),
          { x: 10, y: 9.4 },
          HB.projectToArea({ x: 9.6, y: 6.5 }, 6.4), HB.projectToArea({ x: 15.0, y: 5.3 }, 6.4), HB.projectToArea({ x: 17.7, y: 3.0 }, 6.4),
        ];
        return { pieces: makePieces(att, defLine(def), { x: 1.4, y: 10 }, { x: 39, y: 10 }), ball: off(att.CB), paths: [] };
      },
    },
    set321: {
      name: 'セット攻撃 vs 3:2:1',
      desc: '6mに3人、8m付近に2人、10m付近に1人。前で積極的にボールを奪いにくる守り方。',
      build() {
        const att = halfAtt(HB.BASE.att);
        const def = [
          HB.projectToArea({ x: 2.4, y: 3.2 }, 6.4), { x: 5.6, y: 8.3 }, { x: 10, y: 10.3 },
          HB.projectToArea({ x: 10, y: 6.5 }, 6.4), { x: 14.4, y: 8.3 }, HB.projectToArea({ x: 17.6, y: 3.2 }, 6.4),
        ];
        return { pieces: makePieces(att, defLine(def), { x: 1.4, y: 10 }, { x: 39, y: 10 }), ball: off(att.CB), paths: [] };
      },
    },
    fastbreak: {
      name: '速攻（1次速攻）',
      desc: 'GKがセーブ → サイドが一気に走り、ロングパスで数的優位を作る。',
      build() {
        const att = { LW: { x: 25, y: 1.6 }, LB: { x: 13, y: 6 }, CB: { x: 10.5, y: 10.5 }, RB: { x: 13, y: 14 }, RW: { x: 24, y: 18.4 }, PV: { x: 15.5, y: 9.5 } };
        const def = [{ x: 22.5, y: 3.5 }, { x: 15, y: 4.5 }, { x: 12.5, y: 8 }, { x: 16.5, y: 12.5 }, { x: 19, y: 16 }, { x: 9.5, y: 13.5 }];
        const paths = [
          { pts: [{ x: 25, y: 1.6 }, { x: 30, y: 1.8 }, { x: 34, y: 3.2 }], color: '#ffffff', arrow: true },
          { pts: [{ x: 24, y: 18.4 }, { x: 30, y: 18.2 }, { x: 33.5, y: 16.6 }], color: '#ffffff', arrow: true },
          { pts: [{ x: 1.8, y: 10 }, { x: 33.6, y: 3.6 }], color: '#ffd43b', arrow: true, dash: [0.4, 0.3] },
        ];
        return { pieces: makePieces(att, def, { x: 1.4, y: 10 }, { x: 38.6, y: 10 }), ball: { x: 1.8, y: 10.4 }, paths };
      },
    },
    seven: {
      name: '7mスロー',
      desc: 'スローする選手以外は、全員9mラインの外で待つ。',
      build() {
        const att = { LW: { x: 29.5, y: 3.5 }, LB: { x: 29.6, y: 6.5 }, CB: { x: 33, y: 10 }, RB: { x: 29.6, y: 13.5 }, RW: { x: 29.5, y: 16.5 }, PV: { x: 30.6, y: 11.2 } };
        const def = [{ x: 30.2, y: 4.8 }, { x: 30.7, y: 7.6 }, { x: 30.4, y: 9.1 }, { x: 30.4, y: 12.4 }, { x: 30.7, y: 14.4 }, { x: 30.2, y: 15.6 }];
        return { pieces: makePieces(att, def, { x: 1.4, y: 10 }, { x: 39, y: 10 }), ball: { x: 33, y: 10 }, paths: [] };
      },
    },
  };

  const state = { pieces: [], ball: { x: 20, y: 10 }, paths: [], tool: 'move', color: '#ffffff', drag: null, drawing: null, preset: 'set60' };

  function load(presetKey) {
    const b = PRESETS[presetKey].build();
    state.pieces = b.pieces;
    state.ball = b.ball;
    state.paths = b.paths;
    state.preset = presetKey;
    save();
  }

  /** シナリオのステップを全面コートに読み込む（前ステップからの動きを矢印で） */
  function loadScenario(sc, stepIdx) {
    const st = sc.steps[stepIdx];
    const prev = stepIdx > 0 ? sc.steps[stepIdx - 1] : null;
    state.pieces = makePieces(halfAtt(st.att), st.def.map(F), { x: 1.4, y: 10 }, F(HB.gkPos(st.att[st.holder])));
    const h = F(st.att[st.holder]);
    state.ball = off(h);
    state.paths = [];
    if (prev) {
      for (const k of A_ROLES) {
        if (V.dist(prev.att[k], st.att[k]) > 0.3) state.paths.push({ pts: [F(prev.att[k]), F(st.att[k])], color: '#ffffff', arrow: true });
      }
      st.def.forEach((d, i) => {
        if (V.dist(prev.def[i], d) > 0.3) state.paths.push({ pts: [F(prev.def[i]), F(d)], color: '#9fd8ff', arrow: true });
      });
      if (prev.holder !== st.holder) state.paths.push({ pts: [F(prev.att[prev.holder]), h], color: '#ffd43b', arrow: true, dash: [0.4, 0.3] });
    }
    if (st.shot) state.paths.push({ pts: [h, { x: 40, y: h.y < 10 ? 9.2 : 10.8 }], color: '#ffd43b', arrow: true, dash: [0.4, 0.3] });
    state.preset = null;
    save();
  }

  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ pieces: state.pieces, ball: state.ball, paths: state.paths })); } catch (e) { /* 保存できない環境では無視 */ }
  }
  function restore() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const o = JSON.parse(raw);
        if (o && Array.isArray(o.pieces) && o.pieces.length === 14) {
          state.pieces = o.pieces; state.ball = o.ball; state.paths = o.paths || [];
          state.preset = null;
          return true;
        }
      }
    } catch (e) { /* ignore */ }
    return false;
  }

  function clampCourt(p) {
    return { x: HB.clamp(p.x, -1.2, 41.2), y: HB.clamp(p.y, -0.9, 20.9) };
  }

  // ---------------------------------------------------------------- 操作
  function pointerDown(court, w) {
    if (state.tool === 'move') {
      const R = 0.65 * court.k;
      if (V.dist(w, state.ball) < 0.45 * court.k) { state.drag = { ball: true, dx: state.ball.x - w.x, dy: state.ball.y - w.y }; return true; }
      let best = null, bd = R;
      state.pieces.forEach((p) => { const d = V.dist(w, p); if (d < bd) { bd = d; best = p; } });
      if (best) { state.drag = { piece: best, dx: best.x - w.x, dy: best.y - w.y }; return true; }
      return false;
    }
    state.drawing = { pts: [w], color: state.color, arrow: true, dash: state.tool === 'pass' ? [0.4, 0.3] : null };
    return true;
  }
  function pointerMove(court, w) {
    if (state.drag) {
      const p = clampCourt({ x: w.x + state.drag.dx, y: w.y + state.drag.dy });
      if (state.drag.ball) state.ball = p;
      else {
        // ボールを持っている選手を動かすとボールも一緒に動く
        const pc = state.drag.piece;
        if (V.dist(state.ball, pc) < 0.9 * court.k) { state.ball.x += p.x - pc.x; state.ball.y += p.y - pc.y; }
        pc.x = p.x; pc.y = p.y;
      }
    } else if (state.drawing) {
      const last = state.drawing.pts[state.drawing.pts.length - 1];
      if (V.dist(last, w) > 0.25) state.drawing.pts.push(w);
    }
  }
  function pointerUp() {
    if (state.drawing && state.drawing.pts.length > 1) {
      const pts = state.drawing.pts;
      // ほぼ直線なら始点と終点だけにする（きれいな矢印）
      const a = pts[0], b = pts[pts.length - 1];
      const straight = pts.every((p) => HB.distToSeg(p, a, b).d < 0.5);
      state.paths.push({ ...state.drawing, pts: straight ? [a, b] : pts });
    }
    state.drag = null;
    state.drawing = null;
    save();
  }

  function draw(court, highlightRole) {
    court.drawCourt();
    for (const p of state.paths) court.path(p.pts, { color: p.color, width: 0.12, dash: p.dash, arrow: p.arrow });
    if (state.drawing) court.path(state.drawing.pts, { color: state.drawing.color, width: 0.12, dash: state.drawing.dash, arrow: true });
    for (const p of state.pieces) {
      const hl = p.team === 'A' && p.label === highlightRole;
      court.player(p, p.label, p.kind, { highlight: hl, selected: state.drag && state.drag.piece === p, fill: p.kind === 'gk' && p.team === 'B' ? '#f6cf3a' : undefined });
    }
    court.ball(state.ball, false);
  }

  HB.Board = { state, PRESETS, load, loadScenario, restore, save, pointerDown, pointerMove, pointerUp, draw };
})();
