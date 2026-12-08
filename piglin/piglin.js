const priorityIds = [
  "ender_pearl",
  "obsidian",
  "string",
  "nether_brick",
  "potion",
  "splash_potion",
  "glowstone_dust",
  "crying_obsidian",
  "soul_sand",
  "gravel",
  "iron_nugget",
];

const itemNames = {
  book: "Enchanted Book (Soul Speed)",
  iron_boots: "Iron Boots (Soul Speed)",
  potion: "Potion of Fire Resistance",
  splash_potion: "Splash Potion of Fire Resistance",
  iron_nugget: "Iron Nugget",
  quartz: "Nether Quartz",
  glowstone_dust: "Glowstone Dust",
  magma_cream: "Magma Cream",
  ender_pearl: "Ender Pearl",
  string: "String",
  fire_charge: "Fire Charge",
  gravel: "Gravel",
  leather: "Leather",
  nether_brick: "Nether Brick",
  obsidian: "Obsidian",
  crying_obsidian: "Crying Obsidian",
  soul_sand: "Soul Sand",
};

const presets = [
  { id: "treasure-12", name: "Treasure 12", ingots: 108, note: "2 on the bridge + 12 on the tower (2/3 chance each) + 2 inside the tower" },
  { id: "bridge", name: "Bridge", ingots: 127, note: "Chalice – golden helmet – golden pickaxe" },
  { id: "bridge-all", name: "Bridge ALL", ingots: 135, note: "All chalice items" },
  { id: "housing", name: "Housing", ingots: 99, note: "3 upper + 9 lower" },
  { id: "housing-standby", name: "Housing standby", ingots: 135, note: "11 regular + 4 standby" },
  { id: "stable-8", name: "Stable 8", ingots: 72, note: "Two triples" },
  { id: "stable-12", name: "Stable 12", ingots: 108, note: "Three triples" },
  { id: "stable-gap", name: "Stable Gap", ingots: 97, note: "Good Gap at 90% each" },
  { id: "stable-triple-gap", name: "Stable triple Gap", ingots: 133, note: "Good Gap + triple" },
  { id: "dream", name: "Dream", ingots: 262, note: "Give me back $100,000" },
];

const dreamReference = {
  id: "dream",
  itemId: "ender_pearl",
  times: 42,
  quantity: 273,
};

const elements = {
  error: document.getElementById("load-error"),
  poolWeight: document.getElementById("pool-weight"),
  probabilityRows: document.getElementById("probability-rows"),
  probabilityOther: document.getElementById("probability-other"),
  simulationForm: document.getElementById("simulation-form"),
  simulationCount: document.getElementById("simulation-count"),
  ingotCount: document.getElementById("ingot-count"),
  presetList: document.getElementById("preset-list"),
  startButton: document.getElementById("start-button"),
  cancelButton: document.getElementById("cancel-button"),
  status: document.getElementById("simulation-status"),
  results: document.getElementById("simulation-results"),
  resultsSummary: document.getElementById("results-summary"),
  resultRows: document.getElementById("result-rows"),
  resultsOther: document.getElementById("results-other"),
};

let itemData = [];
let activeWorker;
let selectedPresetId;

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function humanize(id) {
  return (
    itemNames[id] ||
    id
      .split("_")
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ")
  );
}

function countRange(entry) {
  const countFunction = (entry.functions || []).find(
    (fn) => fn.function === "minecraft:set_count",
  );
  if (!countFunction) return { min: 1, max: 1 };
  const count = countFunction.count;
  const range = typeof count === "number" ? { min: count, max: count } : count;
  if (
    !Number.isFinite(range.min) ||
    !Number.isFinite(range.max) ||
    range.min < 0 ||
    range.max < range.min
  ) {
    throw new Error(`Invalid quantity range for ${entry.name}.`);
  }
  const min = Math.ceil(range.min);
  const max = Math.floor(range.max);
  if (max < min) throw new Error(`No whole-number quantity is available for ${entry.name}.`);
  return { min, max };
}

function parseLootTable(data) {
  if (!Array.isArray(data.pools) || data.pools.length !== 1) {
    throw new Error("Barter data must contain exactly one loot pool.");
  }
  const entries = data.pools[0].entries;
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error("The barter data contains no item entries.");
  }

  const totalWeight = entries.reduce((sum, entry) => {
    const weight = entry.weight ?? 1;
    if (!Number.isFinite(weight) || weight <= 0) {
      throw new Error(`Invalid weight for ${entry.name || "unknown item"}.`);
    }
    return sum + weight;
  }, 0);
  const items = new Map();
  const outcomes = [];

  entries.forEach((entry) => {
    const weight = entry.weight ?? 1;
    if (entry.type === "minecraft:empty") {
      outcomes.push({ itemId: null, weight, min: 0, max: 0 });
      return;
    }
    if (
      typeof entry.name !== "string" ||
      !entry.name.startsWith("minecraft:")
    ) {
      throw new Error("The barter data contains an unrecognized item name.");
    }
    const id = entry.name.slice("minecraft:".length);
    const range = countRange(entry);
    const hasRandomEnchantment = (entry.functions || []).some(
      (fn) => fn.function === "minecraft:enchant_randomly",
    );
    let item = items.get(id);
    if (!item) {
      item = { id, weight: 0, ranges: new Set(), enchantment: null };
      items.set(id, item);
    }
    if (hasRandomEnchantment) {
      item.enchantment = "Soul Speed (levels I-III)";
    }
    item.weight += weight;
    item.ranges.add(
      range.min === range.max ? String(range.min) : `${range.min}–${range.max}`,
    );
    outcomes.push({
      itemId: id,
      weight,
      min: range.min,
      max: range.max,
    });
  });

  const sortedItems = [...items.values()]
    .map((item) => ({
      ...item,
      name: humanize(item.id),
      probability: item.weight / totalWeight,
      quantity: [...item.ranges].join(" / "),
    }))
    .sort((a, b) => {
      const aPriority = priorityIds.indexOf(a.id);
      const bPriority = priorityIds.indexOf(b.id);
      if (aPriority !== -1 || bPriority !== -1) {
        if (aPriority === -1) return 1;
        if (bPriority === -1) return -1;
        return aPriority - bPriority;
      }
      return a.name.localeCompare(b.name, "en");
    });

  const itemIndex = new Map(sortedItems.map((item, index) => [item.id, index]));
  return {
    items: sortedItems,
    outcomes: outcomes.map((outcome) => ({
      ...outcome,
      itemIndex: outcome.itemId === null ? -1 : itemIndex.get(outcome.itemId),
    })),
    totalWeight,
  };
}

function formatPercent(probability) {
  const percent = probability * 100;
  return `${percent.toLocaleString("en-US", {
    maximumFractionDigits: percent < 1 ? 3 : 2,
  })}%`;
}

function formatNumber(value, digits = 2) {
  return value.toLocaleString("en-US", { maximumFractionDigits: digits });
}

function formatStacks(quantity, itemId) {
  const nonStackableIds = new Set([
    "book",
    "iron_boots",
    "potion",
    "splash_potion",
  ]);
  if (nonStackableIds.has(itemId)) return "N/A";
  const stackSize = itemId === "ender_pearl" ? 16 : 64;
  const roundedQuantity = Math.round((quantity + Number.EPSILON) * 100) / 100;
  const stacks = Math.floor(roundedQuantity / stackSize);
  const remainder = roundedQuantity - stacks * stackSize;
  return `${stacks}+${formatNumber(remainder)}`;
}

function makeItemCell(item) {
  const td = makeElement("td", "item-cell");
  const wrap = makeElement("div", "item-wrap");
  const image = makeElement("img", "item-icon");
  image.alt = "";
  image.loading = "lazy";
  window.setMinecraftItemIcon(image, item.id);

  const label = makeElement("span", "item-label");
  const itemName = makeElement(
    "span",
    item.enchantment ? "item-name enchanted" : "item-name",
    item.name,
  );
  if (item.enchantment) {
    itemName.title = item.enchantment;
    itemName.tabIndex = 0;
    itemName.setAttribute("aria-label", `${item.name}. ${item.enchantment}`);
  }
  label.append(
    itemName,
    makeElement("span", "item-id", `minecraft:${item.id}`),
  );
  wrap.append(image, label);
  td.append(wrap);
  return td;
}

function renderPresets() {
  presets.forEach((preset) => {
    const button = makeElement("button", "preset-button");
    button.type = "button";
    button.dataset.presetId = preset.id;
    button.setAttribute("aria-pressed", "false");
    const copy = makeElement("span", "preset-copy");
    copy.append(
      makeElement("span", "preset-name", preset.name),
      makeElement("span", "preset-note", preset.note),
    );
    button.append(
      copy,
      makeElement("span", "preset-amount", `${formatNumber(preset.ingots, 0)} ingots`),
    );
    button.addEventListener("click", () => {
      selectedPresetId = preset.id;
      elements.ingotCount.value = String(preset.ingots);
      elements.presetList.querySelectorAll(".preset-button").forEach((candidate) => {
        candidate.setAttribute("aria-pressed", String(candidate === button));
      });
    });
    elements.presetList.append(button);
  });
}

function splitItems(items) {
  return [
    items.filter((item) => priorityIds.includes(item.id)),
    items.filter((item) => !priorityIds.includes(item.id)),
  ];
}

function createProbabilityRow(item) {
  const row = document.createElement("tr");
  row.append(
    makeItemCell(item),
    makeElement("td", "numeric", formatPercent(item.probability)),
    makeElement("td", "", item.quantity),
  );
  return row;
}

function renderProbabilityTable() {
  const [priorityItems, otherItems] = splitItems(itemData);
  priorityItems.forEach((item) =>
    elements.probabilityRows.append(createProbabilityRow(item)),
  );
  if (otherItems.length) {
    const tbody = elements.probabilityOther.querySelector("tbody");
    otherItems.forEach((item) => tbody.append(createProbabilityRow(item)));
    elements.probabilityOther.querySelector(".other-count").textContent =
      `(${otherItems.length})`;
    elements.probabilityOther.hidden = false;
  }
}

function svgElement(name, attributes = {}) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", name);
  Object.entries(attributes).forEach(([key, value]) =>
    element.setAttribute(key, value),
  );
  return element;
}

function createDistribution(item, result, simulationCount, presetId) {
  const heading = makeElement("div", "distribution-heading");
  const title = makeElement("p", "", `${item.name} · Simulated Frequency Distribution`);
  const controls = makeElement("div", "chart-controls");
  const axisToggle = makeElement("div", "chart-toggle");
  axisToggle.setAttribute("role", "group");
  axisToggle.setAttribute("aria-label", "Distribution x-axis");
  const frequencyToggle = makeElement("div", "chart-toggle");
  frequencyToggle.setAttribute("role", "group");
  frequencyToggle.setAttribute("aria-label", "Frequency display");
  const wrap = makeElement("div", "chart-wrap");
  const tooltip = makeElement("div", "chart-tooltip");
  let mode = "quantity";
  let frequencyMode = "frequency";

  heading.append(title);
  [
    ["quantity", "Quantity"],
    ["times", "Times"],
  ].forEach(([value, label]) => {
    const button = makeElement("button", "chart-toggle-button", label);
    button.type = "button";
    button.dataset.mode = value;
    button.setAttribute("aria-pressed", String(value === mode));
    button.addEventListener("click", () => {
      mode = value;
      axisToggle.querySelectorAll("button").forEach((candidate) => {
        candidate.setAttribute("aria-pressed", String(candidate === button));
      });
      drawChart();
    });
    axisToggle.append(button);
  });
  [
    ["frequency", "Frequency"],
    ["at-least", "At Least"],
  ].forEach(([value, label]) => {
    const button = makeElement("button", "chart-toggle-button", label);
    button.type = "button";
    button.dataset.mode = value;
    button.setAttribute("aria-pressed", String(value === frequencyMode));
    button.addEventListener("click", () => {
      frequencyMode = value;
      frequencyToggle.querySelectorAll("button").forEach((candidate) => {
        candidate.setAttribute("aria-pressed", String(candidate === button));
      });
      drawChart();
    });
    frequencyToggle.append(button);
  });
  controls.append(axisToggle, frequencyToggle);
  heading.append(controls);

  function drawChart() {
    const distribution = mode === "quantity"
      ? result.quantityDistribution
      : result.timesDistribution;
    const axisLabel = mode === "quantity" ? "Quantity Received" : "Number of Times";
    const values = frequencyMode === "at-least"
      ? (() => {
          let remaining = simulationCount;
          return [
            { x: 0, count: simulationCount },
            ...distribution.map(([x, count]) => {
              remaining -= count;
              return { x: x + 1, count: remaining };
            }),
          ];
        })()
      : distribution.map(([x, count]) => ({ x, count }));
    const reference = presetId === dreamReference.id && item.id === dreamReference.itemId
      ? (mode === "quantity" ? dreamReference.quantity : dreamReference.times)
      : null;
    const width = 800;
    const height = 280;
    const left = 65;
    const right = 28;
    const top = 32;
    const bottom = 46;
    const plotWidth = width - left - right;
    const plotHeight = height - top - bottom;
    const stride = Math.max(1, Math.ceil(values.length / 700));
    const pointsToPlot = values.filter((_, index) => index % stride === 0);
    if (pointsToPlot[pointsToPlot.length - 1] !== values[values.length - 1]) {
      pointsToPlot.push(values[values.length - 1]);
    }
    const maxX = Math.max(values[values.length - 1].x, reference || 0);
    const maxFrequency = frequencyMode === "at-least" ? 1 : values.reduce(
      (max, value) => Math.max(max, value.count / simulationCount),
      0,
    );
    const yMax = frequencyMode === "at-least"
      ? 1
      : maxFrequency > 0 ? maxFrequency * 1.12 : 1;
    const xFor = (x) => left + (maxX === 0 ? plotWidth / 2 : (x / maxX) * plotWidth);
    const yFor = (count) =>
      top + plotHeight - (count / simulationCount / yMax) * plotHeight;
    const svg = svgElement("svg", {
      viewBox: `0 0 ${width} ${height}`,
      role: "img",
      "aria-label": `${item.name} ${frequencyMode === "at-least" ? "at least frequency" : "frequency distribution"} by ${axisLabel.toLowerCase()}`,
    });

    for (let tick = 0; tick <= 4; tick += 1) {
      const y = top + (plotHeight * tick) / 4;
      const frequency = yMax * (1 - tick / 4);
      svg.append(
        svgElement("line", {
          x1: left, x2: width - right, y1: y, y2: y, class: "chart-grid",
        }),
        svgElement("text", {
          x: left - 9, y: y + 4, "text-anchor": "end", class: "chart-axis",
        }),
      );
      svg.lastChild.textContent = `${(frequency * 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;
    }

    const firstPoint = pointsToPlot[0];
    let linePath = `M ${xFor(firstPoint.x)} ${yFor(firstPoint.count)}`;
    let areaPath = `M ${xFor(firstPoint.x)} ${top + plotHeight} L ${xFor(firstPoint.x)} ${yFor(firstPoint.count)}`;
    for (let index = 1; index < pointsToPlot.length; index += 1) {
      const previous = pointsToPlot[index - 1];
      const value = pointsToPlot[index];
      if (frequencyMode === "at-least") {
        linePath += ` L ${xFor(value.x)} ${yFor(previous.count)} L ${xFor(value.x)} ${yFor(value.count)}`;
        areaPath += ` L ${xFor(value.x)} ${yFor(previous.count)} L ${xFor(value.x)} ${yFor(value.count)}`;
      } else {
        linePath += ` L ${xFor(value.x)} ${yFor(value.count)}`;
        areaPath += ` L ${xFor(value.x)} ${yFor(value.count)}`;
      }
    }
    areaPath += ` L ${xFor(pointsToPlot[pointsToPlot.length - 1].x)} ${top + plotHeight} Z`;
    svg.append(
      svgElement("path", { d: areaPath, class: "chart-area" }),
      svgElement("path", { d: linePath, class: "chart-line" }),
    );

    if (reference !== null) {
      const referenceX = xFor(reference);
      svg.append(
        svgElement("line", {
          x1: referenceX,
          x2: referenceX,
          y1: top,
          y2: top + plotHeight,
          class: "dream-guide",
        }),
      );
      const referenceLabel = svgElement("text", {
        x: Math.min(width - right, Math.max(left, referenceX)),
        y: top - 10,
        "text-anchor": referenceX > width - 190 ? "end" : "start",
        class: "dream-label",
      });
      referenceLabel.textContent = "dream's probability";
      svg.append(referenceLabel);
    }

    const guide = svgElement("line", {
      x1: left, x2: left, y1: top, y2: top + plotHeight,
      class: "chart-guide", visibility: "hidden",
    });
    const point = svgElement("circle", {
      cx: left, cy: top, r: 4, class: "chart-point", visibility: "hidden",
    });
    svg.append(guide, point);

    const xLabelValues = [...new Set([
      values[0].x,
      values[Math.floor((values.length - 1) / 2)].x,
      maxX,
    ])];
    xLabelValues.forEach((x) => {
      const label = svgElement("text", {
        x: xFor(x), y: height - 17, "text-anchor": "middle", class: "chart-axis",
      });
      label.textContent = formatNumber(x, 0);
      svg.append(label);
    });
    const xAxisTitle = svgElement("text", {
      x: left + plotWidth / 2, y: height - 2,
      "text-anchor": "middle", class: "chart-axis",
    });
    xAxisTitle.textContent = axisLabel;
    svg.append(xAxisTitle);
    const yAxisTitle = svgElement("text", {
      x: 14, y: top + plotHeight / 2,
      "text-anchor": "middle", class: "chart-axis",
      transform: `rotate(-90 14 ${top + plotHeight / 2})`,
    });
    yAxisTitle.textContent = frequencyMode === "at-least" ? "At Least Frequency" : "Frequency";
    svg.append(yAxisTitle);

    svg.addEventListener("pointermove", (event) => {
      const bounds = svg.getBoundingClientRect();
      const pointerX = ((event.clientX - bounds.left) / bounds.width) * width;
      const relative = Math.max(0, Math.min(1, (pointerX - left) / plotWidth));
      const targetX = relative * maxX;
      let value;
      let tooltipLabel;
      let x;
      if (frequencyMode === "at-least") {
        const threshold = Math.floor(targetX);
        let low = 0;
        let high = values.length;
        while (low < high) {
          const middle = (low + high) >>> 1;
          if (values[middle].x <= threshold) low = middle + 1;
          else high = middle;
        }
        value = values[Math.max(0, low - 1)];
        tooltipLabel = `At least ${axisLabel.toLowerCase()}: ${formatNumber(threshold, 0)}`;
        x = xFor(threshold);
      } else {
        let low = 0;
        let high = values.length - 1;
        while (low < high) {
          const middle = (low + high) >>> 1;
          if (values[middle].x < targetX) low = middle + 1;
          else high = middle;
        }
        const index = low > 0 && targetX - values[low - 1].x <= values[low].x - targetX
          ? low - 1
          : low;
        value = values[index];
        tooltipLabel = `${axisLabel}: ${formatNumber(value.x, 0)}`;
        x = xFor(value.x);
      }
      guide.setAttribute("x1", String(x));
      guide.setAttribute("x2", String(x));
      guide.setAttribute("visibility", "visible");
      point.setAttribute("cx", String(x));
      point.setAttribute("cy", String(yFor(value.count)));
      point.setAttribute("visibility", "visible");
      tooltip.replaceChildren(
        makeElement("strong", "", tooltipLabel),
        makeElement("span", "", frequencyMode === "at-least"
          ? `Runs meeting threshold: ${formatNumber(value.count, 0)}`
          : `Occurrences: ${formatNumber(value.count, 0)}`),
        document.createElement("br"),
        makeElement("span", "", `Frequency: ${formatPercent(value.count / simulationCount)}`),
      );
      const wrapBounds = wrap.getBoundingClientRect();
      const position = (event.clientX - wrapBounds.left) / wrapBounds.width;
      tooltip.style.left = `${Math.max(2, Math.min(78, position * 100))}%`;
      tooltip.style.top = "8px";
      tooltip.style.display = "block";
    });
    svg.addEventListener("pointerleave", () => {
      guide.setAttribute("visibility", "hidden");
      point.setAttribute("visibility", "hidden");
      tooltip.style.display = "none";
    });
    wrap.replaceChildren(svg, tooltip);
  }

  drawChart();
  return { heading, wrap };
}

function createResultRow(item, result, simulationCount, presetId) {
  const fragment = document.createDocumentFragment();
  const row = makeElement("tr", "result-row");
  row.tabIndex = 0;
  row.setAttribute("role", "button");
  row.setAttribute("aria-expanded", "false");
  row.dataset.itemId = item.id;
  row.append(
    makeItemCell(item),
    makeElement("td", "numeric", formatPercent(item.probability)),
    makeElement("td", "numeric", formatNumber(result.meanQuantity)),
    makeElement("td", "numeric", formatStacks(result.meanQuantity, item.id)),
    makeElement("td", "numeric", formatNumber(result.meanTimes)),
    makeElement("td", "numeric", formatNumber(result.medianQuantity)),
    makeElement("td", "numeric", formatStacks(result.medianQuantity, item.id)),
    makeElement("td", "numeric", formatNumber(result.medianTimes)),
  );

  const detailRow = makeElement("tr", "distribution-row");
  detailRow.hidden = true;
  const detailCell = document.createElement("td");
  detailCell.colSpan = 8;
  const chart = createDistribution(item, result, simulationCount, presetId);
  detailCell.append(chart.heading, chart.wrap);
  detailRow.append(detailCell);
  row.addEventListener("click", () => {
    const expanded = row.getAttribute("aria-expanded") === "true";
    row.setAttribute("aria-expanded", String(!expanded));
    detailRow.hidden = expanded;
  });
  row.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      row.click();
    }
  });
  fragment.append(row, detailRow);
  return fragment;
}

function renderResults(results, simulations, ingots, presetId) {
  elements.resultRows.replaceChildren();
  elements.resultsOther.querySelector("tbody").replaceChildren();
  const [priorityItems, otherItems] = splitItems(itemData);
  const resultById = new Map(results.map((result) => [result.id, result]));
  priorityItems.forEach((item) => {
    elements.resultRows.append(
      createResultRow(item, resultById.get(item.id), simulations, presetId),
    );
  });
  if (otherItems.length) {
    const tbody = elements.resultsOther.querySelector("tbody");
    otherItems.forEach((item) => {
      tbody.append(
        createResultRow(item, resultById.get(item.id), simulations, presetId),
      );
    });
    elements.resultsOther.querySelector(".other-count").textContent =
      `(${otherItems.length})`;
    elements.resultsOther.hidden = false;
  } else {
    elements.resultsOther.hidden = true;
  }
  elements.resultsSummary.textContent = `Simulated ${formatNumber(simulations, 0)} runs of ${formatNumber(ingots, 0)} trades each. Select Quantity or Times, then choose Frequency or At Least to change each chart.`;
  elements.results.hidden = false;
}

function setRunning(running) {
  elements.startButton.disabled = running;
  elements.startButton.textContent = running ? "Simulating…" : "Run Simulation";
  elements.cancelButton.hidden = !running;
}

function showError(message) {
  elements.status.classList.add("error");
  elements.status.textContent = message;
}

elements.simulationForm.addEventListener("submit", (event) => {
  event.preventDefault();
  elements.status.classList.remove("error");
  elements.status.textContent = "";
  const simulations = Number(elements.simulationCount.value);
  const ingots = Number(elements.ingotCount.value);
  if (!Number.isSafeInteger(simulations) || simulations < 1) {
    showError("Simulation runs must be a positive whole number.");
    return;
  }
  if (!Number.isSafeInteger(ingots) || ingots < 1) {
    showError("Gold ingots per run must be a positive whole number.");
    return;
  }
  if (activeWorker) activeWorker.terminate();
  elements.results.hidden = true;
  setRunning(true);
  elements.status.textContent = "Preparing simulation…";
  const presetId = selectedPresetId;
  activeWorker = new Worker("./piglin-worker.js");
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
      renderResults(message.results, simulations, ingots, presetId);
      elements.status.textContent = "Simulation complete.";
      activeWorker.terminate();
      activeWorker = undefined;
      setRunning(false);
    }
  });
  activeWorker.addEventListener("error", (event) => {
    showError(`Simulation failed: ${event.message || "The simulation worker could not run."}`);
    activeWorker.terminate();
    activeWorker = undefined;
    setRunning(false);
  });
  activeWorker.postMessage({
    simulations,
    ingots,
    items: itemData.map((item) => ({ id: item.id })),
    outcomes: window.piglinOutcomes,
  });
});

elements.cancelButton.addEventListener("click", () => {
  if (activeWorker) {
    activeWorker.terminate();
    activeWorker = undefined;
  }
  setRunning(false);
  elements.status.textContent = "Simulation cancelled.";
});

elements.ingotCount.addEventListener("input", () => {
  if (!selectedPresetId) return;
  selectedPresetId = undefined;
  elements.presetList.querySelectorAll(".preset-button").forEach((button) => {
    button.setAttribute("aria-pressed", "false");
  });
});

async function loadLootData() {
  const response = await fetch("../data/piglin/piglin_bartering.json");
  if (!response.ok) {
    throw new Error(`The barter data request failed (HTTP ${response.status}).`);
  }
  const parsed = parseLootTable(await response.json());
  itemData = parsed.items;
  window.piglinOutcomes = parsed.outcomes;
  elements.poolWeight.textContent = `Total pool weight: ${formatNumber(parsed.totalWeight, 0)}`;
  renderPresets();
  renderProbabilityTable();
}

loadLootData().catch((error) => {
  elements.error.textContent = `Could not load piglin barter data: ${error.message} Open this page through a local web server instead of file://.`;
  elements.error.hidden = false;
  elements.poolWeight.textContent = "Data load failed";
});
