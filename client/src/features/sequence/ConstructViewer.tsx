import { useMemo, type CSSProperties, type MouseEvent as ReactMouseEvent } from "react";

import { autoAlignRNA, complementStrand, type SequenceConstruct } from "./constructTypes";

const MONO_STYLE: CSSProperties = {
  fontFamily: "var(--font-mono)",
  fontSize: "11px",
  lineHeight: "17px",
  letterSpacing: 0,
  whiteSpace: "pre",
};

const LABEL_STYLE: CSSProperties = {
  fontFamily: "var(--font-mono)",
  whiteSpace: "pre",
};

const COLORS = {
  sense: "#0b6bcb",
  anti: "#253b80",
  rna: "#c2410c",
  label: "rgba(0,0,0,0.4)",
};

const CHAR_W = 8.1;
const STRAND_LABEL_WIDTH = CHAR_W * 8;
const POLARITY_LABEL_WIDTH = 40;
const BASE_STYLE: CSSProperties = {
  display: "inline-block",
  width: `${CHAR_W}px`,
  textAlign: "center",
  letterSpacing: 0,
};
const ROW_SEQUENCE_STYLE: CSSProperties = {
  ...MONO_STYLE,
  display: "flex",
  alignItems: "center",
};
const STRAND_NAME_STYLE: CSSProperties = {
  ...LABEL_STYLE,
  display: "inline-block",
  width: `${STRAND_LABEL_WIDTH}px`,
};

export type ConstructPrimerSelection = {
  sequence: string;
  strand: "leading" | "lagging";
  displayStart: number;
  clientX: number;
  clientY: number;
};

function getPrimerPairMap(isRNA: boolean): Record<string, string> {
  return isRNA
    ? { U: "A", A: "T", G: "C", C: "G" }
    : { A: "T", T: "A", G: "C", C: "G" };
}

function findPrimerAnnealing(
  targetStrand: string,
  primerSequence: string,
  isRNA: boolean,
) {
  const pairs = getPrimerPairMap(isRNA);
  if (!targetStrand || !primerSequence) {
    return { offset: 0, isExact: false };
  }

  let bestOffset = 0;
  let bestMatches = -1;
  let bestCoverage = -1;

  for (let offset = 0; offset <= Math.max(0, targetStrand.length - 1); offset += 1) {
    let matches = 0;
    let coverage = 0;
    let exact = true;
    for (let index = 0; index < primerSequence.length; index += 1) {
      const targetIndex = offset + index;
      if (targetIndex >= targetStrand.length) {
        exact = false;
        break;
      }
      coverage += 1;
      const expected = pairs[primerSequence[index]] || "?";
      if (targetStrand[targetIndex] === expected) {
        matches += 1;
      } else {
        exact = false;
      }
    }
    if (exact && coverage === primerSequence.length) {
      return { offset, isExact: true };
    }
    if (matches > bestMatches || (matches === bestMatches && coverage > bestCoverage)) {
      bestMatches = matches;
      bestCoverage = coverage;
      bestOffset = offset;
    }
  }

  return { offset: bestOffset, isExact: false };
}

function rangeOverlapsElementText(range: Range, element: HTMLElement) {
  const textNode = element.firstChild;
  if (!textNode) return false;
  return range.intersectsNode(textNode);
}

function describePrimerAnnealing({
  pairedCount,
  totalCount,
  strand,
  isRNA,
}: {
  pairedCount: number;
  totalCount: number;
  strand: "leading" | "lagging";
  isRNA: boolean;
}) {
  const chemistry = isRNA ? "RNA primer" : "DNA primer";
  const strandLabel = strand === "leading" ? "leading strand arm" : "lagging strand arm";
  if (totalCount <= 0) return `${chemistry} • no annealing sequence`;
  if (pairedCount === totalCount) {
    return `${chemistry} • 100% annealed on ${strandLabel} • ${pairedCount}/${totalCount} complementary bases`;
  }
  return `${chemistry} • partial annealing on ${strandLabel} • ${pairedCount}/${totalCount} complementary bases`;
}

export default function ConstructViewer({
  construct,
  sequence,
  onPrimerSelection,
}: {
  construct: SequenceConstruct;
  sequence: string;
  onPrimerSelection?: (selection: ConstructPrimerSelection) => void;
}) {
  switch (construct.type) {
    case "transcription_bubble":
      return <TranscriptionBubbleView construct={construct} sequence={sequence} />;
    case "mismatch_bubble":
      return <MismatchBubbleView construct={construct} sequence={sequence} />;
    case "replication_fork":
      return <ReplicationForkView construct={construct} onPrimerSelection={onPrimerSelection} />;
    default:
      return null;
  }
}

function TranscriptionBubbleView({
  construct,
  sequence,
}: {
  construct: Extract<SequenceConstruct, { type: "transcription_bubble" }>;
  sequence: string;
}) {
  const sense = sequence.toUpperCase();
  const anti = complementStrand(sense);
  const start = construct.bubble.start;
  const end = construct.bubble.end;
  const template = construct.templateStrand === -1 ? anti : sense;
  const nonTemplate = construct.templateStrand === -1 ? sense : anti;
  const rnaStart = useMemo(
    () => autoAlignRNA(template, construct.rnaSequence.toUpperCase()),
    [construct.rnaSequence, template]
  );
  const row1 = " ".repeat(start) + nonTemplate.slice(start, end);
  const row2 = nonTemplate.slice(0, start) + " ".repeat(end - start) + nonTemplate.slice(end);
  const row3 = template;

  return (
    <div className="sequence-construct-viewer">
      <div className="sequence-construct-meta">
        <strong>{construct.label}</strong>
        <span>
          Bubble {start + 1}-{end} • {construct.direction === 1 ? "Forward" : "Reverse"} transcription
        </span>
      </div>
      <div className="sequence-construct-rows">
        <div className="sequence-construct-row">
          <span style={LABEL_STYLE} />
          <span style={{ ...MONO_STYLE, color: COLORS.sense, opacity: 0.6 }}>{row1}</span>
        </div>
        <div className="sequence-construct-row">
          <span style={{ ...LABEL_STYLE, color: COLORS.label }}>NT</span>
          <span style={{ ...MONO_STYLE, color: COLORS.sense }}>{row2}</span>
        </div>
        <div className="sequence-construct-row">
          <span style={{ ...LABEL_STYLE, color: COLORS.label }}>T</span>
          <span style={{ ...MONO_STYLE, color: COLORS.anti }}>{row3}</span>
        </div>
        <div className="sequence-construct-row">
          <span style={{ ...LABEL_STYLE, color: COLORS.rna }}>RNA</span>
          <span style={{ ...MONO_STYLE, color: COLORS.rna }}>
            {" ".repeat(Math.max(0, rnaStart))}{construct.rnaSequence.toUpperCase()}
          </span>
        </div>
      </div>
    </div>
  );
}

function MismatchBubbleView({
  construct,
  sequence,
}: {
  construct: Extract<SequenceConstruct, { type: "mismatch_bubble" }>;
  sequence: string;
}) {
  const sense = sequence.toUpperCase();
  const anti = complementStrand(sense);
  const start = construct.bubble.start;
  const end = construct.bubble.end;
  const actualTop = Array.from({ length: sense.length }, (_, index) => {
    if (index >= start && index < end && construct.topStrandOverride) {
      return construct.topStrandOverride[index - start] || sense[index];
    }
    return sense[index];
  }).join("");
  const actualBottom = Array.from({ length: anti.length }, (_, index) => {
    if (index >= start && index < end && construct.bottomStrandOverride) {
      return construct.bottomStrandOverride[index - start] || anti[index];
    }
    return anti[index];
  }).join("");
  return (
    <div className="sequence-construct-viewer">
      <div className="sequence-construct-meta">
        <strong>{construct.label}</strong>
        <span>Mismatch bubble {start + 1}-{end}</span>
      </div>
      <div className="sequence-construct-rows">
        <div className="sequence-construct-row">
          <span style={{ ...LABEL_STYLE, color: COLORS.label }}>Top</span>
          <span style={{ ...MONO_STYLE, color: COLORS.sense }}>{actualTop}</span>
        </div>
        <div className="sequence-construct-row">
          <span style={{ ...LABEL_STYLE, color: COLORS.label }}>Bot</span>
          <span style={{ ...MONO_STYLE, color: COLORS.anti }}>{actualBottom}</span>
        </div>
        {construct.rnaSequence ? (
          <div className="sequence-construct-row">
            <span style={{ ...LABEL_STYLE, color: COLORS.rna }}>RNA</span>
            <span style={{ ...MONO_STYLE, color: COLORS.rna }}>{construct.rnaSequence.toUpperCase()}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function ReplicationForkView({
  construct,
  onPrimerSelection,
}: {
  construct: Extract<SequenceConstruct, { type: "replication_fork" }>;
  onPrimerSelection?: (selection: ConstructPrimerSelection) => void;
}) {
  const top = construct.topStrand.toUpperCase();
  const bot = construct.bottomStrand.toUpperCase();
  const leadingColor = construct.leadingColor ?? COLORS.sense;
  const laggingColor = construct.laggingColor ?? COLORS.anti;
  const botRev = bot.split("").reverse().join("");
  const maxLen = Math.max(top.length, botRev.length, 1);
  const wcComp = complementStrand(top);
  const isPaired = Array.from({ length: maxLen }, (_, i) => {
    if (i >= top.length || i >= botRev.length) return false;
    return botRev[i] === wcComp[i];
  });
  const primerData = construct.primers.map((primer) => {
    const primerSeq = primer.sequence.toUpperCase();
    const displaySeq = primer.strand === "leading" ? primerSeq.split("").reverse().join("") : primerSeq;
    const targetStrand = primer.strand === "leading" ? top : bot;
    const pairs = getPrimerPairMap(primer.isRNA);
    const annealing = findPrimerAnnealing(targetStrand, primerSeq, primer.isRNA);
    const displayOffset =
      typeof primer.renderStart === "number"
        ? Math.max(0, primer.renderStart)
        : primer.strand === "leading"
        ? annealing.offset
        : Math.max(0, targetStrand.length - annealing.offset - primerSeq.length);
    const bases = displaySeq.split("").map((base, index) => {
      const targetIndex =
        primer.strand === "leading"
          ? displayOffset + index
          : targetStrand.length - 1 - (displayOffset + index);
      const targetBase = targetIndex >= 0 && targetIndex < targetStrand.length ? targetStrand[targetIndex] : "";
      return {
        base,
        isPaired: targetBase === (pairs[base] || "?"),
      };
    });
    const pairedCount = bases.filter((base) => base.isPaired).length;
    return {
      ...primer,
      globalStart: displayOffset,
      bases,
      pairedCount,
      tooltip: describePrimerAnnealing({
        pairedCount,
        totalCount: bases.length,
        strand: primer.strand,
        isRNA: primer.isRNA,
      }),
      leftPolarity: primer.strand === "leading" ? "3'" : "5'",
      rightPolarity: primer.strand === "leading" ? "5'" : "3'",
    };
  });
  const totalWidth = STRAND_LABEL_WIDTH + maxLen * CHAR_W + 80;
  const renderSpacer = (key: string | number) => (
    <span key={key} style={BASE_STYLE}> </span>
  );
  const renderSelectableBases = (
    sequence: string,
    strand: "leading" | "lagging",
    shouldShow: (index: number) => boolean,
    color: string,
  ) =>
    Array.from({ length: maxLen }, (_, index) => {
      if (index >= sequence.length) return renderSpacer(index);
      const base = sequence[index];
      if (!shouldShow(index)) return renderSpacer(index);
      return (
        <span
          key={index}
          data-construct-base={base}
          data-construct-strand={strand}
          data-construct-index={index}
          style={{ ...BASE_STYLE, color }}
        >
          {base}
        </span>
      );
    });
  const handleMouseUp = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!onPrimerSelection) return;
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) return;
    const range = selection.getRangeAt(0);
    const bases = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[data-construct-base]"))
      .filter((element) => rangeOverlapsElementText(range, element))
      .map((element) => ({
        base: element.dataset.constructBase ?? "",
        strand: element.dataset.constructStrand as "leading" | "lagging" | undefined,
        index: Number(element.dataset.constructIndex),
      }))
      .filter((entry): entry is { base: string; strand: "leading" | "lagging"; index: number } =>
        Boolean(entry.base) && (entry.strand === "leading" || entry.strand === "lagging") && Number.isFinite(entry.index)
      );
    if (!bases.length) return;
    const strand = bases[0].strand;
    const sameStrandBases = bases.filter((entry) => entry.strand === strand).sort((left, right) => left.index - right.index);
    if (!sameStrandBases.length) return;
    onPrimerSelection({
      sequence: sameStrandBases.map((entry) => entry.base).join(""),
      strand,
      displayStart: sameStrandBases[0].index,
      clientX: event.clientX,
      clientY: event.clientY,
    });
  };
  return (
    <div className="sequence-construct-viewer" onMouseUp={handleMouseUp}>
      <div className="sequence-construct-meta">
        <strong>{construct.label}</strong>
        <span>Replication fork substrate</span>
      </div>
      <div className="sequence-construct-scroll">
        <div style={{ width: `${totalWidth}px` }}>
          {primerData
            .filter((primer) => primer.strand === "leading")
            .map((primer, primerIndex) => (
              <div
                key={`leading-${primerIndex}`}
                className="sequence-construct-row sequence-construct-primer-row"
                data-tooltip={primer.tooltip}
                title={primer.tooltip}
              >
                <span style={{ ...LABEL_STYLE, width: `${POLARITY_LABEL_WIDTH}px`, color: primer.color ?? (primer.isRNA ? COLORS.rna : leadingColor) }}>
                  {primer.leftPolarity}
                </span>
                <span style={ROW_SEQUENCE_STYLE}>
                  <span
                    style={{
                      ...STRAND_NAME_STYLE,
                      color: primer.color ?? (primer.isRNA ? COLORS.rna : leadingColor),
                    }}
                  >
                    {primer.isRNA ? "RNA " : "DNA "}
                  </span>
                  {Array.from({ length: maxLen }, (_, index) => {
                    const primerIndexLocal = index - primer.globalStart;
                    if (primerIndexLocal < 0 || primerIndexLocal >= primer.bases.length) return renderSpacer(index);
                    const base = primer.bases[primerIndexLocal];
                    return (
                      <span
                        key={index}
                        style={{
                          ...BASE_STYLE,
                          color: primer.color ?? (primer.isRNA ? COLORS.rna : leadingColor),
                          opacity: base.isPaired ? 1 : 0.55,
                          fontWeight: base.isPaired ? 700 : 400,
                        }}
                      >
                        {base.base}
                      </span>
                    );
                  })}
                  <span style={{ ...LABEL_STYLE, color: primer.color ?? (primer.isRNA ? COLORS.rna : leadingColor), paddingLeft: "6px" }}>
                    {primer.rightPolarity}
                  </span>
                </span>
              </div>
            ))}
          <div className="sequence-construct-row">
            <span style={{ ...LABEL_STYLE, width: `${POLARITY_LABEL_WIDTH}px` }} />
            <span style={ROW_SEQUENCE_STYLE}>
              <span style={STRAND_NAME_STYLE}> </span>
              {Array.from({ length: maxLen }, (_, i) => {
                if (i >= top.length) return renderSpacer(i);
                if (!isPaired[i]) {
                  return (
                    <span
                      key={i}
                      data-construct-base={top[i]}
                      data-construct-strand="leading"
                      data-construct-index={i}
                      style={{ ...BASE_STYLE, color: leadingColor, opacity: 0.6 }}
                    >
                      {top[i]}
                    </span>
                  );
                }
                return renderSpacer(i);
              })}
            </span>
          </div>
          <div className="sequence-construct-row">
            <span style={{ ...LABEL_STYLE, width: `${POLARITY_LABEL_WIDTH}px`, color: COLORS.label }}>5'</span>
            <span style={ROW_SEQUENCE_STYLE}>
              <span style={{ ...STRAND_NAME_STYLE, color: COLORS.label }}>Leading </span>
              {renderSelectableBases(top, "leading", (index) => isPaired[index], leadingColor)}
              <span style={{ ...LABEL_STYLE, color: COLORS.label, paddingLeft: "6px" }}>3'</span>
            </span>
          </div>
          <div className="sequence-construct-row">
            <span style={{ ...LABEL_STYLE, width: `${POLARITY_LABEL_WIDTH}px`, color: COLORS.label }}>3'</span>
            <span style={ROW_SEQUENCE_STYLE}>
              <span style={{ ...STRAND_NAME_STYLE, color: COLORS.label }}>Lagging </span>
              {renderSelectableBases(botRev, "lagging", (index) => isPaired[index], laggingColor)}
              <span style={{ ...LABEL_STYLE, color: COLORS.label, paddingLeft: "6px" }}>5'</span>
            </span>
          </div>
          <div className="sequence-construct-row">
            <span style={{ ...LABEL_STYLE, width: `${POLARITY_LABEL_WIDTH}px` }} />
            <span style={ROW_SEQUENCE_STYLE}>
              <span style={STRAND_NAME_STYLE}> </span>
              {Array.from({ length: maxLen }, (_, i) => {
                if (i >= botRev.length) return renderSpacer(i);
                if (!isPaired[i]) {
                  return (
                    <span
                      key={i}
                      data-construct-base={botRev[i]}
                      data-construct-strand="lagging"
                      data-construct-index={i}
                      style={{ ...BASE_STYLE, color: laggingColor, opacity: 0.6 }}
                    >
                      {botRev[i]}
                    </span>
                  );
                }
                return renderSpacer(i);
              })}
            </span>
          </div>
          {primerData
            .filter((primer) => primer.strand === "lagging")
            .map((primer, primerIndex) => (
              <div
                key={`lagging-${primerIndex}`}
                className="sequence-construct-row sequence-construct-primer-row"
                data-tooltip={primer.tooltip}
                title={primer.tooltip}
              >
                <span style={{ ...LABEL_STYLE, width: `${POLARITY_LABEL_WIDTH}px`, color: primer.color ?? (primer.isRNA ? COLORS.rna : laggingColor) }}>
                  {primer.leftPolarity}
                </span>
                <span style={ROW_SEQUENCE_STYLE}>
                  <span
                    style={{
                      ...STRAND_NAME_STYLE,
                      color: primer.color ?? (primer.isRNA ? COLORS.rna : laggingColor),
                    }}
                  >
                    {primer.isRNA ? "RNA " : "DNA "}
                  </span>
                  {Array.from({ length: maxLen }, (_, index) => {
                    const primerIndexLocal = index - primer.globalStart;
                    if (primerIndexLocal < 0 || primerIndexLocal >= primer.bases.length) return renderSpacer(index);
                    const base = primer.bases[primerIndexLocal];
                    return (
                      <span
                        key={index}
                        style={{
                          ...BASE_STYLE,
                          color: primer.color ?? (primer.isRNA ? COLORS.rna : laggingColor),
                          opacity: base.isPaired ? 1 : 0.55,
                          fontWeight: base.isPaired ? 700 : 400,
                        }}
                      >
                        {base.base}
                      </span>
                    );
                  })}
                  <span style={{ ...LABEL_STYLE, color: primer.color ?? (primer.isRNA ? COLORS.rna : laggingColor), paddingLeft: "6px" }}>
                    {primer.rightPolarity}
                  </span>
                </span>
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}
