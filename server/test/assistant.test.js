import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";

import app from "../app.js";
import Budget from "../models/Budget.js";
import SavingsGoal from "../models/SavingsGoal.js";
import Transaction from "../models/Transaction.js";
import User from "../models/User.js";
import { analyzeSpending } from "../services/anomalyService.js";
import { understand } from "../services/assistantQuestion.js";

function query(rows) {
  return {
    select() { return this; },
    sort() { return this; },
    limit(size) { rows = rows.slice(0, size); return this; },
    async lean() { return rows; },
  };
}

test("assistant and anomaly routes scope reads to the authenticated account", async (t) => {
  const secret = randomUUID();
  process.env.JWT_SECRET = secret;
  delete process.env.GEMINI_API_KEY;
  const primary = new mongoose.Types.ObjectId();
  const secondary = new mongoose.Types.ObjectId();
  const account = { _id: primary, id: String(primary), currency: "INR" };
  const accounts = new Map([[String(primary), account], [String(secondary), { _id: secondary, id: String(secondary) }]]);
  t.mock.method(User, "findById", async (id) => accounts.get(id));

  const now = new Date();
  const thisMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const previousMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const expense = { _id: new mongoose.Types.ObjectId(), type: "Expense", category: "Food", description: "Recorded lunch", amount: 250, date: thisMonth };
  const income = { type: "Income", category: "Salary", amount: 2500, date: thisMonth };
  const pastExpense = { ...expense, amount: 200, date: previousMonth };
  const transactions = [expense, income, pastExpense];
  let failDatabase = false;
  const scoped = (filter) => {
    assert.ok(accounts.has(String(filter.userId)));
    if (failDatabase) throw new Error("private database details");
    if (filter.userId.equals(secondary)) return [];
    return transactions.filter((entry) =>
      (!filter.type || entry.type === filter.type)
      && (!filter.category || filter.category.$in.includes(entry.category))
      && (!filter.date.$gte || entry.date >= filter.date.$gte)
      && (!filter.date.$lt || entry.date < filter.date.$lt)
      && entry.date <= filter.date.$lte
      && (!filter.description || new RegExp(filter.description.$regex, "i").test(entry.description)));
  };
  t.mock.method(Transaction, "find", (filter) => query(scoped(filter)));
  t.mock.method(Transaction, "aggregate", async ([{ $match }]) =>
    scoped($match).map((row) => ({ _id: { type: row.type, category: row.category }, amount: row.amount, count: 1 })));
  t.mock.method(Budget, "find", (filter) => {
    assert.ok(accounts.has(String(filter.userId)));
    assert.equal(filter.month, thisMonth.getUTCMonth() + 1);
    assert.equal(filter.year, thisMonth.getUTCFullYear());
    return query(filter.userId.equals(primary) ? [{ category: "Food", amount: 500 }] : []);
  });
  t.mock.method(SavingsGoal, "find", (filter) => {
    assert.ok(accounts.has(String(filter.userId)));
    return query(filter.userId.equals(primary) ? [{
      name: "Emergency fund", currentAmount: 500, targetAmount: 1500,
      targetDate: new Date(Date.UTC(now.getUTCFullYear() + 1, 0, 1)),
    }] : []);
  });

  const appServer = app.listen(0, "127.0.0.1");
  await once(appServer, "listening");
  t.after(() => new Promise((resolve) => appServer.close(resolve)));
  const origin = `http://127.0.0.1:${appServer.address().port}/api`;
  const token = jwt.sign({ id: String(primary) }, secret);
  const otherToken = jwt.sign({ id: String(secondary) }, secret);
  const post = async (question, { bearer = token, extra = {}, status = 200 } = {}) => {
    const res = await fetch(`${origin}/assistant`, {
      method: "POST",
      body: JSON.stringify({ question, ...extra }),
      headers: { "Content-Type": "application/json", ...(bearer && { Authorization: `Bearer ${bearer}` }) },
    });
    assert.equal(res.status, status);
    const payload = await res.json();
    return payload.answer || payload.message;
  };

  await post("How much did I spend?", { bearer: "", status: 401 });
  await post("How much did I spend?", { bearer: "invalid", status: 401 });
  await post(" ", { status: 400 });
  assert.match(await post("How much did I spend on Food?", {
    extra: { userId: secondary, amount: 9000, currency: "USD" },
  }), /Food.*\u20b9250.*1 transaction/);
  assert.match(await post("What about last month?", {
    extra: { previousQuestion: "How much did I spend on Food?" },
  }), /Food.*\u20b9200/);
  assert.match(await post("Can I afford a \u20b95000 phone?"), /Net cash flow was \u20b92,250/);
  assert.match(await post("How much is left in my Food budget?"), /\u20b9250\.00 spent of \u20b9500\.00.*\u20b9250\.00 left/);
  assert.match(await post("How is my Emergency fund goal doing?", {
    extra: { goals: [{ name: "Forged fund", currentAmount: 9000 }] },
  }), /Emergency fund: \u20b9500.*\u20b91,500/);
  assert.match(await post("Show my latest expense"), /Recorded lunch/);
  assert.match(await post("How much did I spend at recorded lunch?"), /\u20b9250/);
  assert.match(await post("Any unusual expenses?"), /needs 5 recorded expenses. You have 2/);
  assert.match(await post("How much did I spend?", { bearer: otherToken }), /No matching expenses/);
  assert.match(await post("Show my savings goals", { bearer: otherToken }), /no savings goals/i);
  assert.match(await post("Help"), /What would you like to check/);
  assert.match(await post("How much did I spend last Tuesday?"), /Choose today/);

  const analyze = () => fetch(`${origin}/anomalies`, { headers: { Authorization: `Bearer ${token}` } });
  const mlConfigured = process.env.ML_SERVICE_URL && process.env.ML_SERVICE_TOKEN;
  transactions.push({ ...expense, amount: 25 }, { ...expense, amount: 30 });
  const belowMinimum = await analyze();
  assert.equal(belowMinimum.status, 200);
  const { status, available, minimum } = await belowMinimum.json();
  assert.deepEqual({ status, available, minimum }, { status: "insufficient", available: 4, minimum: 5 });

  for (const count of [5, 6]) {
    transactions.push({ ...expense, amount: 35 });
    const atThreshold = await analyze();
    assert.equal(atThreshold.status, mlConfigured ? 200 : 503);
    if (mlConfigured) {
      const result = await atThreshold.json();
      assert.equal(result.status, "ready");
      assert.equal(result.analyzed, count);
    }
  }
  transactions.splice(3);

  const older = new Date(now.getTime() - 60 * 86400000);
  for (let i = 0; i < 30; i++) {
    transactions.push({ ...expense, amount: 20, date: new Date(older.getTime() + i * 86400000) });
  }
  transactions.push({ ...expense, description: "Unusually large purchase", amount: 700, date: older });
  const withHistory = await analyze();
  if (mlConfigured) {
    assert.equal(withHistory.status, 200);
    const result = await withHistory.json();
    assert.equal(result.analyzed, 33);
    assert.ok(result.items.some((item) => item.description === "Unusually large purchase"));
    assert.match(await post("Any unusual expenses?"), /Unusually large purchase.*median for this category/);
    const unauthorized = await fetch(new URL("/analyze", process.env.ML_SERVICE_URL), {
      method: "POST", headers: { "Content-Type": "application/json" }, body: '{"transactions":[]}',
    });
    assert.equal(unauthorized.status, 401);
  } else {
    assert.equal(withHistory.status, 503);
    assert.match(await post("Any unusual expenses?"), /Spending analysis is temporarily unavailable/);
  }

  failDatabase = true;
  assert.equal(await post("How much did I spend?", { status: 503 }),
    "The finance assistant could not load your records. Try again later.");
});

test("anomaly service reports missing ML configuration without exposing credentials", async (t) => {
  const originalUrl = process.env.ML_SERVICE_URL;
  const originalToken = process.env.ML_SERVICE_TOKEN;
  delete process.env.ML_SERVICE_URL;
  delete process.env.ML_SERVICE_TOKEN;
  t.after(() => {
    if (originalUrl === undefined) delete process.env.ML_SERVICE_URL;
    else process.env.ML_SERVICE_URL = originalUrl;
    if (originalToken === undefined) delete process.env.ML_SERVICE_TOKEN;
    else process.env.ML_SERVICE_TOKEN = originalToken;
  });
  let diagnostic;
  t.mock.method(console, "error", (...args) => { diagnostic = args; });
  const expenses = Array.from({ length: 5 }, (_, index) => ({
    amount: 10 + index,
    category: "Food",
    date: new Date("2026-01-01T00:00:00.000Z"),
  }));

  await assert.rejects(analyzeSpending(expenses), {
    statusCode: 503,
    message: "Spending analysis is temporarily unavailable. Try again later.",
  });
  assert.deepEqual(diagnostic, [
    "[spending-analysis] ML service request failed",
    { stage: "configuration", urlConfigured: false, tokenConfigured: false },
  ]);
});

test("anomaly service sends the ML schema and logs HTTP status without response data", async (t) => {
  const originalUrl = process.env.ML_SERVICE_URL;
  const originalToken = process.env.ML_SERVICE_TOKEN;
  process.env.ML_SERVICE_URL = "http://ml.example.test/base";
  process.env.ML_SERVICE_TOKEN = "private-test-token";
  t.after(() => {
    if (originalUrl === undefined) delete process.env.ML_SERVICE_URL;
    else process.env.ML_SERVICE_URL = originalUrl;
    if (originalToken === undefined) delete process.env.ML_SERVICE_TOKEN;
    else process.env.ML_SERVICE_TOKEN = originalToken;
  });
  let diagnostic;
  t.mock.method(console, "error", (...args) => { diagnostic = args; });
  const privateDescription = "Private merchant name";
  const expenses = Array.from({ length: 5 }, (_, index) => ({
    amount: 10 + index,
    category: index < 3 ? "Food" : "Transport",
    date: new Date(`2026-01-0${index + 1}T00:00:00.000Z`),
    description: privateDescription,
  }));
  let requestedUrl;
  let requestOptions;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requestedUrl = String(url);
    requestOptions = options;
    return Response.json({ detail: "private ML response body" }, { status: 401 });
  });

  await assert.rejects(analyzeSpending(expenses), {
    statusCode: 503,
    message: "Spending analysis is temporarily unavailable. Try again later.",
  });
  assert.equal(requestedUrl, "http://ml.example.test/analyze");
  assert.equal(requestOptions.method, "POST");
  assert.equal(requestOptions.headers.Authorization, "Bearer private-test-token");
  assert.ok(requestOptions.signal instanceof AbortSignal);
  const payload = JSON.parse(requestOptions.body);
  assert.deepEqual(Object.keys(payload.transactions[0]).sort(), ["amount", "category", "date"]);
  assert.deepEqual(payload.transactions.map(({ category }) => category), ["0", "0", "0", "1", "1"]);
  assert.equal(payload.transactions[0].date, expenses[0].date.toISOString());
  assert.deepEqual(diagnostic, [
    "[spending-analysis] ML service request failed",
    { stage: "http_response", status: 401 },
  ]);
  assert.doesNotMatch(JSON.stringify(diagnostic), /private-test-token|Private merchant|private ML response body|Food/);
});

test("Gemini classifies wording and a provider failure returns a clarification", async (t) => {
  const originalKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "test-provider-key";
  t.after(() => {
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
  });
  const question = "Where has all the money gone?";
  let unavailable = false;
  const fetchMock = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.match(String(url), /generateContent/);
    const body = JSON.parse(options.body);
    assert.deepEqual(body.contents[0].parts, [{ text: question }]);
    if (unavailable) {
      return Response.json({ error: { code: 503, message: "Unavailable" } }, { status: 503 });
    }
    return Response.json({
      candidates: [{ content: { role: "model", parts: [{ text: '{"topic":"spending"}' }] } }],
    });
  });
  const now = new Date();
  assert.equal((await understand(question, "", now)).topic, "spending");
  unavailable = true;
  assert.equal((await understand(question, "", now)).topic, "clarify");
  assert.equal(fetchMock.mock.callCount(), 2);
});
