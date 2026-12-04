// Vercel Serverless Function: /api/chat
// يخفي مفتاح الـ API عن الزوار ويضع حدوداً بسيطة على الاستخدام.
const MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const MAX_MSG_CHARS = 2000;
const MAX_HISTORY = 12;
const LIMIT_PER_HOUR = 30;
const hits = new Map(); // حد بسيط لكل IP (يتصفّر أحياناً، وهذا مقبول للبداية)

const SYSTEM =
  "أنت laith.ai، مساعد ذكاء اصطناعي ودود ومفيد. أجب بنفس لغة المستخدم (العربية أو الإنجليزية)، بإيجاز ووضوح.";

function limited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 3600_000);
  arr.push(now);
  hits.set(ip, arr);
  return arr.length > LIMIT_PER_HOUR;
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(500).json({ error: "الخادم غير مهيأ: مفتاح API مفقود." });

  const ip = (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "unknown";
  if (limited(ip)) return res.status(429).json({ error: "وصلت للحد المسموح بالرسائل هذه الساعة. حاول لاحقاً." });

  let messages = (req.body && req.body.messages) || [];
  if (!Array.isArray(messages) || !messages.length) return res.status(400).json({ error: "لا توجد رسالة." });
  messages = messages.slice(-MAX_HISTORY).map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: String(m.content || "").slice(0, MAX_MSG_CHARS) }],
  }));

  try {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM }] },
          contents: messages,
          generationConfig: { maxOutputTokens: 1024 },
        }),
      }
    );
    const data = await r.json();
    if (!r.ok) {
      const code = r.status === 429 ? 429 : 502;
      return res.status(code).json({ error: code === 429 ? "الخدمة مشغولة الآن، حاول بعد قليل." : "تعذّر الحصول على رد." });
    }
    const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
    return res.status(200).json({ reply: text || "ما قدرت أجاوب على هذا السؤال." });
  } catch (e) {
    return res.status(500).json({ error: "حدث خطأ في الخادم." });
  }
}
