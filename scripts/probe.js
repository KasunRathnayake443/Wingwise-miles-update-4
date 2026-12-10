// Prints what each live source exposes and returns, to tune the adapters.
// Usage: npm run probe -- LHR JFK 2026-12-12

import { McpClient, toolText } from '../lib/mcp-client.js';
import { mapArgs, parseToolResult } from '../lib/providers/mcp-flights.js';

const [origin = 'LHR', destination = 'JFK', date = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10)] = process.argv.slice(2);
const q = { origin, destination, date, adults: 1, cabin: 'economy', currency: 'USD' };

const targets = [
  ['lastminute.com', process.env.LASTMINUTE_MCP_URL || 'https://mcp.lastminute.com/mcp'],
  ['Expedia', process.env.EXPEDIA_MCP_URL || 'https://www.expedia.com/mcp'],
];

for (const [label, url] of targets) {
  console.log(`\n==================== ${label} (${url})`);
  try {
    const c = new McpClient(url);
    const tools = await c.listTools();
    console.log('Tools:', tools.map((t) => t.name).join(', '));
    const tool = tools.find((t) => t.name === 'search_flights') || tools.find((t) => /flight/i.test(t.name));
    if (!tool) continue;
    console.log('Input schema:', JSON.stringify(tool.inputSchema, null, 2));
    const { args, unmapped } = mapArgs(tool.inputSchema, q);
    console.log('Mapped args:', args, unmapped.length ? `UNMAPPED REQUIRED: ${unmapped}` : '');
    const result = await c.callTool(tool.name, args);
    console.log('structuredContent?', Boolean(result.structuredContent));
    console.log('Text (first 1500 chars):\n', toolText(result).slice(0, 1500));
    const offers = parseToolResult(result, { source: label, q });
    console.log(`Parsed ${offers.length} offers. First:`, JSON.stringify(offers[0], null, 2));
  } catch (err) {
    console.log('FAILED:', err.message);
  }
}
