# RoleRush — Job Applications on Autopilot

A full-stack MERN application for automated job discovery, resume parsing, smart profile matching, 1-click review queue / auto-apply, and real-time notifications—built with a minimalist monochrome UI and production security hardening.

## Features

- **India-Focused Multi-Platform Job Discovery:** Concurrently fetches live roles (`Promise.allSettled`, 8s timeout per adapter) from zero-key Indian tech ATS boards (**Razorpay, BrowserStack, Postman, Groww, Zepto, CRED, Meesho, Swiggy, PhonePe, ShareChat, Chargebee** on Greenhouse/Lever/Ashby), **Remotive**, **Arbeitnow**, plus **JSearch (RapidAPI)**, **SerpApi Google Jobs India (`gl=in`)**, and **Adzuna India** across **Naukri, LinkedIn India, Indeed, Wellfound, Cutshort, Internshala, Foundit, and Instahyre**.
- **Platform-Aware Apply Routing (Anti-Ban Protection):** Open ATS forms (`greenhouse.io`, `lever.co`, `ashbyhq.com`) route through the background Playwright auto-apply queue (`auto_ats`), while login-gated portals (`Naukri`, `LinkedIn`, `Internshala`, `Wellfound`, etc.) never attempt headless logins—instead surfacing a tailored 2-line pitch with **1-Click Apply & Copy Pitch** (`portal_handoff`).
- **Automatic Resume Analyzer:** Upload PDF or DOCX resumes (`POST /api/profile/analyze-resume`) to extract name, email, `+91` Indian mobile number, city, LinkedIn/GitHub links, skills, education, and projects/experience for review before saving.
- **Encrypted Applicant Profile & Review Queue:** Sensitive fields (`phone`, portal session cookies) are encrypted at rest with `AES-256-GCM` before storing in MongoDB Atlas. Choose **Review Queue** (1-click Approve & Apply) or **Full Auto** with daily application caps and graceful CAPTCHA/2FA detection (`Action Needed`).
- **Real-Time Notifications:** In-app notification bell with unread badges, floating pill toasts, and optional Resend/SMTP email alerts.

## Tech Stack

- **Frontend:** React 19 (Vite), Tailwind CSS v4, Framer Motion, Lucide Icons, PWA manifest & Open Graph SEO metadata
- **Backend:** Node.js, Express, MongoDB Atlas (Mongoose), Zod, Helmet, `express-rate-limit`, `express-mongo-sanitize`, Playwright, Multer, `pdf-parse`, Mammoth, `node-cron`, Nodemailer

## Running Locally

### 1. Backend
```bash
cd Backend
npm install
cp .env.example .env   # Fill in MONGO_URI, JWT_SECRET, ENCRYPTION_KEY
npm run dev
```

### 2. Frontend
```bash
cd Frontend
npm install
npm run dev
```

Create `Frontend/.env` if your API is not at `http://localhost:5000`:
```env
VITE_API_URL=https://your-api-domain.com
```

## Environment Variables (Backend)

| Variable | Required | Description |
|---|---|---|
| `MONGO_URI` | Yes | MongoDB Atlas connection string |
| `PORT` | No | API port (defaults to `5000`) |
| `JWT_SECRET` | Yes | Random secret (min 16+ chars, recommended 32+) |
| `ENCRYPTION_KEY` | Yes (prod) | 64-char hex key for `AES-256-GCM` vault encryption |
| `CORS_ORIGIN` / `FRONTEND_URL` | Yes | Comma-separated allowed frontend origin(s) |
| `RAPIDAPI_KEY` / `JSEARCH_API_KEY` | No | RapidAPI key for JSearch India (Naukri, LinkedIn, Indeed, Wellfound, etc.) |
| `SERPAPI_KEY` | No | SerpApi key for Google Jobs India (`gl=in`) aggregation |
| `ADZUNA_APP_ID`, `ADZUNA_APP_KEY` | No | Adzuna credentials for India (`in`) job search |
| `OPENAI_API_KEY` | No | Optional LLM score blending |
| `RESEND_API_KEY` / `SMTP_*` | No | Optional email notification delivery |
| `GOOGLE_CLIENT_ID` | No | Optional Google OAuth Client ID for Sign in with Google & email verification |
| `ADMIN_EMAIL` | No | Optional admin email unlocking read-only `/admin` aggregate analytics |

## Production Deployment

### Backend (Docker / Render)
1. **Docker:**
   ```bash
   docker build -t rolerush-api .
   docker run -p 5000:5000 --env-file Backend/.env rolerush-api
   ```
2. **Render:** Connect the repository using [render.yaml](render.yaml) (uses `Dockerfile` with Chromium pre-installed and `/api/health` health checks). Set `MONGO_URI`, `JWT_SECRET`, `ENCRYPTION_KEY`, and `CORS_ORIGIN` in Render's environment dashboard.

### Frontend (Vercel)
1. Connect the repository to Vercel using [vercel.json](vercel.json) (`Frontend/dist` output, SPA rewrites, and security headers).
2. Set `VITE_API_URL` to your deployed Render/Docker API URL, and update canonical/OG URLs in `Frontend/index.html` if using a custom domain.

## Pre-Launch Security & SEO Checklist

- [x] Rate limiting (`10` attempts / 15 min) on `/api/auth/login` and `/api/auth/register` + generic `"Invalid email or password."` error responses
- [x] `AES-256-GCM` encryption at rest for Applicant Vault phone numbers and session tokens
- [x] Strict `req.user.id` query scoping across all applications, profiles, vaults, and notifications (IDOR protection)
- [x] Strict Zod validation + `express-mongo-sanitize` against NoSQL injection (`$` / `.`)
- [x] `helmet` security headers + `CORS_ORIGIN` origin lock + `GET /api/health` endpoint
- [x] SSRF URL & DNS private/loopback IP blocking before Playwright navigation
- [x] Strict PDF/DOCX MIME + magic-byte checks + 5 MB limit on resume uploads
- [x] Zero secrets, tokens, or PII in console logs
- [x] Full Open Graph, Twitter Card, Schema.org `SoftwareApplication` JSON-LD, `robots.txt`, `sitemap.xml`, and PWA `manifest.json`
