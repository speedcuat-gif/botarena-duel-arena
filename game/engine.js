// BotArena deterministic duel engine (Node/browser ES module, no dependencies).
// Sealed-bid delivery orders: 30 orders per leg, two legs with seats swapped.

export const ORDERS_PER_LEG = 30;
export const START_CAPACITY = 24;
export const UNIT_COST = 3;
export const SIZE_MIN = 1;
export const SIZE_MAX = 5;
export const CEILING_MIN = 8;
export const CEILING_MAX = 28;
export const TIE_PRIORITY_SEAT = 0;
export const TIE_PRIORITY_LABEL = 'Seat A (left)';

export function orderCost(size) {
  return UNIT_COST * size;
}

export function seedToUint32(seed) {
  const text = String(seed ?? '1042').trim() || '1042';
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function createRng(seed) {
  let state = seedToUint32(seed);
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateOrders(seed) {
  const rand = createRng(`orders:${seed}`);
  const orders = [];
  for (let index = 0; index < ORDERS_PER_LEG; index++) {
    const size = SIZE_MIN + Math.floor(rand() * (SIZE_MAX - SIZE_MIN + 1));
    const cost = orderCost(size);
    let ceiling = CEILING_MIN + Math.floor(rand() * (CEILING_MAX - CEILING_MIN + 1));
    // Most orders are biddable; a few deliberately have no bid above cost (unclaimed).
    if (ceiling <= cost + 1 && rand() < 0.75) {
      ceiling = Math.min(CEILING_MAX, Math.max(CEILING_MIN, cost + 2 + Math.floor(rand() * 5)));
    }
    orders.push({ index, size, ceiling, cost });
  }
  return orders;
}

export function validateBid(bid, view, ceil = view.ceiling) {
  const cost = orderCost(view.size);
  if (bid === null || bid === undefined) return { valid: false, reason: 'pass', cost };
  if (!Number.isInteger(bid) || Number.isFinite(bid) === false) return { valid: false, reason: 'non-integer', cost };
  if (view.capacity < view.size) return { valid: false, reason: 'insufficient-capacity', cost };
  if (bid <= cost) return { valid: false, reason: 'at-or-below-cost', cost };
  if (bid > ceil) return { valid: false, reason: 'above-ceiling', cost };
  return { valid: true, reason: 'valid', cost };
}

export function resolveOrder(order, bidA, bidB, capacityA, capacityB, meta = {}) {
  const viewA = { size: order.size, ceiling: order.ceiling, capacity: capacityA };
  const viewB = { size: order.size, ceiling: order.ceiling, capacity: capacityB };
  const validA = validateBid(bidA, viewA);
  const validB = validateBid(bidB, viewB);
  const okA = validA.valid ? bidA : null;
  const okB = validB.valid ? bidB : null;

  let winner = null;
  let wonBy = 'no-valid-bid';
  if (okA !== null && okB !== null) {
    if (okA < okB) {
      winner = 'A';
      wonBy = 'lowest-valid';
    } else if (okB < okA) {
      winner = 'B';
      wonBy = 'lowest-valid';
    } else if (TIE_PRIORITY_SEAT === 0) {
      winner = 'A';
      wonBy = 'tie-break';
    } else {
      winner = 'B';
      wonBy = 'tie-break';
    }
  } else if (okA !== null) {
    winner = 'A';
    wonBy = 'only-valid';
  } else if (okB !== null) {
    winner = 'B';
    wonBy = 'only-valid';
  }

  const cost = order.cost;
  const points = { A: 0, B: 0 };
  const spent = { A: 0, B: 0 };
  if (winner) {
    spent[winner] = order.size;
    points[winner] = (winner === 'A' ? okA : okB) - cost;
  }
  return {
    stepIndex: meta.stepIndex ?? 0,
    leg: meta.leg ?? 0,
    orderIndex: order.index,
    size: order.size,
    ceiling: order.ceiling,
    cost,
    capacityBefore: { A: capacityA, B: capacityB },
    bids: { A: okA === null ? null : okA, B: okB === null ? null : okB },
    rawBids: { A: bidA ?? null, B: bidB ?? null },
    validity: { A: validA.reason, B: validB.reason },
    winner,
    wonBy,
    spent,
    points,
    capacityAfter: { A: capacityA - spent.A, B: capacityB - spent.B },
  };
}

function botView(seed, leg, order, capacity, seat, history) {
  return Object.freeze({
    seed: String(seed),
    leg,
    orderIndex: order.index,
    size: order.size,
    ceiling: order.ceiling,
    cost: order.cost,
    capacity,
    ordersLeft: ORDERS_PER_LEG - order.index,
    seat,
    legHistory: history.map((step) => ({ ...step })),
  });
}

export function runDuel({ botA, botB, seed, bots }) {
  const fnA = typeof botA === 'function' ? botA : bots.get(botA);
  const fnB = typeof botB === 'function' ? botB : bots.get(botB);
  if (!fnA || !fnB) throw new Error(`Unknown bot: ${!fnA ? botA : botB}`);
  const seedText = String(seed ?? '1042').trim() || '1042';
  const orders = generateOrders(seedText);
  const steps = [];
  const totals = { A: 0, B: 0 };
  let stepIndex = 0;

  for (let leg = 0; leg < 2; leg++) {
    const names = leg === 0 ? { A: botA, B: botB } : { A: botB, B: botA };
    const fns = leg === 0 ? { A: fnA, B: fnB } : { A: fnB, B: fnA };
    let capA = START_CAPACITY;
    let capB = START_CAPACITY;
    let legHistory = [];
    for (const order of orders) {
      const viewA = botView(seedText, leg, order, capA, 'A', legHistory);
      const viewB = botView(seedText, leg, order, capB, 'B', legHistory);
      const bidA = fnA(viewA);
      const bidB = fnB(viewB);
      const step = resolveOrder(order, bidA, bidB, capA, capB, { stepIndex, leg });
      step.totalsBefore = { A: totals.A, B: totals.B };
      totals.A += step.points.A;
      totals.B += step.points.B;
      step.totalsAfter = { A: totals.A, B: totals.B };
      steps.push(step);
      legHistory.push(step);
      capA = step.capacityAfter.A;
      capB = step.capacityAfter.B;
      stepIndex++;
    }
  }

  const result = totals.A === totals.B ? 'draw' : totals.A > totals.B ? 'A' : 'B';
  const log = {
    format: 'botarena-duel/v1',
    seed: seedText,
    botA: typeof botA === 'string' ? botA : 'Custom A',
    botB: typeof botB === 'string' ? botB : 'Custom B',
    tiePriority: TIE_PRIORITY_LABEL,
    orders,
    steps,
    totals,
    result,
  };
  log.hash = logHash(log);
  return log;
}

export function canonicalString(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalString).join(',')}]`;
  const keys = Object.keys(value).filter((key) => value[key] !== undefined).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalString(value[key])}`).join(',')}}`;
}

export function logHash(log) {
  const body = { ...log };
  delete body.hash;
  const text = canonicalString(body);
  const bytes = new TextEncoder().encode(text);
  let h = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < bytes.length; i++) {
    h = ((h ^ BigInt(bytes[i])) * prime) & mask;
  }
  return h.toString(16).toUpperCase().padStart(16, '0');
}

export function explainStep(step, botAName = 'A', botBName = 'B') {
  const costText = `cost ${step.cost} (3 x ${step.size})`;
  const bidText = (seat) => {
    const bid = step.bids[seat];
    if (bid === null) {
      const reason = step.validity[seat];
      if (reason === 'insufficient-capacity') return `pass (only ${step.capacityBefore[seat]} units left, need ${step.size})`;
      if (reason === 'at-or-below-cost') return `invalid ${step.rawBids[seat]} (<= cost ${step.cost})`;
      if (reason === 'above-ceiling') return `invalid ${step.rawBids[seat]} (> ceiling ${step.ceiling})`;
      return 'pass';
    }
    return `bid ${bid}`;
  };
  const name = (seat) => (seat === 'A' ? botAName : botBName);
  if (!step.winner) {
    return `No valid bid: ${name('A')} ${bidText('A')}, ${name('B')} ${bidText('B')} against ${costText}. Order unclaimed.`;
  }
  const winnerName = name(step.winner);
  const loser = step.winner === 'A' ? 'B' : 'A';
  const earned = step.points[step.winner];
  const base = `${winnerName} wins with ${bidText(step.winner)} vs ${name(loser)} ${bidText(loser)} (${costText}); +${earned} pts`;
  if (step.wonBy === 'tie-break') return `${base}. Equal bids -> fixed priority: ${TIE_PRIORITY_LABEL}.`;
  if (step.wonBy === 'only-valid') return `${base}. Only valid bid on the board.`;
  return `${base}. Lowest valid bid wins.`;
}

export function scoreLegs(log) {
  const legs = [0, 1].map((leg) => {
    const steps = log.steps.filter((step) => step.leg === leg);
    const last = steps[steps.length - 1];
    return {
      leg,
      A: last ? last.totalsAfter.A - (log.steps.find((s) => s.leg === leg).totalsBefore.A) : 0,
      B: last ? last.totalsAfter.B - (log.steps.find((s) => s.leg === leg).totalsBefore.B) : 0,
      claimed: steps.filter((s) => s.winner).length,
    };
  });
  return legs;
}

export function verifyLog(log) {
  if (!log || !Array.isArray(log.orders) || !Array.isArray(log.steps)) return false;
  if (log.orders.length !== ORDERS_PER_LEG || log.steps.length !== ORDERS_PER_LEG * 2) return false;
  if (generateOrders(log.seed).some((order, i) => order.size !== log.orders[i].size || order.ceiling !== log.orders[i].ceiling)) return false;
  const recomputed = logHash(log);
  return typeof log.hash === 'string' && log.hash.length === 16 && recomputed === log.hash.toUpperCase();
}
