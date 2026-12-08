self.addEventListener("message", (event) => {
  const {
    simulations,
    routeTradeIngots,
    chests,
    useChestGold,
    chestPools,
    barterPools,
    items,
    goalItemIndexes,
  } = event.data;

  try {
    if (
      !Number.isSafeInteger(simulations) ||
      simulations < 1 ||
      !Number.isSafeInteger(routeTradeIngots) ||
      routeTradeIngots < 0 ||
      !Number.isSafeInteger(chests) ||
      chests < 0 ||
      !Array.isArray(chestPools) ||
      chestPools.length === 0 ||
      !Array.isArray(barterPools) ||
      barterPools.length !== 1 ||
      !Array.isArray(items) ||
      !goalItemIndexes
    ) {
      throw new Error("Simulation parameters or loot data are invalid.");
    }

    function preparePools(pools) {
      return pools.map((pool) => {
        if (
          !Number.isSafeInteger(pool.min) ||
          !Number.isSafeInteger(pool.max) ||
          pool.min < 0 ||
          pool.max < pool.min ||
          !Array.isArray(pool.outcomes) ||
          pool.outcomes.length === 0
        ) {
          throw new Error("Loot data contains an invalid pool.");
        }
        let totalWeight = 0;
        const outcomes = pool.outcomes.map((outcome) => {
          if (
            !Number.isFinite(outcome.weight) ||
            outcome.weight <= 0 ||
            !Number.isSafeInteger(outcome.min) ||
            !Number.isSafeInteger(outcome.max) ||
            outcome.min < 0 ||
            outcome.max < outcome.min ||
            !Number.isInteger(outcome.itemIndex) ||
            outcome.itemIndex < -1 ||
            outcome.itemIndex >= items.length
          ) {
            throw new Error("Loot data contains an invalid item or quantity range.");
          }
          totalWeight += outcome.weight;
          return { ...outcome, cumulativeWeight: totalWeight };
        });
        if (!Number.isFinite(totalWeight) || totalWeight <= 0) {
          throw new Error("A loot pool has an invalid total weight.");
        }
        return { ...pool, outcomes, totalWeight };
      });
    }

    const chestLootPools = preparePools(chestPools);
    const barterLootPools = preparePools(barterPools);
    const goldIngotIndex = items.findIndex((item) => item.id === "gold_ingot");
    const goldBlockIndex = items.findIndex((item) => item.id === "gold_block");
    const quantityDistributions = items.map(() => new Map());
    const timesDistributions = items.map(() => new Map());
    const itemCounts = new Float64Array(items.length);
    const itemTimes = new Float64Array(items.length);
    const goalDistributions = Object.fromEntries(
      Object.keys(goalItemIndexes).map((id) => [id, new Map()]),
    );

    function sampleOutcome(pool) {
      const roll = Math.random() * pool.totalWeight;
      let low = 0;
      let high = pool.outcomes.length - 1;
      while (low < high) {
        const middle = (low + high) >>> 1;
        if (roll < pool.outcomes[middle].cumulativeWeight) high = middle;
        else low = middle + 1;
      }
      return pool.outcomes[low];
    }

    function rollPool(pool, counts, times) {
      const rolls = pool.min + Math.floor(Math.random() * (pool.max - pool.min + 1));
      for (let roll = 0; roll < rolls; roll += 1) {
        const outcome = sampleOutcome(pool);
        if (outcome.itemIndex < 0) continue;
        const quantity = outcome.min + Math.floor(Math.random() * (outcome.max - outcome.min + 1));
        counts[outcome.itemIndex] += quantity;
        times[outcome.itemIndex] += 1;
      }
    }

    let reportedPercent = -1;
    for (let simulation = 0; simulation < simulations; simulation += 1) {
      itemCounts.fill(0);
      itemTimes.fill(0);

      for (let chest = 0; chest < chests; chest += 1) {
        chestLootPools.forEach((pool) => rollPool(pool, itemCounts, itemTimes));
      }

      let tradeCount = routeTradeIngots;
      if (useChestGold) {
        if (goldIngotIndex >= 0) {
          tradeCount += itemCounts[goldIngotIndex];
          itemCounts[goldIngotIndex] = 0;
          itemTimes[goldIngotIndex] = 0;
        }
        if (goldBlockIndex >= 0) {
          tradeCount += itemCounts[goldBlockIndex] * 9;
          itemCounts[goldBlockIndex] = 0;
          itemTimes[goldBlockIndex] = 0;
        }
      }
      for (let trade = 0; trade < tradeCount; trade += 1) {
        rollPool(barterLootPools[0], itemCounts, itemTimes);
      }

      for (let index = 0; index < items.length; index += 1) {
        const quantityMap = quantityDistributions[index];
        const quantity = itemCounts[index];
        quantityMap.set(quantity, (quantityMap.get(quantity) || 0) + 1);
        const timesMap = timesDistributions[index];
        const times = itemTimes[index];
        timesMap.set(times, (timesMap.get(times) || 0) + 1);
      }
      for (const [goalId, indexes] of Object.entries(goalItemIndexes)) {
        let value;
        if (goalId === "explosives") {
          const [stringIndex, cryingObsidianIndex, glowstoneIndex] = indexes;
          value =
            Math.floor(itemCounts[stringIndex] / 12) +
            Math.min(
              Math.floor(itemCounts[cryingObsidianIndex] / 6),
              Math.floor(itemCounts[glowstoneIndex] / 16),
            );
        } else {
          value = indexes.reduce((sum, index) => sum + itemCounts[index], 0);
        }
        const distribution = goalDistributions[goalId];
        distribution.set(value, (distribution.get(value) || 0) + 1);
      }

      const percent = Math.floor(((simulation + 1) / simulations) * 100);
      if (percent > reportedPercent && (percent % 5 === 0 || percent === 100)) {
        reportedPercent = percent;
        self.postMessage({ type: "progress", percent });
      }
    }

    function toDistribution(map) {
      return [...map.entries()].sort((a, b) => a[0] - b[0]);
    }
    const results = {
      items: items.map((item, index) => ({
        id: item.id,
        distribution: toDistribution(quantityDistributions[index]),
        timesDistribution: toDistribution(timesDistributions[index]),
      })),
      goals: Object.fromEntries(
        Object.entries(goalDistributions).map(([id, distribution]) => [
          id,
          { distribution: toDistribution(distribution) },
        ]),
      ),
    };
    self.postMessage({ type: "complete", results });
  } catch (error) {
    self.postMessage({
      type: "error",
      message: error instanceof Error ? error.message : "An unknown error occurred during simulation.",
    });
  }
});
