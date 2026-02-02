const express = require("express");
const { GoogleGenAI } = require("@google/genai");
require("dotenv").config();

const Scan = require("./models/Scan"); // yolunu projene göre ayarla
const router = express.Router();

const genAI = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
});

// ================================
// GÜVENLİ JSON PARSE (ŞART)
// ================================
function safeJsonParse(text) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");

  if (start === -1 || end === -1) {
    throw new Error("JSON bulunamadı");
  }

  const jsonString = text.slice(start, end + 1);
  return JSON.parse(jsonString);
}

// ================================
// POST /ai/scan
// Body: { scanId }
// ================================
router.post("/ai-analiz", async (req, res) => {
  try {
    const { scanId } = req.body;

    if (!scanId) {
      return res.status(400).json({ error: "scanId eksik." });
    }

    // 1️⃣ Scan DB'den çek
    const scan = await Scan.findById(scanId);
    if (!scan) {
      return res.status(404).json({ error: "Scan bulunamadı." });
    }

    const scanTypes = Object.keys(scan.results || {});
    if (scanTypes.length === 0) {
      return res.status(400).json({ error: "Scan sonucu yok." });
    }

    if (!scan.aiResult) scan.aiResult = {};

    const aiResponses = {};

    // 2️⃣ HER SCAN TYPE İÇİN AYRI AI ANALİZİ
    for (const type of scanTypes) {
      // Daha önce analiz edilmişse tekrar yapma
      if (scan.aiResult[type]) {
        aiResponses[type] = scan.aiResult[type];
        continue;
      }

      const scanData = scan.results[type];

      // ================================
      // SERT + UZUN + JSON ZORUNLU PROMPT
      // ================================
      const prompt = `
You are a cybersecurity expert specialized in ${type} vulnerabilities.

LANGUAGE RULES:
- JSON field names (keys) MUST remain exactly as defined in the schema and MUST be in English.
- ONLY the values/content of the JSON fields must be written in TURKISH.
- Do NOT translate or modify JSON keys.

Analyze the following ${type} scan results in a DETAILED, CLEAR, and EDUCATIONAL way.
Your explanation must be understandable by a junior developer.

IMPORTANT RULES (VERY STRICT):
- Return ONLY raw JSON
- Do NOT include explanations outside JSON
- Do NOT include markdown, comments, or code fences
- JSON MUST start with { and end with }
- Escape all quotes properly inside strings

Return JSON using EXACTLY this schema:

{
  "title": "string",
  "riskScore": number (0-100),
  "summary": "string (long, clear explanation)",
  "technicalAnalysis": "string (detailed technical reasoning)",
  "impact": "string (what could happen if exploited)",
  "recommendations": "string (clear, actionable steps)",
  "confidence": "low | medium | high"
}

If no vulnerability is found:
- riskScore must be between 0 and 20
- Explain clearly WHY the system appears safe.

Scan URL:
${scan.url}

Scan Data:
${JSON.stringify(scanData, null, 2)}
`;

      // ================================
      // GEMINI ÇAĞRISI
      // ================================
      const result = await genAI.models.generateContent({
        model: "gemini-2.5-flash-lite",
        contents: [
          {
            role: "user",
            parts: [{ text: prompt }],
          },
        ],
      });

      // ================================
      // GÜVENLİ JSON PARSE
      // ================================
      let aiJson;
      try {
        aiJson = safeJsonParse(result.text);
      } catch (err) {
        console.error(`❌ AI JSON parse error (${type}):`, result.text);
        throw new Error(`AI JSON bozuk (${type})`);
      }

      scan.aiResult[type] = aiJson;
      aiResponses[type] = aiJson;
    }

    // 3️⃣ DB'YE KAYDET
    await scan.save();

    // 4️⃣ RESPONSE
    return res.json({
      scanId: scan._id,
      aiResult: aiResponses,
    });

  } catch (error) {
    console.error("AI Scan Error:", error.message);
    return res.status(500).json({
      error: "AI analizi başarısız.",
    });
  }
});

module.exports = router;
