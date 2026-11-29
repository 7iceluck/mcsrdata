self.addEventListener("message", (event) => {
  const { simulations, ingots, items, outcomes } = event.data;
  try {
    if (
      !Number.isSafeInteger(simulations) ||
      !Number.isSafeInteger(ingots) ||
      simulations < 1 ||
      ingots < 1 ||
      !Array.isArray(items) ||
      !Array.isArray(outcomes) ||
      outcomes.length === 0
    ) {
      throw new Error("Simulation parameters or loot data are invalid.");
    }

    const totalWeight = outcomes.reduce((sum, outcome) => sum + outcome.weight, 0);
    if (!Number.isFinite(totalWeight) || totalWeight <= 0) {
      throw new Error("The total loot weight is invalid.");
    }
    const cumulativeOutcomes = [];
    let cumulativeWeight = 0;
    outcomes.forEach((outcome) => {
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
      cumulativeWeight += outcome.weight;
      cumulativeOutcomes.push({ ...outcome, cumulativeWeight });
    });

    const quantityDistributions = items.map(() => new Map());
    const timesDistributions = items.map(() => new Map());
    const itemCounts = new Float64Array(items.length);
    const itemTimes = new Float64Array(items.length);
    let reportedPercent = -1;
    for (let simulation = 0; simulation < simulations; simulation += 1) {
      itemCounts.fill(0);
      itemTimes.fill(0);
      for (let ingot = 0; ingot < ingots; ingot += 1) {
        const roll = Math.random() * totalWeight;
        let low = 0;
        let high = cumulativeOutcomes.length - 1;
        while (low < high) {
          const middle = (low + high) >>> 1;
          if (roll < cumulativeOutcomes[middle].cumulativeWeight) high = middle;
          else low = middle + 1;
        }
        const outcome = cumulativeOutcomes[low];
        if (outcome.itemIndex >= 0) {
          const quantity = outcome.min + Math.floor(Math.random() * (outcome.max - outcome.min + 1));
          itemCounts[outcome.itemIndex] += quantity;
          itemTimes[outcome.itemIndex] += 1;
        }
      }
      for (let index = 0; index < itemCounts.length; index += 1) {
        const quantity = itemCounts[index];
        const quantityDistribution = quantityDistributions[index];
        quantityDistribution.set(
          quantity,
          (quantityDistribution.get(quantity) || 0) + 1,
        );
        const times = itemTimes[index];
        const timesDistribution = timesDistributions[index];
        timesDistribution.set(times, (timesDistribution.get(times) || 0) + 1);
      }

      const percent = Math.floor(((simulation + 1) / simulations) * 100);
      if (percent > reportedPercent && (percent % 5 === 0 || percent === 100)) {
        reportedPercent = percent;
        self.postMessage({ type: "progress", percent });
      }
    }

    function summarize(distributionMap) {
      const distribution = [...distributionMap.entries()].sort((a, b) => a[0] - b[0]);
      let sum = 0;
      distribution.forEach(([value, frequency]) => {
        sum += value * frequency;
      });
      const lowerMiddle = Math.floor((simulations - 1) / 2);
      const upperMiddle = Math.floor(simulations / 2);
      let cumulative = 0;
      let lowerValue;
      let upperValue;
      for (const [quantity, frequency] of distribution) {
        cumulative += frequency;
        if (lowerValue === undefined && cumulative > lowerMiddle) {
          lowerValue = quantity;
        }
        if (cumulative > upperMiddle) {
          upperValue = quantity;
          break;
        }
      }
      return {
        mean: sum / simulations,
        median: (lowerValue + upperValue) / 2,
        distribution,
      };
    }

    const results = items.map((item, index) => {
      const quantity = summarize(quantityDistributions[index]);
      const times = summarize(timesDistributions[index]);
      return {
        id: item.id,
        meanQuantity: quantity.mean,
        medianQuantity: quantity.median,
        quantityDistribution: quantity.distribution,
        meanTimes: times.mean,
        medianTimes: times.median,
        timesDistribution: times.distribution,
      };
    });
    self.postMessage({ type: "complete", results });
  } catch (error) {
    self.postMessage({
      type: "error",
      message: error instanceof Error ? error.message : "An unknown error occurred during simulation.",
    });
  }
});
