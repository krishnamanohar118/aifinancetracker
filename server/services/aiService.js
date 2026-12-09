import Budget from "../models/Budget.js";
import SavingsGoal from "../models/SavingsGoal.js";
import Transaction, { expenseCategories, incomeCategories } from "../models/Transaction.js";
import { getSpendingAnalysis } from "./anomalyService.js";
import { clarification, escapeRegex, mentions, understand } from "./assistantQuestion.js";
import { goalProgress, money } from "./financeService.js";

const displayDate = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" });
const monthLabel = new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" });
const limit = 5;
const countLabel = (count, singular, plural = `${singular}s`) => `${count} ${count === 1 ? singular : plural}`;

function currencyFormat(code) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: /^[A-Z]{3}$/i.test(code || "") ? code : "INR",
    maximumFractionDigits: 2,
  }).format;
}

function transactionFilter(userId, period, now) {
  return {
    userId,
    date: {
      ...(period.start && { $gte: period.start }),
      $lte: now,
      ...(period.end && { $lt: period.end }),
    },
  };
}

function ledgerTotals(filter) {
  return Transaction.aggregate([
    { $match: filter },
    { $group: { _id: { type: "$type", category: "$category" }, amount: { $sum: "$amount" }, count: { $sum: 1 } } },
    { $sort: { amount: -1, "_id.category": 1 } },
  ]);
}

const total = (rows) => money(rows.reduce((sum, row) => sum + row.amount, 0));

function descriptionFilter(text, categories) {
  const quoted = text.match(/["“]([^"”]{1,100})["”]/)?.[1];
  if (quoted) return categories.some((category) => category.toLowerCase() === quoted) ? null : quoted;
  if (categories.length) return null;
  const unquoted = text.match(/\b(?:at|spend on|spent on|pay for|buy) (?!all\b|least\b)(.+?)(?=\s+(?:this|last|in|during|today|yesterday|all time)\b|[?,.!]|$)/)?.[1];
  return unquoted?.trim().slice(0, 100) || null;
}

async function ledgerAnswer(filter, period, request, format) {
  const { topic, categories, text, currentText } = request;
  const type = {
    income: "Income",
    spending: "Expense",
    spendingAdvice: "Expense",
  }[topic];
  if (type) filter.type = type;
  if (topic === "transactions") {
    if (/\b(expenses?|spending|purchases?|charges?|did i (?:buy|pay))\b/.test(text)) filter.type = "Expense";
    if (/\b(income|deposits?)\b/.test(text)) filter.type = "Income";
  }
  if (["spending", "income", "transactions", "spendingAdvice"].includes(topic)) {
    if (categories.length) {
      filter.category = { $in: categories };
      if (topic === "transactions" && categories.every((category) => expenseCategories.includes(category))) filter.type = "Expense";
      if (topic === "transactions" && categories.every((category) => incomeCategories.includes(category))) filter.type = "Income";
    }
    const description = descriptionFilter(currentText, categories) || descriptionFilter(text, categories);
    if (description) filter.description = { $regex: escapeRegex(description), $options: "i" };
  }

  const scope = [
    period.label,
    categories.length && filter.category ? categories.join(", ") : null,
    filter.description ? "matching transaction descriptions" : null,
  ].filter(Boolean).join(", ");

  if (topic === "transactions" && !/\b(how many|count|total amount|how much.*(?:spend|spent))\b/.test(currentText)) {
    const largest = /\b(biggest|largest|highest|most expensive)\b/.test(text);
    const oldest = /\b(first|oldest|earliest)\b/.test(text);
    const single = /\b(biggest|largest|highest|latest|last|first|oldest) (?:recorded )?(?:transaction|expense|purchase|charge|payment)\b/.test(text);
    const requestedCount = Number(currentText.match(/\b(?:last|top|show(?: me)?) (\d+)\b/)?.[1]);
    const size = requestedCount > 0 ? Math.min(requestedCount, limit) : single ? 1 : limit;
    const ordering = largest ? { amount: -1, date: -1, _id: -1 }
      : oldest ? { date: 1, _id: 1 } : { date: -1, _id: -1 };
    const rows = await Transaction.find(filter).select("description type category amount date").sort(ordering).limit(size).lean();
    if (!rows.length) return `No matching transactions recorded for ${scope}.`;
    const sortLabel = largest ? "Largest" : oldest ? "Earliest" : "Most recent";
    return `${sortLabel} transactions for ${scope} (up to ${size}):\n${rows.map((row) =>
      `${displayDate.format(row.date)}: ${row.description} (${row.category}, ${row.type.toLowerCase()}), ${format(row.amount)}.`
    ).join("\n")}`;
  }

  const rows = await ledgerTotals(filter);
  if (!rows.length) {
    if (topic === "spendingAdvice") {
      return `No matching expenses are recorded for ${scope}. Log a month of expenses, then review your largest categories for costs you can reduce.`;
    }
    return `No matching ${type === "Expense" ? "expenses" : type === "Income" ? "income" : "transactions"} recorded for ${scope}.`;
  }

  if (topic === "cashFlow") {
    const income = total(rows.filter((row) => row._id.type === "Income"));
    const expenses = total(rows.filter((row) => row._id.type === "Expense"));
    const rate = income > 0 ? ` Recorded savings rate: ${money(((income - expenses) / income) * 100)}%.` : "";
    return `For ${scope}, recorded income was ${format(income)} and expenses were ${format(expenses)}. Net cash flow was ${format(money(income - expenses))}.${rate} Check your Goals page for contributions and your bank for available funds.`;
  }

  const count = rows.reduce((sum, row) => sum + row.count, 0);
  if (topic === "transactions") {
    const income = total(rows.filter((row) => row._id.type === "Income"));
    const expenses = total(rows.filter((row) => row._id.type === "Expense"));
    return `For ${scope}, you recorded ${countLabel(count, "transaction")}. Income was ${format(income)} and expenses were ${format(expenses)}.`;
  }
  const summary = `For ${scope}, recorded ${type === "Income" ? "income" : "spending"} totaled ${format(total(rows))} across ${countLabel(count, "transaction")}.`;
  if (topic === "spendingAdvice") {
    return `${summary} Your largest category was ${rows[0]._id.category} at ${format(money(rows[0].amount))}. Review those transactions for costs you can cut or move to a monthly budget.`;
  }
  if (rows.length === 1) return summary;
  return `${summary} ${rows.length > 3 ? "Top categories" : "By category"}: ${rows.slice(0, 3).map((row) =>
    `${row._id.category} ${format(money(row.amount))}`
  ).join(", ")}.`;
}

async function budgetAnswer(filter, period, categories, format) {
  if (!period.month) return "Which month should I check? Budgets are set by calendar month.";
  const selector = {
    userId: filter.userId,
    month: period.start.getUTCMonth() + 1,
    year: period.start.getUTCFullYear(),
    ...(categories.length && { category: { $in: categories } }),
  };
  const budgets = await Budget.find(selector).select("category amount").sort("category").lean();
  if (!budgets.length) {
    const scope = categories.length ? ` for ${categories.join(", ")}` : "";
    return `No budgets are set${scope} for ${period.label}. Set a spending limit on the Budgets page.`;
  }
  const expenseRows = await ledgerTotals({
    ...filter, type: "Expense", category: { $in: budgets.map(({ category }) => category) },
  });
  const spent = new Map(expenseRows.map((row) => [row._id.category, money(row.amount)]));
  const rows = budgets.map((budget) => {
    const used = spent.get(budget.category) || 0;
    return { ...budget, used, remaining: money(budget.amount - used) };
  }).sort((a, b) => b.used / b.amount - a.used / a.amount);
  const lines = rows.slice(0, limit).map(({ category, amount, used, remaining }) =>
    `${category}: ${format(used)} spent of ${format(amount)}, ${format(Math.abs(remaining))} ${remaining < 0 ? "over budget" : "left"}.`);
  const more = rows.length > limit ? `\nSee Budgets for the other ${rows.length - limit} categories.` : "";
  const missing = categories.filter((category) => !budgets.some((budget) => budget.category === category));
  const missingNote = missing.length ? `\nNo budget is set for ${missing.join(", ")}.` : "";
  return `Budgets for ${period.label}:\n${lines.join("\n")}${more}${missingNote}`;
}

async function goalsAnswer(userId, request, format, now) {
  const { text, currentText, period } = request;
  const goals = await SavingsGoal.find({ userId }).select("name currentAmount targetAmount targetDate").sort("targetDate").lean();
  if (!goals.length) return "You have no savings goals yet. Create one on the Savings Goals page to track contributions.";
  const named = goals.filter((goal) => mentions(currentText, goal.name));
  const matches = named.length ? named : goals.filter((goal) => mentions(text, goal.name));
  if (!matches.length && /["“]|\b(?:goal (?:for|called|named)|(?:saved|save|contribute|contributed) (?:for|toward[s]?) (?:my )?(?!goals?\b)|(?:my|the) [\w -]+? goal)\b/.test(currentText)) {
    return "Which savings goal should I check? Use its name from the Savings Goals page.";
  }
  if (period && /\b(how much.*(?:added|contributed|deposited)|did i (?:save|add|contribute|deposit)|contributions?)\b/.test(currentText)) {
    return "Savings goals store the current amount only. You can check the current progress on the Savings Goals page.";
  }
  const selected = matches.length ? matches : goals;
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const lines = selected.slice(0, limit).map((goal) => {
    const { progress, remaining, requiredMonthlySaving } = goalProgress(goal, now);
    const progressText = `${goal.name}: ${format(goal.currentAmount)} of ${format(goal.targetAmount)} recorded (${progress}%).`;
    if (!remaining) return `${progressText} Target reached.`;
    const due = displayDate.format(goal.targetDate);
    const planned = goal.targetDate < today
      ? `The target date (${due}) has passed.`
      : `Target date: ${due}. Planned contribution: ${format(requiredMonthlySaving)} per month.`;
    return `${progressText} ${format(remaining)} remaining. ${planned}`;
  });
  const more = selected.length > limit ? `\nSee Savings Goals for the other ${selected.length - limit} goals.` : "";
  return `Current savings goal progress:\n${lines.join("\n")}${more}`;
}

async function anomalyAnswer(userId, request, format, now) {
  const { period, categories } = request;
  try {
    const result = await getSpendingAnalysis(userId, now);
    if (result.status === "empty") return "There are no recorded expenses to analyze yet.";
    if (result.status === "insufficient") {
      return `Spending analysis needs ${result.minimum} recorded expenses. You have ${result.available} so far.`;
    }
    if (result.historyLimited && period?.end && new Date(result.earliestDate) >= period.end) {
      return "That period falls outside the latest 5,000 recorded expenses covered by spending analysis.";
    }
    const findings = result.items.filter((item) =>
      (!categories.length || categories.includes(item.category))
      && (!period?.start || item.date >= period.start)
      && (!period?.end || item.date < period.end));
    const scope = [period?.label, categories.join(", ")].filter(Boolean).join(", ");
    const coverage = result.historyLimited ? ` Analysis covers the latest ${result.analyzed.toLocaleString("en-IN")} recorded expenses.` : "";
    if (!findings.length) return `No unusual expenses were flagged${scope ? ` for ${scope}` : ""} in the history analyzed.${coverage}`;
    const lines = findings.slice(0, 3).map((item) =>
      `${displayDate.format(item.date)}: ${item.description} (${item.category}), ${format(item.amount)}. ${item.explanation}`);
    return `${countLabel(findings.length, "unusual expense")} flagged${scope ? ` for ${scope}` : ""}.${coverage}\n${lines.join("\n")}\nReview the flagged entries on the Spending Anomalies page.`;
  } catch (error) {
    if (error.statusCode !== 503) throw error;
    return "Spending analysis is temporarily unavailable. Try the Spending Anomalies page again later. I can still show your largest recorded expenses.";
  }
}

export async function reply(user, message, previousQuestion, now = new Date()) {
  const request = await understand(message, previousQuestion, now);
  const { topic, period: requested, categories, text } = request;
  const format = currencyFormat(user.currency);
  const userId = user._id;

  if (topic === "clarify") return clarification;
  if (topic === "budgetAdvice") return "Start with your recurring expenses, then set a monthly limit for each spending category you want to track. Use the Budgets page to compare your limits with recorded spending.";
  if (topic === "savingAdvice") return "Pick a savings goal and target date. Review your recorded income and expenses to decide what you can set aside, then log contributions on the Savings Goals page.";
  if (topic === "goals") return goalsAnswer(userId, request, format, now);
  if (requested?.error) return requested.error;
  if (topic === "anomalies") return anomalyAnswer(userId, request, format, now);

  const label = monthLabel.format(now);
  const recent = topic === "transactions" && /\b(recent|latest|last|largest|biggest|first|oldest)\b/.test(text);
  const period = requested || (recent ? { label: "all recorded dates" } : {
    start: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)),
    label,
    month: true,
  });
  if (period.start > now) return `There are no recorded results yet for ${period.label}. Choose a period that has started.`;
  const filter = transactionFilter(userId, period, now);
  if (topic === "budget") return budgetAnswer(filter, period, categories, format);
  return ledgerAnswer(filter, period, request, format);
}
