import { enzymeToRegex, ENZYME_DATABASE, type RestrictionEnzyme } from "./enzymeDatabase";
import { reverseComplement } from "./primerUtils";

export interface CutSite {
  enzyme: RestrictionEnzyme;
  position: number;
  cutPositionTop: number;
  cutPositionBottom: number;
  strand: 1 | -1;
}

export interface DigestFragment {
  start: number;
  end: number;
  length: number;
  sequence: string;
}

export function findCutSites(sequence: string, enzyme: RestrictionEnzyme): CutSite[] {
  const seq = sequence.toUpperCase();
  const sites: CutSite[] = [];
  const regex = enzymeToRegex(enzyme.sequence);
  let match: RegExpExecArray | null = null;
  regex.lastIndex = 0;
  while ((match = regex.exec(seq)) !== null) {
    const pos = match.index;
    sites.push({
      enzyme,
      position: pos,
      cutPositionTop: pos + enzyme.cutTop,
      cutPositionBottom: pos + enzyme.cutBottom,
      strand: 1,
    });
    regex.lastIndex = match.index + 1;
  }
  const reverseSite = reverseComplement(enzyme.sequence);
  if (reverseSite !== enzyme.sequence) {
    const reverseRegex = enzymeToRegex(reverseSite);
    reverseRegex.lastIndex = 0;
    while ((match = reverseRegex.exec(seq)) !== null) {
      const pos = match.index;
      const recognitionLength = enzyme.sequence.length;
      sites.push({
        enzyme,
        position: pos,
        cutPositionTop: pos + recognitionLength - enzyme.cutBottom,
        cutPositionBottom: pos + recognitionLength - enzyme.cutTop,
        strand: -1,
      });
      reverseRegex.lastIndex = match.index + 1;
    }
  }
  const seen = new Set<number>();
  return sites.filter((site) => {
    if (seen.has(site.cutPositionTop)) return false;
    seen.add(site.cutPositionTop);
    return true;
  }).sort((left, right) => left.position - right.position);
}

export function digestSequence(sequence: string, enzymes: RestrictionEnzyme[], circular = false) {
  const cutSites = enzymes.flatMap((enzyme) => findCutSites(sequence, enzyme)).sort((left, right) => left.cutPositionTop - right.cutPositionTop);
  if (cutSites.length === 0) {
    return {
      cutSites,
      fragments: [{ start: 0, end: sequence.length, length: sequence.length, sequence }],
    };
  }
  const cutPositions = [...new Set(cutSites.map((site) => site.cutPositionTop))].sort((left, right) => left - right);
  const fragments: DigestFragment[] = [];
  if (circular) {
    for (let index = 0; index < cutPositions.length; index += 1) {
      const start = cutPositions[index];
      const end = cutPositions[(index + 1) % cutPositions.length];
      if (end > start) {
        fragments.push({ start, end, length: end - start, sequence: sequence.slice(start, end) });
      } else {
        fragments.push({ start, end, length: sequence.length - start + end, sequence: sequence.slice(start) + sequence.slice(0, end) });
      }
    }
  } else {
    fragments.push({ start: 0, end: cutPositions[0], length: cutPositions[0], sequence: sequence.slice(0, cutPositions[0]) });
    for (let index = 0; index < cutPositions.length - 1; index += 1) {
      const start = cutPositions[index];
      const end = cutPositions[index + 1];
      fragments.push({ start, end, length: end - start, sequence: sequence.slice(start, end) });
    }
    const lastCut = cutPositions[cutPositions.length - 1];
    fragments.push({ start: lastCut, end: sequence.length, length: sequence.length - lastCut, sequence: sequence.slice(lastCut) });
  }
  return { cutSites, fragments };
}

export function findAllCutSites(sequence: string, enzymeNames?: string[]) {
  const enzymes = enzymeNames?.length
    ? ENZYME_DATABASE.filter((enzyme) => enzymeNames.includes(enzyme.name))
    : ENZYME_DATABASE;
  return enzymes
    .map((enzyme) => ({ enzyme, sites: findCutSites(sequence, enzyme) }))
    .filter((entry) => entry.sites.length > 0);
}

export function getUniqueCutters(sequence: string, cutCount = 1) {
  return ENZYME_DATABASE.filter((enzyme) => findCutSites(sequence, enzyme).length === cutCount);
}
