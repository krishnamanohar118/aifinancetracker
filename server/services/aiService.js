
import { GoogleGenAI } from "@google/genai";
import ChatMessage from "../models/ChatMessage.js";
import { financeSummary, monthlySeries } from "./financeService.js";

const sleep = (ms) =>
  new Promise((resolve) => setTimeout(resolve, ms));

async function generateWithRetry(ai, params, maxRetries = 3) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await ai.models.generateContent(params);
    } catch (error) {
      const status = Number(error?.status ?? error?.code);

      const retryable = [
        429, 500, 502, 503, 504,
      ].includes(status);

      if (!retryable || attempt >= maxRetries) {
        throw error;
      }

      const delay =
        Math.min(1000 * 2 ** attempt, 8000) +
        Math.random() * 500;

      console.warn(
        `Gemini error ${status}. Retry ${attempt + 1}/${maxRetries} in ${Math.round(delay)} ms`
      );

      await sleep(delay);
    }
  }
}

const context = async (id) => {
  const s = await financeSummary(id);
  const m = await monthlySeries(id, 2);

  return `Current financial data:
Income: ₹${s.income}
Expenses: ₹${s.expenses}
Balance: ₹${s.balance}
Savings rate: ${s.savingsPercentage}%
Top spending category: ${
    s.topCategory
      ? `${s.topCategory.category} - ₹${s.topCategory.amount}`
      : "No expenses recorded"
  }
Monthly history: ${JSON.stringify(m)}`;
};

export async function reply(userId, message) {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is missing");
  }

  try {
    const history = await ChatMessage.find({
      userId,
    })
      .sort({ createdAt: -1 })
      .limit(10)
      .lean();

    history.reverse();

    const facts = await context(userId);

    const ai = new GoogleGenAI({
      apiKey,
    });

    const conversation = history
      .filter(
        (item) =>
          ["user", "assistant"].includes(item.role) &&
          typeof item.message === "string"
      )
      .map((item) => ({
        role: item.role === "assistant" ? "model" : "user",
        parts: [{ text: item.message }],
      }));

    conversation.push({
      role: "user",
      parts: [
        {
          text: `Current financial information:
${facts}

User's current question:
${message}

You are a personal finance assistant. Answer the user's actual question clearly and concisely. Use the financial information only when relevant. Never invent financial details. If information is missing, ask for it. If the question is unrelated to personal finance, say:
I can help with personal finance, savings, budgeting, and your financial goals. What would you like to know?

Use plain text only, without Markdown formatting.`,
        },
      ],
    });

    const response = await generateWithRetry(ai, {
      model: "gemini-3.8-flash",
      contents: conversation,
      config: {
        maxOutputTokens: 500,
      },
    });

    return (
      response.text?.trim() ||
      "I could not generate a response."
    );
  } catch (error) {
    console.error("Gemini assistant error:", error);
    throw error;
  }
}
