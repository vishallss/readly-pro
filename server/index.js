import express from "express";
import OpenAI from "openai";
import dotenv from "dotenv";
import session from "express-session";
import bcrypt from "bcryptjs";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

dotenv.config({ path: "server/.env" });
const app = express();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(__dirname, "data");
const usersFile = path.join(dataDir, "users.json");
const isProduction = process.env.NODE_ENV === "production";

app.use(express.json({ limit: "1mb" }));
app.use(session({
  name: "readly.sid",
  secret: process.env.SESSION_SECRET || "change-this-development-secret-before-deploying",
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: isProduction, maxAge: 7 * 24 * 60 * 60 * 1000 }
}));

async function readUsers() {
  await fs.mkdir(dataDir, { recursive: true });
  try { return JSON.parse(await fs.readFile(usersFile, "utf8")); }
  catch (error) { if (error.code === "ENOENT") return []; throw error; }
}
async function writeUsers(users) {
  await fs.mkdir(dataDir, { recursive: true });
  await fs.writeFile(usersFile, JSON.stringify(users, null, 2), "utf8");
}
function publicUser(user) { return { id: user.id, name: user.name, email: user.email }; }
function requireAuth(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: "Please log in to continue." });
  next();
}

app.get("/api/auth/me", async (req, res) => {
  if (!req.session.userId) return res.json({ user: null });
  const users = await readUsers();
  const user = users.find(item => item.id === req.session.userId);
  if (!user) { req.session.destroy(() => {}); return res.json({ user: null }); }
  res.json({ user: publicUser(user) });
});

app.post("/api/auth/register", async (req, res) => {
  try {
    const name = String(req.body?.name || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    if (name.length < 2) return res.status(400).json({ error: "Name must contain at least 2 characters." });
    if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: "Enter a valid email address." });
    if (password.length < 8) return res.status(400).json({ error: "Password must be at least 8 characters." });
    const users = await readUsers();
    if (users.some(user => user.email === email)) return res.status(409).json({ error: "An account with this email already exists." });
    const user = { id: crypto.randomUUID(), name, email, passwordHash: await bcrypt.hash(password, 12), createdAt: new Date().toISOString() };
    users.push(user);
    await writeUsers(users);
    req.session.userId = user.id;
    res.status(201).json({ user: publicUser(user) });
  } catch (error) { console.error(error); res.status(500).json({ error: "Could not create your account." }); }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const users = await readUsers();
    const user = users.find(item => item.email === email);
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ error: "Incorrect email or password." });
    }
    req.session.userId = user.id;
    res.json({ user: publicUser(user) });
  } catch (error) { console.error(error); res.status(500).json({ error: "Could not log in." }); }
});

app.post("/api/auth/logout", (req, res) => {
  req.session.destroy(error => {
    if (error) return res.status(500).json({ error: "Could not log out." });
    res.clearCookie("readly.sid", { httpOnly: true, sameSite: "lax", secure: isProduction });
    res.json({ success: true });
  });
});

app.post("/api/ask", requireAuth, async (req, res) => {
  try {
    if (!process.env.OPENAI_API_KEY) return res.status(503).json({ error: "OPENAI_API_KEY is missing in server/.env" });
    const { question, bookTitle, context } = req.body || {};
    if (!question || !context) return res.status(400).json({ error: "Question and book context are required." });
    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const completion = await client.chat.completions.create({
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
      messages: [
        { role: "system", content: "You are a helpful reading companion. Answer using the supplied book excerpt. If the answer is not in the supplied text, say so clearly. Do not invent quotes or page references. Explain clearly and concisely." },
        { role: "user", content: `Book: ${bookTitle}\n\nBook text:\n${context}\n\nQuestion: ${question}` }
      ]
    });
    res.json({ answer: completion.choices[0]?.message?.content || "No answer returned." });
  } catch (error) { console.error(error); res.status(500).json({ error: "The AI request failed. Check the server log and API configuration." }); }
});

const port = process.env.PORT || 3001;
app.listen(port, () => console.log(`Readly API listening on http://localhost:${port}`));
