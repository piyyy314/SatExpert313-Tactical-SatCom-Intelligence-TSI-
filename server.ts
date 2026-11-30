import express from 'express';
import type { Request, Response } from 'express';
import cors from 'cors';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

app.disable('x-powered-by');
app.use((_req: Request, res: Response, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  next();
});
app.use(cors());
app.use(express.json({ limit: '1mb' }));

const PRIMARY_MODEL = 'gemini-4-hydrogen';
const MAX_PROMPT_LENGTH = 16000;

function sanitizeField(value: unknown, fallback: string, maxLen = 80): string {
  if (value === null || value === undefined) return fallback;
  const cleaned = String(value).replace(/[\r\n\x00-\x1f\x7f]/g, ' ').trim();
  return cleaned ? cleaned.slice(0, maxLen) : fallback;
}

// Health and Capabilities endpoint
app.get('/api/health', (_req: Request, res: Response) => {
  const apiKey = process.env.GEMINI_API_KEY;
  res.json({
    status: 'online',
    timestamp: new Date().toISOString(),
    capabilities: ['MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API'],
    hasGeminiKey: Boolean(apiKey && apiKey !== 'undefined' && apiKey !== ''),
    model: PRIMARY_MODEL
  });
});

function extractGeminiErrorMessage(error: any): string {
  const raw = error?.message;
  if (!raw || typeof raw !== 'string') return 'Failed to generate response';
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.error?.message) return String(parsed.error.message);
  } catch {
    // Raw message is plain text
  }
  return raw;
}

async function callWithRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: any;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error: any) {
      lastError = error;
      const status = typeof error?.status === 'number' ? error.status : 0;
      const isTransient = status === 429 || status === 503 || status === 502 || status === 504;
      if (!isTransient || attempt === maxRetries) {
        throw error;
      }
      const delayMs = 400 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

// Helper to initialize GoogleGenAI securely on the server
export function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'undefined' || apiKey === '') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      }
    }
  });
}

export function buildSystemPrompt(context: any, telemetry: any, flags: any): string {
  const rawLat = Number(context?.lat);
  const rawLng = Number(context?.lng);
  const lat = Number.isFinite(rawLat) && rawLat >= -90 && rawLat <= 90 ? rawLat.toFixed(4) : '26.4000';
  const lng = Number.isFinite(rawLng) && rawLng >= -180 && rawLng <= 180 ? rawLng.toFixed(4) : '56.5000';
  const satName = sanitizeField(context?.satName, 'Telstar 11N (37.5°W)');
  const parsedDefcon = Number(context?.defcon);
  const defcon = Number.isInteger(parsedDefcon) && parsedDefcon >= 1 && parsedDefcon <= 5 ? parsedDefcon : 5;
  const weather = sanitizeField(context?.weather, 'CLEAR', 32);
  const isJamming = Boolean(context?.isJamming);
  const snr = sanitizeField(telemetry?.snr, '14.2', 24);
  const rxPower = sanitizeField(telemetry?.rxPower, '-48.5', 24);
  const packetLoss = sanitizeField(telemetry?.packetLoss, '0.0', 24);
  const bucTemp = sanitizeField(telemetry?.bucTemp, '42.0', 24);
  const isStealthMode = Boolean(flags?.isStealthMode);
  const isNeuralCleaning = Boolean(flags?.isNeuralCleaning);
  const isDecoyActive = Boolean(flags?.isDecoyActive);
  const isZPEActive = Boolean(flags?.isZPEActive);

  return `You are the SatExpert TSI Tactical AI Technician (Unit Designation: SAT-TECH-9000).
Your job is to provide tactical VSAT satellite communications engineering analysis and advice.
You operate on an interactive portable SatCom terminal dashboard.
Current real-time system context:
- Base Coordinates: Latitude ${lat}°N, Longitude ${lng}°E
- Target Satellite: ${satName}
- Alert Status: DEFCON ${defcon}
- Local Weather Condition: ${weather}
- Active Jamming Interference: ${isJamming ? 'YES' : 'NO'}
- Signal Quality: SNR ${snr} dB, Rx Power ${rxPower} dBm, Packet Loss ${packetLoss}%
- BUC Temperature: ${bucTemp} °C
- Stealth Mode Status: ${isStealthMode ? 'ACTIVE (LOW OBSERVABILITY SIGNATURE)' : 'INACTIVE (FULL CARRIER BROADCAST)'}
- Neural Processing Cleaning: ${isNeuralCleaning ? 'ACTIVE (+4.5dB gain)' : 'INACTIVE'}
- Decoy Transmitter: ${isDecoyActive ? 'DEPLOYED (Synthetic RF)' : 'STANDBY'}
- Zero-Point Energy Grounding: ${isZPEActive ? 'ENGAGED' : 'OFFLINE'}

Keep your responses highly concise, extremely technical, professional, and formatted in clean markdown. 
Use bullet points and bold headings. Give precise physical/mathematical advice (like Rain Fade attenuation in dB, modulation switching, Polarization Skew angle adjustments, or RF Shielding checks). 
If Stealth Mode is active, prepend your responses with "[ENC_MASKED] Tactical signature low-visibility log:" and keep the advice even more concise and command-focused.`;
}

// Server-side Gemini API Chat Endpoint (Non-streaming)
app.post('/api/chat', async (req: Request, res: Response) => {
  try {
    const { prompt, context, telemetry, isStealthMode, isNeuralCleaning, isDecoyActive, isZPEActive } = req.body ?? {};
    if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
      res.status(400).json({ error: 'Prompt is required' });
      return;
    }
    if (prompt.length > MAX_PROMPT_LENGTH) {
      res.status(400).json({ error: `Prompt exceeds maximum length (${MAX_PROMPT_LENGTH} characters)` });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ 
        error: 'GEMINI_API_KEY_UNAVAILABLE',
        message: 'Server Gemini API key is not configured in Settings > Secrets.' 
      });
      return;
    }

    const systemPrompt = buildSystemPrompt(context, telemetry, {
      isStealthMode,
      isNeuralCleaning,
      isDecoyActive,
      isZPEActive
    });

    const response = await callWithRetry(() =>
      ai.models.generateContent({
        model: PRIMARY_MODEL,
        contents: prompt,
        config: {
          systemInstruction: systemPrompt,
        }
      })
    );

    const replyText = response.text || 'No response returned from tactical model.';

    res.json({
      status: 'success',
      text: replyText,
      model: PRIMARY_MODEL,
      timestamp: new Date().toISOString()
    });
  } catch (error: any) {
    console.error('[Server Gemini Error]:', error);
    const statusCode = typeof error?.status === 'number' && error.status >= 400 && error.status < 600 ? error.status : 500;
    res.status(statusCode).json({
      error: 'SERVER_GEMINI_ERROR',
      message: extractGeminiErrorMessage(error)
    });
  }
});

// Server-side Gemini API Streaming Endpoint (SSE)
app.post('/api/chat/stream', async (req: Request, res: Response) => {
  try {
    const { prompt, context, telemetry, isStealthMode, isNeuralCleaning, isDecoyActive, isZPEActive } = req.body ?? {};
    if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
      res.status(400).json({ error: 'Prompt is required' });
      return;
    }
    if (prompt.length > MAX_PROMPT_LENGTH) {
      res.status(400).json({ error: `Prompt exceeds maximum length (${MAX_PROMPT_LENGTH} characters)` });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ 
        error: 'GEMINI_API_KEY_UNAVAILABLE',
        message: 'Server Gemini API key is not configured in Settings > Secrets.' 
      });
      return;
    }

    const systemPrompt = buildSystemPrompt(context, telemetry, {
      isStealthMode,
      isNeuralCleaning,
      isDecoyActive,
      isZPEActive
    });

    const responseStream = await callWithRetry(() =>
      ai.models.generateContentStream({
        model: PRIMARY_MODEL,
        contents: prompt,
        config: {
          systemInstruction: systemPrompt,
        }
      })
    );

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    for await (const chunk of responseStream) {
      const chunkText = chunk.text;
      if (chunkText) {
        res.write(`data: ${JSON.stringify({ text: chunkText })}\n\n`);
      }
    }

    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();
  } catch (error: any) {
    console.error('[Server Gemini Stream Error]:', error);
    const errMsg = extractGeminiErrorMessage(error);
    if (!res.headersSent) {
      const statusCode = typeof error?.status === 'number' && error.status >= 400 && error.status < 600 ? error.status : 500;
      res.status(statusCode).json({
        error: 'SERVER_GEMINI_STREAM_ERROR',
        message: errMsg
      });
    } else {
      res.write(`data: ${JSON.stringify({ error: errMsg })}\n\n`);
      res.end();
    }
  }
});

export { app };

// Full-Stack Dev / Prod mounting
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: { server } },
      appType: 'spa',
    });
    app.use(vite.middlewares);
    console.log('[SatExpert TSI] Vite middleware mounted in Express development mode.');
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.use((_req: Request, res: Response) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
    console.log(`[SatExpert TSI] Serving production static files from ${distPath}`);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[SatExpert TSI] Server active at http://0.0.0.0:${PORT}`);
  });
}

if (!process.env.VITEST) {
  startServer().catch((err) => {
    console.error('[SatExpert TSI] Failed to start server:', err);
    process.exit(1);
  });
}
