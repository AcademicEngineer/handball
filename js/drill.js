/* drill.js — 判断ドリルの状況生成とシミュレーション
 * ボール保持者（ユーザーのポジション）に対して、DFがある「行動パターン」で動く。
 * 全フレームを事前計算し、各時刻での全選択肢の評価も保持する（タイミング評価に使う）。
 */
(function () {
  'use strict';
  const HB = window.HB, V = HB.V, GC = HB.GEO.GC, clamp = HB.clamp;

  const DT = 0.05;
  const T = 4.5;
  const CATCH = 0.3; // パスを受けて判断できるようになるまでの時間

  const BEHAVIORS = {
    press: { name: '対面DFが前に出てプレッシャー', hint: 'DFが前に出てきたら、その裏や隣の味方が空く。出てくる「瞬間」にパスを。' },
    sit: { name: 'DFが6m付近で待つ（下がって守る）', hint: 'DFとの距離があるうちは、9m付近からのシュートが有効。' },
    late: { name: '対面DFの対応が遅れる（ずれている）', hint: 'DFが戻る前の「最初の1秒」が勝負。素早く仕掛ける。' },
    double: { name: '2人がかりで止めに来る（ダブルチーム）', hint: '2人を引きつけたら、どこかに必ず1人フリーがいる。' },
    outhelp: { name: '外側のDFが内側へヘルプ', hint: '外のDFが寄ってきたら、サイドが空く。' },
  };
  const PV_TEXT = {
    sit: { name: 'DFがポストの背中に密着', hint: '体を寄せられたまま無理に反転しない。外の味方へ戻して、次のスクリーンで崩す。' },
    late: { name: 'ポストのマークが外れている', hint: 'DFとの接触が外れた「瞬間」がチャンス。すぐ反転してシュート。' },
    double: { name: '2人でポストを挟む', hint: 'ポストに2人来たら、外の45・センターが空く。すぐ戻す。' },
  };
  const POOL = {
    LW: ['press', 'sit', 'late'],
    LB: ['press', 'sit', 'late', 'double', 'outhelp'],
    CB: ['press', 'sit', 'late', 'double'],
    RB: ['press', 'sit', 'late', 'double', 'outhelp'],
    RW: ['press', 'sit', 'late'],
    PV: ['sit', 'double', 'late'],
  };

  function nearestIdx(p, arr) {
    let bi = 0, bd = 1e9;
    arr.forEach((q, i) => {
      const d = V.dist(p, q);
      if (d < bd) { bd = d; bi = i; }
    });
    return bi;
  }

  function moveToward(p, target, maxStep) {
    const v = V.sub(target, p);
    const l = V.len(v);
    if (l <= maxStep || l < 1e-6) return V.clone(target);
    return V.add(p, V.mul(v, maxStep / l));
  }

  function generate(role, seed) {
    const rnd = HB.mulberry32(seed);
    const R = (a, b) => a + (b - a) * rnd();
    const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

    const att = {};
    for (const k of HB.ATT_ROLES) {
      const b = HB.BASE.att[k];
      att[k] = HB.keepLegal({ x: b.x + R(-0.35, 0.35), y: b.y + R(-0.35, 0.35) }, 6.3);
    }

    // ボール保持者の開始位置と前進先
    const starts = {
      LB: () => ({ x: R(4.4, 5.8), y: R(10.6, 11.6) }),
      RB: () => ({ x: R(14.2, 15.6), y: R(10.6, 11.6) }),
      CB: () => ({ x: R(9.0, 11.0), y: R(11.4, 12.2) }),
      LW: () => ({ x: R(0.6, 1.0), y: R(3.3, 4.1) }),
      RW: () => ({ x: R(19.0, 19.4), y: R(3.3, 4.1) }),
      PV: () => ({ x: R(9.4, 11.2), y: R(6.7, 7.0) }),
    };
    const start = HB.keepLegal(starts[role](), 6.3);
    att[role] = start;
    const isBack = role === 'LB' || role === 'CB' || role === 'RB';
    let stop, hs;
    if (isBack) { stop = HB.alongToArea(start, R(8.5, 9.2)); hs = R(2.4, 3.0); }
    else if (role === 'PV') { stop = V.clone(start); hs = 0; }
    else {
      // サイドはコーナーからゴール方向へ斜めに走り込む
      const inward = role === 'LW' ? 1 : -1;
      stop = HB.projectToArea({ x: start.x + inward * 1.4, y: start.y - 1.2 }, R(6.5, 6.8));
      hs = R(2.6, 3.2);
    }

    // DF
    const baseDef = HB.BASE.def.map((d) => HB.projectToArea({ x: d.x + R(-0.3, 0.3), y: d.y }, 6.4));
    const shiftOf = (x) => clamp((x - 10) * 0.22, -1.3, 1.3);
    const shifted = (sh) => baseDef.map((b) => HB.projectToArea({ x: b.x + sh, y: b.y }, 6.4));
    const def0 = shifted(shiftOf(start.x));
    // 6:0の基本的な対面関係（ポストは最も近いDF）
    const FACING = { LW: 0, LB: 1, RB: 4, RW: 5 };
    const f = role in FACING ? FACING[role] : role === 'CB' ? (start.x < 10 ? 2 : 3) : nearestIdx(start, def0);
    const inner = f <= 2 ? f + 1 : f - 1;
    const outerRaw = f <= 2 ? f - 1 : f + 1;
    const outer = outerRaw >= 0 && outerRaw <= 5 ? outerRaw : null;

    let beh = pick(POOL[role]);
    if (beh === 'outhelp' && outer == null) beh = 'press';
    const ts = beh === 'late' ? R(1.2, 1.8) : R(0.35, 1.0);
    const speed = R(3.2, 3.9);

    // 「遅れ」パターン：対面DFが最初は横にずれている
    // 遅れたDFのずれる方向：45は外側（中央へのコースが空く）、サイドは内側（ヘルプに行っていた）
    const AWAY = { LB: -1, RB: 1, LW: 1, RW: -1 };
    let awayX = role in AWAY ? AWAY[role] : rnd() < 0.5 ? -1 : 1;
    if (role === 'PV') awayX = Math.sign(def0[f].x - start.x) || 1;
    const isWing = role === 'LW' || role === 'RW';
    const lateSpot = HB.projectToArea({ x: def0[f].x + awayX * (isWing ? 3.2 : 2.4), y: def0[f].y }, 6.4);
    if (beh === 'late') def0[f] = lateSpot;
    // ポストは最初からDFに背中を取られている
    if (role === 'PV' && beh !== 'late') {
      def0[f] = HB.keepLegal(V.add(start, V.mul(V.norm(V.sub(GC, start)), 0.7)), 6.2);
    }

    // ポストの動き（保持者でない場合）：対面DFと内側DFの間へ
    let pvTarget = null;
    if (role !== 'PV') {
      const a = def0[f], b = def0[inner];
      pvTarget = HB.projectToArea(V.lerp(a, b, 0.5), 6.6);
    }

    const setup = { role, f, inner, outer, beh, ts, speed, baseDef, lateSpot, shiftOf, start, stop, hs, pvTarget };

    // ---- シミュレーション
    const frames = [];
    let A = {};
    for (const k of HB.ATT_ROLES) A[k] = V.clone(att[k]);
    let D = def0.map(V.clone);
    const N = Math.round(T / DT);
    for (let i = 0; i <= N; i++) {
      const t = i * DT;
      const ball = A[role];
      frames.push({ t, holder: role, att: cloneAtt(A), def: D.map(V.clone), gk: HB.gkPos(ball) });

      // 攻撃側の移動
      const nA = cloneAtt(A);
      if (t > 0.2 && hs > 0) nA[role] = moveToward(A[role], stop, hs * DT);
      if (pvTarget) nA.PV = HB.keepLegal(moveToward(A.PV, pvTarget, 1.6 * DT), 6.3);
      A = nA;

      // DFの移動
      const tg = defTargets(t, A, setup);
      D = D.map((d, j) => {
        const sp = j === f && beh === 'late' ? speed * 0.9 : speed;
        return HB.keepLegal(moveToward(d, tg[j], sp * DT), 6.2);
      });
    }

    const evals = frames.map((fr) => HB.Model.evaluate(fr));
    // 全体の最適（全時刻・全選択肢）
    let gBest = { value: -1, idx: 0, opt: null };
    evals.forEach((ev, idx) => {
      if (idx * DT < CATCH) return;
      if (ev.best.value > gBest.value) gBest = { value: ev.best.value, idx, opt: ev.best };
    });

    return {
      role, seed, beh,
      behName: (role === 'PV' && PV_TEXT[beh] ? PV_TEXT[beh].name : BEHAVIORS[beh].name),
      behHint: (role === 'PV' && PV_TEXT[beh] ? PV_TEXT[beh].hint : BEHAVIORS[beh].hint),
      f, inner, outer, ts,
      frames, evals, dt: DT, T, gBest,
    };
  }

  function cloneAtt(A) {
    const o = {};
    for (const k in A) o[k] = V.clone(A[k]);
    return o;
  }

  /** DFの目標位置 */
  function defTargets(t, A, s) {
    const holder = A[s.role];
    const sh = s.shiftOf(holder.x);
    const tg = s.baseDef.map((b) => HB.projectToArea({ x: b.x + sh, y: b.y }, 6.4));
    const toGoal = V.norm(V.sub(GC, holder));
    const front = (d) => HB.keepLegal(V.add(holder, V.mul(toGoal, d)), 6.2);
    const align = HB.alongToArea(holder, 6.4);
    const beside = (idx, lat, fwd) => {
      const side = Math.sign(s.baseDef[idx].x - holder.x) || 1;
      return HB.keepLegal(V.add(V.add(holder, { x: side * lat, y: 0 }), V.mul(toGoal, fwd)), 6.2);
    };
    const f = s.f;
    switch (s.beh) {
      case 'press':
        tg[f] = t < s.ts ? align : front(0.9);
        break;
      case 'sit':
        tg[f] = s.role === 'PV' ? front(0.7) : align;
        break;
      case 'late':
        tg[f] = t < s.ts ? s.lateSpot : s.role === 'PV' ? front(0.7) : front(0.9);
        break;
      case 'double':
        tg[f] = t < s.ts ? align : front(0.9);
        if (t >= s.ts + 0.3) tg[s.inner] = beside(s.inner, 1.1, 0.6);
        break;
      case 'outhelp':
        tg[f] = align;
        if (t >= s.ts + 0.2) tg[s.outer] = beside(s.outer, 1.2, 0.5);
        break;
    }
    return tg;
  }

  HB.Drill = { generate, BEHAVIORS, POOL, DT, T, CATCH };
})();
