/* app.js — 画面とモードの制御 */
(function () {
  'use strict';
  const HB = window.HB, V = HB.V, M = HB.Model;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pct = M.pct;

  const S = {
    tab: 'guide',
    role: 'LB',
    view: 'half', // コート表示：half（ハーフ）／ full（全体）
    sc: { idx: 0, step: 0, trans: 1, from: null, auto: false, autoT: 0 },
    dr: { d: null, state: 'idle', t: 0, speed: 0.75, guide: false, dec: null, fly: 0, scrub: null, readyT: 0, stats: { n: 0, sum: 0, best: 0 } },
  };
  let court, SCN;
  const TABS = ['guide', 'scenario', 'drill', 'board'];

  // =============================================================== 初期化
  function init() {
    court = new HB.Court($('#court'));
    SCN = HB.SCENARIOS.map(HB.resolveScenario);
    renderRoles();
    document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
    $('#court').addEventListener('click', onCourtClick);
    bindBoardPointer();
    document.querySelectorAll('#view-toggle button').forEach((b) => (b.onclick = () => setView(b.dataset.view)));
    try { const v = localStorage.getItem('hb-view'); if (v === 'full' || v === 'half') S.view = v; } catch (e) { /* ignore */ }
    if (!HB.Board.restore()) HB.Board.load('set60');
    setView(S.view);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', () => { if (S.dr.state === 'result') drawTimeline(); });
    // URLハッシュで初期タブ・ポジション指定（例: #drill/RB）
    applyHash();
    window.addEventListener('hashchange', applyHash);
    requestAnimationFrame(loop);
  }

  /** URLのハッシュを更新（埋め込み表示などで書き換えできない環境では何もしない） */
  function setHash(tab, role) {
    try {
      if (location.protocol === 'about:') return;
      history.replaceState(null, '', '#' + tab + '/' + role);
    } catch (e) { /* 埋め込み・srcdoc環境では無視 */ }
  }

  function applyHash() {
    let tab = '', role = '';
    try { [tab, role] = location.hash.slice(1).split('/'); } catch (e) { /* ignore */ }
    if (role && HB.POSITIONS[role]) S.role = role;
    setTab(TABS.includes(tab) ? tab : S.tab);
  }

  function setTab(tab) {
    S.tab = tab;
    document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    TABS.forEach((t) => ($('#pane-' + t).hidden = t !== tab));
    $('#view-toggle').hidden = tab === 'board';
    if (tab !== 'drill') stopDrill();
    renderRoles();
    renderPane();
    setHash(tab, S.role);
  }

  function setRole(role) {
    if (S.tab === 'drill' && HB.POSITIONS[role].noDrill) return;
    S.role = role;
    stopDrill();
    renderRoles();
    renderPane();
    setHash(S.tab, S.role);
  }

  function renderPane() {
    if (S.tab === 'guide') renderGuide();
    else if (S.tab === 'scenario') renderScenario();
    else if (S.tab === 'drill') renderDrill();
    else renderBoard();
  }

  function renderRoles() {
    const box = $('#roles');
    box.innerHTML = HB.ROLE_ORDER.map((r) => {
      const dis = S.tab === 'drill' && HB.POSITIONS[r].noDrill;
      return `<button class="role ${r === S.role ? 'active' : ''} ${dis ? 'disabled' : ''}" data-role="${r}" ${dis ? 'title="GKのドリルは今後のバージョンで対応予定"' : ''}><b>${r}</b>${HB.ROLE_SHORT[r]}</button>`;
    }).join('');
    box.querySelectorAll('.role').forEach((b) => b.addEventListener('click', () => setRole(b.dataset.role)));
    if (S.tab === 'drill' && HB.POSITIONS[S.role].noDrill) { S.role = 'LB'; renderRoles(); }
  }

  // =============================================================== ① ポジション解説
  function renderGuide() {
    const P = HB.POSITIONS[S.role];
    const li = (a) => '<ul>' + a.map((x) => `<li>${esc(x)}</li>`).join('') + '</ul>';
    $('#pane-guide').innerHTML = `
      <h2>${esc(P.name)}</h2>
      <p class="summary">${esc(P.summary)}</p>
      <div class="card"><dl class="kv"><dt>基本の立ち位置</dt><dd>${esc(P.stand)}</dd></dl></div>
      <h3>👀 見るべきもの</h3>${li(P.watch)}
      <h3>🧭 判断の基準</h3>${li(P.decide)}
      <h3>⏱ タイミング</h3>${li(P.timing)}
      <h3>⚠ よくあるミス</h3>${li(P.mistakes)}
      ${P.hand ? `<p class="hand">利き手：${esc(P.hand)}</p>` : ''}
      <p class="small muted">コート上の黄色い範囲が主な活動エリア、点線は「見るべきDF」です。</p>
      <div class="row">
        <button class="btn" id="go-sc">戦術シナリオで動きを見る →</button>
        ${P.noDrill ? '' : '<button class="btn primary" id="go-drill">このポジションで判断ドリル →</button>'}
      </div>`;
    $('#go-sc').onclick = () => setTab('scenario');
    if ($('#go-drill')) $('#go-drill').onclick = () => setTab('drill');
  }

  function drawGuide() {
    court.drawCourt();
    const P = HB.POSITIONS[S.role];
    const att = HB.BASE.att, def = HB.BASE.def;
    court.ellipse(P.zone.c, P.zone.rx, P.zone.ry, 'rgba(255,224,102,0.22)');
    const me = S.role === 'GK' ? HB.gkPos(att.CB) : att[S.role];
    P.watchDef.forEach((i) => court.line(me, def[i], { color: '#ffe066', width: 0.07, dash: [0.25, 0.2], alpha: 0.9 }));
    if (S.role === 'GK') {
      // ボールから両ポストへの線と二等分線
      court.line(att.CB, HB.GEO.PL, { color: '#ffe066', width: 0.05, dash: [0.2, 0.2] });
      court.line(att.CB, HB.GEO.PR, { color: '#ffe066', width: 0.05, dash: [0.2, 0.2] });
      court.line(att.CB, HB.GEO.GC, { color: '#ffe066', width: 0.06, alpha: 0.7 });
    }
    drawPlayers({ att, def, holder: 'CB', highlight: S.role });
  }

  // =============================================================== ② 戦術シナリオ
  function renderScenario() {
    const sc = SCN[S.sc.idx];
    const st = sc.steps[S.sc.step];
    const role = S.role;
    const tip = (st.tips && st.tips[role]) || sc.roleTips[role] || '';
    const others = HB.ROLE_ORDER.filter((r) => r !== role).map((r) => {
      const t = (st.tips && st.tips[r]) || sc.roleTips[r];
      return t ? `<li><b>${r}</b>（${HB.ROLE_SHORT[r]}）：${esc(t)}</li>` : '';
    }).join('');
    $('#pane-scenario').innerHTML = `
      <div class="sc-list">${SCN.map((s, i) => `<button class="sc-item ${i === S.sc.idx ? 'active' : ''}" data-i="${i}">${i + 1}. ${esc(s.title)}<small>${esc(s.summary)}</small></button>`).join('')}</div>
      <div class="card" style="margin-top:12px">
        <div class="step-head"><h3 style="margin:0">${esc(st.title)}</h3><span class="step-no">STEP ${S.sc.step + 1}/${sc.steps.length}</span></div>
        <div class="dots">${sc.steps.map((_, i) => `<i class="${i <= S.sc.step ? 'on' : ''}"></i>`).join('')}</div>
        <p style="margin:6px 0">${esc(st.text)}</p>
        ${tip ? `<div class="tip"><span class="badge">${role}</span>${esc(tip)}</div>` : ''}
        <details><summary>他のポジションの動き</summary><ul class="others">${others}</ul></details>
      </div>
      <div class="row">
        <button class="btn" id="sc-reset" title="最初から">⟲</button>
        <button class="btn" id="sc-prev" ${S.sc.step === 0 ? 'disabled' : ''}>◀ 戻る</button>
        <button class="btn primary" id="sc-next" ${S.sc.step >= sc.steps.length - 1 ? 'disabled' : ''}>次へ ▶</button>
        <button class="btn" id="sc-auto">${S.sc.auto ? '⏸ 停止' : '▶▶ 自動再生'}</button>
      </div>
      <p class="small muted">キー操作：<kbd>←</kbd><kbd>→</kbd> でステップ移動。上のポジションを切り替えると、そのポジション目線のポイントが表示されます。</p>`;
    document.querySelectorAll('.sc-item').forEach((b) => (b.onclick = () => { S.sc.idx = +b.dataset.i; S.sc.auto = false; gotoStep(0, true); }));
    $('#sc-reset').onclick = () => gotoStep(0, true);
    $('#sc-prev').onclick = () => gotoStep(S.sc.step - 1);
    $('#sc-next').onclick = () => gotoStep(S.sc.step + 1);
    $('#sc-auto').onclick = () => {
      S.sc.auto = !S.sc.auto;
      S.sc.autoT = 0;
      if (S.sc.auto && S.sc.step >= SCN[S.sc.idx].steps.length - 1) gotoStep(0, true);
      renderScenario();
    };
  }

  function gotoStep(n, jump) {
    const sc = SCN[S.sc.idx];
    if (n < 0 || n >= sc.steps.length) return;
    S.sc.from = jump ? null : snapshotScenario();
    S.sc.step = n;
    S.sc.trans = jump ? 1 : 0;
    S.sc.autoT = 0;
    renderScenario();
  }

  /** 現在表示中の配置（遷移途中でも） */
  function snapshotScenario() {
    const st = SCN[S.sc.idx].steps[S.sc.step];
    const cur = currentScenarioPose();
    return { att: cur.att, def: cur.def, ball: cur.ball, holder: st.holder };
  }

  function currentScenarioPose() {
    const sc = SCN[S.sc.idx];
    const st = sc.steps[S.sc.step];
    const from = S.sc.from;
    const e = HB.ease(Math.min(1, S.sc.trans));
    let att = st.att, def = st.def;
    if (from) {
      att = {};
      for (const k of HB.ATT_ROLES) att[k] = V.lerp(from.att[k], st.att[k], e);
      def = st.def.map((d, i) => V.lerp(from.def[i], d, e));
    }
    const holderPos = { x: att[st.holder].x + 0.38, y: att[st.holder].y - 0.38 };
    let ball = holderPos;
    if (st.shot) {
      const goal = { x: att[st.holder].x < 10 ? 9.2 : 10.8, y: -0.5 };
      ball = V.lerp(holderPos, goal, from ? e : 1);
    } else if (from && from.holder !== st.holder) {
      ball = V.lerp(from.ball, holderPos, e);
    }
    return { att, def, ball };
  }

  function drawScenario(dt) {
    const sc = SCN[S.sc.idx];
    const st = sc.steps[S.sc.step];
    if (S.sc.trans < 1) S.sc.trans = Math.min(1, S.sc.trans + dt / 1.3);
    if (S.sc.auto && S.sc.trans >= 1) {
      S.sc.autoT += dt;
      if (S.sc.autoT > 3.2) {
        if (S.sc.step < sc.steps.length - 1) gotoStep(S.sc.step + 1);
        else { S.sc.auto = false; renderScenario(); }
      }
    }
    court.drawCourt();
    const pose = currentScenarioPose();
    const prev = S.sc.step > 0 ? sc.steps[S.sc.step - 1] : null;
    // 移動の軌跡
    if (prev) {
      for (const k of HB.ATT_ROLES) {
        if (V.dist(prev.att[k], st.att[k]) > 0.3) court.arrow(prev.att[k], st.att[k], { color: k === S.role ? '#ffe066' : '#ffb4a8', width: 0.07, dash: [0.25, 0.18], alpha: 0.75, head: 0.35 });
      }
      st.def.forEach((d, i) => {
        if (V.dist(prev.def[i], d) > 0.3) court.arrow(prev.def[i], d, { color: '#cfd8e3', width: 0.06, dash: [0.2, 0.18], alpha: 0.6, head: 0.3 });
      });
      if (prev.holder !== st.holder) court.line(prev.att[prev.holder], st.att[st.holder], { color: '#ffd43b', width: 0.06, dash: [0.12, 0.14], alpha: 0.8 });
    }
    if (st.shot && S.sc.trans >= 1) {
      court.line(st.att[st.holder], { x: st.att[st.holder].x < 10 ? 9.2 : 10.8, y: -0.5 }, { color: '#ffd43b', width: 0.07, dash: [0.12, 0.14] });
    }
    drawPlayers({ att: pose.att, def: pose.def, holder: null, highlight: S.role, ball: pose.ball });
    caption(`${sc.title} — STEP ${S.sc.step + 1}`, 0.5);
  }

  // =============================================================== ③ 判断ドリル
  function renderDrill() {
    const P = HB.POSITIONS[S.role];
    const dr = S.dr;
    const holder = S.role;
    const mates = HB.ATT_ROLES.filter((r) => r !== holder);
    const running = dr.state === 'running';
    $('#pane-drill').innerHTML = `
      <h2>判断ドリル：${esc(P.name)}</h2>
      <p class="small muted" style="margin:0 0 6px">あなたはボールを受けた<strong style="color:#ffe066">${holder}</strong>。DFの動きを見て、<b>シュート／突破／パス</b>を判断します。持てる時間は${HB.Drill.T}秒（ボール保持は3秒・3歩が目安）。</p>
      <div class="row">
        <label>速度 <select id="dr-speed">
          ${[[0.5, 'ゆっくり 0.5×'], [0.75, 'ふつう 0.75×'], [1, '実戦 1.0×']].map(([v, l]) => `<option value="${v}" ${v === dr.speed ? 'selected' : ''}>${l}</option>`).join('')}
        </select></label>
        <label><input type="checkbox" id="dr-guide" ${dr.guide ? 'checked' : ''}/> ガイド表示（期待度をリアルタイム表示）</label>
      </div>
      <button class="btn primary wide" id="dr-start">${dr.state === 'idle' ? 'スタート' : '新しい状況でスタート'} <kbd>Space</kbd></button>
      <div class="actions">
        <button class="act shot" data-k="shot" ${running ? '' : 'disabled'}>🎯 シュート<small>キー S／ゴールをクリック</small></button>
        <button class="act drive" data-k="drive" ${running ? '' : 'disabled'}>⚡ 突破<small>キー D／自分をクリック</small></button>
        <div class="pass-row">${mates.map((r, i) => `<button class="act" data-k="pass:${r}" ${running ? '' : 'disabled'}>${r}<small>パス ${i + 1}</small></button>`).join('')}</div>
      </div>
      <div id="dr-result">${dr.state === 'idle' ? introHtml() : ''}</div>
      <div class="stats" id="dr-stats">${statsText()}</div>`;
    $('#dr-speed').onchange = (e) => (dr.speed = +e.target.value);
    $('#dr-guide').onchange = (e) => (dr.guide = e.target.checked);
    $('#dr-start').onclick = () => startDrill(false);
    document.querySelectorAll('.act').forEach((b) => (b.onclick = () => decide(b.dataset.k)));
    if (dr.state === 'result') renderResult();
  }

  function introHtml() {
    return `<div class="hintbox">
      <b>遊び方</b><br>
      ① スタートを押すと、パスを受けた瞬間から状況が動きます。<br>
      ② DFは毎回ちがう動き（前に出る・待つ・遅れる・2人で来る…）をします。<br>
      ③ ボタン／コートのクリック／キーで判断。<b>何を選んだか</b>と<b>いつ選んだか</b>の両方が評価されます。<br>
      ④ 結果画面のスライダーで時間を戻し、各選択肢の期待度がどう変化したかを確認できます。
    </div>`;
  }

  function statsText() {
    const st = S.dr.stats;
    if (!st.n) return '';
    return `これまで ${st.n}回 ／ 平均判断スコア ${Math.round((st.sum / st.n) * 100)}点 ／ ベスト判断 ${st.best}回`;
  }

  function startDrill(same) {
    const dr = S.dr;
    const seed = same && dr.d ? dr.d.seed : Math.floor(Math.random() * 1e9);
    dr.d = HB.Drill.generate(S.role, seed);
    dr.state = 'ready';
    dr.readyT = 0;
    dr.t = 0;
    dr.dec = null;
    dr.scrub = null;
    renderDrill();
    $('#timer').hidden = false;
  }

  function stopDrill() {
    const dr = S.dr;
    dr.state = 'idle';
    dr.d = null;
    dr.dec = null;
    $('#timer').hidden = true;
    $('#court-msg').hidden = true;
  }

  function frameIdx(t) {
    const d = S.dr.d;
    return Math.min(d.frames.length - 1, Math.max(0, Math.round(t / d.dt)));
  }

  function decide(key) {
    const dr = S.dr;
    if (dr.state !== 'running') return;
    if (dr.t < HB.Drill.CATCH) return; // まだボールをキャッチしていない
    const idx = frameIdx(dr.t);
    const ev = dr.d.evals[idx];
    const opt = ev.map[key];
    if (!opt) return;
    dr.dec = { key, idx, t: idx * dr.d.dt, opt, best: ev.best };
    dr.state = 'flying';
    dr.fly = 0;
    document.querySelectorAll('.act').forEach((b) => (b.disabled = true));
  }

  function timeout() {
    const dr = S.dr;
    dr.dec = { key: null, idx: dr.d.frames.length - 1, t: dr.d.T, opt: null, best: dr.d.evals[dr.d.frames.length - 1].best };
    dr.state = 'result';
    finishDrill();
  }

  function finishDrill() {
    const dr = S.dr;
    dr.state = 'result';
    dr.scrub = dr.dec.idx;
    const ratio = dr.dec.opt ? dr.dec.opt.value / Math.max(0.01, dr.dec.best.value) : 0;
    dr.stats.n++;
    dr.stats.sum += Math.min(1, ratio);
    if (ratio >= 0.92) dr.stats.best++;
    renderDrill();
  }

  function grade(ratio) {
    if (ratio >= 0.92) return { cls: 'r-best', txt: '◎ ベスト判断' };
    if (ratio >= 0.75) return { cls: 'r-good', txt: '○ 良い判断' };
    if (ratio >= 0.5) return { cls: 'r-mid', txt: '△ もう一歩' };
    return { cls: 'r-bad', txt: '× 判断ミス' };
  }
  const tGrade = (r) => (r >= 0.85 ? '◎' : r >= 0.65 ? '○' : r >= 0.45 ? '△' : '×');

  function renderResult() {
    const dr = S.dr, d = dr.d, dec = dr.dec;
    const box = $('#dr-result');
    const gb = d.gBest;
    const gbT = (gb.idx * d.dt).toFixed(2);
    let html = '';
    if (!dec.opt) {
      html += `<div class="rating r-bad">× 時間切れ</div>
        <p>判断が遅れるとDFが整い、攻撃のチャンスが消えます（審判にパッシブプレーを取られることも）。</p>
        <p class="hintbox">このドリルのベストは <b>${gbT}秒</b> に「${esc(gb.opt.label)}」（期待度 ${pct(gb.value)}）でした。</p>`;
    } else {
      const ratio = dec.opt.value / Math.max(0.01, dec.best.value);
      const g = grade(ratio);
      const tr = dec.opt.value / Math.max(0.01, gb.value);
      html += `<div class="grade-row"><span class="rating ${g.cls}">${g.txt}</span>
        <span class="g">選択 ${Math.round(Math.min(1, ratio) * 100)}点</span><span class="g">タイミング ${tGrade(tr)}</span></div>
        <dl class="kv card">
          <dt>あなたの選択</dt><dd><b>${esc(dec.opt.label)}</b>（${dec.t.toFixed(2)}秒）期待度 ${pct(dec.opt.value)}</dd>
          <dt>その瞬間の最適</dt><dd>${dec.best.key === dec.opt.key ? '同じ（ベスト！）' : `<b>${esc(dec.best.label)}</b> 期待度 ${pct(dec.best.value)}`}</dd>
          <dt>全体のベスト</dt><dd>${gbT}秒に「${esc(gb.opt.label)}」 ${pct(gb.value)}</dd>
        </dl>`;
      html += `<h4>あなたの選択の根拠</h4><ul class="reason">${M.explain(dec.opt).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
      if (dec.best.key !== dec.opt.key) {
        html += `<h4>最適だった「${esc(dec.best.label)}」</h4><ul class="reason">${M.explain(dec.best).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
      }
      html += `<p class="hintbox">${esc(timingMessage())}</p>`;
    }
    html += `<h4>DFの動き（種明かし）</h4><p style="margin:0"><b>${esc(d.behName)}</b><br><span class="small">${esc(d.behHint)}</span></p>
      <h4>タイミングの振り返り</h4>
      <div class="timeline-wrap"><canvas id="tl"></canvas>
        <div class="tl-legend"><span><i style="background:#8aa0b8"></i>その時点の最適</span><span><i style="background:#ff8a3d"></i>あなたの選択肢</span><span><i style="background:#fff"></i>判断した時刻</span><span><i style="background:#4fc3f7"></i>表示中の時刻</span></div>
      </div>
      <input type="range" id="scrub" min="0" max="${d.frames.length - 1}" value="${dr.scrub}" />
      <p class="small muted" id="scrub-info"></p>
      <div class="row"><button class="btn" id="dr-same">同じ状況でもう一度</button><button class="btn primary" id="dr-next">次の状況へ ▶</button></div>`;
    box.innerHTML = html;
    $('#scrub').oninput = (e) => { dr.scrub = +e.target.value; drawTimeline(); updateScrubInfo(); };
    $('#dr-same').onclick = () => startDrill(true);
    $('#dr-next').onclick = () => startDrill(false);
    drawTimeline();
    updateScrubInfo();
  }

  function timingMessage() {
    const dr = S.dr, d = dr.d, dec = dr.dec;
    const series = d.evals.map((ev) => ev.map[dec.key].value);
    const c0 = Math.round(HB.Drill.CATCH / d.dt);
    let bi = c0;
    for (let i = c0; i < series.length; i++) if (series[i] > series[bi] + 1e-9) bi = i;
    const bestT = bi * d.dt;
    const diff = bestT - dec.t;
    if (series[dec.idx] >= series[bi] * 0.9) return `「${dec.opt.label}」のタイミングはほぼベスト（最大 ${pct(series[bi])}）。`;
    if (diff > 0) return `「${dec.opt.label}」は少し早すぎ。あと${diff.toFixed(1)}秒待つと期待度が ${pct(series[bi])} まで上がった（DFが動ききるのを待つ）。`;
    return `「${dec.opt.label}」は遅すぎ。${(-diff).toFixed(1)}秒早ければ期待度 ${pct(series[bi])} だった（DFが準備する前に）。`;
  }

  function updateScrubInfo() {
    const dr = S.dr, d = dr.d;
    const ev = d.evals[dr.scrub];
    const top = ev.opts.slice().sort((a, b) => b.value - a.value).slice(0, 3);
    $('#scrub-info').textContent = `${(dr.scrub * d.dt).toFixed(2)}秒時点の上位：` + top.map((o) => `${o.label} ${pct(o.value)}`).join(' ／ ');
  }

  function drawTimeline() {
    const cv = $('#tl');
    if (!cv) return;
    const dr = S.dr, d = dr.d;
    const dpr = window.devicePixelRatio || 1;
    const W = cv.clientWidth, H = cv.clientHeight;
    cv.width = W * dpr;
    cv.height = H * dpr;
    const ctx = cv.getContext('2d');
    ctx.scale(dpr, dpr);
    const pad = { l: 30, r: 8, t: 8, b: 18 };
    const N = d.frames.length;
    const best = d.evals.map((e) => e.best.value);
    const mine = dr.dec.key ? d.evals.map((e) => e.map[dr.dec.key].value) : null;
    const vmax = Math.max(0.5, ...best) * 1.1;
    const X = (i) => pad.l + (i / (N - 1)) * (W - pad.l - pad.r);
    const Y = (v) => H - pad.b - (v / vmax) * (H - pad.t - pad.b);
    ctx.font = '10px system-ui, sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.strokeStyle = '#2c3a4b';
    ctx.lineWidth = 1;
    for (let v = 0; v <= vmax; v += 0.2) {
      ctx.beginPath(); ctx.moveTo(pad.l, Y(v)); ctx.lineTo(W - pad.r, Y(v)); ctx.stroke();
      ctx.fillText(Math.round(v * 100) + '%', 2, Y(v) + 3);
    }
    for (let s = 0; s <= d.T; s += 1) ctx.fillText(s + 's', X(s / d.dt) - 6, H - 4);
    // キャッチ前
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fillRect(pad.l, pad.t, X(HB.Drill.CATCH / d.dt) - pad.l, H - pad.t - pad.b);
    const plot = (arr, color, w, dash) => {
      ctx.strokeStyle = color; ctx.lineWidth = w; ctx.setLineDash(dash || []);
      ctx.beginPath();
      arr.forEach((v, i) => (i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v))));
      ctx.stroke(); ctx.setLineDash([]);
    };
    plot(best, '#8aa0b8', 1.5, [4, 3]);
    if (mine) plot(mine, '#ff8a3d', 2.2);
    // 判断時刻
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(X(dr.dec.idx), pad.t); ctx.lineTo(X(dr.dec.idx), H - pad.b); ctx.stroke();
    // 表示中
    ctx.strokeStyle = '#4fc3f7'; ctx.lineWidth = 1.5; ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(X(dr.scrub), pad.t); ctx.lineTo(X(dr.scrub), H - pad.b); ctx.stroke(); ctx.setLineDash([]);
    // 全体ベスト
    ctx.fillStyle = '#3ddc84';
    ctx.beginPath(); ctx.arc(X(d.gBest.idx), Y(d.gBest.value), 4, 0, Math.PI * 2); ctx.fill();
  }

  function onCourtClick(e) {
    if (S.tab !== 'drill' || S.dr.state !== 'running') return;
    const w = court.toWorld(e.clientX, e.clientY);
    const fr = S.dr.d.frames[frameIdx(S.dr.t)];
    const me = fr.att[S.role];
    if (w.y < 1.6 && w.x > 7.5 && w.x < 12.5) return decide('shot');
    if (V.dist(w, me) < 0.9) return decide('drive');
    let best = null, bd = 1.2;
    for (const r of HB.ATT_ROLES) {
      if (r === S.role) continue;
      const dd = V.dist(w, fr.att[r]);
      if (dd < bd) { bd = dd; best = r; }
    }
    if (best) decide('pass:' + best);
  }

  function onKey(e) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) {
      if (e.target.type !== 'checkbox' && e.target.type !== 'range') return;
    }
    if (S.tab === 'scenario') {
      if (e.key === 'ArrowRight') gotoStep(S.sc.step + 1);
      if (e.key === 'ArrowLeft') gotoStep(S.sc.step - 1);
      return;
    }
    if (S.tab !== 'drill') return;
    const k = e.key.toLowerCase();
    if ((k === ' ' || k === 'enter') && e.target && e.target.tagName === 'BUTTON') return; // ボタン自身のクリックに任せる
    if (k === ' ' || k === 'enter') {
      e.preventDefault();
      if (S.dr.state === 'idle' || S.dr.state === 'result') startDrill(false);
      return;
    }
    if (S.dr.state !== 'running') return;
    if (k === 's') decide('shot');
    else if (k === 'd') decide('drive');
    else if (/^[1-5]$/.test(k)) {
      const mates = HB.ATT_ROLES.filter((r) => r !== S.role);
      decide('pass:' + mates[+k - 1]);
    }
  }

  function updateDrill(dt) {
    const dr = S.dr;
    const msg = $('#court-msg');
    if (dr.state === 'ready') {
      dr.readyT += dt;
      msg.hidden = false;
      msg.innerHTML = `<span class="big">${dr.readyT < 0.6 ? 'READY' : 'GO!'}</span>あなたは <span style="color:#ffe066">${S.role}</span>`;
      if (dr.readyT > 1.0) {
        dr.state = 'running';
        msg.hidden = true;
        document.querySelectorAll('.act').forEach((b) => (b.disabled = false));
      }
    } else if (dr.state === 'running') {
      dr.t += dt * dr.speed;
      if (dr.t >= dr.d.T) timeout();
    } else if (dr.state === 'flying') {
      dr.fly += dt / 0.55;
      if (dr.fly >= 1) finishDrill();
    }
    if (dr.state === 'idle') {
      msg.hidden = false;
      msg.innerHTML = HB.POSITIONS[S.role].noDrill ? 'GKのドリルは今後のバージョンで対応予定です' : `「スタート」で判断ドリル開始<br><span class="small muted">あなたは ${HB.ROLE_SHORT[S.role]}（${S.role}）</span>`;
    }
    // タイマー
    if (dr.d) {
      const remain = Math.max(0, dr.d.T - (dr.state === 'running' ? dr.t : dr.dec ? dr.dec.t : 0));
      $('#timer-fill').style.width = (remain / dr.d.T) * 100 + '%';
      $('#timer-text').textContent = dr.state === 'result' ? `判断 ${dr.dec.t.toFixed(2)}秒` : `残り ${remain.toFixed(1)} 秒`;
    }
  }

  function drawDrill() {
    court.drawCourt();
    const dr = S.dr;
    if (!dr.d) {
      drawPlayers({ att: HB.BASE.att, def: HB.BASE.def, holder: S.role === 'GK' ? 'CB' : S.role, highlight: S.role });
      return;
    }
    const d = dr.d;
    let idx;
    if (dr.state === 'running') idx = frameIdx(dr.t);
    else if (dr.state === 'result') idx = dr.scrub;
    else if (dr.state === 'flying') idx = dr.dec.idx;
    else idx = 0;
    const fr = d.frames[idx];
    const ev = d.evals[idx];
    const showGuide = (dr.guide && dr.state === 'running') || dr.state === 'result';
    const chosenKey = dr.state === 'result' && dr.dec && dr.dec.key && idx === dr.dec.idx ? dr.dec.key : null;
    if (showGuide) drawOptions(fr, ev, chosenKey, 'lines');

    // ボール
    let ball = null;
    const me = fr.att[S.role];
    if (dr.state === 'flying' && dr.dec.opt) {
      const o = dr.dec.opt;
      const start = { x: me.x + 0.38, y: me.y - 0.38 };
      let target;
      if (o.type === 'shot') target = { x: me.x < 10 ? 9.3 : 10.7, y: -0.5 };
      else if (o.type === 'drive') target = { x: o.d.end.x + 0.38, y: o.d.end.y - 0.38 };
      else target = { x: fr.att[o.to].x + 0.38, y: fr.att[o.to].y - 0.38 };
      ball = V.lerp(start, target, HB.ease(Math.min(1, dr.fly)));
      court.line(start, target, { color: '#ffd43b', width: 0.05, dash: [0.12, 0.14], alpha: 0.7 });
    } else if (dr.state === 'running' && dr.t < HB.Drill.CATCH) {
      // パスが届くところ
      const from = S.role === 'CB' ? fr.att.LB : S.role === 'LW' ? fr.att.LB : S.role === 'RW' ? fr.att.RB : fr.att.CB;
      ball = V.lerp({ x: from.x + 0.38, y: from.y - 0.38 }, { x: me.x + 0.38, y: me.y - 0.38 }, dr.t / HB.Drill.CATCH);
    }
    drawPlayers({ att: fr.att, def: fr.def, gk: fr.gk, holder: ball ? null : S.role, highlight: S.role, ball });
    if (showGuide) drawOptions(fr, ev, chosenKey, 'labels');
    if (dr.state === 'result') caption(`${(idx * d.dt).toFixed(2)}秒時点 — 線の色と％は各選択肢の得点期待度`, 0.42);
  }

  /** 各選択肢の期待度をコート上に表示 */
  function drawOptions(fr, ev, chosenKey, layer) {
    const L = layer === 'lines', T = layer === 'labels';
    const me = fr.att[fr.holder];
    const bestKey = ev.best.key;
    for (const o of ev.opts) {
      const isBest = o.key === bestKey;
      const isChosen = o.key === chosenKey;
      const col = HB.valueColor(o.value);
      const w = isBest ? 0.16 : 0.08;
      if (o.type === 'pass') {
        const to = fr.att[o.to];
        if (L && isChosen) court.line(me, to, { color: '#fff', width: w + 0.1, alpha: 0.9 });
        if (L) court.line(me, to, { color: col, width: w, alpha: isBest ? 1 : 0.75 });
        const mid = V.lerp(me, to, 0.55);
        if (T) court.text(mid, pct(o.value), { size: 0.36, bg: 'rgba(10,16,24,0.75)', color: col });
      } else if (o.type === 'shot') {
        if (L) court.poly([me, { x: 8.6, y: 0 }, { x: 11.4, y: 0 }], HB.valueColor(o.value, isBest ? 0.35 : 0.18));
        if (L && isChosen) court.line(me, HB.GEO.GC, { color: '#fff', width: 0.12, alpha: 0.8 });
        if (T) court.text(court.mode === 'full' ? { x: 14.6, y: 1.2 } : { x: 10, y: -1.35 }, `シュート ${pct(o.value)}`, { size: 0.38, bg: 'rgba(10,16,24,0.8)', color: col });
      } else if (o.type === 'drive') {
        if (L && isChosen) court.line(me, o.d.end, { color: '#fff', width: 0.2, alpha: 0.8 });
        if (L) court.arrow(me, o.d.end, { color: col, width: isBest ? 0.14 : 0.08, dash: [0.18, 0.12], head: 0.4 });
        if (T) court.text(V.lerp(me, o.d.end, 0.6), `突破 ${pct(o.value)}`, { size: 0.34, bg: 'rgba(10,16,24,0.75)', color: col });
      }
      if (T && isBest) {
        const p = o.type === 'pass' ? fr.att[o.to] : o.type === 'drive' ? o.d.end : court.mode === 'full' ? { x: 16.4, y: 1.2 } : { x: 12.6, y: -1.35 };
        court.text({ x: p.x, y: p.y + (o.type === 'shot' ? 0 : 0.95) }, '★最適', { size: 0.36, bg: '#3ddc84', color: '#06200f' });
      }
    }
  }

  // =============================================================== ④ 作戦ボード
  function renderBoard() {
    const B = HB.Board.state;
    const tools = [['move', '✋ 動かす'], ['run', '✏ 動き（実線）'], ['pass', '┅ パス（点線）']];
    const colors = [['#ffffff', '白'], ['#ffd43b', '黄'], ['#ff6b5b', '赤'], ['#9fd8ff', '水色']];
    $('#pane-board').innerHTML = `
      <h2>作戦ボード（全面コート）</h2>
      <p class="small muted" style="margin:0 0 8px">コート全体を見渡しながら、マグネットのように選手とボールを動かせます。赤チームが右のゴールを攻めます。</p>
      <h3>ツール</h3>
      <div class="row">${tools.map(([k, l]) => `<button class="btn ${B.tool === k ? 'primary' : ''}" data-tool="${k}">${l}</button>`).join('')}</div>
      <div class="row">線の色 ${colors.map(([c, l]) => `<button class="swatch ${B.color === c ? 'on' : ''}" data-color="${c}" style="background:${c}" title="${l}"></button>`).join('')}
        <button class="btn" id="bd-undo">↶ 1本戻す</button><button class="btn" id="bd-clear">線を全部消す</button></div>
      <h3>配置を呼び出す</h3>
      <div class="preset-grid">${Object.entries(HB.Board.PRESETS).map(([k, p]) => `<button class="sc-item ${B.preset === k ? 'active' : ''}" data-preset="${k}">${esc(p.name)}<small>${esc(p.desc)}</small></button>`).join('')}</div>
      <h3>戦術シナリオを全体で見る</h3>
      <div class="row">
        <select id="bd-sc">${SCN.map((sc, i) => `<option value="${i}" ${i === S.sc.idx ? 'selected' : ''}>${i + 1}. ${esc(sc.title)}</option>`).join('')}</select>
        <select id="bd-step"></select>
        <button class="btn" id="bd-load">読み込む</button>
      </div>
      <h3>保存</h3>
      <div class="row"><button class="btn" id="bd-png">📷 画像として保存（PNG）</button></div>
      <p class="small muted">配置と線はこのブラウザに自動保存されます。上のポジションを選ぶと、その選手が黄色く光ります。</p>`;
    document.querySelectorAll('[data-tool]').forEach((b) => (b.onclick = () => { B.tool = b.dataset.tool; renderBoard(); }));
    document.querySelectorAll('[data-color]').forEach((b) => (b.onclick = () => { B.color = b.dataset.color; if (B.tool === 'move') B.tool = 'run'; renderBoard(); }));
    document.querySelectorAll('[data-preset]').forEach((b) => (b.onclick = () => { HB.Board.load(b.dataset.preset); renderBoard(); }));
    $('#bd-undo').onclick = () => { B.paths.pop(); HB.Board.save(); };
    $('#bd-clear').onclick = () => { B.paths = []; HB.Board.save(); };
    const fillSteps = () => {
      const sc = SCN[+$('#bd-sc').value];
      $('#bd-step').innerHTML = sc.steps.map((st, i) => `<option value="${i}">STEP ${i + 1}：${esc(st.title)}</option>`).join('');
    };
    $('#bd-sc').onchange = fillSteps;
    fillSteps();
    $('#bd-load').onclick = () => { HB.Board.loadScenario(SCN[+$('#bd-sc').value], +$('#bd-step').value); renderBoard(); };
    $('#bd-png').onclick = () => {
      try {
        const a = document.createElement('a');
        a.href = $('#court').toDataURL('image/png');
        a.download = 'handball-board.png';
        a.click();
      } catch (e) { alert('この環境では画像を保存できません。GitHub Pages で開いたページから保存してください。'); }
    };
  }

  function bindBoardPointer() {
    const cv = $('#court');
    const pos = (e) => court.toWorld(e.clientX, e.clientY);
    cv.addEventListener('pointerdown', (e) => {
      if (S.tab !== 'board') return;
      if (HB.Board.pointerDown(court, pos(e))) { cv.setPointerCapture(e.pointerId); e.preventDefault(); }
    });
    cv.addEventListener('pointermove', (e) => {
      if (S.tab !== 'board') return;
      HB.Board.pointerMove(court, pos(e));
      if (HB.Board.state.tool === 'move' && !HB.Board.state.drag) {
        const w = pos(e);
        const hit = HB.Board.state.pieces.some((p) => V.dist(w, p) < 0.65 * court.k) || V.dist(w, HB.Board.state.ball) < 0.45 * court.k;
        cv.style.cursor = hit ? 'grab' : 'default';
      } else cv.style.cursor = HB.Board.state.tool === 'move' ? 'grabbing' : 'crosshair';
    });
    const up = () => { if (S.tab === 'board') HB.Board.pointerUp(); };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
  }

  function setView(v) {
    S.view = v;
    try { localStorage.setItem('hb-view', v); } catch (e) { /* ignore */ }
    document.querySelectorAll('#view-toggle button').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
  }

  /** コート下部（全体表示では上部）に説明文 */
  function caption(str, size) {
    if (court.mode === 'full') court.label({ x: 20, y: -0.62 }, str, { size: size * 0.9, bg: 'rgba(10,16,24,0.8)' });
    else court.label({ x: 10, y: 15.0 }, str, { size, bg: 'rgba(10,16,24,0.75)' });
  }

  // =============================================================== 共通描画
  function drawPlayers({ att, def, gk, holder, highlight, ball }) {
    def.forEach((p, i) => court.player(p, String(i + 1), 'def'));
    const ballPos = ball || (holder ? att[holder] : null);
    court.player(gk || HB.gkPos(ballPos || att.CB), 'GK', 'gk', { highlight: highlight === 'GK' });
    if (court.mapHalf) court.player({ x: 10, y: 38.6 }, 'GK', 'gk', { dim: true }); // 全体表示：味方GK
    for (const k of HB.ATT_ROLES) court.player(att[k], k, 'att', { highlight: highlight === k });
    if (ball) court.ball(ball, false);
    else if (holder) court.ball(att[holder]);
  }

  let last = 0;
  function loop(ts) {
    const dt = last ? Math.min(0.05, (ts - last) / 1000) : 0;
    last = ts;
    if (S.tab === 'board') court.setView('full', false);
    else court.setView(S.view, true);
    if (S.tab === 'guide') { $('#court-msg').hidden = true; drawGuide(); }
    else if (S.tab === 'scenario') { $('#court-msg').hidden = true; drawScenario(dt); }
    else if (S.tab === 'drill') { updateDrill(dt); drawDrill(); }
    else { $('#court-msg').hidden = true; $('#timer').hidden = true; HB.Board.draw(court, S.role); }
    requestAnimationFrame(loop);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
