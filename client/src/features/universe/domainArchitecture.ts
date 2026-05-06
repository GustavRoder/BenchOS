export type DomainLaneInput = {
  id: string;
  name: string;
  start: number;
  end: number;
};

export type DomainLane = {
  key: string;
  label: string;
  domains: DomainLaneInput[];
  normalizedNames: string[];
};

export type DomainLaneLayout = {
  lanes: DomainLane[];
  laneIndexByDomainId: Record<string, number>;
};

function normalizeDomainLaneName(value: string) {
  return value
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function computeLevenshteinDistance(left: string, right: string) {
  if (left === right) return 0;
  if (left.length === 0) return right.length;
  if (right.length === 0) return left.length;

  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  const current = new Array<number>(right.length + 1).fill(0);

  for (let leftIndex = 0; leftIndex < left.length; leftIndex += 1) {
    current[0] = leftIndex + 1;
    for (let rightIndex = 0; rightIndex < right.length; rightIndex += 1) {
      const substitutionCost = left[leftIndex] === right[rightIndex] ? 0 : 1;
      current[rightIndex + 1] = Math.min(
        current[rightIndex] + 1,
        previous[rightIndex + 1] + 1,
        previous[rightIndex] + substitutionCost
      );
    }
    for (let rightIndex = 0; rightIndex <= right.length; rightIndex += 1) {
      previous[rightIndex] = current[rightIndex];
    }
  }

  return previous[right.length];
}

export function computeDomainNameSimilarity(left: string, right: string) {
  const normalizedLeft = normalizeDomainLaneName(left);
  const normalizedRight = normalizeDomainLaneName(right);
  if (!normalizedLeft || !normalizedRight) return 0;
  if (normalizedLeft === normalizedRight) return 1;
  const distance = computeLevenshteinDistance(normalizedLeft, normalizedRight);
  return 1 - distance / Math.max(normalizedLeft.length, normalizedRight.length);
}

function shouldShareDomainLane(left: string, right: string) {
  return computeDomainNameSimilarity(left, right) >= 0.95;
}

export function buildDomainLaneLayout(domains: DomainLaneInput[]) {
  const lanes: DomainLane[] = [];
  const laneIndexByDomainId: Record<string, number> = {};

  domains.forEach((domain) => {
    const normalizedName = normalizeDomainLaneName(domain.name);
    const existingLaneIndex =
      normalizedName.length > 0
        ? lanes.findIndex((lane) => lane.normalizedNames.some((name) => shouldShareDomainLane(name, normalizedName)))
        : -1;

    if (existingLaneIndex >= 0) {
      lanes[existingLaneIndex].domains.push(domain);
      if (!lanes[existingLaneIndex].normalizedNames.includes(normalizedName)) {
        lanes[existingLaneIndex].normalizedNames.push(normalizedName);
      }
      laneIndexByDomainId[domain.id] = existingLaneIndex;
      return;
    }

    const laneIndex = lanes.length;
    lanes.push({
      key: normalizedName || domain.id,
      label: domain.name,
      domains: [domain],
      normalizedNames: normalizedName ? [normalizedName] : []
    });
    laneIndexByDomainId[domain.id] = laneIndex;
  });

  return {
    lanes,
    laneIndexByDomainId
  } satisfies DomainLaneLayout;
}
