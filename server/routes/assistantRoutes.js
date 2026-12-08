
import express from "express";
import { GoogleGenAI } from "@google/genai";

const router = express.Router();

const sleep = (ms) =>
  new Promise((resolve) => setTimeout(resolve, ms));


async function generateWithRetry(ai, params, maxRetries = 3) {
  console.log("Gemini model:", params.model);

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      console.log(`Gemini request attempt ${attempt + 1}`);

      return await ai.models.generateContent(params);
    } catch (error) {
      const status = Number(error?.status ?? error?.code);

      console.error("Gemini request failed:", {
        status,
        message: error?.message,
      });

      const retryable = [429, 500, 502, 503, 504].includes(status);

      if (!retryable || attempt === maxRetries) {
        throw error;
      }

      const delay =
        Math.min(1000 * 2 ** attempt, 8000) +
        Math.random() * 500;

      console.warn(
        `Retrying Gemini in ${Math.round(delay)} ms`
      );

      await sleep(delay);
    }
  }
}

router.post("/", async (req, res) => {
  try {
    const {
      question,
      goals = [],
      chatHistory = [],
    } = req.body;

    if (
      typeof question !== "string" ||
      !question.trim()
    ) {
      return res.status(400).json({
        message: "Question is required",
      });
    }

    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      return res.status(500).json({
        message: "Gemini API key is missing",
      });
    }

    const ai = new GoogleGenAI({ apiKey });

    const goalsText =
      Array.isArray(goals) && goals.length > 0
        ? goals
            .map(
              (goal) =>
                `- ${goal.name}: Target ₹${goal.targetAmount}, Current ₹${goal.currentAmount}, Progress ${goal.progress}%`
            )
            .join("\n")
        : "No savings goals available.";

    const historyText =
      Array.isArray(chatHistory) && chatHistory.length > 0
        ? chatHistory
            .map(
              (msg) =>
                `${msg.role === "user" ? "User" : "Assistant"}: ${msg.content}`
            )
            .join("\n")
        : "No previous conversation.";

    const prompt = `
You are a personal finance chatbot.

Help users with:
- Savings
- Savings goals
- Budgeting
- Expenses
- Income
- Personal money management
- Financial planning
- Saving strategies

IMPORTANT RULES:

1. Answer only the user's actual question.
2. Keep answers simple, clear, concise, and conversational.
3. Use the provided savings-goal data when relevant.
4. Never invent the user's income, expenses, savings, targets, or dates.
5. Ask for missing information when necessary.
6. Do not repeat the entire savings-goal list unless relevant.
7. Use previous conversation for follow-up questions.
8. Answer simple questions directly.
9. Show calculations clearly when requested.
10. If the question is unrelated to personal finance, respond:
I can help with personal finance, savings, budgeting, and your savings goals. What would you like to know?
11. Do not claim actions were performed unless they were.
12. Give practical guidance without unnecessary explanations.
13. Focus on the specific savings goal when one is mentioned.

RESPONSE FORMAT:

- Plain text only.
- No Markdown formatting, headings, tables, or decorative symbols.
- Simple numbered lists are allowed.
- Use normal paragraphs and line breaks.
- Keep responses easy to read in a chat interface.

USER'S SAVINGS GOALS:
${goalsText}

PREVIOUS CONVERSATION:
${historyText}

CURRENT USER QUESTION:
${question.trim()}

Answer the current question naturally, directly, and concisely.
`;

    const response = await generateWithRetry(ai, {
      model: "gemini-3.8-flash",
      contents: prompt,
      config: {
        maxOutputTokens: 4000,
      },
    });

    const answer =
      response.text?.trim() ||
      "Sorry, I could not generate a response.";

    return res.json({ answer });
  } catch (error) {
    console.error("Gemini assistant error:", error);

    const status = Number(error?.status ?? error?.code);

    const httpStatus = [
      429, 500, 502, 503, 504,
    ].includes(status)
      ? status
      : 500;

    const message =
      httpStatus === 503
        ? "Gemini is temporarily unavailable. Please try again."
        : httpStatus === 429
          ? "Gemini request limit reached. Please try again later."
          : "Unable to connect to the finance assistant.";

    return res.status(httpStatus).json({ message });
  }
});

export default router;
