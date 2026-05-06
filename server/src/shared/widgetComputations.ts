export type WidgetValueSource = {
  id: number;
  key?: string | null;
  outputs?: Record<string, unknown> | null;
  measurements?: Record<string, unknown> | null;
};

export type WidgetReference = {
  token: string;
  field?: string;
};

export function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export function round(value: number, precision: number) {
  const factor = Math.pow(10, precision);
  return Math.round(value * factor) / factor;
}

export type A280ComputeInput = {
  a280: unknown;
  dilutionFactor?: unknown;
  pathLength?: unknown;
  epsilon?: unknown;
  molecularWeightDa?: unknown;
};

export type A280ComputeResult = {
  uM: number | null;
  mgMl: number | null;
};

export function computeA280(input: A280ComputeInput): A280ComputeResult {
  const a280 = asNumber(input.a280);
  const dilutionFactor = asNumber(input.dilutionFactor) ?? 1;
  const pathLength = asNumber(input.pathLength) ?? 1;
  const epsilon = asNumber(input.epsilon);
  const mw = asNumber(input.molecularWeightDa);

  if (a280 == null || epsilon == null || mw == null) {
    return { uM: null, mgMl: null };
  }
  if (epsilon <= 0 || mw <= 0 || pathLength <= 0) {
    return { uM: null, mgMl: null };
  }

  const molar = (a280 / (epsilon * pathLength)) * dilutionFactor;
  const uM = molar * 1e6;
  const mgMl = molar * mw;

  return {
    uM: Number.isFinite(uM) ? round(uM, 2) : null,
    mgMl: Number.isFinite(mgMl) ? round(mgMl, 2) : null
  };
}

export type ResultsSummaryComputeInput = {
  concentrationUm?: unknown;
  concentrationMgMl?: unknown;
  volumeMl?: unknown;
  molecularWeightDa?: unknown;
};

export type ResultsSummaryComputeResult = {
  concentrationUm: number | null;
  concentrationMgMl: number | null;
  totalMg: number | null;
  totalNmol: number | null;
};

export function computeResultsSummary(input: ResultsSummaryComputeInput): ResultsSummaryComputeResult {
  const mw = asNumber(input.molecularWeightDa);
  const volumeMl = asNumber(input.volumeMl);

  let concentrationUm = asNumber(input.concentrationUm);
  let concentrationMgMl = asNumber(input.concentrationMgMl);

  if (concentrationUm == null && concentrationMgMl != null && mw != null && mw > 0) {
    concentrationUm = (concentrationMgMl * 1e6) / mw;
  }
  if (concentrationMgMl == null && concentrationUm != null && mw != null && mw > 0) {
    concentrationMgMl = (concentrationUm * mw) / 1e6;
  }

  const totalMg =
    concentrationMgMl != null && volumeMl != null ? concentrationMgMl * volumeMl : null;
  const totalNmol =
    concentrationUm != null && volumeMl != null ? concentrationUm * volumeMl : null;

  return {
    concentrationUm: concentrationUm == null ? null : round(concentrationUm, 2),
    concentrationMgMl: concentrationMgMl == null ? null : round(concentrationMgMl, 2),
    totalMg: totalMg == null ? null : round(totalMg, 2),
    totalNmol: totalNmol == null ? null : round(totalNmol, 1)
  };
}

type ExprToken =
  | { kind: "num"; value: number }
  | { kind: "id"; name: string }
  | { kind: "op"; op: "+" | "-" | "*" | "/" | "NEG" }
  | { kind: "lparen" }
  | { kind: "rparen" };

function tokenizeExpression(expr: string): ExprToken[] | null {
  const tokens: ExprToken[] = [];
  let i = 0;
  let expectOperand = true;

  while (i < expr.length) {
    const ch = expr[i];
    if (!ch) break;

    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (ch === "(") {
      tokens.push({ kind: "lparen" });
      i += 1;
      expectOperand = true;
      continue;
    }
    if (ch === ")") {
      tokens.push({ kind: "rparen" });
      i += 1;
      expectOperand = false;
      continue;
    }

    if (ch === "+" || ch === "-" || ch === "*" || ch === "/") {
      if (expectOperand) {
        if (ch === "+") {
          i += 1;
          continue;
        }
        if (ch === "-") {
          tokens.push({ kind: "op", op: "NEG" });
          i += 1;
          continue;
        }
        return null;
      }
      tokens.push({ kind: "op", op: ch });
      i += 1;
      expectOperand = true;
      continue;
    }

    if (/[0-9.]/.test(ch)) {
      let j = i + 1;
      while (j < expr.length && /[0-9.]/.test(expr[j] ?? "")) j += 1;
      const raw = expr.slice(i, j);
      const num = Number(raw);
      if (!Number.isFinite(num)) return null;
      tokens.push({ kind: "num", value: num });
      i = j;
      expectOperand = false;
      continue;
    }

    if (/[A-Za-z_]/.test(ch)) {
      let j = i + 1;
      while (j < expr.length && /[A-Za-z0-9_]/.test(expr[j] ?? "")) j += 1;
      tokens.push({ kind: "id", name: expr.slice(i, j) });
      i = j;
      expectOperand = false;
      continue;
    }

    return null;
  }

  return tokens;
}

function toRpn(tokens: ExprToken[]): ExprToken[] | null {
  const output: ExprToken[] = [];
  const ops: ExprToken[] = [];

  const precedence = (op: "+" | "-" | "*" | "/" | "NEG") => {
    switch (op) {
      case "NEG":
        return 3;
      case "*":
      case "/":
        return 2;
      case "+":
      case "-":
        return 1;
      default:
        return 0;
    }
  };

  const isRightAssoc = (op: "+" | "-" | "*" | "/" | "NEG") => op === "NEG";

  for (const token of tokens) {
    if (token.kind === "num" || token.kind === "id") {
      output.push(token);
      continue;
    }
    if (token.kind === "lparen") {
      ops.push(token);
      continue;
    }
    if (token.kind === "rparen") {
      while (ops.length > 0) {
        const top = ops.pop()!;
        if (top.kind === "lparen") break;
        output.push(top);
      }
      continue;
    }
    if (token.kind === "op") {
      const p1 = precedence(token.op);
      while (ops.length > 0) {
        const top = ops[ops.length - 1];
        if (top.kind !== "op") break;
        const p2 = precedence(top.op);
        if (p2 > p1 || (p2 === p1 && !isRightAssoc(token.op))) {
          output.push(ops.pop()!);
          continue;
        }
        break;
      }
      ops.push(token);
      continue;
    }
  }

  while (ops.length > 0) {
    const top = ops.pop()!;
    if (top.kind === "lparen" || top.kind === "rparen") return null;
    output.push(top);
  }

  return output;
}

function evalRpn(rpn: ExprToken[], env: Record<string, number>): number | null {
  const stack: number[] = [];
  for (const token of rpn) {
    if (token.kind === "num") {
      stack.push(token.value);
      continue;
    }
    if (token.kind === "id") {
      const key = token.name;
      const value = env[key] ?? env[key.trim().toLowerCase()];
      if (value == null || !Number.isFinite(value)) return null;
      stack.push(value);
      continue;
    }
    if (token.kind === "op") {
      if (token.op === "NEG") {
        const a = stack.pop();
        if (a == null) return null;
        stack.push(-a);
        continue;
      }
      const b = stack.pop();
      const a = stack.pop();
      if (a == null || b == null) return null;
      switch (token.op) {
        case "+":
          stack.push(a + b);
          break;
        case "-":
          stack.push(a - b);
          break;
        case "*":
          stack.push(a * b);
          break;
        case "/":
          if (b === 0) return null;
          stack.push(a / b);
          break;
      }
      continue;
    }
  }
  if (stack.length !== 1) return null;
  return Number.isFinite(stack[0]) ? stack[0] : null;
}

function evaluateExpression(expr: string, env: Record<string, number>) {
  const tokens = tokenizeExpression(expr);
  if (!tokens) return null;
  const rpn = toRpn(tokens);
  if (!rpn) return null;
  return evalRpn(rpn, env);
}

export function getWidgetNumericValue(widget: WidgetValueSource): number | null {
  const outputs = widget.outputs ?? {};
  const outVal = (outputs as any).value;
  const numOut = asNumber(outVal);
  if (numOut != null) return numOut;
  const mVal = (widget.measurements as any)?.value;
  return asNumber(mVal);
}

export function buildExpressionEnv(widgets: WidgetValueSource[]) {
  const env: Record<string, number> = {};
  widgets.forEach((widget) => {
    const value = getWidgetNumericValue(widget);
    if (value != null) {
      env[`w${widget.id}`] = value;
      if (widget.key) {
        const key = String(widget.key);
        env[key] = value;
        env[key.trim().toLowerCase()] = value;
      }
    }

    const outputs = widget.outputs ?? {};
    Object.entries(outputs).forEach(([outKey, outValue]) => {
      const num = asNumber(outValue);
      if (num == null) return;
      const outToken = String(outKey).trim();
      if (!outToken) return;
      const outLower = outToken.toLowerCase();
      env[`w${widget.id}_${outToken}`] = num;
      if (outLower !== outToken) {
        env[`w${widget.id}_${outLower}`] = num;
      }
      if (widget.key) {
        const key = String(widget.key).trim();
        if (key) {
          env[`${key}_${outToken}`] = num;
          env[`${key.trim().toLowerCase()}_${outToken}`] = num;
          if (outLower !== outToken) {
            env[`${key}_${outLower}`] = num;
            env[`${key.trim().toLowerCase()}_${outLower}`] = num;
          }
        }
      }
    });
  });
  return env;
}

const widgetRefPattern = /^\{\{\s*([A-Za-z0-9_]+)(?:\.([A-Za-z0-9_]+))?\s*\}\}$/;

export function parseWidgetReference(value: unknown): WidgetReference | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const match = trimmed.match(widgetRefPattern);
  if (!match) return null;
  const token = match[1]?.trim();
  const field = match[2]?.trim();
  if (!token) return null;
  return field ? { token, field } : { token };
}

function findWidgetByToken(token: string, widgets: WidgetValueSource[]) {
  const trimmed = token.trim();
  if (!trimmed) return null;
  if (/^w\d+$/i.test(trimmed)) {
    const id = Number(trimmed.slice(1));
    if (!Number.isFinite(id)) return null;
    return widgets.find((widget) => widget.id === id) ?? null;
  }
  const lowered = trimmed.toLowerCase();
  return widgets.find((widget) => String(widget.key ?? "").trim().toLowerCase() === lowered) ?? null;
}

function getRecordValue(
  record: Record<string, unknown> | null | undefined,
  key: string
) {
  if (!record) return undefined;
  if (Object.prototype.hasOwnProperty.call(record, key)) {
    return (record as any)[key];
  }
  const lowered = key.toLowerCase();
  const match = Object.keys(record).find((candidate) => candidate.toLowerCase() === lowered);
  if (!match) return undefined;
  return (record as any)[match];
}

export function getWidgetFieldValue(widget: WidgetValueSource, field?: string): unknown {
  const outputs = widget.outputs ?? {};
  const measurements = widget.measurements ?? {};
  if (field && field.trim()) {
    const value = getRecordValue(outputs, field);
    if (value !== undefined) return value;
    const measurementValue = getRecordValue(measurements, field);
    if (measurementValue !== undefined) return measurementValue;
    if (field === "value") {
      return getRecordValue(outputs, "value") ?? getRecordValue(measurements, "value") ?? null;
    }
    return null;
  }
  return getRecordValue(outputs, "value") ?? getRecordValue(measurements, "value") ?? null;
}

function resolveWidgetReferenceValueInternal(
  value: unknown,
  widgets: WidgetValueSource[],
  visited: Set<string>
) {
  const ref = parseWidgetReference(value);
  if (!ref) return value;
  const visitKey = `${ref.token}:${ref.field ?? ""}`;
  if (visited.has(visitKey)) return null;
  visited.add(visitKey);
  const widget = findWidgetByToken(ref.token, widgets);
  if (!widget) return null;
  const resolved = getWidgetFieldValue(widget, ref.field);
  if (resolved == null) return null;
  if (parseWidgetReference(resolved)) {
    return resolveWidgetReferenceValueInternal(resolved, widgets, visited);
  }
  return resolved;
}

export function resolveWidgetReferenceValue(
  value: unknown,
  widgets: WidgetValueSource[]
) {
  return resolveWidgetReferenceValueInternal(value, widgets, new Set());
}

export function resolveWidgetMeasurements(
  measurements: Record<string, unknown>,
  widgets: WidgetValueSource[]
) {
  const resolved: Record<string, unknown> = { ...measurements };
  Object.entries(measurements).forEach(([key, value]) => {
    const nextValue = resolveWidgetReferenceValue(value, widgets);
    resolved[key] = nextValue;
  });
  return resolved;
}

export function computeCalculatedValue(
  expression: string,
  env: Record<string, number>,
  precision?: unknown
) {
  const expr = String(expression ?? "").trim();
  if (!expr) return null;
  const value = evaluateExpression(expr, env);
  if (value == null) return null;
  const precisionValue = asNumber(precision);
  if (precisionValue == null) return value;
  const clamped = Math.max(0, Math.min(10, Math.round(precisionValue)));
  return round(value, clamped);
}
