// BotArena screen renderers, leaderboard and version-comparison computations, and WebAudio blips.

import {
  ORDERS_PER_LEG, START_CAPACITY, TIE_PRIORITY_LABEL,
  explainStep, logHash, runDuel, scoreLegs, verifyLog,
} from './engine.js';
import { listBots, BOT_DEFINITIONS } from './bots.js';

let audioContext = null;

export function blip(kind, enabled = true) {
  if (!enabled) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    audioContext ??= new Ctx();
    if (audioContext.state === 'suspended') audioContext.resume();
    const tones = { bid: [520, 0.05], win: [740, 0.08], pass: [260, 0.05], end: [880, 0.16], tick: [420, 0.025] };
    const [freq, dur] = tones[kind] ?? tones.tick;
    const osc = audioContext.createOscillator();
    const gain = audioContext.createGain();
    osc.type = kind === 'end' ? 'triangle' : 'square';
    osc.frequency.setValueAtTime(freq, audioContext.currentTime);
    gain.gain.setValueAtTime(0.028, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + dur);
    osc.connect(gain).connect(audioContext.destination);
    osc.start();
    osc.stop(audioContext.currentTime + dur);
  } catch { /* audio is optional */ }
}

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

export function renderBotOptions(selected) {
  return listBots().map((name) => {
    const def = BOT_DEFINITIONS.find((d) => d.name === name);
    return `<option value="${esc(name)}"${name === selected ? ' selected' : ''}>${esc(name)}${def ? ` — ${esc(def.tagline)}` : ' — custom'}</option>`;
  }).join('');
}

export function renderTelemetry(log, extra = '') {
  return `<section class="telemetry" aria-label="Deterministic duel identity">
    <div class="telemetry-item"><span class="telemetry-label">SEED</span><strong class="telemetry-value seed">${esc(log.seed)}</strong></div>
    <div class="telemetry-item"><span class="telemetry-label">LOG HASH</span><strong class="telemetry-value hash">${esc(log.hash)}</strong></div>
    <div class="telemetry-meta">${extra || `TIE-BREAK: ${esc(TIE_PRIORITY_LABEL.toUpperCase())}<br>30 ORDERS x 2 LEGS · FNV-1a 64`}</div>
  </section>`;
}

function resolvedTotals(log, cursor) {
  if (cursor <= 0) return { A: 0, B: 0 };
  return log.steps[Math.min(cursor, log.steps.length) - 1].totalsAfter;
}

function seatCapacity(log, cursor, seat) {
  if (cursor <= 0) return START_CAPACITY;
  return log.steps[Math.min(cursor, log.steps.length) - 1].capacityAfter[seat];
}

function bidMarkup(step, seat, name) {
  const bid = step ? step.bids[seat] : null;
  const validity = step ? step.validity[seat] : '';
  const label = bid === null ? (validity === 'pass' ? 'PASS' : 'INVALID') : String(bid);
  const won = step && step.winner === seat;
  const note = bid === null
    ? (validity === 'insufficient-capacity' ? 'Not enough units' : validity === 'pass' ? 'Voluntary pass' : 'Rule violation')
    : won ? `WINS · +${step.points[seat]} pts` : 'Outbid';
  return `<div class="bid-card${won ? ' won' : ''}">
    <div><div class="side">${esc(name)} · SEAT ${seat}</div><div class="bid-num ${bid === null ? 'dim' : won ? 'green' : ''}">${label}</div></div>
    <div class="verdict">${esc(note)}<br><span class="dim">CAP ${step ? step.capacityBefore[seat] : START_CAPACITY} → ${step ? step.capacityAfter[seat] : START_CAPACITY}</span></div>
  </div>`;
}

export function renderStepsTable(steps, currentStepIndex, compact = false) {
  const rows = steps.map((step, idx) => {
    const cls = idx === currentStepIndex ? ' class="current"' : '';
    const winner = step.winner === null ? '<span class="draw-tag">NONE</span>'
      : step.winner === 'A' ? '<span class="win-a">SEAT A</span>' : '<span class="win-b">SEAT B</span>';
    const bid = (value, reason) => value === null ? `<span class="dim">${reason === 'pass' ? 'PASS' : esc(reason.slice(0, 4).toUpperCase())}</span>` : value;
    const why = step.wonBy === 'tie-break' ? 'TIE → A'
      : step.wonBy === 'only-valid' ? 'ONLY VALID'
      : step.wonBy === 'no-valid-bid' ? 'NO BID'
      : 'LOWEST';
    return `<tr${cls}><td>${idx + 1}</td><td>L${step.leg + 1}</td><td>${step.orderIndex + 1}</td><td>${step.size}</td><td>${step.ceiling}</td><td>${step.cost}</td>
      <td>${bid(step.bids.A, step.validity.A)}</td><td>${bid(step.bids.B, step.validity.B)}</td><td>${winner}</td>
      <td class="num">${step.points.A}</td><td class="num">${step.points.B}</td><td class="num">${step.capacityAfter.A}</td><td class="num">${step.capacityAfter.B}</td>
      ${compact ? '' : `<td class="dim">${why}</td>`}</tr>`;
  }).join('');
  return `<table><thead><tr><th>#</th><th>LEG</th><th>ORD</th><th>SIZE</th><th>CEIL</th><th>COST</th><th>BID A</th><th>BID B</th><th>WINNER</th><th class="num">PTS A</th><th class="num">PTS B</th><th class="num">CAP A</th><th class="num">CAP B</th>${compact ? '' : '<th>RULE</th>'}</tr></thead><tbody>${rows}</tbody></table>`;
}

export function renderArena(state) {
  const { duel, cursor, playing } = state;
  const step = cursor > 0 ? duel.steps[cursor - 1] : null;
  const next = cursor < duel.steps.length ? duel.steps[cursor] : null;
  const totals = resolvedTotals(duel, cursor);
  const capA = seatCapacity(duel, cursor, 'A');
  const capB = seatCapacity(duel, cursor, 'B');
  const activeLeg = next ? next.leg + 1 : 2;
  const activeOrder = next ? next.orderIndex + 1 : ORDERS_PER_LEG;
  const finished = cursor >= duel.steps.length;
  const legScores = scoreLegs(duel);
  const resultText = duel.result === 'draw' ? 'DRAW' : `WINNER: ${duel.result === 'A' ? duel.botA : duel.botB}`;

  return `<section class="screen" aria-label="Arena live duel">
    ${renderTelemetry(duel)}
    <div class="arena-body">
      <aside class="side-controls">
        <div class="panel">
          <div class="panel-title">DUEL SETUP <span class="tag">SEATED</span></div>
          <div class="field"><label for="botA">SEAT A (LEFT · TIE PRIORITY)</label><select id="botA" data-field="botA">${renderBotOptions(state.botA)}</select></div>
          <div class="field"><label for="botB">SEAT B (RIGHT)</label><select id="botB" data-field="botB">${renderBotOptions(state.botB)}</select></div>
          <div class="field"><label for="seed">SEED</label><input id="seed" type="text" data-field="seed" value="${esc(state.seed)}" maxlength="24"></div>
          <button type="button" class="btn primary" data-action="new-duel">NEW DUEL</button>
        </div>
        <div class="panel">
          <div class="panel-title">TRANSPORT <span class="tag">${cursor} / ${duel.steps.length}</span></div>
          <div class="btn-row" style="margin-bottom:8px">
            <button type="button" class="btn go" data-action="play">${playing ? 'PAUSE' : 'PLAY'}</button>
            <button type="button" class="btn" data-action="step-back"${cursor === 0 ? ' disabled' : ''}>◀ STEP</button>
            <button type="button" class="btn" data-action="step-forward"${finished ? ' disabled' : ''}>STEP ▶</button>
            <button type="button" class="btn" data-action="to-end"${finished ? ' disabled' : ''}>END</button>
            <button type="button" class="btn" data-action="to-start"${cursor === 0 ? ' disabled' : ''}>START</button>
          </div>
          <div class="progress-track"><div class="progress-fill" style="width:${(cursor / duel.steps.length * 100).toFixed(1)}%"></div></div>
          <div class="mono muted" style="font-size:10px">SPEED
            <button type="button" class="btn" data-action="speed" style="padding:3px 7px;margin-left:4px">${state.speed} ms</button>
          </div>
          <button type="button" class="btn" data-action="open-replay" style="margin-top:10px;width:100%">OPEN IN REPLAY →</button>
        </div>
        <div class="panel" style="flex:1">
          <div class="panel-title">RUN SUMMARY</div>
          <div class="mono muted" style="font-size:11px;line-height:1.8">
            LEG 1: <span class="amber">${legScores[0].A}</span> : <span class="cyan">${legScores[0].B}</span><br>
            LEG 2: <span class="amber">${legScores[1].A}</span> : <span class="cyan">${legScores[1].B}</span><br>
            CLAIMED: ${duel.steps.filter((s) => s.winner).length} / 60<br>
            TIES: ${duel.steps.filter((s) => s.wonBy === 'tie-break').length}<br>
            ${finished ? `<span class="green"><b>${resultText}</b></span>` : '<span class="dim">DUEL IN PROGRESS</span>'}
          </div>
        </div>
      </aside>
      <div class="arena-main">
        <div class="score-row">
          <div class="panel bot-card seat-a${finished && duel.result === 'A' ? ' winner' : ''}">
            <div class="bot-card-head"><span class="bot-name amber">${esc(duel.botA)}</span><span class="seat-pill">SEAT A · PRIORITY</span></div>
            <div class="bot-score amber">${totals.A}</div>
            <div class="cap-row"><span>CAPACITY</span><div class="cap-bar"><div class="cap-fill" style="width:${capA / START_CAPACITY * 100}%"></div></div><b>${capA} / ${START_CAPACITY}</b></div>
          </div>
          <div class="panel order-center">
            <span class="kicker">${finished ? 'DUEL COMPLETE' : `LEG ${activeLeg} / 2`}</span>
            <span class="big">${finished ? resultText : `ORDER ${activeOrder}`}</span>
            <span class="sub">${finished ? `${totals.A} : ${totals.B}` : next ? `SIZE ${next.size} · CEIL ${next.ceiling} · COST ${next.cost}` : ''}</span>
          </div>
          <div class="panel bot-card seat-b${finished && duel.result === 'B' ? ' winner' : ''}">
            <div class="bot-card-head"><span class="bot-name cyan">${esc(duel.botB)}</span><span class="seat-pill">SEAT B</span></div>
            <div class="bot-score cyan">${totals.B}</div>
            <div class="cap-row"><span>CAPACITY</span><div class="cap-bar"><div class="cap-fill" style="width:${capB / START_CAPACITY * 100}%"></div></div><b>${capB} / ${START_CAPACITY}</b></div>
          </div>
        </div>
        <div class="bid-arena">
          <div class="panel bid-cards" style="display:grid">
            <div class="panel-title">SEALED BIDS — REVEALED <span class="tag">${step ? `STEP ${cursor} · LEG ${step.leg + 1} ORDER ${step.orderIndex + 1}` : 'AWAITING FIRST ORDER'}</span></div>
            ${step ? bidMarkup(step, 'A', duel.botA) + bidMarkup(step, 'B', duel.botB) : '<div class="mono dim">Press PLAY or STEP to reveal the first sealed bid.</div>'}
          </div>
          <div class="panel explain-box">
            <div class="panel-title">ORDER VERDICT <span class="tag">RULES FIDELITY</span></div>
            <div class="explain-banner${step && !step.winner ? ' none' : ''}">${step ? esc(explainStep(step, duel.botA, duel.botB)) : 'No order resolved yet.'}</div>
            <div class="rule-line">VALID: integer bid &gt; 3&#215;size and &#8804; ceiling, with &#8805; size capacity units left · LOWEST VALID BID WINS · EQUAL BIDS → ${esc(TIE_PRIORITY_LABEL.toUpperCase())} · WINNER EARNS BID &#8722; COST · SEATS SWAP AFTER 30 ORDERS, CAPACITY RESETS TO 24.</div>
            <div class="tape-wrap" style="margin-top:4px">${renderStepsTable(duel.steps.slice(Math.max(0, cursor - 7), cursor), Math.min(7, cursor - 1), true)}</div>
          </div>
        </div>
      </div>
    </div>
  </section>`;
}

export function renderReplay(state) {
  const duel = state.replayDuel ?? state.duel;
  const { replayCursor } = state;
  const step = replayCursor > 0 ? duel.steps[replayCursor - 1] : null;
  const totals = resolvedTotals(duel, replayCursor);
  return `<section class="screen" aria-label="Replay">
    ${renderTelemetry(duel, `SEED-RECONSTRUCTED · ${verifyLog(duel) ? 'HASH VERIFIED ✓' : 'HASH MISMATCH'}<br>SEAT A PRIORITY ON TIES`)}
    <div class="replay-body">
      <div class="panel" style="display:flex;flex-direction:column;min-height:0">
        <div class="panel-title">ORDER-BY-ORDER TAPE <span class="tag">60 STEPS · 2 LEGS</span></div>
        <div class="replay-controls">
          <button type="button" class="btn" data-action="r-start">◀◀</button>
          <button type="button" class="btn" data-action="r-prev">◀ PREV</button>
          <input class="slider" type="range" min="0" max="${duel.steps.length}" value="${replayCursor}" data-field="rCursor" aria-label="Replay step">
          <button type="button" class="btn" data-action="r-next">NEXT ▶</button>
          <button type="button" class="btn" data-action="r-end">▶▶</button>
          <span class="mono amber" style="width:72px;text-align:right">${replayCursor} / 60</span>
        </div>
        <div class="tape-wrap">${renderStepsTable(duel.steps, replayCursor - 1, false)}</div>
      </div>
      <div style="display:flex;flex-direction:column;gap:10px;min-height:0">
        <div class="panel">
          <div class="panel-title">REOPEN FROM SEED <span class="tag">DETERMINISTIC</span></div>
          <div class="grid-2">
            <div class="field"><label for="rBotA">SEAT A</label><select id="rBotA" data-field="rBotA">${renderBotOptions(state.replayBotA)}</select></div>
            <div class="field"><label for="rBotB">SEAT B</label><select id="rBotB" data-field="rBotB">${renderBotOptions(state.replayBotB)}</select></div>
          </div>
          <div class="field"><label for="rSeed">SEED</label><input id="rSeed" type="text" data-field="rSeed" value="${esc(state.replaySeed)}" maxlength="24"></div>
          <button type="button" class="btn primary" data-action="load-replay">REBUILD DUEL FROM SEED</button>
        </div>
        <div class="panel replay-detail">
          <div class="panel-title">STEP INSPECTOR <span class="tag">${step ? `LEG ${step.leg + 1} · ORDER ${step.orderIndex + 1}` : 'START'}</span></div>
          <div class="stat-grid">
            <div class="stat"><small>SIZE</small><b>${step ? step.size : '—'}</b></div>
            <div class="stat"><small>CEILING</small><b>${step ? step.ceiling : '—'}</b></div>
            <div class="stat"><small>COST 3x</small><b>${step ? step.cost : '—'}</b></div>
            <div class="stat"><small>TOTALS</small><b><span class="amber">${totals.A}</span>:<span class="cyan">${totals.B}</span></b></div>
          </div>
          <div class="why-box"><b>WHY THIS ORDER WAS WON OR LOST</b><br>${step ? esc(explainStep(step, duel.botA, duel.botB)) : 'Move the slider to inspect any order.'}</div>
          <div class="integrity">LOG HASH ${esc(duel.hash)} · ${verifyLog(duel) ? 'VERIFIED AGAINST SEED + BIDS' : 'IMPORTED / MISMATCH'}</div>
          <div class="mono dim" style="font-size:10px">CAPACITY BEFORE: A ${step ? step.capacityBefore.A : START_CAPACITY} / B ${step ? step.capacityBefore.B : START_CAPACITY} · AFTER: A ${step ? step.capacityAfter.A : START_CAPACITY} / B ${step ? step.capacityAfter.B : START_CAPACITY}</div>
        </div>
      </div>
    </div>
  </section>`;
}

export function computeLeaderboard(bots) {
  const names = bots instanceof Map ? [...bots.keys()] : [...bots];
  const rows = names.map((name) => ({ name, wins: 0, draws: 0, losses: 0, points: 0, scoreSum: 0, duels: 0 }));
  const index = new Map(rows.map((row) => [row.name, row]));
  const seed = '1042';
  const pairings = [];
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      for (const [a, b] of [[names[i], names[j]], [names[j], names[i]]]) {
        const log = runDuel({ botA: a, botB: b, seed, bots });
        const ra = index.get(a);
        const rb = index.get(b);
        ra.scoreSum += log.totals.A;
        rb.scoreSum += log.totals.B;
        ra.duels++;
        rb.duels++;
        if (log.result === 'draw') { ra.draws++; rb.draws++; ra.points++; rb.points++; }
        else if (log.result === 'A') { ra.wins++; rb.losses++; ra.points += 3; }
        else { rb.wins++; ra.losses++; rb.points += 3; }
        pairings.push({ a, b, scoreA: log.totals.A, scoreB: log.totals.B, result: log.result });
      }
    }
  }
  rows.sort((x, y) => y.points - x.points || (y.scoreSum / y.duels) - (x.scoreSum / x.duels) || x.name.localeCompare(y.name));
  return { rows, pairings, seed, totalDuels: pairings.length };
}

export function renderLeaderboard(state) {
  const board = computeLeaderboard(state.bots);
  const maxPoints = Math.max(1, ...board.rows.map((r) => r.points));
  const body = board.rows.map((row, i) => `<tr>
    <td class="amber">${i + 1}</td><td><b>${esc(row.name)}</b></td><td class="green">${row.wins}</td><td>${row.draws}</td><td class="red">${row.losses}</td>
    <td><b>${row.points}</b></td><td>${(row.scoreSum / row.duels).toFixed(1)}</td><td>${row.scoreSum}</td>
    <td style="width:110px"><div class="bar"><div style="width:${row.points / maxPoints * 100}%"></div></div></td>
  </tr>`).join('');
  const sample = board.pairings.slice(0, 12).map((p) => `<tr><td>${esc(p.a)}</td><td>${esc(p.b)}</td><td class="num amber">${p.scoreA}</td><td class="num cyan">${p.scoreB}</td><td>${p.result === 'draw' ? 'DRAW' : p.result === 'A' ? 'A WINS' : 'B WINS'}</td></tr>`).join('');
  return `<section class="screen" aria-label="Leaderboard">
    <div class="telemetry" style="border-left-color:var(--cyan)">
      <div class="telemetry-item"><span class="telemetry-label">ROUND-ROBIN</span><strong class="telemetry-value seed" style="font-size:40px;color:var(--cyan)">${board.rows.length} BOTS</strong></div>
      <div class="telemetry-item"><span class="telemetry-label">DUELS</span><strong class="telemetry-value hash" style="font-size:40px;color:var(--amber)">${board.totalDuels}</strong></div>
      <div class="telemetry-meta">SEED ${board.seed} · EACH PAIR IN BOTH SEAT ORDERS<br>LEAGUE POINTS: 3 WIN / 1 DRAW</div>
    </div>
    <div class="lb-body">
      <div class="panel" style="min-height:0;display:flex;flex-direction:column">
        <div class="panel-title">LEAGUE TABLE <span class="tag">${board.rows.length} BUILT-IN BOTS · FULL ROUND-ROBIN</span></div>
        <div class="tape-wrap"><table><thead><tr><th>#</th><th>BOT</th><th>W</th><th>D</th><th>L</th><th>LEAGUE PTS</th><th>AVG SCORE</th><th>TOTAL PTS</th><th>FORM</th></tr></thead><tbody>${body}</tbody></table></div>
      </div>
      <div style="display:flex;flex-direction:column;gap:10px;min-height:0">
        <div class="panel">
          <div class="panel-title">SCORING RULES</div>
          <div class="card-note">
            <b>Every pair plays twice</b>, once with each bot in Seat A, on seed <b>${board.seed}</b>. Each duel itself replays the 30 orders with seats swapped and resets capacity to 24.<br><br>
            <b>League points:</b> 3 per duel win, 1 per draw. <b>Average score:</b> total points earned divided by duels played.<br><br>
            <b>Tie-break:</b> ${esc(TIE_PRIORITY_LABEL)} on equal bids.
          </div>
        </div>
        <div class="panel" style="flex:1;min-height:0;display:flex;flex-direction:column">
          <div class="panel-title">SAMPLE FIXTURES <span class="tag">FIRST 12</span></div>
          <div class="tape-wrap"><table><thead><tr><th>SEAT A</th><th>SEAT B</th><th class="num">A</th><th class="num">B</th><th>RESULT</th></tr></thead><tbody>${sample}</tbody></table></div>
        </div>
      </div>
    </div>
  </section>`;
}

export function computeComparison(state) {
  const { cX, cY, opponents, seeds, bots } = state.compare;
  const runs = [];
  const changed = [];
  let totalX = 0;
  let totalY = 0;
  let yWins = 0;
  for (const opponent of opponents) {
    for (const seed of seeds) {
      const logX = runDuel({ botA: cX, botB: opponent, seed, bots });
      const logY = runDuel({ botA: cY, botB: opponent, seed, bots });
      const scoreX = logX.totals.A;
      const scoreY = logY.totals.A;
      totalX += scoreX;
      totalY += scoreY;
      if (scoreY > scoreX) yWins++;
      let changes = 0;
      for (let i = 0; i < logX.steps.length; i++) {
        const sx = logX.steps[i];
        const sy = logY.steps[i];
        if (sx.winner !== sy.winner || sx.bids.A !== sy.bids.A || sx.bids.B !== sy.bids.B || sx.points.A !== sy.points.A) {
          changes++;
          changed.push({ opponent, seed, step: sx, other: sy });
        }
      }
      runs.push({ opponent, seed, scoreX, scoreY, delta: scoreY - scoreX, changes, hashX: logX.hash, hashY: logY.hash });
    }
  }
  return { runs, changed, totalX, totalY, delta: totalY - totalX, yWins, totalRuns: runs.length };
}

export function renderCompare(state) {
  const cmp = computeComparison(state);
  const c = state.compare;
  const oppOptions = (sel) => renderBotOptions(sel);
  const runRows = cmp.runs.map((r) => `<tr><td>${esc(r.opponent)}</td><td>${esc(r.seed)}</td><td class="num amber">${r.scoreX}</td><td class="num green">${r.scoreY}</td>
    <td class="num ${r.delta > 0 ? 'green' : r.delta < 0 ? 'red' : 'muted'}">${r.delta > 0 ? '+' : ''}${r.delta}</td><td class="num">${r.changes}</td><td class="dim">${esc(r.hashY.slice(0, 8))}</td></tr>`).join('');
  const changedRows = cmp.changed.slice(0, 40).map((entry) => {
    const s = entry.step;
    const o = entry.other;
    const fmt = (v) => v === null ? 'PASS' : v;
    return `<tr><td>${esc(entry.opponent)}</td><td>${esc(entry.seed)}</td><td>L${s.leg + 1}·${s.orderIndex + 1}</td><td>${s.size}/${s.ceiling}</td>
      <td>${fmt(s.bids.A)} vs ${fmt(s.bids.B)} → ${s.winner ?? 'NONE'}</td>
      <td class="cyan">${fmt(o.bids.A)} vs ${fmt(o.bids.B)} → ${o.winner ?? 'NONE'}</td></tr>`;
  }).join('');
  return `<section class="screen" aria-label="Version comparison">
    <div class="telemetry" style="border-left-color:var(--violet)">
      <div class="telemetry-item"><span class="telemetry-label">VERSION</span><strong class="telemetry-value seed" style="font-size:40px;color:var(--violet)">${esc(c.cX)} → ${esc(c.cY)}</strong></div>
      <div class="telemetry-item"><span class="telemetry-label">DELTA Y-X</span><strong class="telemetry-value hash" style="font-size:44px">${cmp.delta > 0 ? '+' : ''}${cmp.delta}</strong></div>
      <div class="telemetry-meta">${cmp.totalRuns} PAIRED RUNS · IDENTICAL ORDERS &amp; SEEDS<br>Y WINS ${cmp.yWins} / ${cmp.totalRuns} AGAINST X</div>
    </div>
    <div class="compare-body">
      <div class="compare-top">
        <div class="panel">
          <div class="panel-title">COMPARISON SETUP <span class="tag">A/B</span></div>
          <div class="grid-2">
            <div class="field"><label for="cX">VERSION X</label><select id="cX" data-field="cX">${oppOptions(c.cX)}</select></div>
            <div class="field"><label for="cY">VERSION Y</label><select id="cY" data-field="cY">${oppOptions(c.cY)}</select></div>
          </div>
          <div class="grid-2">
            <div class="field"><label for="cOpp0">OPPONENT 1</label><select id="cOpp0" data-field="cOpp0">${oppOptions(c.opponents[0])}</select></div>
            <div class="field"><label for="cOpp1">OPPONENT 2</label><select id="cOpp1" data-field="cOpp1">${oppOptions(c.opponents[1])}</select></div>
          </div>
          <div class="grid-2">
            <div class="field"><label for="cOpp2">OPPONENT 3</label><select id="cOpp2" data-field="cOpp2">${oppOptions(c.opponents[2])}</select></div>
            <div class="field"><label for="cSeeds">SEEDS (comma)</label><input id="cSeeds" type="text" data-field="cSeeds" value="${esc(c.seeds.join(', '))}"></div>
          </div>
        </div>
        <div class="delta-cards">
          <div class="delta-card" style="border-top-color:var(--amber)"><small>VERSION X TOTAL</small><b class="amber">${cmp.totalX}</b></div>
          <div class="delta-card" style="border-top-color:var(--green)"><small>VERSION Y TOTAL</small><b class="green">${cmp.totalY}</b></div>
          <div class="delta-card" style="border-top-color:var(--cyan)"><small>SCORE DIFFERENCE (Y−X)</small><b class="${cmp.delta >= 0 ? 'green' : 'red'}">${cmp.delta > 0 ? '+' : ''}${cmp.delta}</b></div>
          <div class="delta-card" style="border-top-color:var(--violet)"><small>ORDERS CHANGED</small><b class="violet">${cmp.changed.length}</b></div>
        </div>
      </div>
      <div class="compare-lower">
        <div class="panel" style="min-height:0;display:flex;flex-direction:column">
          <div class="panel-title">PAIRED RUNS <span class="tag">SAME OPPONENT + SAME SEED</span></div>
          <div class="tape-wrap"><table><thead><tr><th>OPPONENT</th><th>SEED</th><th class="num">X</th><th class="num">Y</th><th class="num">Δ</th><th class="num">CHANGED</th><th>Y HASH</th></tr></thead><tbody>${runRows}</tbody></table></div>
        </div>
        <div class="panel" style="min-height:0;display:flex;flex-direction:column">
          <div class="panel-title">ORDERS WHERE RESULT CHANGED <span class="tag">FIRST 40 OF ${cmp.changed.length}</span></div>
          <div class="tape-wrap"><table><thead><tr><th>OPP</th><th>SEED</th><th>STEP</th><th>SZ/CEIL</th><th>X BIDS → WIN</th><th>Y BIDS → WIN</th></tr></thead><tbody>${changedRows || '<tr><td colspan="6" class="dim">No changed orders.</td></tr>'}</tbody></table></div>
        </div>
      </div>
      <div class="dev-dock">
        <div>BOT INTERFACE: <code>bot(view) → integer bid | null</code> · EXPORT / IMPORT: <code>exportDuelLog()</code> &amp; <code>importDuelLog(json)</code> in <code>game/ui.js</code></div>
        <div class="btn-row">
          <button type="button" class="btn" data-action="export-json">EXPORT JSON</button>
          <button type="button" class="btn" data-action="goto-dev">DEV / IMPORT →</button>
        </div>
      </div>
    </div>
  </section>`;
}

export function exportDuelLog(duel) {
  const text = JSON.stringify(duel, null, 2);
  try {
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `botarena-duel-${duel.seed}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch { /* download unavailable */ }
  return text;
}

export function importDuelLog(text) {
  const log = JSON.parse(text);
  if (!log || log.format !== 'botarena-duel/v1' || !Array.isArray(log.steps)) throw new Error('Not a BotArena duel log (format botarena-duel/v1 expected)');
  return { log, valid: verifyLog(log), computedHash: logHash(log) };
}

export function renderDev(state) {
  const example = `// BotArena bot interface — game/bots.js + game/engine.js
// A bot is a pure deterministic function of the visible state.
function myBot(view) {
  // view = { seed, leg, orderIndex, size, ceiling, cost,
  //          capacity, ordersLeft, seat, legHistory }
  if (view.capacity < view.size) return null;   // pass
  const margin = view.ceiling - view.cost;      // cost = 3 * size
  if (margin < 2) return null;
  return view.cost + 1 + Math.floor(margin / 4); // integer bid
}
BotArena.registerBot('MyBot', myBot);

// Engine entry points (game/engine.js):
//   runDuel({ botA, botB, seed, bots }) -> full duel log
//   logHash(log)                        -> 16-char FNV-1a 64 hash
//   verifyLog(log)                      -> checks seed, orders, hash
//   explainStep(step, nameA, nameB)     -> why an order was won/lost`;
  return `<section class="screen" aria-label="Developer page">
    <div class="telemetry" style="border-left-color:var(--green)">
      <div class="telemetry-item"><span class="telemetry-label">BOT INTERFACE</span><strong class="telemetry-value seed" style="font-size:38px;color:var(--green)">bot(view)</strong></div>
      <div class="telemetry-item"><span class="telemetry-label">DUEL LOG</span><strong class="telemetry-value hash" style="font-size:36px">JSON v1</strong></div>
      <div class="telemetry-meta">NO EVAL · NO NETWORK · REGISTER VIA BotArena.registerBot<br>EXPORT &amp; IMPORT FULL DETERMINISTIC DUEL LOGS</div>
    </div>
    <div class="dev-body">
      <div class="panel" style="display:flex;flex-direction:column;min-height:0">
        <div class="panel-title">WRITE A BOT <span class="tag">RETURN INTEGER BID OR NULL</span></div>
        <pre class="code-block">${esc(example)}</pre>
        <div class="card-note" style="margin-top:8px"><b>Built-in bots:</b> ${BOT_DEFINITIONS.map((d) => esc(d.name)).join(' · ')}. All are pure functions of <code>view</code> and deterministic for any seed. Bids are sealed: <code>view</code> contains only public information and this bot's own capacity; opponent bids appear in <code>legHistory</code> after each order resolves.</div>
      </div>
      <div class="panel" style="display:flex;flex-direction:column;min-height:0">
        <div class="panel-title">JSON EXPORT / IMPORT <span class="tag">${state.importStatus || 'CURRENT DUEL READY'}</span></div>
        <div class="btn-row" style="margin-bottom:8px">
          <button type="button" class="btn go" data-action="export-json">EXPORT DUEL JSON</button>
          <button type="button" class="btn" data-action="import-json">IMPORT &amp; VERIFY</button>
          <button type="button" class="btn" data-action="import-replay">LOAD IMPORT INTO REPLAY</button>
          <label class="btn" style="display:inline-flex;align-items:center">LOAD FILE<input type="file" data-field="importFile" accept=".json,application/json" style="display:none"></label>
        </div>
        <textarea class="mono" data-field="jsonInput" style="flex:1;min-height:0;resize:none;font-size:10px;line-height:1.4" spellcheck="false" aria-label="Duel log JSON">${esc(state.importText || JSON.stringify(state.duel, null, 2))}</textarea>
      </div>
    </div>
  </section>`;
}

export function renderScreen(state) {
  switch (state.tab) {
    case 'replay': return renderReplay(state);
    case 'leaderboard': return renderLeaderboard(state);
    case 'compare': return renderCompare(state);
    case 'dev': return renderDev(state);
    default: return renderArena(state);
  }
}
