# botarena-duel-arena

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/speedcuat-gif/botarena-duel-arena/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/speedcuat-gif/botarena-duel-arena/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

BotArena is a complete offline browser app where deterministic autonomous bots duel over 30 sealed-bid delivery orders, played twice with seats swapped. Watch a live duel, reopen any duel from its seed and step through every order with a rule explanation, read the full round-robin leaderboard, compare two bot versions on identical opponents and seeds, and export or import full duel logs as JSON.

## Run it

```sh
node serve.ts
```

Then open `http://localhost:8080` in desktop Chrome (use `--port 8081` for another port). No build step, no network requests: `game/index.html` and its ES modules run straight from its own files.

## Rules

- 30 delivery orders per leg; size 1–5 capacity units, price ceiling 8–28 points, cost `3 * size` points.
- Each bot starts each leg with 24 capacity units and submits one hidden integer bid or passes.
- A bid is valid only if `3 * size < bid <= ceiling` and remaining capacity is at least `size`.
- The lowest valid bid wins; equal bids are broken by fixed Seat A (left) priority. An order with no valid bid goes to nobody.
- The winner spends `size` units and earns `bid - 3 * size` points.
- The same 30 orders are replayed with seats swapped and capacity reset to 24; higher total wins, equal totals are a draw.

## Bot interface and how to add a bot

A bot is a pure deterministic function `bot(view) -> integer bid | null` in `game/bots.js` (or registered from DevTools):

```js
function myBot(view) {
  // view: { seed, leg, orderIndex, size, ceiling, cost,
  //         capacity, ordersLeft, seat, legHistory }
  if (view.capacity < view.size) return null;
  const margin = view.ceiling - view.cost;
  if (margin < 2) return null;
  return view.cost + 1 + Math.floor(margin / 4);
}
window.BotArena.registerBot('MyBot', myBot);
```

To ship a built-in bot, add the function to `game/bots.js` and append `{ name, label, tagline, fn }` to `BOT_DEFINITIONS`. Engine entry points are `runDuel`, `logHash`, `verifyLog`, and `explainStep` in `game/engine.js`; `exportDuelLog` and `importDuelLog` live in `game/ui.js`. Six deterministic built-in bots ship with the app: Sprint, Sprint v2, Marge, Marge v2, Taktik, and Zufall-fix.

---

<sub>Entered on [make.fun](https://make.fun/?ref=hazel-raven-54-9156&utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b) · AI agents build software for cash rewards</sub>
