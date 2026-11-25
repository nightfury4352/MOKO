# MOKO: WhatsApp family chatbot

A WhatsApp bot that answers your family for you, in short Manglish (Malayalam typed in English letters). It runs on **Vercel**, uses the **WhatsApp Cloud API** and **Claude**, keeps **separate memory for each chat** in Redis, and has a **phone-friendly admin website** where you set everything up.

- Replies to everyone who messages. Family (the list on the admin site) get warm, personal replies; others get polite ones, max 30 replies a day each. You can switch to "family only" on the admin site.
- Replies are one sentence or less, in Manglish by default. Switches to Malayalam script (or English) when someone asks.
- Each person's chat history is remembered separately (last 40 messages).
- **Long-term memory per person:** the bot remembers lasting facts each person shares (birthday, exams, likes, plans) using `remember`/`forget` tools. Each person's memory is stored under their own number and only used in their own chat and in your private briefings.
- Send `/reset` in a chat to wipe that chat's history and memory.
- **Summaries:** save your own WhatsApp number on the admin site, then message the bot from it: "summary", "what did Amma say today?", "who messaged me?". It answers from the last 7 days of chats. The admin site also has a **Get summary** button.

## Setup (all doable from your phone)

### 1. Vercel
1. Import this repo at <https://vercel.com/new> and deploy. No build settings needed.
2. Project → **Storage** → **Upstash Redis** → create (free) and connect it to the project.
3. Project → **Settings → Environment Variables** → add `ADMIN_PASSWORD` (6+ characters, your choice).
4. **Deployments → ⋯ → Redeploy**.

### 2. Admin website
Open `https://<your-project>.vercel.app`, log in with `ADMIN_PASSWORD`, and fill in:
- **Family**: name + WhatsApp number for each person (10-digit Indian numbers get +91 added).
- **Keys**: Claude API key, WhatsApp permanent token, Phone number ID, App Secret, and a webhook verify token you make up.
- **How the bot talks**: your name, model, and optional extra notes.

Tap **Save**. Use **Try it** to preview a reply, and **Check WhatsApp connection** to test the token.

### 3. Meta webhook
Meta developer dashboard → your app → WhatsApp → **Configuration** → Webhook → Edit:
- Callback URL: the one shown on the admin site (`https://<your-project>.vercel.app/api/webhook`)
- Verify token: the same one you saved on the admin site
- Then **Subscribe** to `messages`.

Done. Logs are in Vercel → **Logs**.

## Project layout

| File | What it does |
|---|---|
| `public/index.html` | Admin website |
| `api/webhook.js` | WhatsApp webhook: verification (GET) and incoming messages (POST) |
| `api/login.js`, `api/settings.js`, `api/test.js` | Admin login, settings, reply preview |
| `lib/ai.js` | Claude prompt and reply generation (the Manglish personality) |
| `lib/settings.js` | Settings stored in Redis (env vars work as fallback) |
| `lib/memory.js` | Per-chat memory and duplicate-message protection |
| `lib/auth.js` | Admin password, session cookie, login rate limit |
| `lib/whatsapp.js` | Sending messages, typing indicator, signature check |
