# MyBOT: WhatsApp family chatbot

A WhatsApp bot that answers your family for you, in short Manglish (Malayalam typed in English letters). It runs on **Vercel**, uses the **WhatsApp Cloud API** and **Claude**, and keeps **separate memory for each chat** in Redis.

- Replies only to the numbers in `ALLOWED_CONTACTS` (mom, sisters, cousin). Everyone else is ignored.
- Replies are one sentence or less, in Manglish by default. Switches to Malayalam script (or English) when someone asks.
- Each person's chat history is remembered separately (last 40 messages by default).
- Send `/reset` in a chat to wipe that chat's memory.

## How it works

```
Family member → WhatsApp → Meta webhook → Vercel /api/webhook
                                         ├─ is the number allowed? (no → ignore)
                                         ├─ load that chat's memory (Redis)
                                         ├─ ask Claude for a short Manglish reply
                                         └─ send the reply through the WhatsApp Cloud API, save to memory
```

## Setup

### 1. Deploy to Vercel
1. Go to <https://vercel.com/new> and import this GitHub repo. No build settings are needed.
2. In the project, open **Storage → Create / Connect → Upstash Redis** (free plan is fine) and connect it. This adds `KV_REST_API_URL` and `KV_REST_API_TOKEN` automatically.
3. In **Settings → Environment Variables**, add the variables from [`.env.example`](.env.example):

| Variable | Where to get it |
|---|---|
| `ANTHROPIC_API_KEY` | <https://console.anthropic.com> → API Keys |
| `WHATSAPP_TOKEN` | Meta developer dashboard → your app → WhatsApp → API Setup (use a permanent System User token for long-term use; the temporary one expires in 24h) |
| `WHATSAPP_PHONE_NUMBER_ID` | Same page, "Phone number ID" |
| `WHATSAPP_VERIFY_TOKEN` | Any secret string you make up |
| `WHATSAPP_APP_SECRET` | Meta app → Settings → Basic → App Secret |
| `ALLOWED_CONTACTS` | `919876543210=Amma,919812345678=Chechi,...` (country code, digits only) |
| `OWNER_NAME` | Your name |
| `CLAUDE_MODEL` | Optional. Default `claude-opus-5-5`; `claude-haiku-5-5` is much cheaper |

4. Redeploy (Deployments → ⋯ → Redeploy) so the variables take effect.

### 2. Connect the Meta webhook
1. Meta developer dashboard → your app → WhatsApp → **Configuration** → Webhook → **Edit**.
2. Callback URL: `https://<your-project>.vercel.app/api/webhook`
3. Verify token: the same value as `WHATSAPP_VERIFY_TOKEN`. Click **Verify and save**.
4. Under Webhook fields, **Subscribe** to `messages`.
5. If you use Meta's test number, add each family member's number under API Setup → "To" → Manage phone number list.

### 3. Test
Open `https://<your-project>.vercel.app/api/webhook` in a browser. You should see `MyBOT webhook is running.`
Then send a WhatsApp message from an allowed number to the bot's number.

Logs: Vercel project → **Logs**.

## Project layout

| File | What it does |
|---|---|
| `api/webhook.js` | Vercel function: webhook verification (GET) and incoming messages (POST) |
| `lib/ai.js` | Claude prompt and reply generation (the Manglish personality lives here) |
| `lib/memory.js` | Per-chat memory and duplicate-message protection (Upstash Redis) |
| `lib/whatsapp.js` | Sending messages, typing indicator, signature check |
| `lib/config.js` | Environment variable settings |
