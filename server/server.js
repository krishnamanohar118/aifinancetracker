import dotenv from "dotenv";
import app from "./app.js";
import { connectDatabase } from "./config/database.js";

dotenv.config({
  path: new URL("../.env", import.meta.url),
});

if (process.argv.includes("--local-ml")) {
  const { startLocalMlService } = await import("./config/localMlService.js");
  await startLocalMlService();
}

// Check Gemini API key without exposing the key itself
console.log("Gemini API key loaded:", Boolean(process.env.GEMINI_API_KEY));

const port = Number(process.env.PORT) || 5000;

const server = app.listen(port, "0.0.0.0", () => {
  console.log(`API listening on port ${port}`);
});

server.on("error", (error) => {
  console.error("Server error:", error);
  process.exit(1);
});

connectDatabase().catch((error) => {
  console.error(
    "Database connection failed; API remains available:",
    error.message,
  );
});
