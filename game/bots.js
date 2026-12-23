// BotArena built-in autonomous bidder strategies and the public bot registry.
// A bot is a pure function bot(view) -> integer bid | null (pass), deterministic for a given seed.

import { createRng } from './engine.js';

export const BOT_REGISTRY = new Map();

export function registerBot(name, fn) {
  if (typeof name !== 'string' || !name.trim()) throw new Error('Bot name must be a non-empty string');
  if (typeof fn !== 'function') throw new Error('Bot must be a function bot(view) -> bid or null');
  BOT_REGISTRY.set(name.trim(), fn);
  return name.trim();
}

export function getBot(name) {
  return BOT_REGISTRY.get(name);
}

export function listBots() {
  return [...BOT_REGISTRY.keys()];
}

function clampInt(value, min, max) {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function canBid(view) {
  return view.capacity >= view.size && view.ceiling > view.cost;
}

export function botSprint(view) {
  if (!canBid(view)) return null;
  const margin = view.ceiling - view.cost;
  if (margin < 2) return null;
  return Math.min(view.ceiling, view.cost + 1 + (margin >= 9 ? 1 : 0));
}

export function botSprintV2(view) {
  if (!canBid(view)) return null;
  const margin = view.ceiling - view.cost;
  if (margin < 2) return null;
  const scarcity = view.capacity / Math.max(1, view.ordersLeft);
  const reserve = scarcity < 0.55 ? 2 : 0;
  return Math.min(view.ceiling, view.cost + 1 + Math.floor(margin / 9) + reserve);
}

export function botMarge(view) {
  if (!canBid(view)) return null;
  const margin = view.ceiling - view.cost;
  if (margin < 4) return null;
  const target = Math.round(margin * 0.62);
  if (view.capacity <= view.ordersLeft * 0.55 && target < 5) return null;
  return Math.min(view.ceiling, view.cost + target);
}

export function botMargeV2(view) {
  if (!canBid(view)) return null;
  const margin = view.ceiling - view.cost;
  if (margin < 4) return null;
  const recent = view.legHistory.slice(-3);
  const losses = recent.filter((step) => step.winner && step.winner !== (view.seat === 'A' ? 'A' : 'B')).length;
  const undercut = losses > 0 ? 1 : 0;
  const target = Math.max(3, Math.round(margin * 0.58) - undercut);
  if (view.capacity <= view.ordersLeft * 0.55 && target < 5) return null;
  return Math.min(view.ceiling, view.cost + target);
}

export function botTaktik(view) {
  if (!canBid(view)) return null;
  const margin = view.ceiling - view.cost;
  if (margin < 2) return null;
  const pressure = view.capacity / Math.max(1, view.ordersLeft);
  if (pressure < 0.35 && view.size >= 3) return null;
  const recent = view.legHistory.slice(-2);
  const seat = view.seat;
  const lostRecent = recent.filter((step) => step.winner && step.winner !== seat && step.bids[seat] !== null).length;
  const stepUp = lostRecent >= 2 ? 1 : 0;
  const aggression = clampInt(margin * 0.22 + (pressure - 0.7) * 3, 0, margin - 1);
  return Math.min(view.ceiling, view.cost + 1 + aggression + stepUp);
}

export function botZufallFix(view) {
  if (!canBid(view)) return null;
  const rand = createRng(`zufall:${view.seed}:${view.leg}:${view.orderIndex}:${view.seat}`);
  if (rand() < 0.14) return null;
  const margin = view.ceiling - view.cost;
  return view.cost + 1 + Math.floor(rand() * margin);
}

export const BOT_DEFINITIONS = [
  { name: 'Sprint', label: 'SPRINT', tagline: 'Near-cost bids for order volume', fn: botSprint },
  { name: 'Sprint v2', label: 'SPRINT v2', tagline: 'Volume with capacity reserve', fn: botSprintV2 },
  { name: 'Marge', label: 'MARGE', tagline: 'Margin-first, skips thin ceilings', fn: botMarge },
  { name: 'Marge v2', label: 'MARGE v2', tagline: 'Margin with loss-reactive undercut', fn: botMargeV2 },
  { name: 'Taktik', label: 'TAKTIK', tagline: 'Adapts to capacity and orders left', fn: botTaktik },
  { name: 'Zufall-fix', label: 'ZUFALL-FIX', tagline: 'Seeded pseudo-random valid bid', fn: botZufallFix },
];

export function registerBuiltinBots() {
  for (const def of BOT_DEFINITIONS) registerBot(def.name, def.fn);
  return BOT_DEFINITIONS;
}

registerBuiltinBots();
