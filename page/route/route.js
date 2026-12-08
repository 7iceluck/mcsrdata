const elements = {
  error: document.getElementById("load-error"),
  form: document.getElementById("simulation-form"),
  simulationCount: document.getElementById("simulation-count"),
  goldCount: document.getElementById("gold-count"),
  goldUnit: document.getElementById("gold-unit"),
  chestCount: document.getElementById("chest-count"),
  presetCategory: document.getElementById("preset-category"),
  presetList: document.getElementById("preset-list"),
  useChestGold: document.getElementById("use-chest-gold"),
  targets: {
    obsidian: document.getElementById("target-obsidian"),
    enderPearl: document.getElementById("target-ender-pearl"),
    potions: document.getElementById("target-potions"),
    explosives: document.getElementById("target-explosives"),
  },
  start: document.getElementById("start-button"),
  cancel: document.getElementById("cancel-button"),
  status: document.getElementById("simulation-status"),
  summary: document.getElementById("results-summary"),
  goalCards: document.getElementById("goal-cards"),
  goalChart: document.getElementById("goal-chart"),
  inventory: document.getElementById("inventory-results"),
  inventoryRows: document.getElementById("inventory-rows"),
};

const goalDefinitions = [
  { id: "obsidian", label: "Obsidian", iconId: "obsidian", itemIds: ["obsidian"] },
  { id: "enderPearl", label: "Ender pearls", iconId: "ender_pearl", itemIds: ["ender_pearl"] },
  {
    id: "potions",
    label: "Fire resistance potions",
    iconId: "potion",
    itemIds: ["potion", "splash_potion"],
  },
  {
    id: "explosives",
    label: "Explosives",
    iconId: "bed",
    itemIds: ["string", "crying_obsidian", "glowstone_dust"],
  },
];

const specialNames = {
  book: "Enchanted Book",
  piglin_banner_pattern: "Piglin Banner Pattern",
  music_disc_pigstep: "Pigstep Music Disc",
  spectral_arrow: "Spectral Arrow",
  netherite_scrap: "Netherite Scrap",
};

const routePresets = {
  bridge: [
    { name: "One triples", gold: 135, chests: 3 },
    { name: "Two triples", gold: 135, chests: 6 },
    { name: "No triples", gold: 135, chests: 2 },
  ],
  treasure: [
    { name: "Safe boomer", gold: 108, chests: 4 },
  ],
  housing: [
    { name: "Bad", gold: 99, chests: 3 },
    { name: "Single", gold: 99, chests: 4 },
    { name: "Triples", gold: 99, chests: 6 },
  ],
  stable: [
    { name: "8 goldblock", gold: 72, chests: 6 },
    { name: "12 goldblock", gold: 108, chests: 9 },
    { name: "Gap", gold: 97, chests: 0 },
    { name: "Triples gap", gold: 133, chests: 3 },
    { name: "Triples middle", gold: 133, chests: 4 },
  ],
};

let itemData = [];
let lootData;
let activeWorker;
let selectedGoalId;

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function humanize(id) {
  return (
    specialNames[id] ||
    id
      .split("_")
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ")
  );
}

function formatNumber(value, digits = 2) {
  return value.toLocaleString("en-US", { maximumFractionDigits: digits });
}

function formatPercent(probability) {
  const percent = probability * 100;
  return `${percent.toLocaleString("en-US", {
    maximumFractionDigits: percent < 1 ? 3 : 2,
  })}%`;
}

function renderRoutePresets() {
  const presets = routePresets[elements.presetCategory.value];
  elements.presetList.replaceChildren();
  presets.forEach((preset) => {
    const button = makeElement("button", "preset-button");
    button.type = "button";
    button.setAttribute("aria-pressed", "false");
    const chestLabel = preset.chests === 1 ? "chest" : "chests";
    button.append(
      makeElement("span", "preset-name", preset.name),
      makeElement(
        "span",
        "preset-details",
        `${formatNumber(preset.gold, 0)} ingots · ${preset.chests} ${chestLabel}`,
      ),
    );
    button.addEventListener("click", () => {
      elements.goldCount.value = String(preset.gold);
      elements.goldUnit.value = "ingots";
      elements.chestCount.value = String(preset.chests);
      elements.presetList.querySelectorAll(".preset-button").forEach((candidate) => {
        candidate.setAttribute("aria-pressed", String(candidate === button));
      });
    });
    elements.presetList.append(button);
  });
}

function integerRange(value, label) {
  const range = typeof value === "number" ? { min: value, max: value } : value;
  if (
    !range ||
    !Number.isFinite(range.min) ||
    !Number.isFinite(range.max) ||
    range.min < 0 ||
    range.max < range.min
  ) {
    throw new Error(`Invalid ${label} range in loot data.`);
  }
  const min = Math.ceil(range.min);
  const max = Math.floor(range.max);
  if (max < min) throw new Error(`No whole-number ${label} is available in loot data.`);
  return { min, max };
}

function countRange(entry) {
  const countFunction = (entry.functions || []).find(
    (fn) => fn.function === "minecraft:set_count",
  );
  return integerRange(countFunction ? countFunction.count : 1, `quantity for ${entry.name}`);
}

function parseLootTable(data, tableName) {
  if (!Array.isArray(data.pools) || data.pools.length === 0) {
    throw new Error(`${tableName} has no loot pools.`);
  }
  return data.pools.map((pool) => {
    if (!Array.isArray(pool.entries) || pool.entries.length === 0) {
      throw new Error(`${tableName} contains an empty loot pool.`);
    }
    const rolls = integerRange(pool.rolls, "pool roll");
    const outcomes = pool.entries.map((entry) => {
      const weight = entry.weight === undefined ? 1 : entry.weight;
      if (!Number.isFinite(weight) || weight <= 0) {
        throw new Error(`${tableName} contains an invalid entry weight.`);
      }
      if (entry.type === "minecraft:empty") {
        return { itemId: null, weight, min: 0, max: 0 };
      }
      if (entry.type !== "minecraft:item" || typeof entry.name !== "string" ||
          !entry.name.startsWith("minecraft:")) {
        throw new Error(`${tableName} contains an unsupported loot entry.`);
      }
      const itemId = entry.name.slice("minecraft:".length);
      return { itemId, weight, ...countRange(entry) };
    });
    return { ...rolls, outcomes };
  });
}

function prepareLoot(chestData, barterData) {
  const chestPools = parseLootTable(chestData, "Bastion chest loot");
  const barterPools = parseLootTable(barterData, "Piglin barter loot");
  if (barterPools.length !== 1) {
    throw new Error("Piglin barter data must contain exactly one pool.");
  }
  const ids = new Set();
  [...chestPools, ...barterPools].forEach((pool) => {
    pool.outcomes.forEach((outcome) => {
      if (outcome.itemId) ids.add(outcome.itemId);
    });
  });
  itemData = [...ids]
    .sort((a, b) => humanize(a).localeCompare(humanize(b), "en"))
    .map((id) => ({ id, name: humanize(id) }));
  const itemIndex = new Map(itemData.map((item, index) => [item.id, index]));
  const indexPools = (pools) =>
    pools.map((pool) => ({
      min: pool.min,
      max: pool.max,
      outcomes: pool.outcomes.map((outcome) => ({
        ...outcome,
        itemIndex: outcome.itemId === null ? -1 : itemIndex.get(outcome.itemId),
      })),
    }));
  return {
    chestPools: indexPools(chestPools),
    barterPools: indexPools(barterPools),
    items: itemData,
    goalItemIndexes: Object.fromEntries(
      goalDefinitions.map((goal) => [
        goal.id,
        goal.itemIds.map((id) => itemIndex.get(id)).filter((index) => index !== undefined),
      ]),
    ),
  };
}

function svgElement(name, attributes = {}) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", name);
  Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, value));
  return element;
}

function createDistributionChart(
  distribution,
  simulations,
  label,
  threshold,
  orientation = "horizontal",
) {
  const vertical = orientation === "vertical";
  const widget = makeElement("div", "distribution-widget");
  const heading = makeElement("div", "distribution-heading");
  const toggle = makeElement("div", "chart-toggle");
  toggle.setAttribute("role", "group");
  toggle.setAttribute("aria-label", "Frequency display");
  const wrap = makeElement("div", "chart-wrap");
  const tooltip = makeElement("div", "chart-tooltip");
  let frequencyMode = "frequency";
  [
    ["frequency", "Frequency"],
    ["at-least", "At Least"],
  ].forEach(([value, text]) => {
    const button = makeElement("button", "chart-toggle-button", text);
    button.type = "button";
    button.dataset.mode = value;
    button.setAttribute("aria-pressed", String(value === frequencyMode));
    button.addEventListener("click", () => {
      frequencyMode = value;
      toggle.querySelectorAll("button").forEach((candidate) => {
        candidate.setAttribute("aria-pressed", String(candidate === button));
      });
      drawChart();
    });
    toggle.append(button);
  });
  heading.append(toggle);
  widget.append(heading, wrap);

  const width = vertical ? 440 : 800;
  const height = vertical ? 520 : 280;
  const left = vertical ? 72 : 65;
  const right = vertical ? 24 : 28;
  const top = vertical ? 24 : 32;
  const bottom = vertical ? 58 : 46;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  function drawChart() {
    const values = frequencyMode === "at-least"
      ? (() => {
          let remaining = simulations;
          return [
            { x: 0, count: simulations },
            ...distribution.map(([x, count]) => {
              remaining -= count;
              return { x: x + 1, count: remaining };
            }),
          ];
        })()
      : distribution.map(([x, count]) => ({ x, count }));
    if (values.length === 0) values.push({ x: 0, count: simulations });

    const maxQuantity = Math.max(
      values[values.length - 1].x,
      threshold === undefined ? 0 : threshold,
      1,
    );
    const maxFrequency = frequencyMode === "at-least"
      ? 1
      : values.reduce(
          (maximum, value) => Math.max(maximum, value.count / simulations),
          0,
        );
    const frequencyMax = frequencyMode === "at-least"
      ? 1
      : maxFrequency > 0 ? maxFrequency * 1.15 : 1;
    const xFor = vertical
      ? (frequency) => left + (frequency / frequencyMax) * plotWidth
      : (quantity) => left + (quantity / maxQuantity) * plotWidth;
    const yFor = vertical
      ? (quantity) => top + plotHeight - (quantity / maxQuantity) * plotHeight
      : (frequency) => top + plotHeight - (frequency / frequencyMax) * plotHeight;
    const pointPosition = (value) => ({
      x: vertical
        ? xFor(value.count / simulations)
        : xFor(value.x),
      y: vertical
        ? yFor(value.x)
        : yFor(value.count / simulations),
    });
    const svg = svgElement("svg", {
      viewBox: `0 0 ${width} ${height}`,
      class: "distribution-chart",
      role: "img",
      "aria-label": vertical
        ? `${label} distribution with quantity on the vertical axis and frequency on the horizontal axis`
        : `${label} frequency distribution`,
    });

    for (let tick = 0; tick <= 4; tick += 1) {
      if (vertical) {
        const x = left + (plotWidth * tick) / 4;
        const frequency = frequencyMax * tick / 4;
        svg.append(
          svgElement("line", {
            x1: x,
            x2: x,
            y1: top,
            y2: top + plotHeight,
            class: "chart-grid",
          }),
          svgElement("text", {
            x,
            y: height - 31,
            "text-anchor": "middle",
            class: "chart-axis",
          }),
        );
        svg.lastChild.textContent = formatPercent(frequency);
      } else {
        const y = top + (plotHeight * tick) / 4;
        const frequency = frequencyMax * (1 - tick / 4);
        svg.append(
          svgElement("line", {
            x1: left,
            x2: width - right,
            y1: y,
            y2: y,
            class: "chart-grid",
          }),
          svgElement("text", {
            x: left - 9,
            y: y + 4,
            "text-anchor": "end",
            class: "chart-axis",
          }),
        );
        svg.lastChild.textContent = formatPercent(frequency);
      }
    }

    if (vertical) {
      const quantityTicks = [...new Set([0, Math.round(maxQuantity / 2), maxQuantity])];
      quantityTicks.forEach((quantity) => {
        const y = yFor(quantity);
        svg.append(
          svgElement("line", {
            x1: left,
            x2: width - right,
            y1: y,
            y2: y,
            class: "chart-grid",
          }),
          svgElement("text", {
            x: left - 9,
            y: y + 4,
            "text-anchor": "end",
            class: "chart-axis",
          }),
        );
        svg.lastChild.textContent = formatNumber(quantity, 0);
      });
    } else {
      const quantityTicks = [...new Set([0, Math.round(maxQuantity / 2), maxQuantity])];
      quantityTicks.forEach((quantity) => {
        const x = xFor(quantity);
        svg.append(
          svgElement("line", {
            x1: x,
            x2: x,
            y1: top,
            y2: top + plotHeight,
            class: "chart-grid",
          }),
          svgElement("text", {
            x,
            y: height - 17,
            "text-anchor": "middle",
            class: "chart-axis",
          }),
        );
        svg.lastChild.textContent = formatNumber(quantity, 0);
      });
    }

    const stride = Math.max(1, Math.ceil(values.length / 700));
    const points = values.filter((_, index) => index % stride === 0);
    if (points[points.length - 1] !== values[values.length - 1]) {
      points.push(values[values.length - 1]);
    }
    const first = points[0];
    const firstPosition = pointPosition(first);
    let linePath = `M ${firstPosition.x} ${firstPosition.y}`;
    let areaPath = vertical
      ? `M ${left} ${firstPosition.y} L ${firstPosition.x} ${firstPosition.y}`
      : `M ${firstPosition.x} ${top + plotHeight} L ${firstPosition.x} ${firstPosition.y}`;
    for (let index = 1; index < points.length; index += 1) {
      const previous = points[index - 1];
      const point = points[index];
      const position = pointPosition(point);
      if (!vertical && frequencyMode === "at-least") {
        const previousPosition = pointPosition(previous);
        linePath += ` L ${position.x} ${previousPosition.y} L ${position.x} ${position.y}`;
        areaPath += ` L ${position.x} ${previousPosition.y} L ${position.x} ${position.y}`;
      } else {
        linePath += ` L ${position.x} ${position.y}`;
        areaPath += ` L ${position.x} ${position.y}`;
      }
    }
    const lastPosition = pointPosition(points[points.length - 1]);
    areaPath += vertical
      ? ` L ${left} ${lastPosition.y} Z`
      : ` L ${lastPosition.x} ${top + plotHeight} Z`;
    svg.append(
      svgElement("path", { d: areaPath, class: "chart-area" }),
      svgElement("path", { d: linePath, class: "chart-line" }),
    );

    if (threshold !== undefined) {
      if (vertical) {
        const y = yFor(threshold);
        svg.append(
          svgElement("line", {
            x1: left,
            x2: width - right,
            y1: y,
            y2: y,
            class: "chart-threshold",
          }),
          svgElement("text", {
            x: left + 5,
            y: Math.min(top + plotHeight - 4, Math.max(top + 12, y - 6)),
            "text-anchor": "start",
            class: "chart-axis",
          }),
        );
        svg.lastChild.textContent = `Target ${formatNumber(threshold, 0)}`;
      } else {
        const x = xFor(threshold);
        svg.append(
          svgElement("line", {
            x1: x,
            x2: x,
            y1: top,
            y2: top + plotHeight,
            class: "chart-threshold",
          }),
          svgElement("text", {
            x: Math.min(width - right, Math.max(left, x)),
            y: top - 7,
            "text-anchor": x > width - 125 ? "end" : "start",
            class: "chart-axis",
          }),
        );
        svg.lastChild.textContent = `Target ${formatNumber(threshold, 0)}`;
      }
    }

    const guide = svgElement("line", {
      x1: left,
      x2: vertical ? width - right : left,
      y1: vertical ? top + plotHeight : top,
      y2: vertical ? top + plotHeight : top + plotHeight,
      class: "chart-guide",
      visibility: "hidden",
    });
    const point = svgElement("circle", {
      cx: left,
      cy: top + plotHeight,
      r: 4,
      class: "chart-point",
      visibility: "hidden",
    });
    svg.append(guide, point);

    const xLabel = svgElement("text", {
      x: left + plotWidth / 2,
      y: height - (vertical ? 4 : 2),
      "text-anchor": "middle",
      class: "chart-axis",
    });
    xLabel.textContent = vertical
      ? frequencyMode === "at-least" ? "At Least Frequency" : "Frequency"
      : label;
    svg.append(xLabel);
    const yLabel = svgElement("text", {
      x: 14,
      y: top + plotHeight / 2,
      "text-anchor": "middle",
      class: "chart-axis",
      transform: `rotate(-90 14 ${top + plotHeight / 2})`,
    });
    yLabel.textContent = vertical
      ? "Quantity"
      : frequencyMode === "at-least" ? "At Least Frequency" : "Frequency";
    svg.append(yLabel);

    svg.addEventListener("pointermove", (event) => {
      const bounds = svg.getBoundingClientRect();
      const pointerX = ((event.clientX - bounds.left) / bounds.width) * width;
      const pointerY = ((event.clientY - bounds.top) / bounds.height) * height;
      const quantityPosition = vertical
        ? (pointerY - top) / plotHeight
        : (pointerX - left) / plotWidth;
      const targetQuantity = Math.max(
        0,
        Math.min(maxQuantity, vertical
          ? maxQuantity - quantityPosition * maxQuantity
          : quantityPosition * maxQuantity),
      );
      let value;
      let tooltipLabel;
      let quantity;
      let frequency;
      if (frequencyMode === "at-least") {
        quantity = Math.floor(targetQuantity);
        let low = 0;
        let high = values.length;
        while (low < high) {
          const middle = (low + high) >>> 1;
          if (values[middle].x <= quantity) low = middle + 1;
          else high = middle;
        }
        value = values[Math.max(0, low - 1)];
        tooltipLabel = `At least ${label.toLowerCase()}: ${formatNumber(quantity, 0)}`;
        frequency = value.count / simulations;
      } else {
        let low = 0;
        let high = values.length - 1;
        while (low < high) {
          const middle = (low + high) >>> 1;
          if (values[middle].x < targetQuantity) low = middle + 1;
          else high = middle;
        }
        const index = low > 0 && targetQuantity - values[low - 1].x <= values[low].x - targetQuantity
          ? low - 1
          : low;
        value = values[index];
        quantity = value.x;
        frequency = value.count / simulations;
        tooltipLabel = `${label}: ${formatNumber(quantity, 0)}`;
      }
      const selectedQuantity = frequencyMode === "at-least" ? quantity : value.x;
      const selectedPosition = vertical
        ? { x: xFor(frequency), y: yFor(selectedQuantity) }
        : { x: xFor(selectedQuantity), y: yFor(frequency) };
      guide.setAttribute("x1", String(vertical ? left : selectedPosition.x));
      guide.setAttribute("x2", String(vertical ? width - right : selectedPosition.x));
      guide.setAttribute("y1", String(vertical ? selectedPosition.y : top));
      guide.setAttribute("y2", String(vertical ? selectedPosition.y : top + plotHeight));
      guide.setAttribute("visibility", "visible");
      point.setAttribute("cx", String(selectedPosition.x));
      point.setAttribute("cy", String(selectedPosition.y));
      point.setAttribute("visibility", "visible");
      tooltip.replaceChildren(
        makeElement("strong", "", tooltipLabel),
        makeElement(
          "span",
          "",
          frequencyMode === "at-least"
            ? `Runs meeting threshold: ${formatNumber(value.count, 0)}`
            : `Occurrences: ${formatNumber(value.count, 0)}`,
        ),
        document.createElement("br"),
        makeElement("span", "", `Frequency: ${formatPercent(frequency)}`),
      );
      const wrapBounds = wrap.getBoundingClientRect();
      tooltip.style.top = "8px";
      tooltip.style.display = "block";
      const maxLeft = Math.max(2, wrapBounds.width - tooltip.offsetWidth - 2);
      const pointerOffset = event.clientX - wrapBounds.left;
      tooltip.style.left = `${Math.max(2, Math.min(maxLeft, pointerOffset - tooltip.offsetWidth / 2))}px`;
    });
    svg.addEventListener("pointerleave", () => {
      guide.setAttribute("visibility", "hidden");
      point.setAttribute("visibility", "hidden");
      tooltip.style.display = "none";
    });
    wrap.replaceChildren(svg, tooltip);
  }

  drawChart();
  return widget;
}

function makeItemCell(item) {
  const cell = makeElement("td", "item-cell");
  const wrap = makeElement("div", "item-wrap");
  const image = makeElement("img", "item-icon");
  image.alt = "";
  image.loading = "lazy";
  window.setMinecraftItemIcon(image, item.id);
  const label = makeElement("span", "item-label");
  label.append(
    makeElement("span", "item-name", item.name),
    makeElement("span", "item-id", `minecraft:${item.id}`),
  );
  wrap.append(image, label);
  cell.append(wrap);
  return cell;
}

function getThresholdInputs() {
  return {
    obsidian: Number(elements.targets.obsidian.value),
    enderPearl: Number(elements.targets.enderPearl.value),
    potions: Number(elements.targets.potions.value),
    explosives: Number(elements.targets.explosives.value),
  };
}

function renderGoalCards(results, thresholds, simulations) {
  elements.goalCards.replaceChildren();
  if (!results) selectedGoalId = undefined;
  goalDefinitions.forEach((goal) => {
    const result = results ? results.goals[goal.id] : undefined;
    const card = makeElement("article", "goal-card");
    const button = makeElement("button", "goal-card-button");
    button.type = "button";
    button.disabled = !result;
    button.setAttribute("aria-pressed", String(selectedGoalId === goal.id));
    const icon = makeElement("img", "goal-icon");
    icon.alt = "";
    if (goal.iconId === "bed") {
      icon.src = "/assets/img/Invicon_White_Bed.png";
    } else {
      window.setMinecraftItemIcon(icon, goal.iconId);
    }
    const copy = makeElement("span", "goal-copy");
    copy.append(
      makeElement("span", "goal-name", goal.label),
      makeElement("span", "goal-threshold", `More than ${formatNumber(thresholds[goal.id], 0)}`),
    );
    const percent = makeElement("strong", "goal-percent", "—");
    button.append(icon, copy, percent);
    card.append(button);
    if (result) {
      button.addEventListener("click", () => {
        selectedGoalId = selectedGoalId === goal.id ? undefined : goal.id;
        renderGoalCards(results, thresholds, simulations);
      });
      const successes = result.distribution.reduce(
        (sum, [value, count]) => sum + (value > thresholds[goal.id] ? count : 0),
        0,
      );
      percent.textContent = formatPercent(successes / simulations);
    }
    elements.goalCards.append(card);
  });
  renderGoalChart(results, thresholds, simulations);
}

function renderGoalChart(results, thresholds, simulations) {
  const goal = goalDefinitions.find((definition) => definition.id === selectedGoalId);
  const result = goal && results ? results.goals[goal.id] : undefined;
  elements.goalChart.replaceChildren();
  elements.goalChart.hidden = !result;
  if (!result) return;
  elements.goalChart.append(
    makeElement("p", "distribution-caption", `${goal.label} · simulated frequency distribution`),
    createDistributionChart(
      result.distribution,
      simulations,
      goal.label,
      thresholds[goal.id],
    ),
  );
}

function summarizeDistribution(distribution, simulations) {
  let sum = 0;
  let cumulative = 0;
  const lowerMiddle = Math.floor((simulations - 1) / 2);
  const upperMiddle = Math.floor(simulations / 2);
  let lower;
  let upper;
  for (const [value, count] of distribution) {
    sum += value * count;
    cumulative += count;
    if (lower === undefined && cumulative > lowerMiddle) lower = value;
    if (cumulative > upperMiddle) {
      upper = value;
      break;
    }
  }
  return { mean: sum / simulations, median: (lower + upper) / 2 };
}

function createInventoryRow(item, result, simulations) {
  const fragment = document.createDocumentFragment();
  const row = makeElement("tr", "inventory-row");
  row.tabIndex = 0;
  row.setAttribute("role", "button");
  row.setAttribute("aria-expanded", "false");
  row.append(
    makeItemCell(item),
    makeElement("td", "numeric", formatNumber(result.mean)),
    makeElement("td", "numeric", formatNumber(result.median)),
    makeElement("td", "numeric", formatNumber(result.meanTimes)),
  );
  const detail = makeElement("tr", "inventory-chart-row");
  detail.hidden = true;
  const cell = makeElement("td", "inventory-chart-cell");
  cell.colSpan = 4;
  cell.append(
    makeElement("p", "distribution-caption", `${item.name} · quantity frequency distribution`),
    createDistributionChart(result.distribution, simulations, "Quantity obtained"),
  );
  detail.append(cell);
  const toggle = () => {
    const expanded = row.getAttribute("aria-expanded") === "true";
    row.setAttribute("aria-expanded", String(!expanded));
    detail.hidden = expanded;
  };
  row.addEventListener("click", toggle);
  row.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      toggle();
    }
  });
  fragment.append(row, detail);
  return fragment;
}

function renderInventory(results, simulations) {
  elements.inventoryRows.replaceChildren();
  const rows = results.items
    .map((result) => ({
      ...result,
      ...summarizeDistribution(result.distribution, simulations),
      meanTimes: summarizeDistribution(result.timesDistribution, simulations).mean,
    }))
    .sort((a, b) => b.mean - a.mean || a.id.localeCompare(b.id));
  const itemById = new Map(itemData.map((item) => [item.id, item]));
  rows.forEach((result) => {
    elements.inventoryRows.append(
      createInventoryRow(itemById.get(result.id), result, simulations),
    );
  });
  elements.inventory.hidden = false;
}

function renderResults(results, parameters) {
  activeResults = { ...results, simulations: parameters.simulations };
  const thresholds = getThresholdInputs();
  renderGoalCards(activeResults, thresholds, parameters.simulations);
  renderInventory(results, parameters.simulations);
  const chestLabel = parameters.chests === 1 ? "chest" : "chests";
  elements.summary.textContent =
    `Simulated ${formatNumber(parameters.simulations, 0)} routes with ${formatNumber(parameters.chests, 0)} ${chestLabel} and ${formatNumber(parameters.routeTradeIngots, 0)} starting trade ingots per route.`;
}

function setRunning(running) {
  elements.start.disabled = running;
  elements.cancel.hidden = !running;
  elements.start.textContent = running ? "Simulating…" : "Run Simulation";
}

function showError(message) {
  elements.status.classList.add("error");
  elements.status.textContent = message;
}

elements.form.addEventListener("submit", (event) => {
  event.preventDefault();
  elements.status.classList.remove("error");
  elements.status.textContent = "";
  const simulations = Number(elements.simulationCount.value);
  const gold = elements.goldCount.value === "" ? 0 : Number(elements.goldCount.value);
  const chests = elements.chestCount.value === "" ? 0 : Number(elements.chestCount.value);
  const thresholds = getThresholdInputs();
  if (!Number.isSafeInteger(simulations) || simulations < 1 || simulations > 1000000) {
    showError("Simulation runs must be a whole number between 1 and 1,000,000.");
    return;
  }
  if (!Number.isSafeInteger(gold) || gold < 0) {
    showError("Route gold must be a non-negative whole number.");
    return;
  }
  if (!Number.isSafeInteger(chests) || chests < 0) {
    showError("The number of chests must be a non-negative whole number.");
    return;
  }
  if (
    Object.values(elements.targets).some((input) => input.value === "") ||
    Object.values(thresholds).some((value) => !Number.isSafeInteger(value) || value < 0)
  ) {
    showError("All inventory targets must be non-negative whole numbers.");
    return;
  }
  const routeTradeIngots = gold * (elements.goldUnit.value === "blocks" ? 9 : 1);
  const maxWork = simulations * (
    chests * 8 + routeTradeIngots + (elements.useChestGold.checked ? chests * 24 : 0)
  );
  if (!Number.isSafeInteger(routeTradeIngots) || maxWork > 50000000) {
    showError("This setup exceeds the 50-million-roll safety limit. Reduce runs, route gold, or chests.");
    return;
  }
  if (activeWorker) activeWorker.terminate();
  elements.inventory.hidden = true;
  setRunning(true);
  elements.status.textContent = "Preparing simulation…";
  const parameters = {
    simulations,
    routeTradeIngots,
    chests,
    useChestGold: elements.useChestGold.checked,
    thresholds,
  };
  activeWorker = new Worker("./route-worker.js");
  activeWorker.addEventListener("message", (event) => {
    const message = event.data;
    if (message.type === "progress") {
      elements.status.textContent = `Simulating… ${message.percent}%`;
      return;
    }
    if (message.type === "error") {
      showError(message.message);
      activeWorker.terminate();
      activeWorker = undefined;
      setRunning(false);
      return;
    }
    if (message.type === "complete") {
      try {
        renderResults(message.results, parameters);
        elements.status.textContent = "Simulation complete.";
      } catch (error) {
        showError(
          `Could not display simulation results: ${
            error instanceof Error ? error.message : "An unknown rendering error occurred."
          }`,
        );
      } finally {
        activeWorker.terminate();
        activeWorker = undefined;
        setRunning(false);
      }
    }
  });
  activeWorker.addEventListener("error", (event) => {
    showError(`Simulation failed: ${event.message || "The simulation worker could not run."}`);
    activeWorker.terminate();
    activeWorker = undefined;
    setRunning(false);
  });
  activeWorker.postMessage({
    simulations: parameters.simulations,
    routeTradeIngots: parameters.routeTradeIngots,
    chests: parameters.chests,
    useChestGold: parameters.useChestGold,
    ...lootData,
  });
});

elements.cancel.addEventListener("click", () => {
  if (activeWorker) {
    activeWorker.terminate();
    activeWorker = undefined;
  }
  setRunning(false);
  elements.status.textContent = "Simulation cancelled.";
});

let activeResults;

Object.values(elements.targets).forEach((input) => {
  input.addEventListener("input", () => {
    if (Object.values(elements.targets).every((target) => target.value !== "")) {
      renderGoalCards(
        activeResults,
        getThresholdInputs(),
        activeResults ? activeResults.simulations : undefined,
      );
    }
  });
});

elements.presetCategory.addEventListener("change", renderRoutePresets);
renderRoutePresets();
renderGoalCards(null, getThresholdInputs());

document.querySelectorAll("[data-simulation-mode]").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelectorAll("[data-simulation-mode]").forEach((candidate) => {
      candidate.setAttribute("aria-pressed", String(candidate === button));
    });
  });
});

async function loadLootData() {
  const [chestResponse, barterResponse] = await Promise.all([
    fetch("../../data/bastion/bastion_other.json"),
    fetch("../../data/piglin/piglin_bartering.json"),
  ]);
  if (!chestResponse.ok) {
    throw new Error(`Bastion chest data request failed (HTTP ${chestResponse.status}).`);
  }
  if (!barterResponse.ok) {
    throw new Error(`Piglin barter data request failed (HTTP ${barterResponse.status}).`);
  }
  lootData = prepareLoot(await chestResponse.json(), await barterResponse.json());
  elements.start.disabled = false;
}

loadLootData().catch((error) => {
  elements.error.textContent =
    `Could not load route loot data: ${error.message} Open this page through a local web server instead of file://.`;
  elements.error.hidden = false;
});
