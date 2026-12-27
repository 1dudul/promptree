import { compatibleModel, officialDeepSeek } from './providers.js';
import type { MapSource } from './types.js';
import type {
  ChatMessage,
  HttpProxyRequest,
  LlmTransport,
  ModelConfig,
  StreamHandlers,
} from './types.js';
import {
  CHILDREN_JSON_DELIMITER,
  THINKING_DELIMITER,
  TREE_JSON_DELIMITER,
} from './parser.js';

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export function createBrowserFetchTransport(): LlmTransport {
  return {
    async requestJson(req: HttpProxyRequest, signal?: AbortSignal) {
      const res = await fetch(req.url, {
        method: req.method,
        headers: req.headers,
        body: req.body,
        signal,
      });
      const text = await res.text();
      return { status: res.status, text };
    },
    async requestStream(
      req: HttpProxyRequest,
      onDataLine: (line: string) => void,
      signal?: AbortSignal
    ) {
      const res = await fetch(req.url, {
        method: req.method,
        headers: req.headers,
        body: req.body,
        signal,
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => res.statusText);
        throw new Error(`HTTP ${res.status}: ${errText.slice(0, 400)}`);
      }

      if (!res.body) {
        throw new Error('响应流为空');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          onDataLine(line);
        }
      }
      if (buffer.trim()) {
        onDataLine(buffer);
      }
    },
  };
}

function buildProviderRequest(
  config: ModelConfig,
  messages: ChatMessage[],
  stream: boolean,
  jsonObject = false
): HttpProxyRequest {
  const baseUrl = normalizeBaseUrl(config.baseUrl);

  if (config.protocol === 'anthropic') {
    const systemText = messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n');
    const nonSystem = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role, content: m.content }));

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'anthropic-version': '2023-06-01',
    };
    if (config.apiKey.trim()) {
      headers['x-api-key'] = config.apiKey.trim();
    }

    return {
      url: `${baseUrl}/messages`,
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: config.model.trim(),
        max_tokens: config.maxTokens || 16384,
        temperature: config.temperature,
        system: systemText || undefined,
        messages: nonSystem,
        stream,
      }),
    };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (config.apiKey.trim()) {
    headers['Authorization'] = `Bearer ${config.apiKey.trim()}`;
  }

  return {
    url: `${baseUrl}/chat/completions`,
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: compatibleModel(config),
      messages,
      response_format: jsonObject && officialDeepSeek(config) ? { type: 'json_object' } : undefined,
      thinking: officialDeepSeek(config) && compatibleModel(config) === 'deepseek-flash'
        ? {type:'disabled'} : undefined,
      temperature: config.temperature,
      max_tokens: config.maxTokens || 16384,
      stream,
    }),
  };
}

function extractTextFromJsonResponse(
  protocol: ModelConfig['protocol'],
  rawText: string
): string {
  const data = JSON.parse(rawText) as Record<string, unknown>;
  if (protocol === 'anthropic') {
    const content = Array.isArray(data.content) ? data.content : [];
    return content
      .map((block) => {
        const b = block as Record<string, unknown>;
        return typeof b.text === 'string' ? b.text : '';
      })
      .join('');
  }
  const choices = Array.isArray(data.choices) ? data.choices : [];
  const first = choices[0] as Record<string, unknown> | undefined;
  const msg = first?.message as Record<string, unknown> | undefined;
  return typeof msg?.content === 'string' ? msg.content : '';
}

function extractDeltaFromSseLine(
  protocol: ModelConfig['protocol'],
  line: string,
  finish?: (reason:string) => void
): string | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('data:') && !trimmed.startsWith('{')) return null;
  const payload = trimmed.startsWith('{') ? trimmed : trimmed.slice(5).trim();
  if (!payload || payload === '[DONE]') return null;

  try {
    const data = JSON.parse(payload) as Record<string, unknown>;
    if (data.error || data.type === 'error') throw Error('Stream error · 上游接口返回错误，请检查模型服务');
    if (protocol === 'anthropic') {
      if (data.type === 'message_delta') {
        const reason = (data.delta as {stop_reason?:string})?.stop_reason;
        if (reason) finish?.(reason);
      }
      if (data.type === 'content_block_delta') {
        const delta = data.delta as Record<string, unknown> | undefined;
        if (delta?.type === 'text_delta' && typeof delta.text === 'string') {
          return delta.text;
        }
      }
      return null;
    }

    const choices = Array.isArray(data.choices) ? data.choices : [];
    const first = choices[0] as Record<string, unknown> | undefined;
    if (typeof first?.finish_reason === 'string') finish?.(first.finish_reason);
    const delta = (first?.delta ?? first?.message) as Record<string, unknown> | undefined;
    if (typeof delta?.content === 'string') {
      return delta.content;
    }
    return null;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return null;
  }
}

export class LlmClient {
  constructor(private transport: LlmTransport = createBrowserFetchTransport()) {}

  setTransport(transport: LlmTransport) {
    this.transport = transport;
  }

  async search(config: ModelConfig, query: string, signal?: AbortSignal): Promise<MapSource[]> {
    if (!officialDeepSeek(config) || !config.apiKey.trim()) throw Error('DeepSeek API required · 需要 DeepSeek 官方接口');
    if (!query.trim() || query.length > 300) throw Error('Search query must be 1–300 characters · 检索词需为 1 至 300 字符');
    signal?.throwIfAborted();
    const {status,text} = await this.transport.requestJson({
      url:'https://api.deepseek.com/tools/search',method:'POST',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+config.apiKey.trim()},
      body:JSON.stringify({query:query.trim(),count:6}),
    },signal);
    signal?.throwIfAborted();
    if (status !== 200) throw Error('Search HTTP ' + status);
    const results: unknown = JSON.parse(text)?.results;
    if (!Array.isArray(results)) throw Error('Invalid search response');
    const sources: MapSource[] = [];
    for (const r of results) {
      if (typeof r?.url !== 'string' || typeof r.summary !== 'string' || !r.summary.trim()) continue;
      try {
        const url = new URL(r.url);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) continue;
        sources.push({title:String(r.title || url.hostname).slice(0,130),url:url.href,text:r.summary.trim().slice(0,1600)});
      } catch { continue; }
      if (sources.length >= 6) break;
    }
    return sources;
  }

  async complete(
    config: ModelConfig,
    messages: ChatMessage[],
    signal?: AbortSignal
  ): Promise<string> {
    const req = buildProviderRequest(config, messages, false);
    const { status, text } = await this.transport.requestJson(req, signal);
    if (status < 200 || status >= 300) {
      throw new Error(`API 请求失败 (HTTP ${status}): ${text.slice(0, 400)}`);
    }
    return extractTextFromJsonResponse(config.protocol, text);
  }

  async stream(
    config: ModelConfig,
    messages: ChatMessage[],
    handlers: StreamHandlers
  ): Promise<string> {
    const req = buildProviderRequest(config, messages, true, handlers.jsonObject);
    let fullText = '';
    let streamError: Error | undefined;

    try {
      handlers.signal?.throwIfAborted();
      await this.transport.requestStream(
        req,
        (line) => {
          // Desktop IPC callbacks run outside the request promise.
          if (streamError || handlers.signal?.aborted) return;
          try {
            const delta = extractDeltaFromSseLine(config.protocol, line, handlers.onFinishReason);
            if (delta) {
              fullText += delta;
              handlers.onChunk(delta);
            }
          } catch (error) {
            streamError = error instanceof Error ? error : new Error(String(error));
          }
        },
        handlers.signal
      );
      handlers.signal?.throwIfAborted();
      if (streamError) throw streamError;
      handlers.onDone?.(fullText);
      return fullText;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      handlers.onError?.(error);
      throw error;
    }
  }

  async testConnection(
    config: ModelConfig
  ): Promise<{ ok: boolean; latencyMs: number; message: string }> {
    const start = Date.now();
    try {
      const text = await this.complete(
        { ...config, maxTokens: 32, temperature: 0 },
        [{ role: 'user', content: 'Reply with OK only.' }]
      );
      return {
        ok: true,
        latencyMs: Date.now() - start,
        message: `连接成功（${text.trim().slice(0, 24) || 'OK'}）`,
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        message: err instanceof Error ? err.message : String(err),
      };
    }
  }
}

export { THINKING_DELIMITER, TREE_JSON_DELIMITER, CHILDREN_JSON_DELIMITER };
