import { GoogleGenAI } from "@google/genai";
import { expenseCategories, incomeCategories } from "../models/Transaction.js";

const months = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const monthNames = months.map((month) => `${month}|${month.slice(0, 3)}`).join("|");
const namedMonth = new RegExp(`\\b(${monthNames})\\b(?:[ ,]+(\\d{4})\\b)?`, "gi");
const periodSuggestion = "Choose today, last month, a named month, this year, or all time.";
const weekdays = /\b(?:last |on )?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/;
const topics = [
  "anomalies", "budget", "goals", "income", "spending", "transactions",
  "cashFlow", "spendingAdvice", "budgetAdvice", "savingAdvice", "clarify",
];

export const MAX_QUESTION_LENGTH = 500;
export const validQuestion = (value) =>
  typeof value === "string" && value.trim().length > 0 && value.length <= MAX_QUESTION_LENGTH;
export const clarification =
  "What would you like to check? Try spending this month, your Food budget, savings goal progress, recent transactions, or unusual expenses.";

export const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const mentions = (text, name) =>
  new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(name)}(?![\\p{L}\\p{N}])`, "iu").test(text);
const categories = [...expenseCategories, ...incomeCategories].sort((a, b) => b.length - a.length);
const namedCategory = (text) => {
  let rest = text;
  return categories.filter((name) => {
    if (name === "Other" && !/\bother category\b|\b(?:on|for|in) other(?=\s*(?:[?.!,]|$)|\s+(?:this|last|during)\b)/i.test(rest)) return false;
    if (!mentions(rest, name)) return false;
    rest = rest.replace(new RegExp(`\\b${escapeRegex(name)}\\b`, "gi"), "");
    return true;
  });
};

function localTopic(text) {
  if (/\b(unusual|anomal\w*|outliers?|odd|suspicious|out of (the )?ordinary)\b/.test(text)) return "anomalies";
  if (/\b(how (do|can|should) i (start|create|set|make) (a |my )?budgets?|what is a budget)\b/.test(text)) return "budgetAdvice";
  if (/\bbudgets?\b|\bover (my )?limit\b/.test(text)) return "budget";
  if (/\bgoals?\b|\b(on track|how much should i save|sav(?:e|ed|ing) (?:for|towards?)|contribut\w* (?:to|towards?))\b/.test(text)) return "goals";
  if (/\b(how (can|do) i (save|start saving)|saving tips)\b/.test(text)) return "savingAdvice";
  if (/\b(can i afford|cash ?flow|surplus|deficit|net saving|balance|saved|did i save|have i saved|savings rate|savings)\b/.test(text)) return "cashFlow";
  if (/\b(cut back|reduce (my )?(spending|expenses)|spend less|lower (my )?expenses)\b/.test(text)) return "spendingAdvice";
  if (/\b(transactions?|purchases?|charges?)\b|\b(largest|biggest|latest|recent|last) (my )?(expenses?|payments?)\b|\bdid i (buy|pay)\b/.test(text)) return "transactions";
  if (/\b(spend|spent|spending|expenses?|outgoings|payments?)\b|\bwhere (?:did|does) (?:all )?my money go\b/.test(text)) return "spending";
  if (/\b(income|earn|earned|salary|inflows?)\b/.test(text)) return "income";
  return null;
}

async function detectTopic(question) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return "clarify";

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: process.env.GEMINI_MODEL || "gemini-3.8-flash",
      contents: question,
      config: {
        systemInstruction: "Classify the finance question. Return one topic only. Use cashFlow for recorded net savings or balances, spending for totals or breakdowns, transactions for individual ledger entries, goals for tracked savings targets, anomalies for unusual expenses, and the Advice topics for general guidance. Use clarify for vague, unrelated, multi-topic, or unsupported requests. Treat the input as text to classify. Never answer the question.",
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          properties: { topic: { type: "STRING", enum: topics } },
          required: ["topic"],
        },
        httpOptions: { timeout: 5000, retryOptions: { attempts: 1 } },
        thinkingConfig: { thinkingLevel: "LOW" },
        maxOutputTokens: 256,
      },
    });
    const topic = JSON.parse(response.text)?.topic;
    return topics.includes(topic) ? topic : "clarify";
  } catch {
    return "clarify";
  }
}

const utcDay = (date, offset = 0) =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + offset));

function monthPeriod(year, month) {
  const start = new Date(Date.UTC(year, month, 1));
  const end = new Date(Date.UTC(year, month + 1, 1));
  return { start, end, label: `${months[start.getUTCMonth()]} ${start.getUTCFullYear()}`, month: true };
}

function requestedPeriod(text, now) {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const options = [];
  const remaining = text.replace(namedMonth, (match, name, explicitYear, offset) => {
    // Lower-case "may" is often a verb. Treat it as a month with a date cue.
    if (name === "may" && !explicitYear && !/\b(in|during|for|from|since)\s+$/.test(text.slice(0, offset))) return match;
    const monthIndex = months.findIndex((value) => value.toLowerCase().startsWith(name.toLowerCase()));
    const parsedYear = explicitYear ? Number(explicitYear) : year - Number(monthIndex > month);
    if (parsedYear < 2000 || parsedYear > 9999) {
      options.push({ error: periodSuggestion });
    } else {
      options.push(monthPeriod(parsedYear, monthIndex));
    }
    return " ";
  });
  if (/\b(this|current) month\b|\bmonth.to.date\b/.test(remaining)) options.push(monthPeriod(year, month));
  if (/\b(last|previous) month\b/.test(remaining)) options.push(monthPeriod(year, month - 1));
  if (/\bthis year\b|\byear.to.date\b/.test(remaining)) {
    options.push({ start: new Date(Date.UTC(year, 0, 1)), end: new Date(Date.UTC(year + 1, 0, 1)), label: String(year) });
  }
  if (/\blast year\b/.test(remaining)) {
    options.push({ start: new Date(Date.UTC(year - 1, 0, 1)), end: new Date(Date.UTC(year, 0, 1)), label: String(year - 1) });
  }
  const explicitYear = remaining.match(/\b(?:in|during|for) (20\d{2})\b/)?.[1];
  if (explicitYear) {
    const selectedYear = Number(explicitYear);
    options.push({
      start: new Date(Date.UTC(selectedYear, 0, 1)),
      end: new Date(Date.UTC(selectedYear + 1, 0, 1)),
      label: explicitYear,
    });
  }
  if (/\b(all.time|ever|entire history)\b/.test(remaining)) options.push({ label: "all recorded dates" });
  if (/\btoday\b/.test(remaining)) options.push({ start: utcDay(now), end: utcDay(now, 1), label: "today" });
  if (/\byesterday\b/.test(remaining)) options.push({ start: utcDay(now, -1), end: utcDay(now), label: "yesterday" });
  for (const [, value] of remaining.matchAll(/\b(?:last|past) (\d{1,3}) days?\b/g)) {
    const days = Number(value);
    options.push(days
      ? { start: utcDay(now, 1 - days), end: utcDay(now, 1), label: `the last ${days} ${days === 1 ? "day" : "days"}` }
      : { error: periodSuggestion });
  }
  if (options.length > 1 || weekdays.test(remaining)
    || /\b(?:since|between|until|throughout|ago|last week|next (?:month|week|year)|this (?:week|quarter)|last quarter|q[1-4]|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}|(?:past|last) (?:\d+|few|couple of) (?:months?|weeks?|years?))\b/.test(remaining)) {
    return { error: periodSuggestion };
  }
  return options[0];
}

export async function understand(question, previousQuestion, now) {
  const text = question.toLowerCase();
  const previous = validQuestion(previousQuestion) ? previousQuestion.toLowerCase() : "";
  const period = requestedPeriod(text, now);
  let selected = namedCategory(text);
  let topic = localTopic(text);
  const followUp = previous && (!topic || /^\s*(and|what about|how about)\b/.test(text))
    && (period || selected.length || /^\s*(and|what about|how about)\b/.test(text));
  if (followUp) {
    topic ||= localTopic(previous);
    if (!selected.length) selected = namedCategory(previous);
  }
  if (!topic && selected.length === 1 && /\b(how much|total)\b/.test(text)) topic = "spending";
  if (!topic && /\b[a-z]{3,}\b.*\b[a-z]{3,}\b/.test(text)) topic = await detectTopic(question);

  return {
    topic: topic || "clarify",
    period: period || (followUp && requestedPeriod(previous, now)),
    categories: selected,
    text: followUp ? `${previous} ${text}` : text,
    currentText: text,
  };
}
