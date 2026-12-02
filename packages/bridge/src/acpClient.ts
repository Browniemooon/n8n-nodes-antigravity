import { spawn, type ChildProcess } from 'node:child_process';
import { Readable, Writable } from 'node:stream';
import {
	client,
	methods,
	ndJsonStream,
	PROTOCOL_VERSION,
	type ActiveSession,
	type SessionConfigOption,
} from '@agentclientprotocol/sdk';
import {
	appendCapped,
	buildSanitizedChildEnv,
	formatPromptFromRequest,
	resolveValidatedCwd,
	type SpawnFn,
} from './agyRunner.js';
import { BridgeError, classifyCliError } from './errors.js';
import type { BridgeChatRequest, BridgeChatResponse, BridgeStreamChunk } from './types.js';

const MAX_BUFFERED_STDERR_CHARS = 16_384;

export interface AcpClientOptions {
	cliPath?: string;
	defaultCwd?: string;
	allowCustomCwd?: boolean;
	spawnImpl?: SpawnFn;
}

function findConfigOptionId(
	options: SessionConfigOption[] | null | undefined,
	category: string,
	fallbackId: string,
): string | undefined {
	if (!options?.length) return undefined;
	const byCategory = options.find((opt) => opt.category === category);
	if (byCategory) return byCategory.id;
	const byId = options.find((opt) => opt.id === fallbackId);
	return byId?.id;
}

export class AgyAcpClient {
	private readonly cliPath: string;
	private readonly defaultCwd: string;
	private readonly allowCustomCwd: boolean;
	private readonly spawnImpl: SpawnFn;

	constructor(options: AcpClientOptions = {}) {
		this.cliPath = options.cliPath ?? 'agy';
		this.defaultCwd = options.defaultCwd ?? process.cwd();
		this.allowCustomCwd = options.allowCustomCwd === true;
		this.spawnImpl = options.spawnImpl ?? ((cmd, args, opts) => spawn(cmd, args, opts));
	}

	async *streamPrompt(
		request: BridgeChatRequest,
		signal?: AbortSignal,
	): AsyncIterable<BridgeStreamChunk> {
		const validatedCwd = resolveValidatedCwd(request.cwd, this.defaultCwd, this.allowCustomCwd);
		let child: ChildProcess;
		try {
			child = this.spawnImpl(this.cliPath, ['acp'], {
				cwd: validatedCwd,
				env: buildSanitizedChildEnv(),
				shell: false,
				stdio: ['pipe', 'pipe', 'pipe'],
			});
		} catch (err) {
			throw classifyCliError((err as Error).message);
		}

		let stderr = '';
		child.stderr?.setEncoding('utf8');
		child.stderr?.on('data', (chunk: string) => {
			stderr = appendCapped(stderr, chunk, MAX_BUFFERED_STDERR_CHARS);
		});

		if (!child.stdout || !child.stdin) {
			child.kill('SIGTERM');
			throw new BridgeError('BRIDGE_ERROR', 'Failed to attach stdio pipes to `agy acp`.', 502);
		}

		const input = Readable.toWeb(child.stdout) as unknown as ReadableStream<Uint8Array>;
		const output = Writable.toWeb(child.stdin) as unknown as WritableStream<Uint8Array>;
		const stream = ndJsonStream(output, input);

		const app = client({ name: 'n8n-antigravity-bridge' });
		app.onRequest(methods.client.session.requestPermission, async () => ({
			outcome: { outcome: 'cancelled' },
		}));

		const connection = app.connect(stream);
		const timeoutMs = request.timeoutMs ?? 120_000;
		const timer = setTimeout(() => {
			child.kill('SIGTERM');
			connection.close(new BridgeError('TIMEOUT', `ACP prompt timed out after ${timeoutMs}ms`, 504));
		}, timeoutMs);

		const onAbort = () => {
			child.kill('SIGTERM');
			connection.close(new BridgeError('TIMEOUT', 'ACP request aborted', 499));
		};
		signal?.addEventListener('abort', onAbort, { once: true });

		let activeSession: ActiveSession | undefined;
		try {
			await connection.agent.request(methods.agent.initialize, {
				protocolVersion: PROTOCOL_VERSION,
				clientCapabilities: {},
				clientInfo: {
					name: 'n8n-antigravity-bridge',
					version: '0.1.0',
				},
			});

			activeSession = await connection.agent
				.buildSession(validatedCwd)
				.start();

			const configOptions = activeSession.newSessionResponse.configOptions;
			const modelOptionId = findConfigOptionId(configOptions, 'model', 'model');
			if (modelOptionId && request.model) {
				await connection.agent.request(methods.agent.session.setConfigOption, {
					sessionId: activeSession.sessionId,
					configId: modelOptionId,
					value: request.model,
				});
			}

			const thoughtOptionId = findConfigOptionId(
				configOptions,
				'thought_level',
				'thought_level',
			);
			if (thoughtOptionId && request.reasoningEffort) {
				await connection.agent.request(methods.agent.session.setConfigOption, {
					sessionId: activeSession.sessionId,
					configId: thoughtOptionId,
					value: request.reasoningEffort,
				});
			}

			const promptText = formatPromptFromRequest(request);
			const promptPromise = activeSession.prompt(promptText);
			let promptSettled = false;
			let promptError: unknown;
			let rejectWaiter: ((err: unknown) => void) | null = null;
			promptPromise.catch((err) => {
				promptError = err;
				promptSettled = true;
				rejectWaiter?.(err);
			});

			while (true) {
				if (promptSettled && promptError) {
					throw promptError;
				}
				const next = await Promise.race([
					activeSession.nextUpdate(),
					new Promise<never>((_, reject) => {
						rejectWaiter = reject;
					}),
				]);
				rejectWaiter = null;
				if (next.kind === 'stop') {
					const reason = next.stopReason === 'max_tokens' ? 'length' : next.stopReason === 'refusal' ? 'content-filter' : 'stop';
					yield { type: 'finish', finishReason: reason };
					break;
				}
				const update = next.update;
				if (update.sessionUpdate === 'agent_message_chunk' && update.content.type === 'text') {
					yield { type: 'text-delta', delta: update.content.text };
				} else if (update.sessionUpdate === 'agent_thought_chunk' && update.content.type === 'text') {
					yield { type: 'reasoning-delta', delta: update.content.text };
				}
			}
		} catch (err) {
			if (err instanceof BridgeError) {
				throw err;
			}
			const message = err instanceof Error ? err.message : String(err);
			throw classifyCliError(`${message} ${stderr}`.trim());
		} finally {
			clearTimeout(timer);
			signal?.removeEventListener('abort', onAbort);
			activeSession?.dispose();
			connection.close();
			if (!child.killed) {
				child.kill('SIGTERM');
			}
		}
	}

	async runPrompt(request: BridgeChatRequest, signal?: AbortSignal): Promise<BridgeChatResponse> {
		let content = '';
		let reasoning = '';
		let finishReason: BridgeChatResponse['finishReason'] = 'stop';

		for await (const chunk of this.streamPrompt(request, signal)) {
			if (chunk.type === 'text-delta') {
				content += chunk.delta;
			} else if (chunk.type === 'reasoning-delta') {
				reasoning += chunk.delta;
			} else if (chunk.type === 'finish') {
				finishReason = chunk.finishReason;
			}
		}

		return {
			id: `agy-acp-${Date.now()}`,
			model: request.model,
			content,
			...(reasoning ? { reasoning } : {}),
			finishReason,
			transport: 'acp',
		};
	}
}
