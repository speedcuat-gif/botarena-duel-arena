// BotArena application controller: screen routing, live duel playback, replay, and JSON import/export.

import { runDuel, logHash, verifyLog, explainStep, ORDERS_PER_LEG, START_CAPACITY } from './engine.js';
import { registerBot, listBots, getBot, BOT_DEFINITIONS } from './bots.js';
import {
  blip, renderScreen, exportDuelLog, importDuelLog,
} from './ui.js';

const bots = new Map(listBots().map((name) => [name, getBot(name)]));

const state = {
  bots,
  tab: 'arena',
  seed: '4271',
  botA: 'Sprint',
  botB: 'Marge',
  duel: null,
  cursor: 0,
  playing: false,
  speed: 420,
  replaySeed: '4271',
  replayBotA: 'Sprint',
  replayBotB: 'Marge',
  replayDuel: null,
  replayCursor: 0,
  compare: {
    cX: 'Sprint',
    cY: 'Sprint v2',
    opponents: ['Marge', 'Taktik', 'Zufall-fix'],
    seeds: ['1042', '2048', '7771'],
    bots,
  },
  importText: '',
  importStatus: '',
  importedLog: null,
  audio: true,
  status: 'ENGINE READY — 30 ORDERS x 2 LEGS · TIE-BREAK: SEAT A (LEFT)',
};

const root = document.getElementById('screenRoot');
const statusLine = document.getElementById('statusLine');
const audioToggle = document.getElementById('audioToggle');
const helpOverlay = document.getElementById('helpOverlay');
let timer = null;

function setStatus(text) {
  state.status = text;
  statusLine.textContent = text;
}

function buildMainDuel() {
  stopPlayback();
  state.duel = runDuel({ botA: state.botA, botB: state.botB, seed: state.seed, bots });
  state.cursor = 0;
  state.replaySeed = state.seed;
  state.replayBotA = state.botA;
  state.replayBotB = state.botB;
  state.replayDuel = state.duel;
  state.replayCursor = 0;
  setStatus(`DUEL BUILT — ${state.botA} vs ${state.botB} · SEED ${state.duel.seed} · LOG HASH ${state.duel.hash}`);
}

function buildReplayDuel() {
  state.replayDuel = runDuel({ botA: state.replayBotA, botB: state.replayBotB, seed: state.replaySeed, bots });
  state.replayCursor = 0;
  setStatus(`REPLAY LOADED — SEED ${state.replayDuel.seed} · LOG HASH ${state.replayDuel.hash} · VERIFIED ${verifyLog(state.replayDuel)}`);
}

function render() {
  for (const tab of document.querySelectorAll('.tab')) {
    tab.classList.toggle('active', tab.dataset.tab === state.tab);
    tab.setAttribute('aria-selected', String(tab.dataset.tab === state.tab));
  }
  root.innerHTML = renderScreen(state);
  audioToggle.textContent = state.audio ? 'AUDIO ON' : 'AUDIO OFF';
  audioToggle.classList.toggle('on', state.audio);
}

function stopPlayback() {
  state.playing = false;
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
}

function startPlayback() {
  if (state.cursor >= state.duel.steps.length) state.cursor = 0;
  state.playing = true;
  timer = setInterval(() => {
    if (state.cursor >= state.duel.steps.length) {
      stopPlayback();
      blip('end', state.audio);
      const d = state.duel;
      setStatus(`DUEL FINISHED — ${d.result === 'draw' ? 'DRAW' : `${d.result === 'A' ? d.botA : d.botB} WINS`} · ${d.totals.A}:${d.totals.B} · HASH ${d.hash}`);
    } else {
      const step = state.duel.steps[state.cursor];
      state.cursor++;
      blip(step.winner ? 'win' : 'pass', state.audio);
      if (state.cursor >= state.duel.steps.length) setStatus(`FINAL ORDER RESOLVED — ${state.duel.totals.A}:${state.duel.totals.B} · HASH ${state.duel.hash}`);
    }
    render();
  }, state.speed);
}

function stepArena(delta) {
  stopPlayback();
  state.cursor = Math.max(0, Math.min(state.duel.steps.length, state.cursor + delta));
  const step = state.cursor > 0 ? state.duel.steps[state.cursor - 1] : null;
  blip(step ? 'tick' : 'pass', state.audio);
  if (step) setStatus(`STEP ${state.cursor} · ${explainStep(step, state.duel.botA, state.duel.botB)}`);
  else setStatus('AT START — 24 CAPACITY EACH');
  render();
}

function stepReplay(delta) {
  const d = state.replayDuel ?? state.duel;
  state.replayCursor = Math.max(0, Math.min(d.steps.length, state.replayCursor + delta));
  const step = state.replayCursor > 0 ? d.steps[state.replayCursor - 1] : null;
  if (step) setStatus(`REPLAY STEP ${state.replayCursor} · ${explainStep(step, d.botA, d.botB)}`);
  render();
}

function switchTab(tab) {
  stopPlayback();
  state.tab = tab;
  render();
}

function handleClick(event) {
  const tabBtn = event.target.closest('.tab');
  if (tabBtn) { switchTab(tabBtn.dataset.tab); return; }
  const actionEl = event.target.closest('[data-action]');
  if (!actionEl) return;
  const action = actionEl.dataset.action;
  blip('tick', state.audio);
  switch (action) {
    case 'new-duel': buildMainDuel(); break;
    case 'play':
      if (state.playing) { stopPlayback(); setStatus('PAUSED'); }
      else startPlayback();
      break;
    case 'step-back': stepArena(-1); break;
    case 'step-forward': stepArena(1); break;
    case 'to-start': stepArena(-state.cursor); break;
    case 'to-end': stepArena(state.duel.steps.length - state.cursor); break;
    case 'speed': {
      const speeds = [180, 420, 800, 1400];
      state.speed = speeds[(speeds.indexOf(state.speed) + 1) % speeds.length];
      if (state.playing) { stopPlayback(); startPlayback(); }
      break;
    }
    case 'open-replay':
      state.replayDuel = state.duel;
      state.replaySeed = state.seed;
      state.replayBotA = state.botA;
      state.replayBotB = state.botB;
      state.replayCursor = state.cursor;
      switchTab('replay');
      setStatus(`REPLAY SYNCHRONIZED AT STEP ${state.replayCursor} · SEED ${state.duel.seed} · HASH ${state.duel.hash}`);
      break;
    case 'load-replay': buildReplayDuel(); break;
    case 'r-start': stepReplay(-state.replayCursor); break;
    case 'r-prev': stepReplay(-1); break;
    case 'r-next': stepReplay(1); break;
    case 'r-end': stepReplay((state.replayDuel ?? state.duel).steps.length - state.replayCursor); break;
    case 'export-json': {
      const text = exportDuelLog(state.duel);
      state.importText = text;
      state.importStatus = `EXPORTED SEED ${state.duel.seed} · HASH ${state.duel.hash}`;
      setStatus(state.importStatus);
      break;
    }
    case 'import-json': tryImportText(currentJsonText()); break;
    case 'import-replay':
      if (!state.importedLog) { tryImportText(currentJsonText()); }
      if (state.importedLog) {
        state.replayDuel = state.importedLog;
        state.replaySeed = state.importedLog.seed;
        state.replayBotA = state.importedLog.botA;
        state.replayBotB = state.importedLog.botB;
        state.replayCursor = 0;
        switchTab('replay');
        setStatus(`IMPORTED LOG LOADED INTO REPLAY · SEED ${state.replayDuel.seed} · HASH ${state.replayDuel.hash}`);
      }
      break;
    case 'goto-dev': switchTab('dev'); break;
    default: break;
  }
  render();
}

function currentJsonText() {
  return document.querySelector('[data-field="jsonInput"]')?.value ?? state.importText;
}

function tryImportText(text) {
  try {
    const parsed = importDuelLog(text);
    state.importedLog = parsed.log;
    state.importStatus = parsed.valid ? `IMPORT VERIFIED ✓ HASH ${parsed.computedHash}` : `HASH MISMATCH · COMPUTED ${parsed.computedHash}`;
    setStatus(state.importStatus);
  } catch (err) {
    state.importedLog = null;
    state.importStatus = `IMPORT FAILED: ${err.message}`;
    setStatus(state.importStatus);
  }
}

function handleChange(event) {
  const field = event.target.dataset.field;
  if (!field) return;
  const value = event.target.value;
  const num = Number(value);
  switch (field) {
    case 'botA': state.botA = value; buildMainDuel(); break;
    case 'botB': state.botB = value; buildMainDuel(); break;
    case 'seed': state.seed = value.trim() || '1042'; buildMainDuel(); break;
    case 'rBotA': state.replayBotA = value; buildReplayDuel(); break;
    case 'rBotB': state.replayBotB = value; buildReplayDuel(); break;
    case 'rSeed': state.replaySeed = value.trim() || '1042'; buildReplayDuel(); break;
    case 'rCursor': state.replayCursor = Math.max(0, Math.min((state.replayDuel ?? state.duel).steps.length, num)); break;
    case 'cX': state.compare.cX = value; break;
    case 'cY': state.compare.cY = value; break;
    case 'cOpp0': state.compare.opponents[0] = value; break;
    case 'cOpp1': state.compare.opponents[1] = value; break;
    case 'cOpp2': state.compare.opponents[2] = value; break;
    case 'cSeeds':
      state.compare.seeds = value.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 6);
      if (state.compare.seeds.length === 0) state.compare.seeds = ['1042', '2048', '7771'];
      break;
    case 'jsonInput': state.importText = value; break;
    case 'importFile': {
      const file = event.target.files?.[0];
      if (file) file.text().then((text) => { state.importText = text; tryImportText(text); render(); });
      break;
    }
    default: break;
  }
  render();
}

function handleInput(event) {
  const field = event.target.dataset.field;
  if (field === 'seed') state.seed = event.target.value;
  else if (field === 'rSeed') state.replaySeed = event.target.value;
  else if (field === 'cSeeds') state.compare.seeds = event.target.value.split(',').map((s) => s.trim()).filter(Boolean);
  else if (field === 'jsonInput') state.importText = event.target.value;
}

function handleKeydown(event) {
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
  if (event.key === ' ' || event.code === 'Space') {
    event.preventDefault();
    if (state.tab === 'arena') handleClick({ target: document.querySelector('[data-action="play"]') });
  } else if (event.key === 'ArrowRight') {
    event.preventDefault();
    if (state.tab === 'arena') stepArena(1); else if (state.tab === 'replay') stepReplay(1);
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault();
    if (state.tab === 'arena') stepArena(-1); else if (state.tab === 'replay') stepReplay(-1);
  } else if (event.key >= '1' && event.key <= '5') {
    switchTab(['arena', 'replay', 'leaderboard', 'compare', 'dev'][Number(event.key) - 1]);
  } else if (event.key.toLowerCase() === 'r') {
    buildMainDuel(); render();
  } else if (event.key === 'Escape') {
    helpOverlay.hidden = true;
  }
}

document.addEventListener('click', handleClick);
root.addEventListener('change', handleChange);
root.addEventListener('input', handleInput);
audioToggle.addEventListener('click', () => { state.audio = !state.audio; blip('win', state.audio); render(); });
document.getElementById('helpToggle').addEventListener('click', () => { helpOverlay.hidden = !helpOverlay.hidden; });
document.getElementById('closeHelp').addEventListener('click', () => { helpOverlay.hidden = true; });
window.addEventListener('keydown', handleKeydown);

// Public developer API: available in DevTools, no eval / new Function required.
window.BotArena = {
  registerBot, listBots, runDuel, logHash, verifyLog, explainStep,
  exportDuelLog, importDuelLog,
  constants: { ORDERS_PER_LEG, START_CAPACITY },
  definitions: BOT_DEFINITIONS,
  getState: () => state,
  loadDuel(log) {
    state.replayDuel = log;
    state.replayCursor = 0;
    state.tab = 'replay';
    render();
  },
};

buildMainDuel();
render();
