import { Router } from "express";
import { protect } from "../middleware/auth.js";
import asyncHandler from "../utils/asyncHandler.js";
import { validQuestion } from "../services/assistantQuestion.js";
import { reply } from "../services/aiService.js";

const router = Router();

router.post("/", protect, asyncHandler(async (req, res) => {
  const { question, previousQuestion } = req.body || {};
  if (!validQuestion(question)) {
    return res.status(400).json({ message: "Enter a question of up to 500 characters." });
  }
  res.set("Cache-Control", "no-store");
  try {
    const answer = await reply(req.user, question.trim(), previousQuestion);
    return res.json({ answer });
  } catch {
    return res.status(503).json({ message: "The finance assistant could not load your records. Try again later." });
  }
}));

export default router;
