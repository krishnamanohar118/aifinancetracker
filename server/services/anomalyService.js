import Transaction from "../models/Transaction.js";

export const MAX_EXPENSES = 5000;
export const MIN_EXPENSES = 5;

const unavailable = () => Object.assign(
  new Error("Spending analysis is temporarily unavailable. Try again later."), { statusCode: 503 },
);
const comparisonNumber = (value) => Number.isFinite(value) && value >= 0;
const REQUEST_TIMEOUT_MS = 10000;

function failure(stage, details = {}) {
  console.error("[spending-analysis] ML service request failed", { stage, ...details });
  return unavailable();
}

function validResult(result, count) {
  if (result?.analyzed !== count || !Array.isArray(result.items) || result.items.length > count) return false;
  const seen = new Set();
  return result.items.every((finding) => {
    if (!finding || typeof finding !== "object") return false;
    const { row, score, severity, explanation, typicalAmount, averageAmount, comparison } = finding;
    if (!Number.isInteger(row) || row < 0 || row >= count || seen.has(row)) return false;
    seen.add(row);
    return comparisonNumber(score) && score <= 100 && ["moderate", "high"].includes(severity)
      && typeof explanation === "string" && explanation.length > 0 && explanation.length <= 300
      && comparisonNumber(typicalAmount) && comparisonNumber(averageAmount)
      && ["category", "all expenses"].includes(comparison);
  });
}

export async function getSpendingAnalysis(userId, now = new Date()) {
  const expenses = await Transaction.find({ userId, type: "Expense", date: { $lte: now } })
    .select("amount category date description")
    .sort({ date: -1, _id: -1 })
    .limit(MAX_EXPENSES + 1)
    .lean();
  const data = await analyzeSpending(expenses.slice(0, MAX_EXPENSES));
  return {
    ...data,
    historyLimited: expenses.length > MAX_EXPENSES,
    earliestDate: expenses[Math.min(expenses.length, MAX_EXPENSES) - 1]?.date ?? null,
  };
}

export async function analyzeSpending(expenses) {
  const rows = expenses.filter(({ amount, category, date }) =>
    Number.isFinite(amount) && amount > 0 && typeof category === "string" && category.trim()
    && date instanceof Date && Number.isFinite(date.getTime()));
  if (rows.length < MIN_EXPENSES) {
    return { status: rows.length ? "insufficient" : "empty", analyzed: 0, available: rows.length,
      minimum: MIN_EXPENSES, items: [] };
  }
  const { ML_SERVICE_URL, ML_SERVICE_TOKEN } = process.env;
  if (!ML_SERVICE_URL || !ML_SERVICE_TOKEN) {
    throw failure("configuration", {
      urlConfigured: Boolean(ML_SERVICE_URL),
      tokenConfigured: Boolean(ML_SERVICE_TOKEN),
    });
  }

  let url;
  try {
    url = new URL("/analyze", ML_SERVICE_URL);
  } catch {
    throw failure("configuration", { reason: "invalid_url" });
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw failure("configuration", { reason: "unsupported_url" });
  }

  const categoryIds = new Map();
  const transactions = rows.map(({ amount, category, date }) => {
    if (!categoryIds.has(category)) categoryIds.set(category, String(categoryIds.size));
    return { amount, category: categoryIds.get(category), date };
  });
  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${ML_SERVICE_TOKEN}` },
      body: JSON.stringify({ transactions }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    const causeCode = typeof error?.cause?.code === "string" ? error.cause.code : undefined;
    throw failure("request", {
      errorName: typeof error?.name === "string" ? error.name : "Error",
      ...(causeCode && { causeCode }),
      timeoutMs: REQUEST_TIMEOUT_MS,
    });
  }
  if (!response.ok) {
    throw failure("http_response", { status: response.status });
  }

  let result;
  try {
    result = await response.json();
  } catch (error) {
    throw failure("invalid_json", {
      errorName: typeof error?.name === "string" ? error.name : "Error",
    });
  }
  if (!validResult(result, rows.length)) {
    throw failure("invalid_response");
  }
  return { status: "ready", analyzed: result.analyzed, items: result.items.map(({
    row, score, severity, explanation, typicalAmount, averageAmount, comparison,
  }) => {
    const { _id, amount, category, date, description } = rows[row];
    return { _id, amount, category, date, description, score, severity, explanation, typicalAmount, averageAmount, comparison };
  }) };
}
