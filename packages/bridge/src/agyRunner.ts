import { realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { BridgeError, classifyCliError } from './errors.js';
import { redactSecrets } from './redact.js';
import type {
	BridgeChatRequest,
	BridgeChatResponse,
	BridgeModelDescriptor,
	BridgeStreamChunk,
	BridgeTokenUsage,
	ReasoningEffort,
} from './types.js';

export const MAX_HEADLESS_PROMPT_CHARS_WIN32 = 24_000;
const MAX_BUFFERED_STDERR_CHARS = 16_384;
const MAX_BUFFERED_STDOUT_CHARS = 512_000;
const SENSITIVE_ENV_KEY_RE =
	/^(?:ANTIGRAVITY_BRIDGE_|N8N_|NPM_TOKEN$|NODE_AUTH_TOKEN$|GITHUB_TOKEN$|GH_TOKEN$)/;

export function buildSanitizedChildEnv(
	baseEnv: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
	const cleaned: NodeJS.ProcessEnv = {};
	for (const [key, value] of Object.entries(baseEnv)) {
		if (value !== undefined && !SENSITIVE_ENV_KEY_RE.test(key)) {
			cleaned[key] = value;
		}
	}
	return cleaned;
}

export function appendCapped(current: string, chunk: string, maxChars: number): string {
	const combined = current + chunk;
	if (combined.length <= maxChars) {
		return combined;
	}
	return combined.slice(combined.length - maxChars);
}

export function resolveValidatedCwd(
	requestedCwd: string | undefined,
	baseCwd: string,
	allowOutsideBase = false,
): string {
	let baseReal: string;
	try {
		const resolvedBase = resolve(baseCwd);
		if (!statSync(resolvedBase).isDirectory()) {
			throw new BridgeError('BAD_REQUEST', 'Configured bridge working directory is not a directory.', 400);
		}
		baseReal = realpathSync(resolvedBase);
	} catch (err) {
		if (err instanceof BridgeError) throw err;
		throw new BridgeError('BAD_REQUEST', 'Configured bridge working directory does not exist.', 400);
	}

	if (!requestedCwd || !requestedCwd.trim()) {
		return baseReal;
	}

	let targetReal: string;
	try {
		const candidate = resolve(baseReal, requestedCwd.trim());
		if (!statSync(candidate).isDirectory()) {
			throw new BridgeError('BAD_REQUEST', 'Requested working directory is not a directory.', 400);
		}
		targetReal = realpathSync(candidate);
	} catch (err) {
		if (err instanceof BridgeError) throw err;
		throw new BridgeError('BAD_REQUEST', 'Requested working directory does not exist.', 400);
	}

	if (!allowOutsideBase) {
		const rel = relative(baseReal, targetReal);
		if (rel.startsWith('..') || isAbsolute(rel)) {
			throw new BridgeError(
				'FORBIDDEN',
				'Requested working directory escapes the configured bridge workspace root.',
				403,
			);
		}
	}

	return targetReal;
}

export type SpawnFn = (
	command: string,
	args: string[],
	options: {
		cwd?: string;
		env?: NodeJS.ProcessEnv;
		shell: false;
		stdio: ['pipe', 'pipe', 'pipe'];
	},
) => ChildProcess;

export interface AgyRunnerOptions {
	cliPath?: string;
	defaultCwd?: string;
	allowCustomCwd?: boolean;
	spawnImpl?: SpawnFn;
	modelCacheTtlMs?: number;
}

interface CatalogDefaults {
	displayName: string;
	description: string;
	contextWindow?: number;
	thinkingLevels: ReasoningEffort[];
}

const KNOWN_MODEL_METADATA: Record<string, CatalogDefaults> = {
	'gemini-4-neon': {
		displayName: 'Gemini 4 Neon',
		description: 'Frontier Gemini 4 model (up to 512K context; Pro/Ultra/Enterprise)',
		contextWindow: 512000,
		thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
	},
	'gemini-4-carbon': {
		displayName: 'Gemini 4 Carbon',
		description: 'Deep reasoning Gemini 4 model (Pro/Ultra/Enterprise)',
		thinkingLevels: ['low', 'medium', 'high'],
	},
	'gemini-4-hydrogen': {
		displayName: 'Gemini 4 Hydrogen',
		description: 'Fast everyday Gemini 4 model (all plans)',
		thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
	},
	'gemini-4-argon': {
		displayName: 'Gemini 4 Argon',
		description: 'Efficient Gemini 4 frontier reasoning model (Enterprise)',
		thinkingLevels: ['medium', 'high'],
	},
	'gemini-pro-orchestrator-neon': {
		displayName: 'Orchestrator (Neon)',
		description: 'Dual planner/executor orchestrator backed by Gemini 4 Neon',
		thinkingLevels: [],
	},
	'gemini-pro-orchestrator': {
		displayName: 'Orchestrator (Carbon)',
		description: 'Dual planner/executor orchestrator backed by Gemini 4 Carbon',
		thinkingLevels: [],
	},
	'gemini-3.8-flash': {
		displayName: 'Gemini 3.8 Flash',
		description: 'Balanced Gemini 3.8 Flash model',
		thinkingLevels: ['medium', 'high'],
	},
	'gemini-3.7-flash': {
		displayName: 'Gemini 3.7 Flash',
		description: 'Balanced Gemini 3.7 Flash model',
		thinkingLevels: ['medium', 'high'],
	},
	'gemini-3.6-flash': {
		displayName: 'Gemini 3.6 Flash',
		description: 'Balanced Gemini 3.6 Flash model',
		thinkingLevels: ['medium', 'high'],
	},
	'gemini-3.1-pro': {
		displayName: 'Gemini 3.1 Pro',
		description: 'Gemini 3.1 Pro reasoning model',
		thinkingLevels: ['high'],
	},
	'claude-sonnet-5-5': {
		displayName: 'Claude Sonnet 5.5 (Thinking)',
		description: 'Partner model on Google AI Pro/Ultra and enabled Enterprise projects',
		thinkingLevels: ['low', 'medium', 'high', 'max'],
	},
	'claude-opus-5-5': {
		displayName: 'Claude Opus 5.5 (Thinking)',
		description: 'Partner model on Google AI Pro/Ultra and enabled Enterprise projects',
		thinkingLevels: ['low', 'medium', 'high', 'max'],
	},
};

function resolveCatalogMetadata(slug: string): CatalogDefaults | undefined {
	if (KNOWN_MODEL_METADATA[slug]) {
		return KNOWN_MODEL_METADATA[slug];
	}
	const stripped = slug.replace(/-(low|medium|high|xhigh|max)$/i, '');
	return KNOWN_MODEL_METADATA[stripped];
}

export function getCuratedFallbackModels(): BridgeModelDescriptor[] {
	return Object.entries(KNOWN_MODEL_METADATA).map(([id, meta]) => ({
		id,
		displayName: meta.displayName,
		description: meta.description,
		contextWindow: meta.contextWindow,
		thinkingLevels: meta.thinkingLevels,
		supportsStreaming: true,
		supportsToolCalling: false,
		supportsSamplingParams: false,
		source: 'catalog',
	}));
}

export function parseAgyModelsOutput(stdout: string): BridgeModelDescriptor[] {
	const models: BridgeModelDescriptor[] = [];
	const seen = new Set<string>();

	for (const rawLine of stdout.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (!line || line.startsWith('#') || line.startsWith('Available')) {
			continue;
		}
		const match = /^([a-z0-9][a-z0-9._-]+)\s{2,}(.+)$/i.exec(line);
		const slug = match ? match[1] : (/^[a-z0-9][a-z0-9._-]+$/i.test(line) ? line : null);
		if (!slug || seen.has(slug)) {
			continue;
		}
		seen.add(slug);
		const meta = resolveCatalogMetadata(slug);
		const displayName = match ? match[2].trim() : (meta?.displayName ?? slug);
		models.push({
			id: slug,
			displayName,
			description: meta?.description ?? `Antigravity model (${slug})`,
			contextWindow: meta?.contextWindow,
			thinkingLevels: meta?.thinkingLevels ?? [],
			supportsStreaming: true,
			supportsToolCalling: false,
			supportsSamplingParams: false,
			source: 'cli',
		});
	}

	return models;
}

export function formatPromptFromRequest(request: BridgeChatRequest): string {
	const sections: string[] = [];
	const systemMessages = request.messages
		.filter((m) => m.role === 'system' && m.content.trim().length > 0)
		.map((m) => m.content.trim());

	if (request.systemInstruction?.trim()) {
		systemMessages.unshift(request.systemInstruction.trim());
	}

	if (systemMessages.length > 0) {
		sections.push(`<system_instructions>\n${systemMessages.join('\n\n')}\n</system_instructions>`);
	}

	const conversation = request.messages.filter((m) => m.role !== 'system');
	if (conversation.length === 1 && conversation[0]?.role === 'user') {
		sections.push(conversation[0].content);
		return sections.join('\n\n');
	}

	const turns = conversation.map((msg) => {
		const label = msg.role.toUpperCase();
		return `[${label}]\n${msg.content}`;
	});
	if (turns.length > 0) {
		sections.push(`<conversation>\n${turns.join('\n\n')}\n</conversation>\n\nRespond to the latest USER message.`);
	}
	return sections.join('\n\n');
}

interface RawAgyUsage {
	input_tokens?: number;
	output_tokens?: number;
	thinking_tokens?: number;
	cache_read_tokens?: number;
	total_tokens?: number;
}

function mapUsage(raw?: RawAgyUsage): BridgeTokenUsage | undefined {
	if (!raw) return undefined;
	const promptTokens = raw.input_tokens ?? 0;
	const completionTokens = raw.output_tokens ?? 0;
	const totalTokens = raw.total_tokens ?? promptTokens + completionTokens;
	return {
		promptTokens,
		completionTokens,
		...(raw.thinking_tokens !== undefined ? { thinkingTokens: raw.thinking_tokens } : {}),
		...(raw.cache_read_tokens !== undefined ? { cacheReadTokens: raw.cache_read_tokens } : {}),
		totalTokens,
	};
}

function formatPrintTimeout(timeoutMs?: number): string | undefined {
	if (!timeoutMs || timeoutMs <= 0) return undefined;
	const seconds = Math.max(1, Math.ceil(timeoutMs / 1000));
	return `${seconds}s`;
}

export class AgyRunner {
	readonly cliPath: string;
	readonly defaultCwd: string;
	private readonly allowCustomCwd: boolean;
	private readonly spawnImpl: SpawnFn;
	private readonly modelCacheTtlMs: number;
	private cachedModels: { expiresAt: number; items: BridgeModelDescriptor[] } | null = null;

	constructor(options: AgyRunnerOptions = {}) {
		this.cliPath = options.cliPath ?? 'agy';
		this.defaultCwd = options.defaultCwd ?? process.cwd();
		this.allowCustomCwd = options.allowCustomCwd === true;
		this.spawnImpl = options.spawnImpl ?? ((cmd, args, opts) => spawn(cmd, args, opts));
		this.modelCacheTtlMs = options.modelCacheTtlMs ?? 60_000;
	}

	private async runCommand(
		args: string[],
		options: { cwd?: string; timeoutMs?: number } = {},
	): Promise<{ stdout: string; stderr: string; exitCode: number | null }> {
		const timeoutMs = options.timeoutMs ?? 30_000;
		const validatedCwd = resolveValidatedCwd(options.cwd, this.defaultCwd, this.allowCustomCwd);
		return await new Promise((resolvePromise, reject) => {
			let settled = false;
			let stdout = '';
			let stderr = '';
			let child: ChildProcess;
			try {
				child = this.spawnImpl(this.cliPath, args, {
					cwd: validatedCwd,
					env: buildSanitizedChildEnv(),
					shell: false,
					stdio: ['pipe', 'pipe', 'pipe'],
				});
			} catch (err) {
				reject(classifyCliError((err as Error).message));
				return;
			}

			child.stdin?.end();
			child.stdout?.setEncoding('utf8');
			child.stderr?.setEncoding('utf8');
			child.stdout?.on('data', (chunk: string) => {
				stdout = appendCapped(stdout, chunk, MAX_BUFFERED_STDOUT_CHARS);
			});
			child.stderr?.on('data', (chunk: string) => {
				stderr = appendCapped(stderr, chunk, MAX_BUFFERED_STDERR_CHARS);
			});

			const timer = setTimeout(() => {
				if (settled) return;
				settled = true;
				child.kill('SIGTERM');
				reject(new BridgeError('TIMEOUT', `Command \`agy ${args[0] ?? ''}\` timed out after ${timeoutMs}ms`, 504));
			}, timeoutMs);

			child.on('error', (err) => {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				reject(classifyCliError(err.message));
			});

			child.on('close', (code) => {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				resolvePromise({ stdout, stderr, exitCode: code });
			});
		});
	}

	async checkVersion(timeoutMs = 10_000): Promise<string> {
		const res = await this.runCommand(['--version'], { timeoutMs });
		if (res.exitCode !== 0) {
			throw classifyCliError(res.stderr || res.stdout, res.exitCode);
		}
		return res.stdout.trim();
	}

	async listModels(forceRefresh = false): Promise<BridgeModelDescriptor[]> {
		const now = Date.now();
		if (!forceRefresh && this.cachedModels && this.cachedModels.expiresAt > now) {
			return this.cachedModels.items;
		}
		const res = await this.runCommand(['models'], { timeoutMs: 20_000 });
		if (res.exitCode !== 0) {
			throw classifyCliError(res.stderr || res.stdout, res.exitCode);
		}
		const parsed = parseAgyModelsOutput(res.stdout);
		if (parsed.length === 0) {
			throw new BridgeError(
				'BRIDGE_ERROR',
				'Antigravity CLI returned no models from `agy models`. Ensure you are signed in.',
				502,
				redactSecrets(res.stdout || res.stderr),
			);
		}
		this.cachedModels = {
			expiresAt: now + this.modelCacheTtlMs,
			items: parsed,
		};
		return parsed;
	}

	buildHeadlessArgs(request: BridgeChatRequest): string[] {
		const prompt = formatPromptFromRequest(request);
		if (process.platform === 'win32' && prompt.length > MAX_HEADLESS_PROMPT_CHARS_WIN32) {
			throw new BridgeError(
				'CONTEXT_LENGTH_EXCEEDED',
				`Prompt length (${prompt.length} chars) exceeds Windows headless command-line limit (${MAX_HEADLESS_PROMPT_CHARS_WIN32}). Switch bridge transport to acp or shorten conversation history.`,
				413,
			);
		}
		const args = ['-p', prompt, '--output-format', 'stream-json', '--disable-slash-commands'];
		if (request.model) {
			args.push('--model', request.model);
		}
		if (request.reasoningEffort && !request.model.includes('orchestrator')) {
			args.push('--effort', request.reasoningEffort);
		}
		const timeoutFlag = formatPrintTimeout(request.timeoutMs);
		if (timeoutFlag) {
			args.push('--print-timeout', timeoutFlag);
		}
		return args;
	}

	async *streamHeadless(
		request: BridgeChatRequest,
		signal?: AbortSignal,
	): AsyncIterable<BridgeStreamChunk> {
		const validatedCwd = resolveValidatedCwd(request.cwd, this.defaultCwd, this.allowCustomCwd);
		const args = this.buildHeadlessArgs(request);
		const timeoutMs = request.timeoutMs ?? 120_000;

		let child: ChildProcess;
		try {
			child = this.spawnImpl(this.cliPath, args, {
				cwd: validatedCwd,
				env: buildSanitizedChildEnv(),
				shell: false,
				stdio: ['pipe', 'pipe', 'pipe'],
			});
		} catch (err) {
			throw classifyCliError((err as Error).message);
		}

		child.stdin?.end();
		child.stdout?.setEncoding('utf8');
		child.stderr?.setEncoding('utf8');

		let stderr = '';
		child.stderr?.on('data', (chunk: string) => {
			stderr = appendCapped(stderr, chunk, MAX_BUFFERED_STDERR_CHARS);
		});

		const queue: Array<BridgeStreamChunk | { type: '__close'; code: number | null; err?: Error }> = [];
		let wakeup: (() => void) | null = null;
		const notify = () => {
			if (wakeup) {
				const fn = wakeup;
				wakeup = null;
				fn();
			}
		};

		let lineBuffer = '';
		let emittedText = '';
		let finalResultSeen = false;

		const handleLine = (line: string) => {
			const trimmed = line.trim();
			if (!trimmed) return;
			let parsed: Record<string, unknown>;
			try {
				parsed = JSON.parse(trimmed) as Record<string, unknown>;
			} catch {
				return;
			}
			const eventType = parsed.event;
			if (eventType === 'step_update') {
				const step = parsed.step_update as Record<string, unknown> | undefined;
				if (step?.step_type === 'agent_response' && typeof step.text_delta === 'string' && step.text_delta.length > 0) {
					emittedText += step.text_delta;
					queue.push({ type: 'text-delta', delta: step.text_delta });
					notify();
				}
			} else if (eventType === 'result') {
				finalResultSeen = true;
				const result = parsed.result as Record<string, unknown> | undefined;
				const status = typeof result?.status === 'string' ? result.status : 'ERROR';
				const errorText = typeof result?.error === 'string' ? result.error : '';
				if (status !== 'SUCCESS') {
					const classified = classifyCliError(errorText || stderr || `Run ended with status ${status}`);
					queue.push({
						type: 'error',
						code: classified.code,
						message: classified.message,
						status: classified.status,
					});
					notify();
					return;
				}
				const fullResponse = typeof result?.response === 'string' ? result.response : '';
				if (fullResponse.length > emittedText.length && fullResponse.startsWith(emittedText)) {
					const remaining = fullResponse.slice(emittedText.length);
					if (remaining) {
						emittedText += remaining;
						queue.push({ type: 'text-delta', delta: remaining });
					}
				} else if (!emittedText && fullResponse) {
					emittedText = fullResponse;
					queue.push({ type: 'text-delta', delta: fullResponse });
				}
				queue.push({
					type: 'finish',
					finishReason: 'stop',
					usage: mapUsage(result?.usage as RawAgyUsage | undefined),
				});
				notify();
			}
		};

		child.stdout?.on('data', (chunk: string) => {
			lineBuffer += chunk;
			const lines = lineBuffer.split(/\r?\n/);
			lineBuffer = lines.pop() ?? '';
			for (const line of lines) {
				handleLine(line);
			}
		});

		const timer = setTimeout(() => {
			child.kill('SIGTERM');
			queue.push({
				type: 'error',
				code: 'TIMEOUT',
				message: `Antigravity CLI timed out after ${timeoutMs}ms`,
				status: 504,
			});
			notify();
		}, timeoutMs);

		const onAbort = () => {
			child.kill('SIGTERM');
		};
		signal?.addEventListener('abort', onAbort, { once: true });

		child.on('error', (err) => {
			clearTimeout(timer);
			queue.push({ type: '__close', code: 1, err });
			notify();
		});

		child.on('close', (code) => {
			clearTimeout(timer);
			signal?.removeEventListener('abort', onAbort);
			if (lineBuffer.trim()) {
				handleLine(lineBuffer);
				lineBuffer = '';
			}
			queue.push({ type: '__close', code });
			notify();
		});

		while (true) {
			if (queue.length === 0) {
				await new Promise<void>((resolve) => {
					wakeup = resolve;
				});
			}
			while (queue.length > 0) {
				const item = queue.shift()!;
				if (item.type === '__close') {
					if (item.err) {
						throw classifyCliError(item.err.message, item.code);
					}
					if (!finalResultSeen) {
						if (item.code !== 0) {
							throw classifyCliError(stderr || 'Antigravity CLI failed without returning a result.', item.code);
						}
						yield { type: 'finish', finishReason: 'stop' };
					}
					return;
				}
				if (item.type === 'error') {
					throw new BridgeError(item.code, item.message, item.status);
				}
				yield item;
			}
		}
	}

	async runHeadless(request: BridgeChatRequest, signal?: AbortSignal): Promise<BridgeChatResponse> {
		let content = '';
		let usage: BridgeTokenUsage | undefined;
		let finishReason: BridgeChatResponse['finishReason'] = 'stop';

		for await (const chunk of this.streamHeadless(request, signal)) {
			if (chunk.type === 'text-delta') {
				content += chunk.delta;
			} else if (chunk.type === 'finish') {
				finishReason = chunk.finishReason;
				usage = chunk.usage;
			}
		}

		return {
			id: `agy-${Date.now()}`,
			model: request.model,
			content,
			finishReason,
			usage,
			transport: 'headless',
		};
	}
}
