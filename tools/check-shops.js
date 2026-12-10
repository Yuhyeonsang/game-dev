// Run with node tools/check-shops.js.
for (const file of ['data/sea', 'core/routes', 'core/trade', 'core/market', 'core/craft', 'core/fleet',
  'core/state', 'core/officer', 'core/rank', 'core/sim', 'core/expedition', 'core/quest']) {
  require('../src/' + file);
}
const { DATA, Market, State } = globalThis.G;
const now = Date.UTC(2026, 0, 1);
Market.now = () => now;

let failed = false, empty = 0, shopCount = 0;
const specialistCounts = [], brokerCounts = [];
const fail = message => { failed = true; console.error(message); };
const ids = new Set(DATA.goods.map(good => good.id));
if (DATA.ports.length !== 19 || ids.size !== DATA.goods.length) fail('Unexpected port count or duplicate good IDs');
if (ids.size < 120 || ids.size > 150) fail('Expected 120–150 goods');
for (const shop of DATA.shops) {
  const pool = DATA.goods.filter(good => good.shop === shop.id).length;
  console.log(`${shop.id}: pool=${pool}`);
  if (pool < 8) fail(`Undersized pool: ${shop.id}`);
}

for (const port of DATA.ports) {
  const state = State.create(now, { manual: true });
  state.voyage.port = port.id;
  if (!port.shops.some(shop => shop.id === 'clothes')) fail(`No clothing shop: ${port.id}`);
  for (const shop of [null, ...port.shops]) {
    const counts = { buy: 0, sell: 0, null: 0, nonfinite: 0, zeroPrice: 0, zeroStock: 0, unexpectedZeroStock: 0 };
    const goods = DATA.goods.filter(good => !shop || good.shop === shop.id);
    const clothing = shop?.id === 'clothes' ? { national: 0, imported: 0 } : null;
    const checkPrice = (unit, total, expected) => {
      for (const price of expected ? [unit, total] : [unit]) {
        if (price == null) counts.null++;
        else if (!Number.isFinite(price)) counts.nonfinite++;
        else if (price <= 0) counts.zeroPrice++;
      }
    };
    for (const good of goods) {
      const id = good.id;
      const supplied = Market.supply(port.id, id);
      const expectedStock = shop ? supplied && !Market.isRestricted(port.id, id)
        : (supplied || !good.expansion) && !Market.isRare(port.id, id);
      const buy = Market.quote(state, port.id, id, 'buy', 1, shop?.id);
      if (buy.maxQty >= 1 && buy.total > 0) {
        counts.buy++;
        if (clothing && port.nationalClothes.includes(id) && ['origin', 'relay'].includes(supplied)) clothing.national++;
        if (clothing && supplied === 'import') {
          clothing.imported++;
          if (good.grade === 'common' || good.base < 30 || port.price[id] <= 1) {
            fail(`Import lacks a premium: ${port.id}/${id}`);
          }
        }
      }
      if (!buy.stock) {
        counts.zeroStock++;
        if (expectedStock) counts.unexpectedZeroStock++;
      }
      if (expectedStock ? buy.maxQty < 1 : buy.maxQty > 0) fail(`Unexpected buy limit: ${port.id}/${shop?.id ?? 'broker'}/${id}`);
      checkPrice(buy.unit, buy.total, expectedStock || buy.stock > 0);
      if (!Number.isFinite(good.base) || good.base <= 0 || !Number.isInteger(good.w) || good.w <= 0) {
        fail(`Invalid base price or weight: ${id}`);
      }
      // Seed one unit at a time so every sell quote is executable without filling the hold.
      state.hold[id] = { qty: 1, cost: good.base };
      const sell = Market.quote(state, port.id, id, 'sell', 1, shop?.id);
      delete state.hold[id];
      if (sell.maxQty >= 1 && sell.total > 0) counts.sell++;
      checkPrice(sell.unit, sell.total, true);
    }
    const label = `${port.id}/${shop?.id ?? 'broker'}`;
    console.log(label, Object.entries({ ...counts, ...clothing }).map(([key, count]) => `${key}=${count}`).join(' '));
    if (clothing && (clothing.national < 3 || clothing.national <= counts.buy / 2 || clothing.imported !== 2)) {
      fail(`Unexpected clothing selection: ${label}`);
    }
    if (!counts.buy) empty++;
    if (shop) specialistCounts.push(counts.buy);
    else brokerCounts.push(counts.buy);
    if (counts.buy < 6 || counts.sell !== goods.length ||
        counts.null || counts.nonfinite || counts.zeroPrice || counts.unexpectedZeroStock) fail(`Shop check failed: ${label}`);
    shopCount++;
  }
}

const range = counts => `${Math.min(...counts)}–${Math.max(...counts)}`;
console.log(`${DATA.ports.length} ports, ${shopCount} shops, ${DATA.goods.length} goods, ${empty} empty`);
console.log(`Buyable goods: specialists ${range(specialistCounts)}, brokers ${range(brokerCounts)}`);
process.exitCode = Number(failed);
