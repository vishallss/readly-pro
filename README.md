# Readly Pro — complete project

A React + Vite reading app with PDF books, login/signup, persistent reading sessions, notes, highlights, bookmarks, OCR option, text-to-speech, AI Q&A, and a Medium article-link launcher.

## Requirements
- Node.js 20+ (Node 24 is also supported)
- npm

## Install
```bash
npm install
```

## Configure the backend
In Windows PowerShell:
```powershell
Copy-Item server/.env.example server/.env
```
Edit `server/.env` and set a long random `SESSION_SECRET`. Add `OPENAI_API_KEY` only if you want the AI book assistant. Keep `.env` private and never commit it.

## Run (two terminals)
Terminal 1:
```bash
npm run server
```
Terminal 2:
```bash
npm run dev
```
Open the Vite URL, normally http://localhost:5173.

## Features
- Account signup/login/logout with bcrypt password hashing and HTTP-only session cookie.
- PDF upload and selectable-text extraction; optional OCR for scanned pages.
- Browser-local PDF library, reading progress and last-opened book restoration after refresh.
- Medium-inspired reading layout, dark mode, adjustable font size, page navigation.
- Chapter heading detection (best effort), bookmarks, text highlights and notes.
- Browser text-to-speech with a single play/stop toggle.
- Reading statistics.
- Optional AI book Q&A via the backend.
- Medium Reader: validates and saves Medium article URLs, then opens the third-party Freedium mirror in a new tab. This is only a link launcher; it does not guarantee access or bypass publisher paywalls. Use content you are authorized to access.

## Storage and limitations
- Accounts are stored in `server/data/users.json`; the included JSON file store and Express's default in-memory session store are for local development only. For production, use a database and persistent session store, HTTPS, rate limiting, CSRF protections, secure secret management, and backups.
- PDF books, notes, bookmarks, highlights and progress are stored in the browser's IndexedDB/localStorage. They do not sync across devices and may be lost if browser site data is cleared.
- OCR is optional, slower, and configured for English by default.
- PDF text layout reconstruction and chapter detection are heuristic; multi-column layouts, tables, equations and embedded images may not be extracted perfectly.
- Text-to-speech uses voices available in the browser/operating system.
- AI Q&A sends a limited excerpt of the extracted book text to the configured AI provider. Only use books you have permission to process.
