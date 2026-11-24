// All settings come from environment variables (set them in Vercel → Settings → Environment Variables).

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
}

// Keep only digits, so "+91 98765-43210" and "919876543210" match.
export function normalizeNumber(n) {
  return String(n || "").replace(/\D/g, "");
}

// ALLOWED_CONTACTS="919876543210=Amma,919812345678=Chechi,919800000000=Ammu"
// Only these numbers get replies. The name after "=" is optional and tells the bot who it is talking to.
function parseContacts(raw) {
  const map = new Map();
  for (const entry of String(raw || "").split(",")) {
    const [num, ...nameParts] = entry.split("=");
    const number = normalizeNumber(num);
    if (number) map.set(number, nameParts.join("=").trim() || null);
  }
  return map;
}

export const config = {
  get verifyToken() {
    return required("WHATSAPP_VERIFY_TOKEN");
  },
  get whatsappToken() {
    return required("WHATSAPP_TOKEN");
  },
  get phoneNumberId() {
    return required("WHATSAPP_PHONE_NUMBER_ID");
  },
  // Optional but recommended: Meta App Secret, used to verify webhook signatures.
  get appSecret() {
    return process.env.WHATSAPP_APP_SECRET || null;
  },
  graphVersion: process.env.WHATSAPP_GRAPH_VERSION || "v23.0",
  model: process.env.CLAUDE_MODEL || "claude-opus-5-5",
  ownerName: process.env.OWNER_NAME || "John",
  contacts: parseContacts(process.env.ALLOWED_CONTACTS),
  // How many past messages (both sides) to remember per chat.
  historyLimit: Number(process.env.HISTORY_LIMIT || 40),
};
