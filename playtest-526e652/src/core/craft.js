// Port workshop queues use absolute milliseconds, like the delegated fleet.
var G = globalThis.G = globalThis.G || {};

G.Craft = (() => {
  const types = {
    textile: { name: '직물·염색 공방', icon: '🧵', ports: ['ningbo', 'guangzhou', 'naha', 'ayutthaya', 'banten', 'calicut'] },
    kiln: { name: '도자기 가마', icon: '🏺', ports: ['quanzhou', 'sakai', 'busan'] },
    forge: { name: '대장간', icon: '⚒️', ports: ['nagasaki', 'sakai', 'goa'] },
    herbal: { name: '약재 조제소', icon: '🌿', ports: ['malacca', 'ternate', 'colombo', 'calicut'] },
    artisan: { name: '칠기·공예 공방', icon: '🖌️', ports: ['nagasaki', 'naha', 'macau'] },
    yard: { name: '조선 자재 공방', icon: '🪚', ports: ['malacca', 'manila', 'hoian', 'brunei', 'aceh'] },
  };
  const recipes = [
    ['textile', 'silk_robe', 1, 25, 1, 'silk', 'paper'],
    ['textile', 'indigo_cloth', 1, 30, 1, 'cotton', 'dye'],
    ['textile', 'painted_cotton', 1, 35, 1, 'cotton', 'sappanwood'],
    ['textile', 'chintz_shawl', 1, 65, 2, 'chintz', 'cotton', 'dye'],
    ['kiln', 'blue_white', 1, 30, 1, 'porcelain', 'dye'],
    ['kiln', 'satsuma_cup', 1, 25, 1, 'porcelain', 'resin'],
    ['kiln', 'raku_bowl', 1, 35, 1, 'porcelain', 'paper'],
    ['kiln', 'celadon', 1, 65, 2, 'porcelain', 'resin', 'dye'],
    ['forge', 'bronze_mirror', 2, 35, 1, 'copper', 'tin'],
    ['forge', 'iron_tools', 2, 30, 1, 'iron_ingot', 'resin'],
    ['forge', 'bronze_bell', 2, 45, 1, 'copper', 'tin', 'resin'],
    ['forge', 'katana', 2, 75, 2, 'steel_ingot', 'iron_ingot', 'paper'],
    ['herbal', 'incense', 1, 25, 1, 'ginger', 'resin'],
    ['herbal', 'benzoin', 1, 35, 1, 'resin', 'cinnamon'],
    ['herbal', 'oolong', 2, 40, 1, 'tea', 'cinnamon'],
    ['herbal', 'camphor', 2, 65, 2, 'incense', 'aloe', 'resin'],
    ['artisan', 'lacquer', 1, 25, 1, 'resin', 'paper'],
    ['artisan', 'folding_fan', 2, 30, 1, 'paper', 'silk'],
    ['artisan', 'ryukyu_lacquer', 2, 40, 1, 'resin', 'sappanwood', 'dye'],
    ['artisan', 'mother_pearl_box', 2, 75, 2, 'lacquer', 'coral_beads', 'resin'],
    ['yard', 'rope', 2, 25, 1, 'cotton', 'rattan', 'paper'],
    ['yard', 'iron_nails', 3, 30, 1, 'iron_ingot', 'resin'],
    ['yard', 'bamboo_case', 2, 40, 1, 'rattan', 'beeswax'],
    ['yard', 'cork', 4, 65, 2, 'resin', 'sappanwood', 'beeswax'],
  ].map(([type, good, qty, sec, level, ...inputs]) => ({
    type, good, qty, sec, level, inputs, supplies: level,
  }));
  const byId = new Map(recipes.map(r => [r.good, r]));
  const workmanship = new Map(Object.entries({
    silk_robe: 10, indigo_cloth: 9, painted_cotton: 5, chintz_shawl: 15,
    blue_white: 9, celadon: 9, iron_tools: 1, bronze_bell: 3,
    benzoin: 3, lacquer: 8, folding_fan: 5, rope: 3, bamboo_case: 3,
  }));
  const MAX_DURATION = 75e3;
  const MAX_COST = 1e9;
  const stations = port => Object.entries(types).filter(([, t]) => t.ports.includes(port));
  const key = (port, type) => port + '.' + type;
  const validStation = (port, type) => stations(port).some(([id]) => id === type);
  const clock = t => Number.isSafeInteger(t) && t >= 0 && t <= 8640000000000000;
  const atPort = (s, port) => s.settings.manual && !s.exp && s.voyage.docked
    && !s.voyage.sailing && G.Sim.dockPort(s) === port && G.DATA.portById[port].area <= G.Routes.areaOf(s);
  const fail = reason => ({ ok: false, reason });
  const empty = () => ({ jobs: [], skill: {} });

  function level(xp) { return xp >= 10 ? 3 : xp >= 3 ? 2 : 1; }

  return {
    recipes, stations, empty,
    isProduct: good => byId.has(good),
    saleBonus: good => workmanship.get(good) || 0,
    workshop(s, port, type) {
      const xp = s.craft.skill[key(port, type)] || 0;
      const grade = level(xp);
      return { xp, grade, slots: grade + 1, jobs: s.craft.jobs.filter(j => j.port === port && j.type === type) };
    },
    preview(s, port, recipe, now) {
      const origins = new Set();
      let cost = 0, missing = 0, direct = 0;
      for (const good of recipe.inputs) {
        const cargo = s.hold[good];
        const lot = cargo && G.Market.cargoLots(s, good, cargo.qty)[0];
        if (lot?.port && G.Market.supply(lot.port, good) === 'origin') origins.add(G.DATA.portById[lot.port].nation);
        const units = G.Market.lotScale(s, good);
        if ((cargo?.qty || 0) < units) missing++;
        direct += G.Market.craftSale(s, port, good, units, lot ? G.Market.cargoLots(s, good, units) : [], now);
        cost += cargo ? cargo.cost / cargo.qty * units : G.Trade.price(port, good, now);
      }
      const quality = origins.size >= 2;
      const sale = G.Market.craftSale(s, port, recipe.good, recipe.qty, [{ qty: recipe.qty, crafted: true, quality }], now);
      const fee = recipe.supplies * 2;
      return { cost, quality, sale, missing, margin: sale - cost - fee, uplift: (sale - fee) / direct - 1 };
    },
    start(s, port, type, good, now) {
      const recipe = byId.get(good);
      if (!clock(now) || !recipe || recipe.type !== type || !validStation(port, type) || !atPort(s, port)) return fail('공방에 정박해 제작하세요');
      const { grade, slots, jobs } = this.workshop(s, port, type);
      if (grade < recipe.level) return fail('공방 숙련도가 부족해요');
      if (jobs.length >= slots) return fail('대기열이 가득 찼어요');
      if (s.supplies < recipe.supplies) return fail('물자가 부족해요');
      const { cost, quality, missing } = this.preview(s, port, recipe, now);
      if (missing || !Number.isFinite(cost) || cost < 0 || cost > MAX_COST) return fail('화물칸의 재료를 확인하세요');
      const start = Math.max(now, jobs.at(-1)?.finish ?? now);
      const finish = start + Math.ceil(recipe.sec * (1 - (grade - 1) * .15)) * 1000;
      if (!clock(finish)) return fail('제작 시간을 확인하세요');
      for (const input of recipe.inputs) {
        const units = G.Market.lotScale(s, input);
        G.Market.removeCargo(s, input, units);
        const remaining = s.voyage.lastTrip?.remaining;
        if (remaining?.[input]) remaining[input] = Math.max(0, remaining[input] - units);
      }
      s.supplies -= recipe.supplies;
      const job = { port, type, good, start, finish, quality, cost: cost + recipe.supplies * 2 };
      s.craft.jobs.push(job);
      return { ok: true, job };
    },
    collect(s, port, type, finish, now) {
      if (!clock(now) || !atPort(s, port) || !validStation(port, type)) return fail('맡긴 공방에 정박해 수령하세요');
      const i = s.craft.jobs.findIndex(j => j.port === port && j.type === type && j.finish === finish);
      const job = s.craft.jobs[i];
      if (!job || now < job.finish) return fail('아직 수령할 수 없어요');
      const { good, qty } = byId.get(job.good);
      if (G.Market.holdFree(s) < qty * G.DATA.goodById[good].w) return fail('화물칸이 부족해요');
      const cargo = s.hold[good] || { qty: 0, cost: 0 };
      const lots = G.Market.cargoLots(s, good, cargo.qty);
      lots.push({ port: null, qty, crafted: true, ...(job.quality ? { quality: true } : {}) });
      s.hold[good] = { qty: cargo.qty + qty, cost: cargo.cost + job.cost };
      s.cargoSources[good] = lots;
      s.craft.jobs.splice(i, 1);
      const id = key(port, type);
      s.craft.skill[id] = Math.min(10, (s.craft.skill[id] || 0) + 1);
      return { ok: true, good, qty, quality: job.quality };
    },
    clean(raw, area, savedAt) {
      const craft = empty();
      const latest = savedAt + MAX_DURATION * 4;
      for (const [type, { ports }] of Object.entries(types)) {
        for (const port of ports) {
          if (G.DATA.portById[port].area > area) continue;
          const id = key(port, type), xp = raw?.skill?.[id];
          if (Number.isSafeInteger(xp) && xp > 0) craft.skill[id] = Math.min(10, xp);
        }
      }
      if (!Array.isArray(raw?.jobs)) return craft;
      const queues = new Map();
      for (const j of raw.jobs) {
        const recipe = byId.get(j?.good);
        if (!recipe || j.type !== recipe.type || !validStation(j.port, j.type) || G.DATA.portById[j.port].area > area) continue;
        const id = key(j.port, j.type), queue = queues.get(id) || [];
        const grade = level(craft.skill[id] || 0);
        if (!clock(j.start) || !clock(j.finish)) continue;
        const duration = j.finish - j.start;
        if (grade < recipe.level || queue.length >= grade + 1
          || ![1, .85, .7].slice(0, grade).some(speed => duration === Math.ceil(recipe.sec * speed) * 1000)
          || j.finish > latest || j.start < (queue.at(-1)?.finish ?? 0)
          || !Number.isFinite(j.cost) || j.cost < recipe.supplies * 2 || j.cost > MAX_COST + 4) continue;
        const job = { port: j.port, type: j.type, good: j.good, start: j.start, finish: j.finish, quality: j.quality === true, cost: j.cost };
        queue.push(job);
        queues.set(id, queue);
        craft.jobs.push(job);
      }
      return craft;
    },
  };
})();
