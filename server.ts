import express from "express";
import path from "path";
import dotenv from "dotenv";
import { GoogleGenAI, Type } from "@google/genai";

dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json());

// Initialize Gemini client lazily to avoid immediate failure if API key is missing
let aiClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI {
  if (!aiClient) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY environment variable is required but missing");
    }
    aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return aiClient;
}

// Check custom answer endpoint
app.post("/api/check-answer", async (req: express.Request, res: express.Response) => {
  try {
    const { question, questionArmenian, userAnswer } = req.body;

    if (!userAnswer || typeof userAnswer !== "string" || !userAnswer.trim()) {
      res.status(400).json({ error: "User answer is required" });
      return;
    }

    let client: GoogleGenAI;
    try {
      client = getGeminiClient();
    } catch (err: any) {
      console.error("Gemini context initialization error:", err.message);
      // Let the client know gracefully that they need to configure their secrets
      res.status(503).json({
        error: "Google Gemini API key is missing. Please add GEMINI_API_KEY to your dynamic Secrets in Settings panels.",
        isDemo: true,
        feedbackArmenian: "Խնդրում ենք ավելացնել GEMINI_API_KEY-ը, որպեսզի AI-ն կարողանա ստուգել ձեր պատասխանները։",
        score: 100,
        correctedSpanish: userAnswer,
        alternatives: [
          { spanish: "¡Excelente intento!", armenian: "Գերազանց փորձ!" }
        ]
      });
      return;
    }

    const prompt = `
You are a friendly, expert Spanish teacher teaching native Armenian speakers.
Review the user's custom handwritten answer in Spanish to the following conversational question:
Question: "${question}" (${questionArmenian})
User's Spanish Answer: "${userAnswer}"

Analyze the user's answer carefully:
1. Check Spanish grammar, spelling, verb conjugations, prepositions, gender agreements, and lexical choices.
2. Determine if it directly answers the question naturally.
3. Grade the sentence on a scale of 0 to 100 (score). If it is very correct, natural, and has no typos, give 90-100. If there are minor spelling/preposition/conjugation issues, 60-89. If it's completely incorrect or gibberish, 0-50.
4. Prepare a detailed feedback written in Armenian (feedbackArmenian). Be encouraging, highlight exactly what is correct, what is incorrect, and explain why and how to fix it in Armenian.
5. Provide a perfectly corrected Spanish version of their sentence (correctedSpanish).
6. Provide exactly 2 or 3 alternative natural Spanish sentences they could have used to answer this specific question, with their Armenian translations.

Return ONLY the response matching the specified JSON schema. Do not include markdown codeblocks or extra text.
`;

    const response = await client.models.generateContent({
      model: "gemini-2.5-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            score: {
              type: Type.INTEGER,
              description: "A score from 0 to 100 representing translation/grammar accuracy."
            },
            feedbackArmenian: {
              type: Type.STRING,
              description: "Detailed critique, error analysis, and encouragement written in Armenian."
            },
            correctedSpanish: {
              type: Type.STRING,
              description: "The fully corrected Spanish statement corresponding to the user's intent."
            },
            alternatives: {
              type: Type.ARRAY,
              description: "A list of 2-3 standard, native-level alternative Spanish answers with Armenian translations.",
              items: {
                type: Type.OBJECT,
                properties: {
                  spanish: {
                    type: Type.STRING,
                    description: "Spanish sentence alternative"
                  },
                  armenian: {
                    type: Type.STRING,
                    description: "Armenian translation of this alternative"
                  }
                },
                required: ["spanish", "armenian"]
              }
            }
          },
          required: ["score", "feedbackArmenian", "correctedSpanish", "alternatives"]
        }
      }
    });

    const responseText = response.text;
    if (!responseText) {
      throw new Error("No text returned from Gemini API");
    }

    try {
      const parsed = JSON.parse(responseText.trim());
      res.json(parsed);
    } catch (parseError) {
      console.error("Failed to parse Gemini model response as JSON. Raw text was:", responseText);
      res.status(500).json({ error: "Failed to parse evaluation response" });
    }

  } catch (error: any) {
    console.error("Error checking answer:", error);
    res.status(500).json({ error: error.message || "An error occurred during verification" });
  }
});

// Configure Vite middleware in development or serve static assets in production
async function setupViteOrStatic() {
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    // Use vite's connect instance as middleware
    app.use(vite.middlewares);
    console.log("Vite development middleware mounted successfully.");
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req: express.Request, res: express.Response) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
    console.log("Serving static production build from dist/");
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Application dev/server listening at http://0.0.0.0:${PORT}`);
  });
}

setupViteOrStatic().catch((err) => {
  console.error("Failed to boot fullstack bundle environment router:", err);
});
