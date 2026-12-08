<<<<<<< HEAD
=======

import dotenv from "dotenv";
import app from "./app.js";
import { connectDatabase } from "./config/database.js";
>>>>>>> fed5ba5 (Backup before hackathon upgrade)

import dotenv from "dotenv";

dotenv.config({
  path: new URL("../.env", import.meta.url),
});

<<<<<<< HEAD
import app from "./app.js";
import { connectDatabase } from "./config/database.js";

const port = Number(process.env.PORT) || 5000;

const server = app.listen(port, "0.0.0.0", () => {
  console.log(`API listening on port ${port}`);
});

server.on("error", (error) => {
  console.error("Server error:", error);
});

connectDatabase().catch((error) => {
  console.error("Database connection failed; API remains available:", error.message);
});
=======
// Check Gemini API key without exposing the key itself
console.log(
  "Gemini API key loaded:",
  Boolean(process.env.GEMINI_API_KEY)
);

const port = Number(process.env.PORT) || 5000;

async function startServer() {
  try {
    // Connect to MongoDB before accepting requests
    await connectDatabase();

    app.listen(port, () => {
      console.log(`API listening on port ${port}`);
    });
  } catch (error) {
    console.error("Failed to start server:", error.message);
    process.exit(1);
  }
}

startServer();
>>>>>>> fed5ba5 (Backup before hackathon upgrade)
