// Runs the MCP server over standard input and output.
//   node dist/server.js [--file model.json] [--port 4517] [--no-bridge]
import { readFile } from 'node:fs/promises';
import { deflateRawSync } from 'node:zlib';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createPakoDeflater } from '@trymesh/deflate-pako';
import { type Deflater, createEngine } from '@trymesh/engine';
import { createManifoldKernel } from '@trymesh/kernel-manifold';
import { createPlanegcsSolver } from '@trymesh/solver-planegcs';
import { type BridgeFailure, DEFAULT_BRIDGE_PORT, bridgeHolder } from './bridge';
import { serverView } from './picture/server-view';
import { createTrymeshServer } from './server';

// Standard output belongs to the protocol; messages for a person go to standard error.
const log = (message: string) => process.stderr.write(`trymesh-mcp: ${message}\n`);
const fail = (message: string, usage = true): never => {
  log(message);
  if (usage) log('usage: node server.js [--file model.json] [--port 4517] [--no-bridge]');
  process.exit(2);
};

// Options: `--name value` or `--name=value`; an unknown option is an error.
const options: { file?: string; port?: string; bridge: boolean } = { bridge: true };
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  const [name, inline] = args[i].split(/=(.*)/s, 2) as [string, string | undefined];
  const value = (): string => {
    const next = inline ?? args[++i];
    if (next === undefined || (inline === undefined && next.startsWith('--'))) fail(`the option ${name} needs a value`);
    return next;
  };
  if (name === '--file') options.file = value();
  else if (name === '--port') options.port = value();
  else if (name === '--no-bridge' && inline === undefined) options.bridge = false;
  else fail(`unknown option ${args[i]}`);
}
const portText = options.port ?? process.env.TRYMESH_BRIDGE_PORT ?? String(DEFAULT_BRIDGE_PORT);
const port = /^\d+$/.test(portText) ? Number(portText) : NaN;
if (!(port >= 0 && port <= 65535)) fail(`port "${portText}" is not a number from 0 to 65535`);

// The compressor of the engine (D54: the 3MF), which keeps the same stream wherever it runs.
const deflater = createPakoDeflater();
const engine = createEngine({ solver: await createPlanegcsSolver(), kernel: await createManifoldKernel(), deflater });
// The compressor of the PNG of a picture the server draws without the app (D81): Node's own zlib,
// for the picture only. Its stream may differ between versions of Node, so it is never given to
// the engine, whose 3MF stays byte for byte the same. (Whether the picture takes `deflater`
// instead is the owner's question of D81, open: the change is this argument of `serverView`.)
const pictureDeflater: Deflater = { deflate: (bytes) => deflateRawSync(bytes, { level: 6 }) };

if (options.file !== undefined) {
  let json: string;
  try {
    json = (await readFile(options.file, 'utf8')).replace(/^\uFEFF/, '');
  } catch (error) {
    json = fail(`the file ${options.file} cannot be read: ${error instanceof Error ? error.message : String(error)}`, false);
  }
  const result = engine.load(json);
  if (!result.ok) fail(`the file ${options.file} cannot be loaded: ${result.error.message}`, false);
}

// The bridge: opened at the start; when another server holds the port, again only when
// session_status is asked to (D73). The holder closes whichever it opened at the end.
const holder = bridgeHolder(port, (bridge) => log(`the bridge for the app listens on http://127.0.0.1:${bridge.port}`));
let failure: BridgeFailure | undefined;
if (options.bridge) {
  const opened = await holder.open();
  if ('failure' in opened) {
    // another MCP server holds the port: this one works on its own document
    failure = opened.failure;
    log(`the bridge cannot be opened on the port ${port} (${failure.code ?? failure.message}); the server works on its own document (session_status with openBridge: true tries the port again)`);
  }
}

const server = createTrymeshServer({ engine, view: serverView({ deflater: pictureDeflater }), bridge: holder.current(), file: options.file, ...(options.bridge ? { bridgeFailure: failure, reopenBridge: () => holder.open() } : {}) });
await server.connect(new StdioServerTransport());
log('ready');

// The end: a signal, or the client closed the input. Without this the bridge would keep the process and the
// port alive and the app would connect to a server nobody talks to any more.
let closing = false;
const shutdown = () => {
  if (closing) return;
  closing = true;
  void Promise.allSettled([holder.close(), server.close()]).finally(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.stdin.on('end', shutdown);
process.stdin.on('close', shutdown);
