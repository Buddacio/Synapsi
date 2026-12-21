import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import mammoth from 'mammoth';
import { extractText as extractPdfText } from 'unpdf';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

type ProviderId = 'zhipu' | 'deepseek' | 'openrouter' | 'custom' | 'gemini';

interface OpenAiRouteConfig {
  provider: Exclude<ProviderId, 'gemini'>;
  label: string;
  apiKey: string;
  baseUrls: string[];
  textModels: string[];
  visionModels: string[];
  extraHeaders?: Record<string, string>;
}

const GEMINI_PRIMARY_MODEL = 'gemini-4-hydrogen';
const GEMINI_FALLBACK_MODEL = 'gemini-3.1-flash-lite';

function cleanBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function sanitizeKey(raw: string | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/[\u200B-\u200D\uFEFF\r\n]/g, '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .replace(/^Bearer\s+/i, '')
    .trim();
}

type ProviderRoute = OpenAiRouteConfig | { provider: 'gemini'; label: string; apiKey: string };

function buildOpenRouterRoute(
  key: string,
  customModel?: string,
  customVisionModel?: string
): OpenAiRouteConfig {
  return {
    provider: 'openrouter',
    label: 'OpenRouter (Modelli Free)',
    apiKey: key,
    baseUrls: ['https://openrouter.ai/api/v1'],
    textModels: customModel
      ? [customModel]
      : [
          'nvidia/nemotron-3.5-lightning:free',
          'google/gemma-4-26b-a4b-it:free',
          'inclusionai/ling-3.2-flash:free',
          'baidu/ernie-5.5-flash-preview:free',
          'openrouter/free',
        ],
    visionModels: customVisionModel
      ? [customVisionModel]
      : [
          'nvidia/nemotron-3.5-super-vl:free',
          'google/gemma-4-26b-a4b-it:free',
          'inclusionai/ling-3.2-flash:free',
          'openrouter/free',
        ],
    extraHeaders: {
      'HTTP-Referer': process.env.APP_URL || 'http://localhost:3000',
      'X-Title': 'Synapsi Mind Mapping',
    },
  };
}

function getProviderRoutes(kind: 'text' | 'vision'): ProviderRoute[] {
  const forced = (process.env.AI_PROVIDER ?? '').trim().toLowerCase() as ProviderId | '';
  const customModel = process.env.AI_MODEL?.trim();
  const customVisionModel = process.env.AI_VISION_MODEL?.trim();

  const buildZhipu = (): OpenAiRouteConfig | null => {
    const key = sanitizeKey(process.env.ZHIPU_API_KEY);
    if (!key) return null;
    // If the user pasted an OpenRouter key (sk-or-...) here, route it to OpenRouter automatically
    if (key.startsWith('sk-or-')) {
      return buildOpenRouterRoute(key, customModel, customVisionModel);
    }
    const explicitUrl = process.env.ZHIPU_BASE_URL?.trim();
    return {
      provider: 'zhipu',
      label: 'Zhipu GLM',
      apiKey: key,
      baseUrls: explicitUrl
        ? [cleanBaseUrl(explicitUrl)]
        : ['https://api.z.ai/api/paas/v4', 'https://open.bigmodel.cn/api/paas/v4'],
      textModels: customModel ? [customModel] : ['glm-4.5-flash', 'glm-4-flash'],
      visionModels: customVisionModel ? [customVisionModel] : ['glm-4.6v-flash', 'glm-4v-flash'],
    };
  };

  const buildDeepSeek = (): OpenAiRouteConfig | null => {
    const key = sanitizeKey(process.env.DEEPSEEK_API_KEY);
    if (!key) return null;
    if (key.startsWith('sk-or-')) {
      return buildOpenRouterRoute(key, customModel, customVisionModel);
    }
    const baseUrl = cleanBaseUrl(process.env.DEEPSEEK_BASE_URL?.trim() || 'https://api.deepseek.com');
    return {
      provider: 'deepseek',
      label: 'DeepSeek',
      apiKey: key,
      baseUrls: [baseUrl],
      textModels: customModel ? [customModel] : ['deepseek-chat'],
      visionModels: customVisionModel ? [customVisionModel] : [],
    };
  };

  const buildOpenRouter = (): OpenAiRouteConfig | null => {
    const key = sanitizeKey(process.env.OPENROUTER_API_KEY);
    if (!key) return null;
    return buildOpenRouterRoute(key, customModel, customVisionModel);
  };

  const buildCustom = (): OpenAiRouteConfig | null => {
    const key = sanitizeKey(process.env.AI_API_KEY);
    const baseUrl = process.env.AI_BASE_URL?.trim();
    if (!key) return null;
    if (!baseUrl) {
      if (key.startsWith('sk-or-')) {
        return buildOpenRouterRoute(key, customModel, customVisionModel);
      }
      return null;
    }
    return {
      provider: 'custom',
      label: 'Provider AI OpenAI-Compatibile',
      apiKey: key,
      baseUrls: [cleanBaseUrl(baseUrl)],
      textModels: [customModel || 'glm-4.5-flash'],
      visionModels: [customVisionModel || customModel || 'glm-4.6v-flash'],
    };
  };

  const buildGemini = (): { provider: 'gemini'; label: string; apiKey: string } | null => {
    const key = sanitizeKey(process.env.GEMINI_API_KEY);
    if (!key) return null;
    return { provider: 'gemini', label: 'Gemini', apiKey: key };
  };

  const factories: Array<() => ProviderRoute | null> = [];
  if (forced === 'zhipu') factories.push(buildZhipu);
  else if (forced === 'deepseek') factories.push(buildDeepSeek);
  else if (forced === 'openrouter') factories.push(buildOpenRouter);
  else if (forced === 'custom') factories.push(buildCustom);
  else if (forced === 'gemini') factories.push(buildGemini);

  // Automatic priority favoring free OpenRouter auto-router, then GLM -> DeepSeek -> Custom -> Gemini
  factories.push(buildOpenRouter, buildZhipu, buildDeepSeek, buildCustom, buildGemini);

  const routes: ProviderRoute[] = [];
  const seen = new Set<string>();

  for (const factory of factories) {
    const cfg = factory();
    if (!cfg) continue;
    if (kind === 'vision' && cfg.provider !== 'gemini' && cfg.visionModels.length === 0) {
      continue;
    }
    const dedupeKey = `${cfg.provider}:${cfg.apiKey.length}:${cfg.provider === 'gemini' ? 'gemini' : cfg.baseUrls[0]}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    routes.push(cfg);
  }

  if (routes.length === 0) {
    if (kind === 'vision' && sanitizeKey(process.env.DEEPSEEK_API_KEY)) {
      throw new Error(
        'DeepSeek supporta solo testo. Per il riconoscimento scrittura a mano (Ink-to-Text), aggiungi una chiave gratuita ZHIPU_API_KEY (GLM Vision) o OPENROUTER_API_KEY in Settings > Secrets.'
      );
    }
    throw new Error(
      'Nessuna chiave API AI configurata. Aggiungi ZHIPU_API_KEY (GLM gratuito), DEEPSEEK_API_KEY o OPENROUTER_API_KEY in Settings > Secrets.'
    );
  }

  return routes;
}

function formatUpstreamError(err: unknown, fallback: string): string {
  if (!(err instanceof Error) || !err.message) return fallback;
  const raw = err.message.trim();
  let message = raw;
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string } | string; message?: string };
    if (typeof parsed?.error === 'string') message = parsed.error;
    else if (parsed?.error && typeof parsed.error === 'object' && parsed.error.message) {
      message = parsed.error.message;
    } else if (parsed?.message) {
      message = parsed.message;
    }
  } catch {
    // Raw message is plain text
  }
  if (/aborted due to timeout|TimeoutError/i.test(message)) {
    return 'Il modello AI gratuito sta impiegando troppo tempo a rispondere. Riprova tra qualche secondo.';
  }
  if (/high demand|overloaded|503|UNAVAILABLE/i.test(message)) {
    return 'Il server AI di riserva (Gemini) è momentaneamente sovraccarico. Riprova tra qualche secondo oppure aggiungi una chiave gratuita ZHIPU_API_KEY (GLM) o OPENROUTER_API_KEY in Settings > Secrets.';
  }
  return message;
}

function stripThinkingTags(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

function extractJsonObject<T>(rawText: string): T {
  const cleaned = stripThinkingTags(rawText);
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fenced ? fenced[1].trim() : cleaned;

  try {
    return JSON.parse(candidate) as T;
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      const slice = candidate.slice(firstBrace, lastBrace + 1);
      return JSON.parse(slice) as T;
    }
    throw new Error('Risposta JSON non valida dal modello AI.');
  }
}

interface OpenAiChatResponse {
  choices?: Array<{
    message?: {
      content?: string | Array<{ type?: string; text?: string }>;
    };
  }>;
  error?: { message?: string };
}

const authFailedHostUntil = new Map<string, number>();

async function callOpenAiCompatible(
  cfg: OpenAiRouteConfig,
  opts: {
    kind: 'text' | 'vision';
    systemPrompt?: string;
    userContent: string | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }>;
    expectJson?: boolean;
    timeoutMs?: number;
    disableReasoning?: boolean;
    maxTokens?: number;
  }
): Promise<{ text: string; model: string; provider: string }> {
  const models = opts.kind === 'vision' ? cfg.visionModels : cfg.textModels;
  if (models.length === 0) {
    throw new Error(`Il provider ${cfg.label} non ha un modello configurato per questa operazione.`);
  }

  const messages: Array<{ role: 'system' | 'user'; content: unknown }> = [];
  if (opts.systemPrompt) {
    messages.push({ role: 'system', content: opts.systemPrompt });
  }
  messages.push({ role: 'user', content: opts.userContent });

  let lastError: Error | null = null;

  for (const baseUrl of cfg.baseUrls) {
    const hostKey = `${cfg.provider}|${baseUrl}|${cfg.apiKey.length}`;
    const cooledUntil = authFailedHostUntil.get(hostKey) ?? 0;
    if (cooledUntil > Date.now()) {
      lastError = new Error(`[${cfg.label}] Autenticazione non valida su ${baseUrl}.`);
      continue;
    }

    let hostAuthFailed = false;

    for (const model of models) {
      if (hostAuthFailed) break;
      let includeJsonFormat = Boolean(opts.expectJson);
      let includeDisableReasoning = cfg.provider === 'openrouter' && Boolean(opts.disableReasoning);

      for (let attempt = 0; attempt < 2; attempt++) {
        if (attempt > 0) {
          await new Promise((r) => setTimeout(r, 500));
        }

        const body: Record<string, unknown> = {
          model,
          messages,
          stream: false,
        };
        if (includeJsonFormat) {
          body.response_format = { type: 'json_object' };
        }
        if (includeDisableReasoning) {
          body.reasoning = { enabled: false };
        }
        if (opts.maxTokens) {
          body.max_tokens = opts.maxTokens;
        }

        try {
          const response = await fetch(`${baseUrl}/chat/completions`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${cfg.apiKey}`,
              ...(cfg.extraHeaders ?? {}),
            },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(opts.timeoutMs ?? 20000),
          });

          const rawBody = await response.text();
          if (!response.ok) {
            const detail = formatUpstreamError(
              new Error(rawBody),
              `Errore HTTP ${response.status} da ${cfg.label} (${model})`
            );
            lastError = new Error(`[${cfg.label} · ${model}] ${detail}`);

            // Auth/billing failures apply to the whole host — stop trying other models on this host
            if (response.status === 401 || response.status === 402 || response.status === 403) {
              authFailedHostUntil.set(hostKey, Date.now() + 5 * 60 * 1000);
              hostAuthFailed = true;
              break;
            }

            // Some free models reject response_format or reasoning: { enabled: false } — retry once without them
            if (response.status === 400 && (includeJsonFormat || includeDisableReasoning) && attempt === 0) {
              includeJsonFormat = false;
              includeDisableReasoning = false;
              continue;
            }

            // Retry once on transient overload / rate limit; otherwise try next model/endpoint
            if (response.status === 429 || response.status >= 500) {
              continue;
            }
            break;
          }

          const data = JSON.parse(rawBody) as OpenAiChatResponse;
          const rawContent = data.choices?.[0]?.message?.content;
          const text =
            typeof rawContent === 'string'
              ? stripThinkingTags(rawContent)
              : Array.isArray(rawContent)
                ? stripThinkingTags(
                    rawContent
                      .map((part) => (part?.type === 'text' ? part.text ?? '' : ''))
                      .join('')
                  )
                : '';

          if (!text) {
            lastError = new Error(`Risposta vuota ricevuta da ${cfg.label} (${model}).`);
            break;
          }

          return { text, model, provider: cfg.label };
        } catch (err) {
          lastError =
            err instanceof Error
              ? err
              : new Error(`Errore di connessione verso ${cfg.label} (${baseUrl}).`);
          if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
            break;
          }
        }
      }
    }
  }

  throw lastError ?? new Error(`Impossibile contattare ${cfg.label}.`);
}

function getGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function callGeminiFallback(
  apiKey: string,
  params: Omit<Parameters<GoogleGenAI['models']['generateContent']>[0], 'model'>
): Promise<{ text: string; model: string; provider: string }> {
  const ai = getGeminiClient(apiKey);
  const attempts = [
    { model: GEMINI_PRIMARY_MODEL, delayMs: 0 },
    { model: GEMINI_FALLBACK_MODEL, delayMs: 500 },
  ];

  let lastErr: unknown;
  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await new Promise((r) => setTimeout(r, attempt.delayMs));
    }
    try {
      const config =
        attempt.model === GEMINI_PRIMARY_MODEL
          ? {
              ...(params.config ?? {}),
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            }
          : params.config;
      const response = await ai.models.generateContent({
        ...params,
        config,
        model: attempt.model,
      });
      return { text: (response.text ?? '').trim(), model: attempt.model, provider: 'Gemini' };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

async function runAiText(opts: {
  systemPrompt?: string;
  userPrompt: string;
  timeoutMs?: number;
  disableReasoning?: boolean;
  maxTokens?: number;
}): Promise<{ text: string; model: string; provider: string }> {
  const routes = getProviderRoutes('text');
  const errors: string[] = [];

  for (const cfg of routes) {
    try {
      if (cfg.provider === 'gemini') {
        return await callGeminiFallback(cfg.apiKey, {
          contents: opts.userPrompt,
          config: opts.systemPrompt ? { systemInstruction: opts.systemPrompt } : undefined,
        });
      }
      return await callOpenAiCompatible(cfg, {
        kind: 'text',
        systemPrompt: opts.systemPrompt,
        userContent: opts.userPrompt,
        timeoutMs: opts.timeoutMs,
        disableReasoning: opts.disableReasoning,
        maxTokens: opts.maxTokens,
      });
    } catch (err) {
      const msg = formatUpstreamError(err, `Errore con ${cfg.label}`);
      console.warn(`[AI Fallback · text · ${cfg.label}]`, msg);
      errors.push(msg);
    }
  }

  const bestError = errors.find((e) => !/Autenticazione non valida su/i.test(e)) ?? errors[0];
  throw new Error(bestError || 'Nessun provider AI disponibile.');
}

async function runAiJson<T>(opts: {
  systemPrompt: string;
  userPrompt: string;
  geminiSchema: Record<string, unknown>;
}): Promise<{ data: T; model: string; provider: string }> {
  const routes = getProviderRoutes('text');
  const errors: string[] = [];

  for (const cfg of routes) {
    try {
      if (cfg.provider === 'gemini') {
        const res = await callGeminiFallback(cfg.apiKey, {
          contents: opts.userPrompt,
          config: {
            systemInstruction: opts.systemPrompt,
            responseMimeType: 'application/json',
            responseSchema: opts.geminiSchema,
          },
        });
        return { data: extractJsonObject<T>(res.text), model: res.model, provider: res.provider };
      }

      const res = await callOpenAiCompatible(cfg, {
        kind: 'text',
        systemPrompt: `${opts.systemPrompt}\nRispondi ESCLUSIVAMENTE con un oggetto JSON valido, senza testo introduttivo e senza blocchi markdown.`,
        userContent: opts.userPrompt,
        expectJson: true,
      });
      return { data: extractJsonObject<T>(res.text), model: res.model, provider: res.provider };
    } catch (err) {
      const msg = formatUpstreamError(err, `Errore con ${cfg.label}`);
      console.warn(`[AI Fallback · json · ${cfg.label}]`, msg);
      errors.push(msg);
    }
  }

  const bestError = errors.find((e) => !/Autenticazione non valida su/i.test(e)) ?? errors[0];
  throw new Error(bestError || 'Nessun provider AI disponibile.');
}

async function runAiVision(opts: {
  imageBase64: string;
  prompt: string;
}): Promise<{ text: string; model: string; provider: string }> {
  const routes = getProviderRoutes('vision');
  const errors: string[] = [];

  for (const cfg of routes) {
    try {
      if (cfg.provider === 'gemini') {
        return await callGeminiFallback(cfg.apiKey, {
          contents: {
            parts: [
              { inlineData: { mimeType: 'image/png', data: opts.imageBase64 } },
              { text: opts.prompt },
            ],
          },
        });
      }

      return await callOpenAiCompatible(cfg, {
        kind: 'vision',
        userContent: [
          {
            type: 'image_url',
            image_url: { url: `data:image/png;base64,${opts.imageBase64}` },
          },
          { type: 'text', text: opts.prompt },
        ],
      });
    } catch (err) {
      const msg = formatUpstreamError(err, `Errore visione con ${cfg.label}`);
      console.warn(`[AI Fallback · vision · ${cfg.label}]`, msg);
      errors.push(msg);
    }
  }

  const bestError = errors.find((e) => !/Autenticazione non valida su/i.test(e)) ?? errors[0];
  throw new Error(bestError || 'Nessun provider AI con visione disponibile.');
}

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB max
const MAX_EXTRACTED_DOC_CHARS = 60_000;

interface UploadedDocumentPayload {
  name?: string;
  mimeType?: string;
  dataBase64?: string;
}

type ParsedAttachmentResult =
  | { kind: 'text'; fileName: string; text: string; truncated: boolean }
  | { kind: 'media'; fileName: string; mimeType: string; dataBase64: string };

const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const ALLOWED_TEXT_EXTENSIONS = new Set(['.txt', '.md', '.markdown', '.csv', '.json']);

function sanitizeAttachmentName(rawName: unknown): string {
  if (typeof rawName !== 'string' || !rawName.trim()) return 'documento';
  const base = path.basename(rawName.trim()).replace(/[\r\n\0<>]/g, '');
  return base.slice(0, 140) || 'documento';
}

async function parseAttachedDocument(
  payload: UploadedDocumentPayload
): Promise<ParsedAttachmentResult> {
  if (typeof payload.dataBase64 !== 'string' || !payload.dataBase64.trim()) {
    throw new Error('Il file allegato è vuoto o non valido.');
  }

  const fileName = sanitizeAttachmentName(payload.name);
  const ext = path.extname(fileName).toLowerCase();
  const rawMime = typeof payload.mimeType === 'string' ? payload.mimeType.trim().toLowerCase() : '';
  const cleanedBase64 = payload.dataBase64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');

  if (cleanedBase64.length < 4 || !/^[A-Za-z0-9+/=]+$/.test(cleanedBase64)) {
    throw new Error('Codifica del documento allegato non valida.');
  }

  const buffer = Buffer.from(cleanedBase64, 'base64');
  if (buffer.byteLength === 0) {
    throw new Error('Il file allegato è vuoto.');
  }
  if (buffer.byteLength > MAX_ATTACHMENT_BYTES) {
    throw new Error('Il documento supera la dimensione massima consentita di 10 MB.');
  }

  // 1. Plain text / Markdown / CSV / JSON
  if (
    ALLOWED_TEXT_EXTENSIONS.has(ext) ||
    rawMime.startsWith('text/') ||
    rawMime === 'application/json'
  ) {
    const rawText = buffer.toString('utf8').replace(/\0/g, '').trim();
    if (rawText.length < 10) {
      throw new Error('Il documento di testo allegato non contiene abbastanza testo leggibile.');
    }
    return {
      kind: 'text',
      fileName,
      text: rawText.slice(0, MAX_EXTRACTED_DOC_CHARS),
      truncated: rawText.length > MAX_EXTRACTED_DOC_CHARS,
    };
  }

  // 2. Microsoft Word (.docx)
  if (
    ext === '.docx' ||
    rawMime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    try {
      const result = await mammoth.extractRawText({ buffer });
      const rawText = (result.value ?? '').replace(/\0/g, '').trim();
      if (rawText.length < 10) {
        throw new Error('Il file Word (.docx) non contiene testo estraibile.');
      }
      return {
        kind: 'text',
        fileName,
        text: rawText.slice(0, MAX_EXTRACTED_DOC_CHARS),
        truncated: rawText.length > MAX_EXTRACTED_DOC_CHARS,
      };
    } catch (err) {
      throw new Error(
        err instanceof Error && err.message.includes('Word')
          ? err.message
          : 'Impossibile leggere il documento Word (.docx). Verifica che il file non sia protetto o danneggiato.'
      );
    }
  }

  // 3. PDF (.pdf): extract text first so ALL configured AI providers work; fall back to native Gemini multimodal PDF for scans
  if (ext === '.pdf' || rawMime === 'application/pdf') {
    let extracted = '';
    try {
      const parsed = await extractPdfText(new Uint8Array(buffer), { mergePages: true });
      extracted = (typeof parsed.text === 'string' ? parsed.text : '').replace(/\0/g, '').trim();
    } catch {
      extracted = '';
    }

    if (extracted.length >= 40) {
      return {
        kind: 'text',
        fileName,
        text: extracted.slice(0, MAX_EXTRACTED_DOC_CHARS),
        truncated: extracted.length > MAX_EXTRACTED_DOC_CHARS,
      };
    }

    return {
      kind: 'media',
      fileName,
      mimeType: 'application/pdf',
      dataBase64: cleanedBase64,
    };
  }

  // 4. Images (.png, .jpg, .jpeg, .webp)
  const resolvedImageMime = ALLOWED_IMAGE_MIME_TYPES.has(rawMime)
    ? rawMime
    : ext === '.png'
      ? 'image/png'
      : ext === '.jpg' || ext === '.jpeg'
        ? 'image/jpeg'
        : ext === '.webp'
          ? 'image/webp'
          : '';

  if (resolvedImageMime) {
    return {
      kind: 'media',
      fileName,
      mimeType: resolvedImageMime,
      dataBase64: cleanedBase64,
    };
  }

  throw new Error(
    'Formato file non supportato. Formati consentiti: PDF, DOCX, TXT, MD, CSV, JSON, PNG, JPG, WEBP.'
  );
}

async function runAiJsonWithMedia<T>(opts: {
  systemPrompt: string;
  userPrompt: string;
  mimeType: string;
  dataBase64: string;
  geminiSchema: Record<string, unknown>;
}): Promise<{ data: T; model: string; provider: string }> {
  const routes = getProviderRoutes('vision');
  const isPdf = opts.mimeType === 'application/pdf';
  const errors: string[] = [];
  let attemptedAny = false;

  for (const cfg of routes) {
    // OpenAI-compatible vision endpoints accept images, while Gemini natively reads raw PDFs too
    if (isPdf && cfg.provider !== 'gemini') {
      continue;
    }
    attemptedAny = true;

    try {
      if (cfg.provider === 'gemini') {
        const res = await callGeminiFallback(cfg.apiKey, {
          contents: {
            parts: [
              { inlineData: { mimeType: opts.mimeType, data: opts.dataBase64 } },
              { text: opts.userPrompt },
            ],
          },
          config: {
            systemInstruction: opts.systemPrompt,
            responseMimeType: 'application/json',
            responseSchema: opts.geminiSchema,
          },
        });
        return { data: extractJsonObject<T>(res.text), model: res.model, provider: res.provider };
      }

      const res = await callOpenAiCompatible(cfg, {
        kind: 'vision',
        systemPrompt: `${opts.systemPrompt}\nRispondi ESCLUSIVAMENTE con un oggetto JSON valido, senza testo introduttivo e senza blocchi markdown.`,
        userContent: [
          {
            type: 'image_url',
            image_url: { url: `data:${opts.mimeType};base64,${opts.dataBase64}` },
          },
          { type: 'text', text: opts.userPrompt },
        ],
        expectJson: true,
        timeoutMs: 35000,
      });
      return { data: extractJsonObject<T>(res.text), model: res.model, provider: res.provider };
    } catch (err) {
      const msg = formatUpstreamError(err, `Errore analisi documento con ${cfg.label}`);
      console.warn(`[AI Fallback · media-json · ${cfg.label}]`, msg);
      errors.push(msg);
    }
  }

  if (!attemptedAny && isPdf) {
    throw new Error(
      'Questo PDF sembra una scansione senza testo selezionabile. Per analizzare PDF scansionati serve una chiave GEMINI_API_KEY, oppure carica un PDF testuale, un DOCX, un TXT o un’immagine della pagina.'
    );
  }

  const bestError = errors.find((e) => !/Autenticazione non valida su/i.test(e)) ?? errors[0];
  throw new Error(bestError || 'Nessun provider AI multimodale disponibile.');
}

/**
 * Sanitizes an SVG string returned by the model so it is strictly static,
 * self-contained, and free of scripts, event handlers, or external URLs.
 */
function sanitizeSvgMarkup(raw: string): string {
  const svgMatch = stripThinkingTags(raw).match(/<svg[\s\S]*?<\/svg>/i);
  if (!svgMatch) {
    throw new Error('Risposta grafica non valida dal modello.');
  }
  let svg = svgMatch[0];

  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object[\s\S]*?<\/object>/gi, '')
    .replace(/<embed[\s\S]*?>/gi, '');

  svg = svg
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(
      /(?:xlink:)?href\s*=\s*(?:"(?:javascript:|https?:|\/\/)[^"]*"|'(?:javascript:|https?:|\/\/)[^']*')/gi,
      ''
    );

  if (!/xmlns=/i.test(svg)) {
    svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  if (!/viewBox=/i.test(svg)) {
    svg = svg.replace(/<svg/i, '<svg viewBox="0 0 512 512"');
  }

  return svg;
}

const STYLE_INSTRUCTIONS: Record<string, string> = {
  'Icona minimal':
    'Stile ICONA MINIMAL: geometria pulita, linee uniformi stroke-width="5", stroke-linecap="round", stroke-linejoin="round", 2-3 colori armoniosi (#1E293B, #2563EB, #0D9488), sfondo bianco #FFFFFF con margini ampi, estetica iconografica moderna ultra leggibile per mappe mentali.',
  'Illustrazione didattica pulita':
    'Stile ILLUSTRAZIONE DIDATTICA PULITA: disegno esplicativo chiaro e ben strutturato con forme morbide, palette educativa equilibrata (#2563EB, #0D9488, #D97706, #0F172A, #F8FAFC), sfumature sottili o campiture nitide, composizione centrata su sfondo bianco #FFFFFF, ideale per appunti e diagrammi.',
  'Schizzo su sfondo bianco':
    'Stile SCHIZZO SU SFONDO BIANCO: stile disegno a penna stilografica/inchiostro su carta bianca (#FFFFFF), tratti espressivi leggermente irregolari in grafite/inchiostro scuro (#1E293B) con leggeri accenti pastello o acquerello (#DBEAFE, #FEF3C7, #CCFBF1) e piccoli tratteggi di ombreggiatura.',
  'Vettoriale piatto':
    'Stile VETTORIALE PIATTO (Flat Vector): forme geometriche piene senza contorni pesanti, colori piatti vivaci e moderni ben bilanciati (#2563EB, #10B981, #F59E0B, #F43F5E, #1E293B), composizione bilanciata centrata su sfondo bianco #FFFFFF, stile editoriale contemporaneo.',
};

const MINDMAP_TREE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING, description: 'Titolo conciso del progetto in italiano' },
    rootText: { type: Type.STRING, description: 'Testo breve del nodo centrale' },
    rootIcon: { type: Type.STRING, description: 'Una singola emoji rappresentativa' },
    rootNotes: { type: Type.STRING, description: 'Sintesi introduttiva in Markdown' },
    branches: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          text: { type: Type.STRING, description: 'Titolo conciso del ramo principale (max 5 parole)' },
          icon: { type: Type.STRING, description: 'Una singola emoji pertinente' },
          notes: { type: Type.STRING, description: 'Breve nota esplicativa in Markdown' },
          children: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                text: { type: Type.STRING, description: 'Sotto-ramo chiaro e sintetico' },
                notes: { type: Type.STRING, description: 'Dettaglio o appunto opzionale in Markdown' },
                children: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      text: { type: Type.STRING, description: 'Dettaglio foglia conciso' },
                      notes: { type: Type.STRING, description: 'Nota opzionale' },
                    },
                    required: ['text'],
                  },
                },
              },
              required: ['text'],
            },
          },
        },
        required: ['text', 'children'],
      },
    },
  },
  required: ['title', 'rootText', 'branches'],
};

const MINDMAP_JSON_FORMAT_HINT = `Restituisci un JSON con questa struttura esatta:
{
  "title": "Titolo progetto",
  "rootText": "Nodo centrale",
  "rootIcon": "💡",
  "rootNotes": "Breve sintesi in Markdown",
  "branches": [
    {
      "text": "Ramo principale",
      "icon": "🎯",
      "notes": "Breve nota",
      "children": [
        {
          "text": "Sotto-ramo",
          "notes": "Dettaglio opzionale",
          "children": [{ "text": "Dettaglio foglia", "notes": "" }]
        }
      ]
    }
  ]
}`;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  // 0. ACTIVE AI PROVIDER STATUS (no secrets exposed)
  app.get('/api/ai/status', (_req, res) => {
    try {
      const textRoutes = getProviderRoutes('text');
      const primaryText = textRoutes[0];
      const visionRoutes = (() => {
        try {
          return getProviderRoutes('vision');
        } catch {
          return [];
        }
      })();
      const primaryVision = visionRoutes[0] ?? null;

      res.json({
        configured: true,
        provider: primaryText.label,
        textModel: primaryText.provider === 'gemini' ? GEMINI_PRIMARY_MODEL : primaryText.textModels[0],
        availableProviders: textRoutes.map((r) => r.label),
        visionProvider: primaryVision ? primaryVision.label : null,
        visionModel: primaryVision
          ? primaryVision.provider === 'gemini'
            ? GEMINI_PRIMARY_MODEL
            : primaryVision.visionModels[0]
          : null,
      });
    } catch {
      res.json({
        configured: false,
        provider: null,
        textModel: null,
        availableProviders: [],
        visionModel: null,
      });
    }
  });

  // 1. INK-TO-TEXT (Handwriting recognition via Zhipu GLM Vision / OpenRouter Qwen-VL / fallback)
  app.post('/api/ink-to-text', async (req, res) => {
    try {
      const { imageBase64 } = req.body as { imageBase64?: string };
      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ error: 'Immagine dei tratti mancante.' });
        return;
      }

      const cleanedBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
      if (cleanedBase64.length < 32) {
        res.status(400).json({ error: 'Immagine non valida.' });
        return;
      }

      const result = await runAiVision({
        imageBase64: cleanedBase64,
        prompt:
          "Trascrivi esattamente il testo scritto a mano (sia in stampatello che in corsivo) in italiano in questa immagine, correggendo eventuali imprecisioni grafiche ma mantenendo intatte le parole dell'autore. Restituisci solo il testo trascritto interamente in MAIUSCOLO.",
      });

      const transcribed = result.text.trim().toLocaleUpperCase('it-IT');
      if (!transcribed) {
        res.status(422).json({
          error: 'Nessun testo leggibile riconosciuto nei tratti selezionati.',
        });
        return;
      }

      res.json({ text: transcribed, model: result.model, provider: result.provider });
    } catch (err) {
      console.error('[API /api/ink-to-text]', err);
      res.status(500).json({
        error: formatUpstreamError(
          err,
          'Errore durante il riconoscimento della scrittura a mano.'
        ),
      });
    }
  });

  const IMAGE_STYLE_PROMPTS: Record<string, string> = {
    'Icona minimal':
      'minimalist flat icon design, clean crisp outlines, balanced modern colors, isolated on pure solid white background, centered composition, sharp graphic design, no text, no labels',
    'Illustrazione didattica pulita':
      'clean educational textbook illustration, clear readable shapes, soft harmonious colors, isolated on pure solid white background, centered composition, studio illustration style, no text, no labels',
    'Schizzo su sfondo bianco':
      'clean black ink pen sketch drawing on pure solid white paper background, expressive fine line art, light hand-drawn shading, centered composition, no text, no labels',
    'Vettoriale piatto':
      'modern flat vector illustration, vibrant balanced colors, clean geometric shapes, isolated on pure solid white background, centered editorial graphic style, no text, no labels',
  };

  // 2. MINI-AI IMAGE GENERATOR FOR WHITEBOARD (Real Diffusion Image via Pollinations.AI + fast prompt translator)
  app.post('/api/generate-image', async (req, res) => {
    try {
      const { prompt, style } = req.body as { prompt?: string; style?: string };
      const cleanPrompt = (prompt ?? '').trim();
      if (!cleanPrompt) {
        res.status(400).json({ error: 'Inserisci una descrizione per generare l’immagine.' });
        return;
      }

      const selectedStyle =
        style && IMAGE_STYLE_PROMPTS[style] ? style : 'Illustrazione didattica pulita';
      const styleSuffix = IMAGE_STYLE_PROMPTS[selectedStyle];

      // Step 1: Translate/refine Italian subject into crisp English visual prompt (best-effort, fast)
      let englishSubject = cleanPrompt;
      try {
        const translated = await runAiText({
          timeoutMs: 7000,
          disableReasoning: true,
          maxTokens: 90,
          systemPrompt:
            'Translate the user subject into a concise, vivid English visual description (5-18 words) suitable for an image generator. Output ONLY the English description, no quotes, no preamble.',
          userPrompt: cleanPrompt,
        });
        const candidate = translated.text.replace(/^["'\s]+|["'\s]+$/g, '').trim();
        if (candidate && candidate.length <= 220) {
          englishSubject = candidate;
        }
      } catch {
        // Fallback silently to original prompt so image generation still proceeds
      }

      // Step 2: Generate a real diffusion image via Pollinations.AI
      const fullPrompt = `${englishSubject}, ${styleSuffix}`;
      const seed = Math.floor(Math.random() * 1_000_000);
      const pollinationsKey = sanitizeKey(process.env.POLLINATIONS_API_KEY);
      const imageUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(fullPrompt)}?width=768&height=768&nologo=true&seed=${seed}`;

      const headers: Record<string, string> = {
        Accept: 'image/jpeg,image/png,image/webp,image/*',
      };
      if (pollinationsKey) {
        headers.Authorization = `Bearer ${pollinationsKey}`;
      }

      const imgResponse = await fetch(imageUrl, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(30000),
      });

      const contentType = (imgResponse.headers.get('content-type') || '').toLowerCase();

      if (!imgResponse.ok || !contentType.startsWith('image/')) {
        const errText = await imgResponse.text().catch(() => '');
        const retryMatch = errText.match(/Retry after\s+(\d+s)/i);
        if (imgResponse.status === 402 || /FREE_LIMIT/i.test(errText)) {
          const waitHint = retryMatch ? ` tra ${retryMatch[1]}` : ' tra qualche secondo';
          res.status(429).json({
            error: `Limite gratuito di generazione immagini raggiunto (1 immagine ogni 45s). Riprova${waitHint}.`,
          });
          return;
        }
        throw new Error(
          formatUpstreamError(
            new Error(errText),
            `Servizio immagini non disponibile (HTTP ${imgResponse.status}).`
          )
        );
      }

      const arrayBuf = await imgResponse.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      if (buffer.length < 2000) {
        throw new Error('Immagine generata incompleta. Riprova tra qualche secondo.');
      }

      const mimeType = contentType.split(';')[0] || 'image/jpeg';
      const imageDataUrl = `data:${mimeType};base64,${buffer.toString('base64')}`;

      res.json({
        imageDataUrl,
        style: selectedStyle,
        model: 'pollinations-diffusion',
        provider: 'Pollinations.AI',
      });
    } catch (err) {
      console.error('[API /api/generate-image]', err);
      res.status(500).json({
        error: formatUpstreamError(err, 'Errore durante la generazione immagine AI.'),
      });
    }
  });

  // 3. AI MIND MAPPING: CONTEXTUAL NODE ACTIONS
  app.post('/api/ai/node-action', async (req, res) => {
    try {
      const {
        action,
        projectTitle,
        nodeText,
        ancestorPath = [],
        existingChildren = [],
        nodeNotes = '',
      } = req.body as {
        action?: 'subbranches' | 'critical_questions' | 'pros_cons' | 'explain_notes';
        projectTitle?: string;
        nodeText?: string;
        ancestorPath?: string[];
        existingChildren?: string[];
        nodeNotes?: string;
      };

      if (!action || !nodeText?.trim()) {
        res.status(400).json({ error: 'Parametri nodo o azione mancanti.' });
        return;
      }

      const contextLines = [
        `Mappa mentale: "${projectTitle || 'Mappa personale'}"`,
        ancestorPath.length > 0 ? `Percorso gerarchico: ${ancestorPath.join(' > ')}` : '',
        `Nodo selezionato: "${nodeText.trim()}"`,
        existingChildren.length > 0
          ? `Rami figli già presenti (non duplicare): ${existingChildren.join(', ')}`
          : '',
        nodeNotes.trim() ? `Note attuali del nodo: ${nodeNotes.slice(0, 600)}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      if (action === 'subbranches') {
        const { data } = await runAiJson<{
          branches: Array<{ text: string; icon?: string; notes?: string }>;
        }>({
          systemPrompt: 'Sei un esperto di Mind Mapping (metodo Tony Buzan / AYOA) in italiano.',
          userPrompt: [
            contextLines,
            'Genera tra 5 e 8 sotto-rami figli altamente pertinenti, concreti e non ridondanti per espandere il nodo selezionato.',
            'Ogni ramo deve avere un titolo breve e incisivo (2-6 parole), una singola emoji coerente e una breve nota esplicativa (1-2 frasi).',
            'Formato JSON richiesto: { "branches": [{ "text": "...", "icon": "📌", "notes": "..." }] }',
          ].join('\n\n'),
          geminiSchema: {
            type: Type.OBJECT,
            properties: {
              branches: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    text: { type: Type.STRING },
                    icon: { type: Type.STRING },
                    notes: { type: Type.STRING },
                  },
                  required: ['text'],
                },
              },
            },
            required: ['branches'],
          },
        });
        res.json({ branches: Array.isArray(data.branches) ? data.branches : [] });
        return;
      }

      if (action === 'critical_questions') {
        const { data } = await runAiJson<{
          questions: Array<{ text: string; notes?: string }>;
        }>({
          systemPrompt:
            'Sei un consulente strategico e facilitatore di pensiero critico in italiano.',
          userPrompt: [
            contextLines,
            'Formula 5 domande critiche profonde e stimolanti che mettano alla prova le ipotesi, individuino punti ciechi o rischi nascosti legati al nodo selezionato.',
            'Ogni domanda deve essere chiara, diretta e accompagnata da una breve nota guida su cosa verificare.',
            'Formato JSON richiesto: { "questions": [{ "text": "...", "notes": "..." }] }',
          ].join('\n\n'),
          geminiSchema: {
            type: Type.OBJECT,
            properties: {
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    text: { type: Type.STRING },
                    notes: { type: Type.STRING },
                  },
                  required: ['text'],
                },
              },
            },
            required: ['questions'],
          },
        });
        res.json({ questions: Array.isArray(data.questions) ? data.questions : [] });
        return;
      }

      if (action === 'pros_cons') {
        const { data } = await runAiJson<{
          pros: Array<{ text: string; notes?: string }>;
          cons: Array<{ text: string; notes?: string }>;
        }>({
          systemPrompt: 'Sei un analista decisionale in italiano.',
          userPrompt: [
            contextLines,
            'Genera un’analisi bilanciata di Pro (3-4 vantaggi concreti) e Contro (3-4 svantaggi, rischi o limiti concreti) per il nodo selezionato.',
            'Titoli sintetici (3-7 parole) e breve nota esplicativa per ciascun punto.',
            'Formato JSON richiesto: { "pros": [{ "text": "...", "notes": "..." }], "cons": [{ "text": "...", "notes": "..." }] }',
          ].join('\n\n'),
          geminiSchema: {
            type: Type.OBJECT,
            properties: {
              pros: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    text: { type: Type.STRING },
                    notes: { type: Type.STRING },
                  },
                  required: ['text'],
                },
              },
              cons: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    text: { type: Type.STRING },
                    notes: { type: Type.STRING },
                  },
                  required: ['text'],
                },
              },
            },
            required: ['pros', 'cons'],
          },
        });
        res.json({
          pros: Array.isArray(data.pros) ? data.pros : [],
          cons: Array.isArray(data.cons) ? data.cons : [],
        });
        return;
      }

      if (action === 'explain_notes') {
        const result = await runAiText({
          systemPrompt: 'Sei un assistente editoriale per mappe mentali in italiano.',
          userPrompt: [
            contextLines,
            'Scrivi una spiegazione chiara, ben strutturata e immediatamente utile da inserire nelle note Markdown del nodo selezionato.',
            'Usa titoli brevi (##), punti elenco e una piccola checklist operativa finale (`- [ ] ...`). Restituisci solo il testo in Markdown, senza blocchi ```.',
          ].join('\n\n'),
        });

        res.json({ markdown: result.text.trim() });
        return;
      }

      res.status(400).json({ error: 'Azione AI non riconosciuta.' });
    } catch (err) {
      console.error('[API /api/ai/node-action]', err);
      res.status(500).json({
        error: formatUpstreamError(err, 'Errore durante l’elaborazione AI del nodo.'),
      });
    }
  });

  // 4. CREATE FULL MIND MAP FROM PROMPT (+ OPTIONAL ATTACHED DOCUMENT)
  app.post('/api/ai/generate-map', async (req, res) => {
    try {
      const { prompt, depth = 'standard', attachment } = req.body as {
        prompt?: string;
        depth?: 'standard' | 'detailed';
        attachment?: UploadedDocumentPayload | null;
      };
      const cleanPrompt = typeof prompt === 'string' ? prompt.trim() : '';
      const hasAttachment = Boolean(attachment && typeof attachment === 'object' && attachment.dataBase64);

      if (!cleanPrompt && !hasAttachment) {
        res.status(400).json({
          error: 'Inserisci un argomento oppure allega un documento per generare la mappa.',
        });
        return;
      }

      const depthInstruction =
        depth === 'detailed'
          ? 'Crea 5-7 rami principali, ciascuno con 3-4 sotto-rami e 1-2 foglie di dettaglio dove utile, compilando note sintetiche in Markdown.'
          : 'Crea 4-5 rami principali bilanciati, ciascuno con 2-3 sotto-rami chiari e operativi, con brevi note esplicative.';

      let parsedAttachment: ParsedAttachmentResult | null = null;
      if (hasAttachment && attachment) {
        try {
          parsedAttachment = await parseAttachedDocument(attachment);
        } catch (parseErr) {
          const msg =
            parseErr instanceof Error
              ? parseErr.message
              : 'Impossibile elaborare il documento allegato.';
          const status = msg.includes('10 MB') ? 413 : 400;
          res.status(status).json({ error: msg });
          return;
        }
      }

      let tree: { rootText?: string; branches?: unknown[] };

      if (parsedAttachment?.kind === 'media') {
        const promptParts = [
          cleanPrompt
            ? `Indicazioni e focus richiesti dall’utente: "${cleanPrompt}"`
            : `Analizza integralmente il documento allegato ("${parsedAttachment.fileName}") e trasformalo in una mappa mentale gerarchica completa.`,
          `File allegato: "${parsedAttachment.fileName}".`,
          depthInstruction,
          'Organizza fedelmente i concetti reali presenti nel documento allegato senza inventare dati assenti. Mantieni i titoli dei nodi brevi e scansionabili (stile mappa mentale) e inserisci dettagli, definizioni o cifre chiave nel campo `notes` (Markdown).',
          MINDMAP_JSON_FORMAT_HINT,
        ];

        const result = await runAiJsonWithMedia<{ rootText?: string; branches?: unknown[] }>({
          systemPrompt:
            'Sei un architetto dell’informazione specializzato in sintesi documentale e mappe mentali in italiano.',
          userPrompt: promptParts.join('\n\n'),
          mimeType: parsedAttachment.mimeType,
          dataBase64: parsedAttachment.dataBase64,
          geminiSchema: MINDMAP_TREE_SCHEMA,
        });
        tree = result.data;
      } else if (parsedAttachment?.kind === 'text') {
        const promptParts = [
          cleanPrompt
            ? `Indicazioni e obiettivo dell’utente: "${cleanPrompt}"`
            : `Trasforma fedelmente il documento allegato ("${parsedAttachment.fileName}") in una mappa mentale gerarchica chiara e ben organizzata.`,
          `Documento di riferimento allegato: "${parsedAttachment.fileName}"${
            parsedAttachment.truncated ? ' (estratto principale)' : ''
          }.`,
          depthInstruction,
          'Regole fondamentali:',
          '- Usa il documento allegato come fonte principale delle informazioni e strutturalo seguendo le indicazioni dell’utente (se presenti).',
          '- Non inventare contenuti estranei al documento; mantieni i titoli dei nodi brevi e scansionabili (stile mappa mentale) e inserisci i passaggi chiave, le cifre e gli approfondimenti nel campo `notes` (in Markdown).',
          MINDMAP_JSON_FORMAT_HINT,
          '--- INIZIO CONTENUTO DOCUMENTO ALLEGATO ---',
          parsedAttachment.text,
          '--- FINE CONTENUTO DOCUMENTO ALLEGATO ---',
        ];

        const result = await runAiJson<{ rootText?: string; branches?: unknown[] }>({
          systemPrompt:
            'Sei un architetto dell’informazione specializzato in sintesi documentale e mappe mentali in italiano.',
          userPrompt: promptParts.join('\n\n'),
          geminiSchema: MINDMAP_TREE_SCHEMA,
        });
        tree = result.data;
      } else {
        const result = await runAiJson<{ rootText?: string; branches?: unknown[] }>({
          systemPrompt:
            'Sei un architetto dell’informazione specializzato in mappe mentali in italiano.',
          userPrompt: [
            `Argomento / Prompt utente: "${cleanPrompt}"`,
            depthInstruction,
            'Mantieni i testi dei nodi brevi e scansionabili (stile mappa mentale), mettendo eventuali spiegazioni estese nel campo `notes`.',
            MINDMAP_JSON_FORMAT_HINT,
          ].join('\n\n'),
          geminiSchema: MINDMAP_TREE_SCHEMA,
        });
        tree = result.data;
      }

      if (!tree.rootText || !Array.isArray(tree.branches)) {
        throw new Error('Struttura mappa non valida restituita dal modello.');
      }

      res.json({ tree });
    } catch (err) {
      console.error('[API /api/ai/generate-map]', err);
      res.status(500).json({
        error: formatUpstreamError(err, 'Errore nella generazione della mappa da prompt.'),
      });
    }
  });

  // 5. IMPORT DOCUMENT (.txt, .md, long text) -> HIERARCHICAL MIND MAP
  app.post('/api/ai/import-document', async (req, res) => {
    try {
      const { title, content } = req.body as { title?: string; content?: string };
      const rawContent = (content ?? '').trim();
      if (rawContent.length < 10) {
        res.status(400).json({
          error: 'Inserisci o carica un documento con almeno 10 caratteri di testo.',
        });
        return;
      }

      const trimmedContent = rawContent.slice(0, 42000);

      const { data: tree } = await runAiJson<{ rootText?: string; branches?: unknown[] }>({
        systemPrompt:
          'Sei un esperto di sintesi documentale e Mind Mapping gerarchico in italiano.',
        userPrompt: [
          title?.trim() ? `Titolo suggerito del documento: "${title.trim()}"` : '',
          'Trasforma fedelmente il documento seguente in una Mappa Mentale gerarchica ben strutturata (radice -> 4-7 rami tematici principali -> sotto-rami -> eventuali dettagli foglia).',
          'Regole fondamentali:',
          '- Non inventare concetti assenti dal testo originale; organizza logicamente i contenuti reali del documento.',
          '- Usa titoli concisi e chiari per i nodi (2-7 parole) e inserisci i passaggi chiave, cifre o dettagli importanti nel campo `notes` (in Markdown) del relativo nodo.',
          MINDMAP_JSON_FORMAT_HINT,
          '--- INIZIO DOCUMENTO ---',
          trimmedContent,
          '--- FINE DOCUMENTO ---',
        ]
          .filter(Boolean)
          .join('\n\n'),
        geminiSchema: MINDMAP_TREE_SCHEMA,
      });

      if (!tree.rootText || !Array.isArray(tree.branches)) {
        throw new Error('Impossibile estrarre una struttura gerarchica valida dal documento.');
      }

      res.json({ tree });
    } catch (err) {
      console.error('[API /api/ai/import-document]', err);
      res.status(500).json({
        error: formatUpstreamError(
          err,
          'Errore durante la conversione del documento in mappa mentale.'
        ),
      });
    }
  });

  // 6. PDF OCR + AUTOMATIC QUESTION / FORM FIELD / SIGNATURE SPOT DETECTION
  const PDF_OCR_FORM_SCHEMA = {
    type: Type.OBJECT,
    properties: {
      extractedText: {
        type: Type.STRING,
        description: 'Trascrizione OCR completa e fedele del testo presente nella pagina PDF',
      },
      fields: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            label: {
              type: Type.STRING,
              description: 'Etichetta breve o titolo della domanda/campo (es. Nome e Cognome, Domanda 1, Data, Firma)',
            },
            questionContext: {
              type: Type.STRING,
              description: 'Testo completo della domanda o richiesta associata al campo',
            },
            kind: {
              type: Type.STRING,
              description: 'Uno tra: text, checkbox, date, signature',
            },
            box: {
              type: Type.ARRAY,
              items: { type: Type.NUMBER },
              description: 'Coordinate normalizzate [ymin, xmin, ymax, xmax] da 0 a 1000 dello SPAZIO VUOTO dove scrivere, spuntare o firmare',
            },
          },
          required: ['label', 'kind', 'box'],
        },
      },
    },
    required: ['extractedText', 'fields'],
  };

  app.post('/api/ai/pdf-ocr-form', async (req, res) => {
    try {
      const { imageBase64, pageNumber = 1, pageTextHint = '' } = req.body as {
        imageBase64?: string;
        pageNumber?: number;
        pageTextHint?: string;
      };

      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ error: 'Immagine della pagina PDF mancante.' });
        return;
      }

      const mimeMatch = imageBase64.match(/^data:(image\/(?:png|jpeg|webp));base64,/i);
      const mimeType = mimeMatch ? mimeMatch[1].toLowerCase() : 'image/png';
      const cleanedBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '').replace(/\s+/g, '');

      if (cleanedBase64.length < 100) {
        res.status(400).json({ error: 'Immagine della pagina PDF non valida.' });
        return;
      }

      const safeHint = typeof pageTextHint === 'string' ? pageTextHint.trim().slice(0, 6000) : '';

      const userPrompt = [
        `Analizza questa pagina PDF (Pagina ${Number(pageNumber) || 1}) con OCR ad alta precisione.`,
        '1. Trascrivi fedelmente tutto il testo leggibile della pagina nel campo `extractedText`.',
        '2. Individua TUTTE le domande da compilare, campi modulo (righe vuote, puntini `.....`, riquadri bianchi), caselle di controllo (`checkbox`), spazi per la `date` (data/luogo) e spazi per la `signature` (firma).',
        '3. Per ciascun campo, restituisci le coordinate `box: [ymin, xmin, ymax, xmax]` su scala 0..1000 (0 = bordo superiore/sinistro, 1000 = bordo inferiore/destro) che inquadrano ESATTAMENTE lo spazio libero in cui inserire la risposta, la spunta o la firma (senza sovrapporsi al testo stampato della domanda).',
        '   - Se la domanda ha una riga vuota sotto, posiziona il box su quella riga vuota.',
        '   - Se la domanda ha puntini o spazio vuoto a destra dell’etichetta, posiziona il box esattamente a destra dell’etichetta.',
        '   - Per checkbox, inquadra il quadratino della casella.',
        '   - Per firma, inquadra l’area di firma sopra/sotto la dicitura Firma.',
        'Restituisci JSON rigoroso con schema: { "extractedText": "...", "fields": [{ "label": "...", "questionContext": "...", "kind": "text|checkbox|date|signature", "box": [ymin, xmin, ymax, xmax] }] }.',
        safeHint
          ? `Testo nativo estratto come supporto (verifica comunque visivamente con OCR):\n${safeHint}`
          : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const result = await runAiJsonWithMedia<{
        extractedText?: string;
        fields?: Array<{
          label?: string;
          questionContext?: string;
          kind?: string;
          box?: number[];
        }>;
      }>({
        systemPrompt:
          'Sei un motore OCR e di analisi documentale di precisione per moduli PDF, questionari, contratti e schede di compilazione in italiano.',
        userPrompt,
        mimeType,
        dataBase64: cleanedBase64,
        geminiSchema: PDF_OCR_FORM_SCHEMA,
      });

      const validKinds = new Set(['text', 'checkbox', 'date', 'signature']);
      const rawFields = Array.isArray(result.data?.fields) ? result.data.fields : [];
      const normalizedFields = rawFields
        .slice(0, 60)
        .map((f, idx) => {
          const kind =
            typeof f.kind === 'string' && validKinds.has(f.kind.toLowerCase())
              ? (f.kind.toLowerCase() as 'text' | 'checkbox' | 'date' | 'signature')
              : 'text';
          const rawBox = Array.isArray(f.box) && f.box.length === 4 ? f.box.map(Number) : null;
          let ymin = rawBox && Number.isFinite(rawBox[0]) ? rawBox[0] : 120 + idx * 55;
          let xmin = rawBox && Number.isFinite(rawBox[1]) ? rawBox[1] : 100;
          let ymax = rawBox && Number.isFinite(rawBox[2]) ? rawBox[2] : ymin + 42;
          let xmax = rawBox && Number.isFinite(rawBox[3]) ? rawBox[3] : xmin + 360;

          // Handle models that occasionally output 0..1 floats instead of 0..1000
          if (Math.max(ymin, xmin, ymax, xmax) <= 1.05 && Math.min(ymin, xmin, ymax, xmax) >= 0) {
            ymin *= 1000;
            xmin *= 1000;
            ymax *= 1000;
            xmax *= 1000;
          }

          ymin = Math.max(0, Math.min(970, ymin));
          xmin = Math.max(0, Math.min(960, xmin));
          ymax = Math.max(ymin + (kind === 'checkbox' ? 18 : 24), Math.min(995, ymax));
          xmax = Math.max(xmin + (kind === 'checkbox' ? 22 : 80), Math.min(995, xmax));

          return {
            label:
              typeof f.label === 'string' && f.label.trim()
                ? f.label.trim().slice(0, 120)
                : `Campo ${idx + 1}`,
            questionContext:
              typeof f.questionContext === 'string'
                ? f.questionContext.trim().slice(0, 400)
                : '',
            kind,
            xPct: Number((xmin / 10).toFixed(2)),
            yPct: Number((ymin / 10).toFixed(2)),
            wPct: Number(((xmax - xmin) / 10).toFixed(2)),
            hPct: Number(((ymax - ymin) / 10).toFixed(2)),
          };
        });

      res.json({
        extractedText:
          typeof result.data?.extractedText === 'string'
            ? result.data.extractedText.trim()
            : safeHint,
        fields: normalizedFields,
        model: result.model,
        provider: result.provider,
      });
    } catch (err) {
      console.error('[API /api/ai/pdf-ocr-form]', err);
      res.status(500).json({
        error: formatUpstreamError(
          err,
          'Errore durante l’analisi OCR della pagina PDF.'
        ),
      });
    }
  });

  // 7. AI HELPER TO DRAFT AN ANSWER FOR AN OCR-DETECTED PDF QUESTION
  app.post('/api/ai/pdf-answer-question', async (req, res) => {
    try {
      const { question, context = '', pageOcrText = '', userHint = '' } = req.body as {
        question?: string;
        context?: string;
        pageOcrText?: string;
        userHint?: string;
      };
      const cleanQuestion = typeof question === 'string' ? question.trim() : '';
      if (!cleanQuestion) {
        res.status(400).json({ error: 'Domanda mancante.' });
        return;
      }

      const result = await runAiText({
        systemPrompt:
          'Sei un assistente preciso per la compilazione di moduli, domande e questionari in italiano. Restituisci SOLO il testo pulito della risposta pronta da inserire nel campo del modulo, senza virgolette, senza premesse e in forma chiara e concisa.',
        userPrompt: [
          `Campo / Domanda da compilare: "${cleanQuestion}"`,
          context.trim() ? `Contesto della domanda nel modulo: "${context.trim().slice(0, 500)}"` : '',
          userHint.trim() ? `Indicazione dell’utente: "${userHint.trim().slice(0, 500)}"` : '',
          pageOcrText.trim()
            ? `Estratto OCR della pagina per contesto:\n${pageOcrText.trim().slice(0, 3500)}`
            : '',
          'Scrivi una risposta chiara, corretta e concisa adatta a entrare nello spazio del modulo PDF.',
        ]
          .filter(Boolean)
          .join('\n\n'),
        maxTokens: 280,
      });

      res.json({ answer: result.text.trim(), model: result.model, provider: result.provider });
    } catch (err) {
      console.error('[API /api/ai/pdf-answer-question]', err);
      res.status(500).json({
        error: formatUpstreamError(err, 'Errore durante la formulazione della risposta AI.'),
      });
    }
  });

  // Serve PDF.js worker directly with application/javascript MIME type so Vite never rewrites it with ?import
  app.get('/pdf.worker.min.js', (_req, res) => {
    res.type('application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(path.resolve(__dirname, 'public', 'pdf.worker.min.js'));
  });

  // Mount Vite dev middleware in development, or static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Synapsi server in ascolto su http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Errore avvio server:', err);
  process.exit(1);
});
