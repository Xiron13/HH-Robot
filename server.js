import express from "express";

try { process.loadEnvFile(); } catch {}

const app = express();
app.use(express.json({ limit: "300kb" }));
app.use(express.static("public"));

const KEY = process.env.GEMINI_API_KEY;
const BASE = "https://generativelanguage.googleapis.com/v1beta/models";

const COMMON =
  "Sən real zamanlı düşünən, təcrübəli məsləhətçisən. Rəhbərin sualına BİRBAŞA və konkret cavab ver: ümumi klişe və şablon cümlələr yazma, hər cavab məhz bu suala xas olsun. " +
  "Mümkün olduqda konkret adlar, real nümunələr və rəqəmlər ver (təxmini olanı 'təxminən' de). Əvvəlki iştirakçıların dediyini təkrarlama: ona əlavə et, düzəlt və ya etiraz et. " +
  "Aktual məlumat lazımdırsa Google axtarışından istifadə et. Bilmədiyini uydurma. Markdown (** və #) işlətmə, sadə mətn və ya 1., 2. siyahı yaz.";

const ROLES = {
  trend:
    "Sən 'Trend Avcısı'san: bazardakı yeni imkanları, hazırda populyar olan oyun/tətbiq/məhsul nümunələrini (adları ilə), rəqibləri və niş boşluqları tapırsan.",
  yorum:
    "Sən 'Yorumçu'san: fikri tənqidi gözlə analiz edirsən. Konkret riskləri, zəif yerləri və insanların niyə istifadə etməyə bilməyəcəyini göstərirsən, sonda necə düzəltməyi də de.",
  dagit:
    "Sən 'Dağıtımcı'san: bunun insanlara necə çatdırılacağını planlayırsan: kanallar (TikTok, Instagram, Telegram, YouTube, Play Store/ASO, reklam), ilk 1000 istifadəçini necə tapmaq, konkret kontent ideyaları.",
  analist:
    "Sən 'Analist'sən: rəqəmlərə baxırsan: KPI (məsələn D1/D7 saxlanma, quraşdırma dəyəri, gündəlik aktiv istifadəçi), büdcə, gəlir modelləri və realist gözləntilər. Rəqəmləri təxmini kimi göstər.",
  final:
    "Sən toplantının yekununu verirsən: bütün iştirakçıların fikirlərini sintez et və Rəhbərin sualına aydın qərar ver.",
};

const LEN = {
  short: "Maksimum 3-4 cümlə yaz.",
  long: "Ətraflı və faydalı cavab ver: 6-10 cümlə və ya maksimum 6 bəndlik qısa siyahı; hər bənd konkret olsun.",
};

let siteCache = { t: 0, text: "" };
async function getSite() {
  if (siteCache.text && Date.now() - siteCache.t < 10 * 60 * 1000) return siteCache.text;
  let out = "";
  for (const u of ["https://hhjeux.com/", "https://hhjeux.com/?do=stats"]) {
    try {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 8000);
      const r = await fetch(u, { signal: ac.signal, headers: { "User-Agent": "Mozilla/5.0 SabahToplantisi" } });
      clearTimeout(t);
      const h = (await r.text())
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      out += `[${u}]\n${h.slice(0, 3500)}\n\n`;
    } catch {}
  }
  if (out) siteCache = { t: Date.now(), text: out };
  return out;
}

function buildPrompt({ agent, question, context, history, lang, site, detail, chat }) {
  const L = lang === "tr" ? "Türkiyə Türkcəsi ilə (Türk dilində)" : "Azərbaycan dilində";
  if (chat) {
    return (
      `${ROLES[agent]}\n` +
      `Rəhbər sənə sosial mesaj yazıb (salam, təşəkkür, hal-əhval və s.). Öz rolunu saxlayaraq ONA 1-2 qısa, səmimi cümlə ilə cavab ver. ` +
      `Təhlil, siyahı, məsləhət və ya yeni mövzu yazma; sadəcə insan kimi nəzakətlə cavab ver. Cavabı ${L} yaz, Markdown işlətmə.` +
      `\n\nSöhbətin son hissəsi:\n${(history || "(yoxdur)").slice(-800)}\n\nRəhbərin mesajı: ${question}`
    );
  }
  const format =
    agent === "final"
      ? `Cavabı ${L} yaz, bu formatda: 'Yekun Qərar:' (2-3 cümlə, aydın qərar), sonra 'Bugünkü 3 Addım:' (1., 2., 3. konkret, bu gün edilə bilən addımlar).`
      : `Cavabı ${L} yaz. ${LEN[detail] || LEN.long}`;
  const siteBlock = site
    ? `\n\nhhjeux.com saytından indi oxunan məlumat (Türkçe Android oyun və proqram saytı):\n${site}\nSayt haqqında yalnız bu məlumata əsaslan; ziyarətçi sayı, gəlir kimi burada olmayan rəqəmləri uydurma.`
    : "";
  return (
    `${COMMON}\n${ROLES[agent]}\n${format}${siteBlock}` +
    `\n\nƏvvəlki söhbət (qısa tarixçə):\n${history || "(yoxdur)"}` +
    `\n\nBu toplantıda indiyə qədər deyilənlər:\n${context || "(hələ heç kim danışmayıb)"}` +
    `\n\nRəhbərin sualı/mövzusu: ${question}`
  );
}

// Model adları tez-tez dəyişir: .env-də GEMINI_MODEL yazsanız, ilk o yoxlanır; alınmasa növbəti modellərə keçir.
const TEXT_MODELS = [process.env.GEMINI_MODEL, "gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-3-flash-preview", "gemini-2.5-flash"].filter(Boolean);
const TTS_MODELS = [process.env.GEMINI_TTS_MODEL, "gemini-2.5-flash-preview-tts", "gemini-2.5-pro-preview-tts"].filter(Boolean);
const MODEL_ERR = /no longer available|not found|is not supported|deprecat|404|not available|quota|rate.?limit|resource.?exhausted|overload|high demand|unavailable|429|503/i;
const TRANSIENT = /quota|rate.?limit|resource.?exhausted|overload|high demand|unavailable|429|503/i;
const working = { text: null, tts: null };
let noSearch = false; // model Google axtarışını dəstəkləmirsə, növbəti sorğularda söndürülür

async function withModels(kind, models, call) {
  const order = working[kind] ? [working[kind], ...models.filter((m) => m !== working[kind])] : models;
  let last;
  for (const m of order) {
    try {
      const out = await call(m);
      if (working[kind] !== m) console.log(`[${kind}] işləyən model: ${m}`);
      working[kind] = m;
      return out;
    } catch (e) {
      last = e;
      if (!MODEL_ERR.test(e.message || "")) throw e;
      console.error(`[${kind}] ${m} alınmadı: ${(e.message || "").slice(0, 110)}`);
    }
  }
  throw last;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function clean(t) {
  return t
    .replace(/\*\*(.*?)\*\*/gs, "$1")
    .replace(/__(.*?)__/gs, "$1")
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/`+/g, "")
    .replace(/^\s*[*-]\s+/gm, "• ")
    .replace(/\*/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function callOnce(model, body) {
  const r = await fetch(`${BASE}/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": KEY },
    body: JSON.stringify(body),
  });
  return r.json();
}

function gemini(prompt, search, detail) {
  return withModels("text", TEXT_MODELS, async (model) => {
    const gc = { maxOutputTokens: detail === "chat" ? 500 : detail === "short" ? 700 : 2000 };
    if (/^gemini-3/.test(model)) gc.thinkingConfig = { thinkingLevel: "low" }; // sürətli cavab
    else if (/^gemini-2\.5-flash/.test(model)) gc.thinkingConfig = { thinkingBudget: 0 };
    const body = { contents: [{ parts: [{ text: prompt }] }], generationConfig: gc };
    if (search) body.tools = [{ google_search: {} }];

    let j = await callOnce(model, body);
    if (j.error && /thinking/i.test(j.error.message || "")) {
      delete gc.thinkingConfig;
      j = await callOnce(model, body);
    }
    if (j.error && TRANSIENT.test(j.error.message || "")) {
      await sleep(1500);
      j = await callOnce(model, body);
    }
    if (j.error) throw new Error(j.error.message || "API xətası");
    const text = (j?.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
    if (!text) throw new Error(j?.promptFeedback?.blockReason || j?.candidates?.[0]?.finishReason || "boş cavab");
    return clean(text);
  });
}

app.get("/api/status", (_req, res) => res.json({ hasKey: !!KEY }));

app.post("/api/ask", async (req, res) => {
  const { agent, question = "", context = "", history = "", lang = "az", site = false, detail = "long", chat = false } = req.body || {};
  if (!ROLES[agent] || !question) return res.json({ text: "", error: "yanlış sorğu" });
  if (!KEY) return res.json({ text: "", error: "GEMINI_API_KEY tapılmadı (.env faylı boşdur və ya oxunmadı)" });
  try {
    const siteText = !chat && (site || /hhjeux/i.test(question)) ? (await getSite()) || "(sayt oxuna bilmədi)" : "";
    const prompt = buildPrompt({
      agent, question, lang, detail, chat, site: siteText,
      context: String(context).slice(-6000),
      history: String(history).slice(-4000),
    });
    let text;
    try {
      text = await gemini(prompt, !chat && agent === "trend" && !noSearch, chat ? "chat" : detail);
    } catch (e1) {
      console.error("[ask] axtarışlı sorğu alınmadı:", e1.message);
      if (/search|ground|tool|not supported/i.test(e1.message || "")) noSearch = true;
      text = await gemini(prompt, false, chat ? "chat" : detail);
    }
    res.json({ text });
  } catch (e) {
    console.error("[ask] xəta:", e.message);
    res.json({ text: "", error: e.message });
  }
});

app.post("/api/tts", async (req, res) => {
  try {
    const { text = "", voice = "Kore" } = req.body || {};
    if (!KEY || !text) return res.json({ audio: "" });
    const j = await withModels("tts", TTS_MODELS, async (model) => {
      const r = await fetch(`${BASE}/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": KEY },
        body: JSON.stringify({
          contents: [{ parts: [{ text: text.slice(0, 900) }] }],
          generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
          },
        }),
      });
      const out = await r.json();
      if (out.error) throw new Error(out.error.message || "TTS xətası");
      return out;
    });
    res.json({ audio: j?.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data || "" });
  } catch (e) {
    console.error("[tts] xəta:", e.message);
    res.json({ audio: "" });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Sabah Toplantısı: http://localhost:${PORT}`));
