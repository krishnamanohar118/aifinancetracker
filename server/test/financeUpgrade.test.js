import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import mongoose from "mongoose";
import app from "../app.js";
import Budget from "../models/Budget.js";
import SavingsGoal from "../models/SavingsGoal.js";
import Transaction from "../models/Transaction.js";

test("Authenticated financial replies, MongoDB ownership, and the live ML service", { timeout: 40000 }, async (t) => {
  const { FINSIGHT_TEST_MONGO_URL, ML_SERVICE_URL, ML_SERVICE_TOKEN } = process.env;
  if (!FINSIGHT_TEST_MONGO_URL || !ML_SERVICE_URL || !ML_SERVICE_TOKEN) {
    t.skip("Set FINSIGHT_TEST_MONGO_URL, ML_SERVICE_URL, and ML_SERVICE_TOKEN for integration coverage.");
    return;
  }
  assert.match(FINSIGHT_TEST_MONGO_URL, /^mongodb:\/\/(localhost|127\.0\.0\.1):\d+(?:\/|$)/);
  await mongoose.connect(FINSIGHT_TEST_MONGO_URL, { dbName: `finsight_test_${randomUUID()}`, serverSelectionTimeoutMS: 5000 });
  t.after(async () => {
    try { await mongoose.connection.dropDatabase(); }
    finally { await mongoose.disconnect(); }
  });
  delete process.env.GEMINI_API_KEY;
  process.env.JWT_SECRET = randomUUID();
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;

  async function request(path, { method = "GET", token, body, status = 200 } = {}) {
    const response = await fetch(`${origin}/api${path}`, {
      method,
      headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(body && { "Content-Type": "application/json" }) },
      ...(body && { body: JSON.stringify(body) }),
    });
    const data = await response.json();
    assert.equal(response.status, status, `${method} ${path}: ${data.message || ""}`);
    return data;
  }

  await request("/assistant", { method: "POST", status: 401, body: { question: "How much did I spend?" } });
  await request("/chat", { method: "POST", status: 401, body: { message: "How much did I spend?" } });
  await request("/anomalies", { status: 401 });
  const register = (email) => request("/auth/register", { method: "POST", status: 201,
    body: { email, name: "Test User", password: "temporary123", confirmPassword: "temporary123" } });
  const primary = await register("primary@example.test");
  const secondary = await register("secondary@example.test");
  const { token } = primary;
  const userId = primary.user.id || primary.user._id;
  assert.equal((await request("/anomalies", { token })).status, "empty");
  const now = new Date();
  const previous = (day) => new Date(now.getFullYear(), now.getMonth() - 1, day, 12);
  const entry = (amount, category, date, type = "Expense") => ({ userId, amount, category, date, type, description: `${category} entry` });
  const first = entry(20, "Food", previous(1));
  await Transaction.create(first);
  const insufficient = await request("/anomalies", { token });
  assert.equal(insufficient.status, "insufficient");
  assert.equal(insufficient.available, 1);
  const outlier = entry(700, "Food", previous(25));
  const documents = await Transaction.insertMany([
    ...Array.from({ length: 39 }, (_, i) => entry(20, "Food", previous(1 + i % 20))),
    ...Array.from({ length: 8 }, (_, i) => entry(1000, "Rent", previous(1 + i * 3))),
    outlier,
    entry(15000, "Salary", previous(1), "Income"),
    entry(80, "Food", new Date(now.getFullYear(), now.getMonth(), 1)),
  ]);
  const unusualId = String(documents[47]._id);
  await Budget.create({ userId, category: "Food", amount: 320, year: now.getFullYear(), month: now.getMonth() + 1 });
  await SavingsGoal.create({ userId, name: "Rainy day", currentAmount: 100, targetAmount: 12000, targetDate: now });
  const found = await request("/anomalies", { token });
  assert.equal(found.analyzed, 50);
  assert.ok(found.items.some((item) => item._id === unusualId && item.typicalAmount === 20));
  assert.ok(found.items.every((item) => item.category !== "Rent"));
  assert.equal((await request("/anomalies", { token: secondary.token })).status, "empty");
  const added = await request("/transactions", { method: "POST", token, status: 201, body: {
    type: "Expense", amount: 25, category: "Food", description: "Newly recorded meal", date: now.toISOString(),
  } });
  assert.equal(added.item.amount, 25);
  assert.equal((await request("/anomalies", { token })).analyzed, 51);
  assert.equal((await request("/dashboard", { token })).data.expenses, 105);
  assert.equal((await request(`/reports/yearly?year=${now.getFullYear()}`, { token })).report.summary.expenses >= 105, true);
  for (const path of ["/auth/me", "/transactions", "/analytics/summary", "/analytics/categories",
    "/analytics/monthly", "/analytics/trends", "/budgets", "/goals", "/notifications", "/profile", "/chat/history"]) {
    await request(path, { token });
  }
  await request("/assistant", { method: "POST", token, status: 400, body: {} });

  const ask = async (question, options = {}) => (await request("/assistant", {
    method: "POST", token: options.token || token, body: { ...options.body, question },
  })).answer;
  const food = await ask("How much did I spend on Food this month?", {
    body: { userId: secondary.user.id, expenses: 999999, currency: "USD" },
  });
  assert.match(food, /Food.*\u20b9105.*2 transactions/);
  const spent = await ask("What about last month?", { body: {
    previousQuestion: "How much did I spend on Food this month?",
  } });
  assert.match(spent, /Food.*\u20b91,500.*41 transactions/);
  assert.match(await ask("How much did I spend at newly recorded meal?"), /\u20b925.*1 transaction/);
  assert.match(await ask("How much is left in my Food budget?"), /Food: \u20b9105.*\u20b9320.*\u20b9215\.00 left/);
  assert.match(await ask("How are my savings goals progressing?", {
    body: { goals: [{ name: "Invented goal", currentAmount: 999999 }] },
  }), /Rainy day: \u20b9100.*\u20b912,000/);
  assert.match(await ask("How much did I save last month?"), /\u20b915,000.*\u20b99,500.*\u20b95,500/);
  assert.match(await ask("Show my recent transactions"), /Newly recorded meal/);
  assert.match(await ask("What were my unusual expenses last month?"), /Food entry.*\u20b9700.*median for this category/);
  assert.match(await ask("Unusual expenses?", { token: secondary.token }), /no recorded expenses/i);
  assert.match(await ask("How much did I spend?", { token: secondary.token }), /No matching expenses/);
  assert.match(await ask("How are my savings goals progressing?", { token: secondary.token }), /no savings goals/i);
  assert.match(await ask("Budget remaining?", { token: secondary.token }), /No budgets/);
  assert.match(await ask("Help"), /What would you like to check/);
  assert.match(await ask("Spending between last month and this month?"), /Choose today/);
  await request("/assistant", { method: "POST", token, status: 400, body: { question: "x".repeat(501) } });

  const stored = await request("/chat", { method: "POST", token, body: { message: "How much did I spend this month?" } });
  assert.match(stored.item.message, /\u20b9105/);
  assert.equal((await request("/chat/history", { token })).items.length, 2);
  assert.equal((await request("/chat/history", { token: secondary.token })).items.length, 0);
  assert.equal(await Transaction.countDocuments({ userId }), 52);
  assert.equal((await SavingsGoal.findOne({ userId })).currentAmount, 100);
  assert.equal((await Budget.findOne({ userId })).amount, 320);

  const unauthorized = await fetch(new URL("/analyze", ML_SERVICE_URL), { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"transactions":[]}' });
  assert.equal(unauthorized.status, 401);
  let mlPayload;
  const badService = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    mlPayload = JSON.parse(Buffer.concat(chunks).toString());
    res.end('{"analyzed":51,"items":[{"row":-1}]}');
  });
  badService.listen(0, "127.0.0.1");
  await once(badService, "listening");
  process.env.ML_SERVICE_URL = `http://127.0.0.1:${badService.address().port}`;
  try {
    await request("/anomalies", { token, status: 503 });
    assert.equal(mlPayload.transactions.length, 51);
    assert.deepEqual(Object.keys(mlPayload.transactions[0]).sort(), ["amount", "category", "date"]);
    assert.ok(mlPayload.transactions.every((entry) => /^\d+$/.test(entry.category)));
    await request("/health");
    assert.match(await ask("Were any expenses unusual?"), /Spending analysis is temporarily unavailable/);
    assert.match(await ask("How much did I spend this month?"), /\u20b9105/);
  } finally {
    process.env.ML_SERVICE_URL = ML_SERVICE_URL;
    await new Promise((resolve) => badService.close(resolve));
  }
});
