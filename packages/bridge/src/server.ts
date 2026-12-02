import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { resolve } from 'node:path';
import { AgyAcpClient } from './acpClient.js';
import {
	AgyRunner,
	formatPromptFromRequest,
	getCuratedFallbackModels,
	MAX_HEADLESS_PROMPT_CHARS_WIN32,
	resolveValidatedCwd,
} from './agyRunner.js';
import { BridgeError } from './errors.js';
import { redactSecrets } from './redact.js';
import type {
	BridgeChatRequest,
	BridgeHealthStatus,
	BridgeMessage,
	BridgeModelDescriptor,
	BridgeTransportMode,
} from './types.js';

export interface BridgeServerOptions {
	host?: string;
	port?: number;
	authToken?: string;
	allowUnauthenticated?: boolean;
	allowCustomCwd?: boolean;
	transport?: BridgeTransportMode;
	cliPath?: string;
	defaultCwd?: string;
	maxBodyBytes?: number;
	runner?: AgyRunner;
	acpClient?: AgyAcpClient;
}

export function isLoopbackHost(host: string): boolean {
	const normalized = host.trim().toLowerCase();
	return normalized === '127.0.0.1' || normalized === '::1' || normalized === 'localhost';
}

const DEFAULT_MAX_BODY_BYTES = 5 * 1024 * 1024;
const BRIDGE_VERSION = '0.1.0';

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
	const body = JSON.stringify(payload);
	res.writeHead(status, {
		'Content-Type': 'application/json; charset=utf-8',
		'Cache-Control': 'no-store',
	});
	res.end(body);
}

function sendSseEvent(res: ServerResponse, data: unknown): void {
	res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function verifyBearerToken(req: IncomingMessage, expectedToken?: string): boolean {
	if (!expectedToken) return false;
	const header = req.headers.authorization;
	if (!header || !header.startsWith('Bearer ')) return false;
	const provided = header.slice('Bearer '.length);
	const expectedBuf = Buffer.from(expectedToken, 'utf8');
	const providedBuf = Buffer.from(provided, 'utf8');
	if (expectedBuf.length !== providedBuf.length) return false;
	return timingSafeEqual(expectedBuf, providedBuf);
}

function hasJsonContentType(req: IncomingMessage): boolean {
	const raw = req.headers['content-type'];
	if (typeof raw !== 'string') return false;
	const mediaType = raw.split(';')[0]?.trim().toLowerCase();
	return mediaType === 'application/json';
}

async function readJsonBody(req: IncomingMessage, maxBytes: number): Promise<unknown> {
	const chunks: Buffer[] = [];
	let total = 0;
	for await (const chunk of req) {
		const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
		total += buf.length;
		if (total > maxBytes) {
			throw new BridgeError('CONTEXT_LENGTH_EXCEEDED', `Request body exceeded ${maxBytes} bytes`, 413);
		}
		chunks.push(buf);
	}
	const text = Buffer.concat(chunks).toString('utf8').trim();
	if (!text) {
		throw new BridgeError('BAD_REQUEST', 'Request body is required', 400);
	}
	try {
		return JSON.parse(text);
	} catch {
		throw new BridgeError('BAD_REQUEST', 'Request body must be valid JSON', 400);
	}
}

function validateChatRequest(raw: unknown): BridgeChatRequest {
	if (!raw || typeof raw !== 'object') {
		throw new BridgeError('BAD_REQUEST', 'Request payload must be a JSON object', 400);
	}
	const body = raw as Record<string, unknown>;
	const model = typeof body.model === 'string' ? body.model.trim() : '';
	if (!model) {
		throw new BridgeError('BAD_REQUEST', 'Field "model" is required', 400);
	}
	if (!Array.isArray(body.messages) || body.messages.length === 0) {
		throw new BridgeError('BAD_REQUEST', 'Field "messages" must be a non-empty array', 400);
	}

	const messages: BridgeMessage[] = body.messages.map((item, idx) => {
		if (!item || typeof item !== 'object') {
			throw new BridgeError('BAD_REQUEST', `messages[${idx}] must be an object`, 400);
		}
		const msg = item as Record<string, unknown>;
		const role = msg.role;
		if (role !== 'system' && role !== 'user' && role !== 'assistant' && role !== 'tool') {
			throw new BridgeError('BAD_REQUEST', `messages[${idx}].role is invalid`, 400);
		}
		if (typeof msg.content !== 'string') {
			throw new BridgeError('BAD_REQUEST', `messages[${idx}].content must be a string`, 400);
		}
		return { role, content: msg.content };
	});

	const effort = body.reasoningEffort;
	if (
		effort !== undefined &&
		effort !== 'low' &&
		effort !== 'medium' &&
		effort !== 'high' &&
		effort !== 'xhigh' &&
		effort !== 'max'
	) {
		throw new BridgeError('BAD_REQUEST', 'Invalid "reasoningEffort" value', 400);
	}

	return {
		model,
		messages,
		systemInstruction: typeof body.systemInstruction === 'string' ? body.systemInstruction : undefined,
		reasoningEffort: effort,
		stream: body.stream === true,
		timeoutMs: typeof body.timeoutMs === 'number' && body.timeoutMs > 0 ? body.timeoutMs : undefined,
		cwd: typeof body.cwd === 'string' && body.cwd.trim() ? body.cwd.trim() : undefined,
	};
}

export class AntigravityBridgeServer {
	readonly host: string;
	readonly port: number;
	readonly transport: BridgeTransportMode;
	readonly authToken?: string;
	readonly autoGeneratedToken: boolean;
	readonly defaultCwd: string;
	private readonly allowUnauthenticated: boolean;
	private readonly allowCustomCwd: boolean;
	private readonly maxBodyBytes: number;
	private readonly runner: AgyRunner;
	private readonly acpClient: AcpClient;
	private server: Server | null = null;

	constructor(options: BridgeServerOptions = {}) {
		this.host = options.host ?? '127.0.0.1';
		this.port = options.port ?? 17420;
		this.allowUnauthenticated = options.allowUnauthenticated === true;
		this.allowCustomCwd = options.allowCustomCwd === true;
		if (this.allowUnauthenticated && !isLoopbackHost(this.host)) {
			throw new BridgeError(
				'BAD_REQUEST',
				'Unauthenticated bridge mode is only allowed on loopback hosts (127.0.0.1, ::1, localhost).',
				400,
			);
		}
		if (this.allowUnauthenticated) {
			this.authToken = options.authToken?.trim() || undefined;
			this.autoGeneratedToken = false;
		} else if (options.authToken?.trim()) {
			this.authToken = options.authToken.trim();
			this.autoGeneratedToken = false;
		} else {
			this.authToken = randomBytes(24).toString('hex');
			this.autoGeneratedToken = true;
		}
		this.transport = options.transport ?? 'headless';
		this.maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
		this.defaultCwd = options.defaultCwd
			? resolveValidatedCwd(undefined, options.defaultCwd, true)
			: resolve(process.cwd());
		this.runner =
			options.runner ??
			new AgyRunner({
				cliPath: options.cliPath,
				defaultCwd: this.defaultCwd,
				allowCustomCwd: this.allowCustomCwd,
			});
		this.acpClient =
			options.acpClient ??
			new AgyAcpClient({
				cliPath: options.cliPath,
				defaultCwd: this.defaultCwd,
				allowCustomCwd: this.allowCustomCwd,
			});
	}

	private async handleHealth(res: ServerResponse): Promise<void> {
		let cliAvailable = false;
		let cliVersion: string | undefined;
		let authenticated = false;
		let authMessage: string | undefined;
		let discoveredModelCount = 0;

		try {
			cliVersion = await this.runner.checkVersion();
			cliAvailable = true;
			const models = await this.runner.listModels(false);
			discoveredModelCount = models.length;
			authenticated = true;
		} catch (err) {
			const bridgeErr = err instanceof BridgeError ? err : new BridgeError('BRIDGE_ERROR', String(err), 500);
			if (bridgeErr.code !== 'CLI_NOT_FOUND') {
				cliAvailable = true;
			}
			authMessage = bridgeErr.message;
		}

		const payload: BridgeHealthStatus = {
			status: cliAvailable && authenticated ? 'ok' : 'degraded',
			bridgeVersion: BRIDGE_VERSION,
			transport: this.transport,
			cliAvailable,
			...(cliVersion ? { cliVersion } : {}),
			authenticated,
			...(authMessage ? { authMessage } : {}),
			discoveredModelCount,
		};

		sendJson(res, payload.status === 'ok' ? 200 : 503, payload);
	}

	private async handleModels(url: URL, res: ServerResponse): Promise<void> {
		const refresh = url.searchParams.get('refresh') === 'true';
		const allowFallback = url.searchParams.get('fallback') !== 'false';
		try {
			const models = await this.runner.listModels(refresh);
			sendJson(res, 200, { models, source: 'cli' });
		} catch (err) {
			const bridgeErr = err instanceof BridgeError ? err : new BridgeError('BRIDGE_ERROR', String(err), 502);
			if (allowFallback && bridgeErr.code !== 'AUTH_REQUIRED' && bridgeErr.code !== 'AUTH_EXPIRED') {
				const fallback: BridgeModelDescriptor[] = getCuratedFallbackModels();
				sendJson(res, 200, {
					models: fallback,
					source: 'catalog',
					warning: bridgeErr.message,
				});
				return;
			}
			sendJson(res, bridgeErr.status, bridgeErr.toJSON());
		}
	}

	private useAcpTransport(request: BridgeChatRequest): boolean {
		if (this.transport === 'acp') {
			return true;
		}
		if (process.platform === 'win32' && formatPromptFromRequest(request).length > MAX_HEADLESS_PROMPT_CHARS_WIN32) {
			return true;
		}
		return false;
	}

	private async handleChatCompletions(req: IncomingMessage, res: ServerResponse): Promise<void> {
		if (!hasJsonContentType(req)) {
			sendJson(
				res,
				415,
				new BridgeError('UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json.', 415).toJSON(),
			);
			return;
		}

		const rawBody = await readJsonBody(req, this.maxBodyBytes);
		const chatRequest = validateChatRequest(rawBody);
		const validatedCwd = chatRequest.cwd
			? resolveValidatedCwd(chatRequest.cwd, this.defaultCwd, this.allowCustomCwd)
			: undefined;
		const resolvedRequest: BridgeChatRequest = validatedCwd
			? { ...chatRequest, cwd: validatedCwd }
			: chatRequest;

		const controller = new AbortController();
		req.on('close', () => {
			if (!res.writableEnded) {
				controller.abort();
			}
		});

		const runViaAcp = this.useAcpTransport(resolvedRequest);

		if (resolvedRequest.stream) {
			res.writeHead(200, {
				'Content-Type': 'text/event-stream; charset=utf-8',
				'Cache-Control': 'no-cache, no-transform',
				Connection: 'keep-alive',
			});
			try {
				const stream = runViaAcp
					? this.acpClient.streamPrompt(resolvedRequest, controller.signal)
					: this.runner.streamHeadless(resolvedRequest, controller.signal);

				for await (const chunk of stream) {
					sendSseEvent(res, chunk);
				}
				res.write('data: [DONE]\n\n');
			} catch (err) {
				const bridgeErr =
					err instanceof BridgeError
						? err
						: new BridgeError('BRIDGE_ERROR', redactSecrets((err as Error).message), 502);
				sendSseEvent(res, {
					type: 'error',
					code: bridgeErr.code,
					message: bridgeErr.message,
					status: bridgeErr.status,
				});
			} finally {
				res.end();
			}
			return;
		}

		const response = runViaAcp
			? await this.acpClient.runPrompt(resolvedRequest, controller.signal)
			: await this.runner.runHeadless(resolvedRequest, controller.signal);

		sendJson(res, 200, response);
	}

	async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
		try {
			if (req.headers.origin) {
				sendJson(
					res,
					403,
					new BridgeError('FORBIDDEN', 'Cross-origin browser requests are not allowed on antigravity-bridge.', 403).toJSON(),
				);
				return;
			}

			if (!this.allowUnauthenticated && !verifyBearerToken(req, this.authToken)) {
				sendJson(
					res,
					401,
					new BridgeError('UNAUTHORIZED', 'Invalid or missing bridge Bearer token', 401).toJSON(),
				);
				return;
			}

			const url = new URL(req.url ?? '/', `http://${this.host}:${this.port}`);
			if (req.method === 'GET' && url.pathname === '/v1/health') {
				await this.handleHealth(res);
				return;
			}
			if (req.method === 'GET' && url.pathname === '/v1/models') {
				await this.handleModels(url, res);
				return;
			}
			if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
				await this.handleChatCompletions(req, res);
				return;
			}

			sendJson(res, 404, new BridgeError('BAD_REQUEST', `Route not found: ${req.method} ${url.pathname}`, 404).toJSON());
		} catch (err) {
			const bridgeErr =
				err instanceof BridgeError
					? err
					: new BridgeError('BRIDGE_ERROR', redactSecrets((err as Error).message), 500);
			if (!res.headersSent) {
				sendJson(res, bridgeErr.status, bridgeErr.toJSON());
			} else if (!res.writableEnded) {
				res.end();
			}
		}
	}

	async start(): Promise<{ host: string; port: number }> {
		if (this.server) {
			const addr = this.server.address();
			const port = typeof addr === 'object' && addr ? addr.port : this.port;
			return { host: this.host, port };
		}

		const server = createServer((req, res) => {
			void this.handleRequest(req, res);
		});

		await new Promise<void>((resolve, reject) => {
			server.once('error', reject);
			server.listen(this.port, this.host, () => {
				server.off('error', reject);
				resolve();
			});
		});

		this.server = server;
		const addr = server.address();
		const boundPort = typeof addr === 'object' && addr ? addr.port : this.port;
		return { host: this.host, port: boundPort };
	}

	async stop(): Promise<void> {
		if (!this.server) return;
		const srv = this.server;
		this.server = null;
		await new Promise<void>((resolve, reject) => {
			srv.close((err) => (err ? reject(err) : resolve()));
		});
	}
}

type AcpClient = AgyAcpClient;
