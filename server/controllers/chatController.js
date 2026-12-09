import ChatMessage from "../models/ChatMessage.js";
import asyncHandler from "../utils/asyncHandler.js";
import { reply } from "../services/aiService.js";
import { validQuestion } from "../services/assistantQuestion.js";

export const history = asyncHandler(async (req, res) => {
  res.json({
    success: true,
    items: await ChatMessage.find({
      userId: req.user.id,
    })
      .sort("createdAt")
      .limit(100),
  });
});

export const chat = asyncHandler(async (req, res) => {
  if (!validQuestion(req.body?.message)) {
    return res.status(400).json({
      success: false,
      message: "Enter a message of up to 500 characters.",
    });
  }

  const message = req.body.message.trim();
  const userId = req.user.id;
  const previous = await ChatMessage.findOne({ userId, role: "user" })
    .sort({ createdAt: -1, _id: -1 }).select("message").lean();
  const response = await reply(req.user, message, previous?.message);

  await ChatMessage.create({
    userId,
    role: "user",
    message,
  });

  const assistant = await ChatMessage.create({
    userId,
    role: "assistant",
    message: response,
  });

  res.json({
    success: true,
    item: assistant,
  });
});

export const clear = asyncHandler(async (req, res) => {
  await ChatMessage.deleteMany({
    userId: req.user.id,
  });

  res.json({
    success: true,
    message: "Conversation cleared",
  });
});
