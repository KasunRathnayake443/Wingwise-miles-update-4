// Minimal MCP client over Streamable HTTP, built on Node's global fetch.
// Supports: initialize -> notifications/initialized -> tools/list -> tools/call.
// Handles both plain JSON responses and SSE (text/event-stream) responses.

const PROTOCOL_VERSION = '2025-06-18';

export class McpClient {
  constructor(url, { name = 'wingwise', timeoutMs = 25000, headers = {} } = {}) {
    this.url = url;
    this.name = name;
    this.timeoutMs = timeoutMs;
    this.extraHeaders = headers;
    this.sessionId = null;
    this.protocolVersion = PROTOCOL_VERSION;
    this.nextId = 1;
    this.ready = null;
    this.tools = null;
  }

  async #post(body, { expectResponse = true } = {}) {
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'User-Agent': 'Wingwise-Prototype/0.1',
      ...this.extraHeaders,
    };
    if (this.sessionId) headers['Mcp-Session-Id'] = this.sessionId;
    if (this.ready) headers['MCP-Protocol-Version'] = this.protocolVersion;

    const res = await fetch(this.url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    const sid = res.headers.get('mcp-session-id');
    if (sid) this.sessionId = sid;

    if (!expectResponse) return null;
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new McpError(`HTTP ${res.status} from ${this.url}: ${text.slice(0, 200)}`, res.status);
    }

    const type = res.headers.get('content-type') || '';
    const raw = await res.text();
    const message = type.includes('text/event-stream') ? pickSseMessage(raw, body.id) : JSON.parse(raw);
    if (!message) throw new McpError(`No JSON-RPC response for id ${body.id}`);
    if (message.error) throw new McpError(message.error.message || 'MCP error', message.error.code);
    return message.result;
  }

  async connect() {
    if (!this.ready) {
      this.ready = (async () => {
        const result = await this.#post({
          jsonrpc: '2.0',
          id: this.nextId++,
          method: 'initialize',
          params: {
            protocolVersion: PROTOCOL_VERSION,
            capabilities: {},
            clientInfo: { name: this.name, version: '0.1.0' },
          },
        });
        if (result?.protocolVersion) this.protocolVersion = result.protocolVersion;
        await this.#post({ jsonrpc: '2.0', method: 'notifications/initialized' }, { expectResponse: false });
        return result;
      })().catch((err) => {
        this.ready = null; // allow a retry on the next request
        throw err;
      });
    }
    return this.ready;
  }

  async listTools() {
    await this.connect();
    if (!this.tools) {
      const result = await this.#post({ jsonrpc: '2.0', id: this.nextId++, method: 'tools/list', params: {} });
      this.tools = result?.tools || [];
    }
    return this.tools;
  }

  async callTool(name, args) {
    await this.connect();
    const result = await this.#post({
      jsonrpc: '2.0',
      id: this.nextId++,
      method: 'tools/call',
      params: { name, arguments: args },
    });
    if (result?.isError) {
      throw new McpError(`Tool ${name} returned an error: ${toolText(result).slice(0, 300)}`);
    }
    return result;
  }
}

export class McpError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'McpError';
    this.code = code;
  }
}

// Pull the JSON-RPC message with the matching id out of an SSE body.
export function pickSseMessage(raw, id) {
  const events = raw.split(/\r?\n\r?\n/);
  let fallback = null;
  for (const evt of events) {
    const data = evt
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trimStart())
      .join('\n');
    if (!data) continue;
    try {
      const msg = JSON.parse(data);
      if (msg.id === id) return msg;
      if (msg.result || msg.error) fallback = msg;
    } catch {
      /* ignore keep-alives and partial events */
    }
  }
  return fallback;
}

// Concatenate all text content blocks from a tool result.
export function toolText(result) {
  return (result?.content || [])
    .filter((c) => c.type === 'text' && typeof c.text === 'string')
    .map((c) => c.text)
    .join('\n');
}
