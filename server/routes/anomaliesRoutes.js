import { Router } from "express";
import { protect } from "../middleware/auth.js";
import asyncHandler from "../utils/asyncHandler.js";
import { getSpendingAnalysis } from "../services/anomalyService.js";

const router = Router();

router.get("/", protect, asyncHandler(async (req, res) => {
  const data = await getSpendingAnalysis(req.user._id);
  res.set("Cache-Control", "no-store");
  res.json({ success: true, ...data });
}));

export default router;
