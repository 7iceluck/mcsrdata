const lootTables = [
  {
    id: "other",
    file: "bastion_other.json",
    name: "Generic",
    description: "All other bastion chests use this loot table, except for the three chest types listed below.",
  },
  {
    id: "bridge",
    file: "bastion_bridge.json",
    name: "Bridge",
    description: "Always contains a lodestone, so it is also called the Lodestone Chest. Located at the highest point of a Bridge Bastion.",
  },
  {
    id: "hoglin-stable",
    file: "bastion_hoglin_stable.json",
    name: "Stable",
    description: "Chests in the outer Stable area of a Hoglin Stables Bastion use this loot table.",
  },
  {
    id: "treasure",
    file: "bastion_treasure.json",
    name: "Treasure",
    description: "Chests in the bases beneath the Treasure Bastion use this loot table.",
  },
];

const armorIds = new Set([
  "golden_boots",
  "golden_chestplate",
  "golden_helmet",
  "golden_leggings",
]);
const enticingIds = new Set([
  "gold_ingot",
  "gold_block",
  ...armorIds,
  "gilded_blackstone",
]);
const sortState = new Map();
let selectedChestCount = 3;
let quickReferenceData;

function numericRange(value) {
  return typeof value === "number"
    ? { min: value, max: value }
    : { min: value.min, max: value.max };
}

function integerRange(range) {
  const values = [];
  for (
    let value = Math.ceil(range.min);
    value <= Math.floor(range.max);
    value += 1
  )
    values.push(value);
  if (!values.length)
    throw new Error(`Expected an integer range, got ${range.min}–${range.max}`);
  return values;
}

function countRange(entry) {
  const fn = (entry.functions || []).find(
    (candidate) => candidate.function === "minecraft:set_count",
  );
  return numericRange(fn ? fn.count : 1);
}

function rollRange(pool) {
  return integerRange(numericRange(pool.rolls));
}

function itemId(entry) {
  if (typeof entry.name !== "string")
    throw new Error("A non-empty loot entry has no item name.");
  return entry.name.replace(/^minecraft:/, "");
}

function humanize(id) {
  const specialNames = {
    book: "Enchanted Book",
    music_disc_pigstep: "Pigstep Music Disc",
    piglin_banner_pattern: "Piglin Banner Pattern",
  };
  return (
    specialNames[id] ||
    id
      .split("_")
      .map((part) => part[0].toUpperCase() + part.slice(1))
      .join(" ")
  );
}

function formatPercent(probability) {
  const value = probability * 100;
  return `${value.toLocaleString("en-US", { maximumFractionDigits: value < 1 ? 3 : 2 })}%`;
}

function formatNumber(value, digits = 2) {
  return value.toLocaleString("en-US", { maximumFractionDigits: digits });
}

function enchantmentSignature(entry) {
  const enchantments = (entry.functions || [])
    .filter(fn => fn.function === "minecraft:enchant_randomly")
    .map(fn => JSON.stringify(fn.enchantments || null))
    .sort();
  return enchantments.length ? enchantments.join("|") : "plain";
}

function enchantmentInfo(entry) {
  const enchantmentFunctions = (entry.functions || []).filter(
    fn => fn.function === "minecraft:enchant_randomly",
  );
  if (!enchantmentFunctions.length) return null;

  if (enchantmentFunctions.some(fn => !fn.enchantments)) {
    return "All eligible enchantments and levels are equally likely, including treasure enchantments.";
  }

  const names = new Set(enchantmentFunctions.flatMap(fn => fn.enchantments));
  const possible = [...names].map(enchantment => {
    const name = enchantment.replace(/^minecraft:/, "");
    if (name === "soul_speed") return "Soul Speed (levels I–III)";
    return humanize(name);
  }).join(", ");
  return `${possible}.`;
}

function calculateItems(data) {
  const items = new Map();
  data.pools.forEach((pool, index) => {
    const entries = pool.entries.filter(
      (entry) => entry.type !== "minecraft:empty",
    );
    const totalWeight = pool.entries.reduce(
      (sum, entry) => sum + (entry.weight ?? 1),
      0,
    );
    const byItem = new Map();
    entries.forEach((entry) => {
      const id = itemId(entry);
      const key = `${id}|${enchantmentSignature(entry)}`;
      const weight = entry.weight ?? 1;
      const stackRange = countRange(entry);
      const item = byItem.get(key) || {
        id,
        variant: enchantmentSignature(entry),
        weight: 0,
        weightedCount: 0,
        stackRanges: new Set(),
        entry,
      };
      item.weight += weight;
      item.weightedCount += (weight * (stackRange.min + stackRange.max)) / 2;
      item.stackRanges.add(
        stackRange.min === stackRange.max
          ? String(stackRange.min)
          : `${stackRange.min}–${stackRange.max}`,
      );
      byItem.set(key, item);
    });

    const rolls = rollRange(pool);
    const meanRolls =
      rolls.reduce((sum, value) => sum + value, 0) / rolls.length;
    byItem.forEach((item) => {
      const perRollChance = item.weight / totalWeight;
      const missChance =
        rolls.reduce(
          (sum, count) => sum + Math.pow(1 - perRollChance, count),
          0,
        ) / rolls.length;
      const itemKey = `${item.id}|${item.variant}`;
      const prior = items.get(itemKey) || {
        id: item.id,
        variant: item.variant,
        missChance: 1,
        expected: 0,
        rows: [],
      };
      prior.missChance *= missChance;
      prior.expected += (meanRolls * item.weightedCount) / totalWeight;
      prior.rows.push({
        pool: index + 1,
        poolRolls: rolls,
        rolls:
          Math.min(...rolls) === Math.max(...rolls)
            ? `${rolls[0]}`
            : `${Math.min(...rolls)}–${Math.max(...rolls)}`,
        rollMin: Math.min(...rolls),
        rollMax: Math.max(...rolls),
        stacks: [...item.stackRanges].join(" / "),
        stackMin: Math.min(
          ...entries
            .filter(
              (entry) =>
                itemId(entry) === item.id &&
                enchantmentSignature(entry) === item.variant,
            )
            .map((entry) => countRange(entry).min),
        ),
        stackMax: Math.max(
          ...entries
            .filter(
              (entry) =>
                itemId(entry) === item.id &&
                enchantmentSignature(entry) === item.variant,
            )
            .map((entry) => countRange(entry).max),
        ),
        weight: item.weight,
        totalWeight,
        poolChance: 1 - missChance,
        enchantment: enchantmentInfo(item.entry),
      });
      items.set(itemKey, prior);
    });
  });

  return [...items.values()].map((item) => ({
    ...item,
    chance: 1 - item.missChance,
    name: humanize(item.id),
    chests: item.missChance === 1 ? Infinity : 1 / (1 - item.missChance),
  }));
}

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function makeSortableHeader(label, key, tableId) {
  const th = document.createElement("th");
  th.scope = "col";
  const button = makeElement("button", "sort-button");
  button.type = "button";
  button.dataset.sortKey = key;
  button.dataset.label = label;
  button.append(
    makeElement("span", "sort-label", label),
    makeElement("span", "sort-icon", "↕"),
  );
  button.addEventListener("click", () => {
    const current = sortState.get(tableId);
    const direction =
      current?.key === key && current.direction === "asc" ? "desc" : "asc";
    sortState.set(tableId, { key, direction });
    renderAllTables();
  });
  th.append(button);
  return th;
}

function createTableSection(table, index) {
  sortState.set(table.id, { key: "name", direction: "asc" });
  const section = makeElement("section", "loot-section");
  section.id = `table-${table.id}`;
  const heading = makeElement("div", "section-heading");
  const title = makeElement(
    "h2",
    "section-title",
    `${String(index + 1).padStart(2, "0")} · ${table.name}`,
  );
  const source = makeElement("small", "source-file", table.file);
  const description = makeElement("p", "section-description", table.description);
  const copy = makeElement("div", "section-copy");
  const nameLine = makeElement("div", "section-name-line");
  nameLine.append(title, source);
  copy.append(nameLine, description);
  const count = makeElement("span", "item-count", "Loading…");
  count.dataset.itemCount = "";
  heading.append(copy, count);

  const content = makeElement("div", "section-content");
  content.append(makeElement("div", "pool-list"));
  section.append(heading, content);
  return section;
}

function rowSortValue(item, key) {
  if (key === "name") return item.name.toLocaleLowerCase();
  if (key === "stack") return item.row.stackMin;
  if (key === "weight") return item.row.weight / item.row.totalWeight;
  if (key === "chance") return item.chance;
  if (key === "expected") return item.expected;
  if (key === "chests") return item.chests;
  return 0;
}

function createPoolSubtable(table, poolNumber, poolRows) {
  const pool = makeElement("section", "pool-group");
  const rolls = integerRange(
    numericRange(table.data.pools[poolNumber - 1].rolls),
  );
  const rollLabel =
    Math.min(...rolls) === Math.max(...rolls)
      ? String(rolls[0])
      : `${Math.min(...rolls)}–${Math.max(...rolls)}`;
  const heading = makeElement("div", "pool-heading");
  heading.append(
    makeElement("h3", "pool-title", `Pool ${poolNumber}`),
    makeElement(
      "span",
      "pool-rolls",
      `${rollLabel} ${rollLabel === "1" ? "roll" : "rolls"}`,
    ),
  );

  const scroll = makeElement("div", "table-scroll");
  const htmlTable = document.createElement("table");
  const head = document.createElement("thead");
  const headRow = document.createElement("tr");
  [
    ["Item", "name"],
    ["Stack / roll", "stack"],
    ["Weight", "weight"],
    ["Chance", "chance"],
    ["Items / chest", "expected"],
    ["Chests / item", "chests"],
  ].forEach(([label, key]) =>
    headRow.append(makeSortableHeader(label, key, table.id)),
  );
  head.append(headRow);
  const body = document.createElement("tbody");

  if (!poolRows.length) {
    const emptyRow = document.createElement("tr");
    const cell = makeElement("td", "empty-state", "No matching items.");
    cell.colSpan = 6;
    emptyRow.append(cell);
    body.append(emptyRow);
  } else {
    poolRows.forEach((item) => {
      const row = document.createElement("tr");
      row.append(makeItemCell(item));
      row.append(makeElement("td", "stack numeric", item.row.stacks));
      row.append(
        makeElement(
          "td",
          "weight numeric",
          `${item.row.weight}/${item.row.totalWeight}`,
        ),
      );
      row.append(
        makeElement("td", "chance numeric", formatPercent(item.chance)),
      );
      row.append(
        makeElement("td", "expected numeric", formatNumber(item.expected)),
      );
      row.append(
        makeElement(
          "td",
          "chests numeric",
          Number.isFinite(item.chests) ? formatNumber(item.chests) : "∞",
        ),
      );
      body.append(row);
    });
  }

  htmlTable.append(head, body);
  scroll.append(htmlTable);
  pool.append(heading, scroll);
  return pool;
}

function makeItemCell(item) {
  const td = makeElement("td", "item-cell");
  const wrap = makeElement("div", "item-wrap");
  const image = makeElement("img", "item-icon");
  image.alt = "";
  image.loading = "lazy";
  window.setMinecraftItemIcon(image, item.id);
  const label = document.createElement("span");
  const displayName = item.name;
  const itemName = makeElement("span", item.enchantment ? "item-name enchanted" : "item-name", displayName);
  if (item.enchantment) {
    itemName.title = item.enchantment;
    itemName.tabIndex = 0;
    itemName.setAttribute("aria-label", `${displayName}. ${item.enchantment}`);
  }
  label.append(
    itemName,
    makeElement("span", "item-id", `minecraft:${item.id}`),
  );
  wrap.append(image, label);
  td.append(wrap);
  return td;
}

function renderRows(table) {
  const section = document.getElementById(`table-${table.id}`);
  const poolList = section.querySelector(".pool-list");
  const query = document
    .getElementById("search")
    .value.trim()
    .toLocaleLowerCase();
  const sort = sortState.get(table.id) || { key: "pool", direction: "asc" };
  const rows = table.items
    .flatMap((item) => item.rows.map((row) => ({ ...item, row, enchantment: row.enchantment })))
    .filter(
      (item) =>
        item.name.toLocaleLowerCase().includes(query) ||
        window.MCSRDataI18n.translate(item.name).toLocaleLowerCase().includes(query) ||
        item.id.toLocaleLowerCase().includes(query),
    )
    .sort((left, right) => {
      const a = rowSortValue(left, sort.key);
      const b = rowSortValue(right, sort.key);
      const compare = typeof a === "string" ? a.localeCompare(b, "en") : a - b;
      if (compare) return compare * (sort.direction === "asc" ? 1 : -1);
      return (
        left.name.localeCompare(right.name, "en") ||
        left.row.pool - right.row.pool
      );
    });

  section.querySelector("[data-item-count]").textContent =
    `${rows.length} ${rows.length === 1 ? "item row" : "item rows"}`;
  poolList.replaceChildren();
  const poolCount = table.data.pools.length;
  for (let poolNumber = 1; poolNumber <= poolCount; poolNumber += 1) {
    const poolRows = rows.filter((item) => item.row.pool === poolNumber);
    poolList.append(createPoolSubtable(table, poolNumber, poolRows));
  }
  section.querySelectorAll("th button").forEach((button) => {
    const active = button.dataset.sortKey === sort.key;
    button.setAttribute(
      "aria-sort",
      active ? (sort.direction === "asc" ? "ascending" : "descending") : "none",
    );
    button.querySelector(".sort-icon").textContent = active
      ? sort.direction === "asc"
        ? "↑"
        : "↓"
      : "↕";
  });
}

function renderAllTables() {
  lootTables.forEach(renderRows);
}

function distributionAdd(left, right) {
  const result = new Map();
  left.forEach((leftProbability, leftValue) => {
    right.forEach((rightProbability, rightValue) => {
      const total = leftValue + rightValue;
      result.set(
        total,
        (result.get(total) || 0) + leftProbability * rightProbability,
      );
    });
  });
  return result;
}

function rollDistribution(pool, targetValue) {
  const totalWeight = pool.entries.reduce(
    (sum, entry) => sum + (entry.weight ?? 1),
    0,
  );
  const distribution = new Map();
  pool.entries.forEach((entry) => {
    const weightProbability = (entry.weight ?? 1) / totalWeight;
    const units = targetValue(entry);
    if (units === 0) {
      distribution.set(0, (distribution.get(0) || 0) + weightProbability);
      return;
    }
    integerRange(countRange(entry)).forEach((count) => {
      const value = units * count;
      distribution.set(
        value,
        (distribution.get(value) || 0) +
          weightProbability / integerRange(countRange(entry)).length,
      );
    });
  });
  return distribution;
}

function poolDistribution(pool, targetValue) {
  const perRoll = rollDistribution(pool, targetValue);
  const distribution = new Map();
  const rolls = integerRange(numericRange(pool.rolls));
  rolls.forEach((rollCount) => {
    let outcome = new Map([[0, 1]]);
    for (let index = 0; index < rollCount; index += 1)
      outcome = distributionAdd(outcome, perRoll);
    const rollProbability = 1 / rolls.length;
    outcome.forEach((probability, value) => {
      distribution.set(
        value,
        (distribution.get(value) || 0) + probability * rollProbability,
      );
    });
  });
  return distribution;
}

function chestDistribution(data, targetValue) {
  return data.pools.reduce(
    (total, pool) =>
      distributionAdd(total, poolDistribution(pool, targetValue)),
    new Map([[0, 1]]),
  );
}

function repeatedChestDistribution(singleChest, count) {
  let total = new Map([[0, 1]]);
  for (let index = 0; index < count; index += 1)
    total = distributionAdd(total, singleChest);
  return total;
}

function renderDistributionTable(elementId, distribution, maximum, heading) {
  const table = document.getElementById(elementId);
  table.replaceChildren();
  const head = document.createElement("thead");
  const headRow = document.createElement("tr");
  const body = document.createElement("tbody");
  headRow.append(makeElement("th", "", heading));
  const atLeastRow = document.createElement("tr");
  atLeastRow.append(makeElement("th", "distribution-label", "At least"));
  const exactlyRow = document.createElement("tr");
  exactlyRow.append(makeElement("th", "distribution-label", "Exactly"));
  for (let amount = 0; amount <= maximum; amount += 1) {
    headRow.append(makeElement("th", "", String(amount)));
    const atLeast = [...distribution].reduce(
      (sum, [value, probability]) => sum + (value >= amount ? probability : 0),
      0,
    );
    atLeastRow.append(makeElement("td", "", formatPercent(atLeast)));
    exactlyRow.append(
      makeElement("td", "", formatPercent(distribution.get(amount) || 0)),
    );
  }
  head.append(headRow);
  body.append(atLeastRow, exactlyRow);
  table.append(head, body);
}

function chanceAny(pool, ids) {
  const itemWeight = pool.entries.reduce(
    (sum, entry) =>
      sum + (entry.name && ids.has(itemId(entry)) ? (entry.weight ?? 1) : 0),
    0,
  );
  const totalWeight = pool.entries.reduce(
    (sum, entry) => sum + (entry.weight ?? 1),
    0,
  );
  const perRollMiss = 1 - itemWeight / totalWeight;
  const rolls = integerRange(numericRange(pool.rolls));
  return (
    1 -
    rolls.reduce((sum, count) => sum + Math.pow(perRollMiss, count), 0) /
      rolls.length
  );
}

function chanceFoundInChest(tableData, ids) {
  return (
    1 -
    tableData.pools.reduce((miss, pool) => miss * (1 - chanceAny(pool, ids)), 1)
  );
}

function renderGoldenStats(tableData) {
  const table = document.getElementById("golden-stats");
  table.replaceChildren();
  const head = document.createElement("thead");
  const row = document.createElement("tr");
  row.append(makeElement("th", "", "Item group"));
  [1, 2, 3, 4].forEach(chests =>
    row.append(makeElement("th", "", `${chests} ${chests === 1 ? "chest" : "chests"}`)),
  );
  head.append(row);
  const body = document.createElement("tbody");
  [
    ["Golden armor", armorIds],
    ["Piglin-attracting gold items", enticingIds],
  ].forEach(([label, ids]) => {
    const chestChance = chanceFoundInChest(tableData, ids);
    const line = document.createElement("tr");
    line.append(makeElement("th", "", label));
    [1, 2, 3, 4].forEach(chests =>
      line.append(makeElement("td", "", formatPercent(1 - Math.pow(1 - chestChance, chests)))),
    );
    body.append(line);
  });
  table.append(head, body);
}

function renderQuickReference() {
  if (!quickReferenceData) return;
  const { obsidian, goldEquivalent } = quickReferenceData;
  renderDistributionTable(
    "obsidian-stats",
    repeatedChestDistribution(obsidian, selectedChestCount),
    20,
    "Obsidian",
  );
  renderDistributionTable(
    "gold-stats",
    repeatedChestDistribution(goldEquivalent, selectedChestCount),
    20,
    "Gold ingots",
  );
}

async function loadLootTables() {
  const container = document.getElementById("loot-tables");
  const nav = document.getElementById("section-nav");
  lootTables.forEach((table, index) => {
    const link = makeElement("a", "", table.name);
    link.href = `#table-${table.id}`;
    nav.append(link);
    container.append(createTableSection(table, index));
  });

  await Promise.all(
    lootTables.map(async (table) => {
      const response = await fetch(`../../data/bastion/${table.file}`);
      if (!response.ok)
        throw new Error(
          `${table.file} failed to load (HTTP ${response.status}).`,
        );
      const data = await response.json();
      if (!Array.isArray(data.pools))
        throw new Error(`${table.file} does not contain a valid pools array.`);
      table.data = data;
      table.items = calculateItems(data);
    }),
  );

  renderAllTables();

  const other = lootTables.find((table) => table.id === "other").data;
  const obsidian = chestDistribution(other, (entry) =>
    entry.name === "minecraft:obsidian" ? 1 : 0,
  );
  const goldEquivalent = chestDistribution(other, (entry) =>
    entry.name === "minecraft:gold_ingot"
      ? 1
      : entry.name === "minecraft:gold_block"
        ? 9
        : 0,
  );
  quickReferenceData = { other, obsidian, goldEquivalent };
  renderQuickReference();
  renderGoldenStats(other);
}

document.getElementById("search").addEventListener("input", renderAllTables);
const chestCountInput = document.getElementById("chest-count");
chestCountInput.addEventListener("change", () => {
  const chestCount = chestCountInput.valueAsNumber;
  if (!chestCountInput.checkValidity() || !Number.isSafeInteger(chestCount)) {
    chestCountInput.reportValidity();
    chestCountInput.value = String(selectedChestCount);
    return;
  }
  selectedChestCount = chestCount;
  renderQuickReference();
});
loadLootTables().catch((error) => {
  const message = document.getElementById("load-error");
  message.style.display = "block";
  message.textContent = `Loot data could not be loaded: ${error.message} Open this page through a local web server rather than file://.`;
  document.querySelectorAll("[data-item-count]").forEach((count) => {
    count.textContent = "Load failed";
  });
});
