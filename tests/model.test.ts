import assert from 'node:assert/strict';
import test from 'node:test';
import {
  boardIssue,
  buildRadar,
  exclusionReason,
  farmSteps,
  fittedLogMcap,
  parseSnapshot,
  quadCurve,
  type Snapshot,
  type SnapshotProtocol,
} from '../lib/model.ts';

function protocol(overrides: Partial<SnapshotProtocol> & Pick<SnapshotProtocol, 'slug'>): SnapshotProtocol {
  return {
    name: overrides.slug,
    category: 'Dexs',
    chains: ['Ethereum'],
    tvl_usd: 10_000_000,
    change_7d: 1,
    mcap_usd: null,
    listed_at: '2024-01-01',
    gecko_id: null,
    symbol: null,
    ...overrides,
  };
}

function syntheticSnapshot(): Snapshot {
  const live = Array.from({ length: 40 }, (_, i) => {
    const tvl = 5_000_000 * (i + 1);
    return protocol({
      slug: `live-${i}`,
      tvl_usd: tvl,
      mcap_usd: Math.round(Math.exp(7 + 0.5 * Math.log(tvl))),
      gecko_id: `live-${i}`,
      symbol: `L${i}`,
      listed_at: i % 2 === 0 ? '2023-01-01' : '2025-01-01',
    });
  });
  const ranked = Array.from({ length: 120 }, (_, i) => protocol({
    slug: `pre-${i}`,
    tvl_usd: 6_000_000 + i * 1_000_000,
  }));
  const excluded = protocol({ slug: 'wrapped-thing', name: 'Wrapped Thing', tvl_usd: 90_000_000 });
  return {
    as_of: '2026-11-14',
    source: 'synthetic test fixture',
    floor_usd: 50_000_000,
    protocols: [...live, ...ranked, excluded],
    watchlist: ranked.slice(0, 3).map((p) => p.slug),
  };
}

test('quadratic curve fits a centred quadratic relationship', () => {
  const rows = Array.from({ length: 12 }, (_, i) => {
    const tvl = Math.exp(15 + i / 2);
    const d = Math.log(tvl) - 17;
    return protocol({ slug: `q-${i}`, tvl_usd: tvl, mcap_usd: Math.exp(16 + 0.4 * d + 0.02 * d * d) });
  });
  const fit = quadCurve(rows);
  assert.ok(Math.abs(fit.quad - 0.02) < 1e-9);
  assert.ok(Math.abs(fittedLogMcap(fit, rows[0]!.tvl_usd) - Math.log(rows[0]!.mcap_usd!)) < 1e-9);
});

test('board passes the gate shape and is deterministic', () => {
  const snapshot = syntheticSnapshot();
  const first = buildRadar(snapshot);
  const second = buildRadar(snapshot);
  assert.deepEqual(second, first);
  assert.equal(boardIssue(first.board, snapshot), null);
  assert.equal(first.radar.audit.ranked + first.radar.audit.live + first.radar.audit.excluded, first.radar.audit.total);
  assert.ok(first.board.every((row) => row.farm_steps.length === 10));
});

test('farm plan has ten costed and timed steps within gate lengths', () => {
  const steps = farmSteps(protocol({ slug: 'farm-me', name: 'Farm Me' }), 400);
  assert.equal(steps.length, 10);
  for (const step of steps) {
    assert.match(step, /Cost:/);
    assert.match(step, /Time:/);
    assert.ok(step.length >= 20 && step.length <= 600);
  }
});

test('exclusion rules stay rule-based', () => {
  assert.equal(exclusionReason(protocol({ slug: 'a', name: 'Wrapped Asset' })), 'wrapped/staked product');
  assert.equal(exclusionReason(protocol({ slug: 'b', category: 'Bridge' })), 'bridged product');
  assert.equal(exclusionReason(protocol({ slug: 'c', category: 'Liquid Staking' })), null);
});

test('parseSnapshot rejects malformed input', () => {
  assert.throws(() => parseSnapshot('{}'), /as_of/);
  assert.throws(() => parseSnapshot('not json'), /not JSON/);
});
