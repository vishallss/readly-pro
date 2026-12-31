import express from "express";
import OpenAI from "openai";
import dotenv from "dotenv";
import session from "express-session";
import bcrypt from "bcryptjs";
import { MongoClient } from "mongodb";
import MongoStore from "connect-mongo";
import { rateLimit } from "express-rate-limit";
import path from "node:path";
import { fileURLToPath } from "node:url";

dotenv.config({ path: "server/.env" });
const app = express();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isProduction = process.env.NODE_ENV === "production";
const { MONGODB_URI, SESSION_SECRET } = process.env;
if (!MONGODB_URI || !SESSION_SECRET || SESSION_SECRET.length < 32) {
  throw new Error("Set MONGODB_URI and a SESSION_SECRET of at least 32 characters.");
}
let client, users;
let stage = "URI parsing";
try {
  if (/[<>]/.test(MONGODB_URI)) throw new Error("Placeholder in URI");
  client = new MongoClient(MONGODB_URI, { maxPoolSize: 10, serverSelectionTimeoutMS: 15000 });
  stage = "cluster connection";
  await client.connect();
  stage = "readly.users index creation";
  users = client.db("readly").collection("users");
  await users.createIndex({ email: 1 }, { unique: true });
  await users.createIndex({ id: 1 }, { unique: true });
} catch (error) {
  // Never log driver messages or connection details, which may contain credentials.
  const servers = Array.from(error.reason?.servers?.values?.() || []);
  const errors = [error, error.cause, ...servers.flatMap(s => [s.error, s.error?.cause])].filter(Boolean);
  const codes = errors.map(e => e.code);
  let detail = "Check the cluster status and this project's IP Access List for Render outbound ranges.";
  if (stage === "URI parsing") detail = "Invalid MONGODB_URI. Check placeholders, quotes and URL encoding.";
  else if (codes.includes(18) || codes.includes(8000) && errors.some(e => /auth/i.test(e.message)))
    detail = "Authentication failed. Check the database user, encoded password and authSource.";
  else if (codes.includes(13)) detail = "Permission denied. Check readWrite on the readly database.";
  else if (codes.includes(11000)) detail = "Duplicate records prevent unique index creation.";
  else if (codes.some(c => ["ENOTFOUND", "ENODATA", "EAI_AGAIN"].includes(c)))
    detail = "DNS lookup failed. Verify the Atlas hostname and cluster status.";
  else if (errors.some(e => /TLS|SSL|certificate/i.test(e.message)))
    detail = "TLS handshake failed. Check Atlas network access and certificate settings.";
  else if (stage === "readly.users index creation") detail = "Check database permissions and existing indexes.";
  const code = codes.find(Number.isInteger);
  console.error("MongoDB startup failed during", stage, detail, code === undefined ? "" : "Code " + code);
  process.exit(1);
}

if (isProduction) app.set("trust proxy", 1);
app.get("/healthz", (req, res) => res.send("ok"));
app.use(express.static(path.join(__dirname, "../dist")));
app.use(express.json({ limit: "1mb" }));
app.use(["/api/auth/register", "/api/auth/login"], rateLimit({ windowMs: 900000, limit: 30 }));
app.use("/api/ask", rateLimit({ windowMs: 60000, limit: 5 }));
app.use(session({
  name: "readly.sid",
  secret: SESSION_SECRET,
  store: MongoStore.create({ client, dbName: "readly" }),
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: isProduction, maxAge: 7 * 24 * 60 * 60 * 1000 }
}));

function publicUser(user) { return { id: user.id, name: user.name, email: user.email }; }
function requireAuth(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: "Please log in to continue." });
  next();
}

app.get("/api/auth/me", async (req, res) => {
  if (!req.session.userId) return res.json({ user: null });
  const user = await users.findOne({ id: req.session.userId });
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

    const user = { id: crypto.randomUUID(), name, email, passwordHash: await bcrypt.hash(password, 12), createdAt: new Date().toISOString() };
    await users.insertOne(user);
    await new Promise((resolve, reject) => req.session.regenerate(err => err ? reject(err) : resolve()));
    req.session.userId = user.id;
    res.status(201).json({ user: publicUser(user) });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: "An account with this email already exists." });
    res.status(500).json({ error: "Could not create your account." });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const user = await users.findOne({ email });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ error: "Incorrect email or password." });
    }
    await new Promise((resolve, reject) => req.session.regenerate(err => err ? reject(err) : resolve()));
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
app.listen(port, "0.0.0.0", () => console.log(`Readly API listening on http://localhost:${port}`));
