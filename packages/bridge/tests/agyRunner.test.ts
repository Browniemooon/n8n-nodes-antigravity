import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import type { ChildProcess } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import {
	AgyRunner,
	appendCapped,
	buildSanitizedChildEnv,
	formatPromptFromRequest,
	MAX_HEADLESS_PROMPT_CHARS_WIN32,
	parseAgyModelsOutput,
	resolveValidatedCwd,
	type SpawnFn,
} from '../src/agyRunner.js';
import { BridgeError } from '../src/errors.js';

function createMockChild(script: (child: EventEmitter & { stdout: PassThrough; stderr: PassThrough; stdin: PassThrough }) => void): ChildProcess {
	const emitter = new EventEmitter() as EventEmitter & {
		stdout: PassThrough;
		stderr: PassThrough;
		stdin: PassThrough;
		killed: boolean;
		kill: (sig?: NodeJS.Signals) => boolean;
	};
	emitter.stdout = new PassThrough();
	emitter.stderr = new PassThrough();
	emitter.stdin = new PassThrough();
	emitter.killed = false;
	emitter.kill = () => {
		emitter.killed = true;
		emitter.emit('close', 143);
		return true;
	};
	queueMicrotask(() => script(emitter));
	return emitter as unknown as ChildProcess;
}

describe('AgyRunner', () => {
	it('parses `agy models` output and enriches metadata', () => {
		const raw = [
			'gemini-4-neon-xhigh           Gemini 4 Neon (XHigh)',
			'gemini-4-hydrogen-medium      Gemini 4 Hydrogen (Medium)',
			'gemini-pro-orchestrator       Orchestrator (Carbon)',
		].join('\n');

		const parsed = parseAgyModelsOutput(raw);
		expect(parsed).toHaveLength(3);
		expect(parsed[0]).toMatchObject({
			id: 'gemini-4-neon-xhigh',
			displayName: 'Gemini 4 Neon (XHigh)',
			contextWindow: 512000,
			thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
			source: 'cli',
		});
		expect(parsed[1].id).toBe('gemini-4-hydrogen-medium');
		expect(parsed[2].id).toBe('gemini-pro-orchestrator');
	});

	it('formats system instructions and multi-turn conversation history', () => {
		const prompt = formatPromptFromRequest({
			model: 'gemini-4-hydrogen',
			systemInstruction: 'Be concise.',
			messages: [
				{ role: 'user', content: 'Hi' },
				{ role: 'assistant', content: 'Hello!' },
				{ role: 'user', content: 'What is 2+2?' },
			],
		});

		expect(prompt).toContain('<system_instructions>\nBe concise.\n</system_instructions>');
		expect(prompt).toContain('[USER]\nHi');
		expect(prompt).toContain('[ASSISTANT]\nHello!');
		expect(prompt).toContain('[USER]\nWhat is 2+2?');
	});

	it('streams NDJSON chunks and returns token usage from headless mode', async () => {
		let capturedArgs: string[] = [];
		const spawnImpl: SpawnFn = (_cmd, args) => {
			capturedArgs = args;
			return createMockChild((child) => {
				child.stdout.write(
					JSON.stringify({ event: 'init', conversation_id: 'c-1', init: { cwd: '/tmp' } }) + '\n',
				);
				child.stdout.write(
					JSON.stringify({
						event: 'step_update',
						step_update: { step_index: 1, state: 'ACTIVE', step_type: 'agent_response', text_delta: 'Hello ' },
					}) + '\n',
				);
				child.stdout.write(
					JSON.stringify({
						event: 'step_update',
						step_update: { step_index: 1, state: 'DONE', step_type: 'agent_response', text_delta: 'world!' },
					}) + '\n',
				);
				child.stdout.write(
					JSON.stringify({
						event: 'result',
						result: {
							status: 'SUCCESS',
							response: 'Hello world!',
							usage: {
								input_tokens: 12,
								output_tokens: 4,
								thinking_tokens: 2,
								cache_read_tokens: 5,
								total_tokens: 16,
							},
						},
					}) + '\n',
				);
				child.stdout.end();
				child.emit('close', 0);
			});
		};

		const runner = new AgyRunner({ spawnImpl });
		const response = await runner.runHeadless({
			model: 'gemini-4-hydrogen',
			reasoningEffort: 'medium',
			timeoutMs: 15000,
			messages: [{ role: 'user', content: 'Say hi' }],
		});

		expect(capturedArgs).toContain('--model');
		expect(capturedArgs).toContain('gemini-4-hydrogen');
		expect(capturedArgs).toContain('--effort');
		expect(capturedArgs).toContain('medium');
		expect(capturedArgs).toContain('--print-timeout');
		expect(capturedArgs).toContain('15s');
		expect(response.content).toBe('Hello world!');
		expect(response.usage).toEqual({
			promptTokens: 12,
			completionTokens: 4,
			thinkingTokens: 2,
			cacheReadTokens: 5,
			totalTokens: 16,
		});
	});

	it('classifies unauthenticated CLI errors and redacts tokens', async () => {
		const spawnImpl: SpawnFn = () =>
			createMockChild((child) => {
				child.stdout.write(
					JSON.stringify({
						event: 'result',
						result: {
							status: 'ERROR',
							error: 'Authentication required. Bearer ya29.secret_token_12345 failed',
						},
					}) + '\n',
				);
				child.stdout.end();
				child.emit('close', 1);
			});

		const runner = new AgyRunner({ spawnImpl });
		await expect(
			runner.runHeadless({
				model: 'gemini-4-hydrogen',
				messages: [{ role: 'user', content: 'hi' }],
			}),
		).rejects.toMatchObject({
			name: 'BridgeError',
			code: 'AUTH_REQUIRED',
			status: 401,
		});
	});

	it('maps missing agy binary to CLI_NOT_FOUND', async () => {
		const spawnImpl: SpawnFn = () =>
			createMockChild((child) => {
				child.emit('error', new Error('spawn agy ENOENT'));
			});

		const runner = new AgyRunner({ spawnImpl });
		let caught: unknown;
		try {
			await runner.checkVersion();
		} catch (err) {
			caught = err;
		}
		expect(caught).toBeInstanceOf(BridgeError);
		expect((caught as BridgeError).code).toBe('CLI_NOT_FOUND');
		expect((caught as BridgeError).status).toBe(503);
	});

	it('sanitizes bridge and n8n secret env vars, caps buffers, and validates cwd', () => {
		const sanitized = buildSanitizedChildEnv({
			PATH: '/usr/bin',
			ANTIGRAVITY_BRIDGE_TOKEN: 'bridge-secret',
			N8N_ENCRYPTION_KEY: 'n8n-secret',
			NPM_TOKEN: 'npm-secret',
			GITHUB_TOKEN: 'gh-secret',
			KEEP_VAR: 'safe',
		});
		expect(sanitized.PATH).toBe('/usr/bin');
		expect(sanitized.KEEP_VAR).toBe('safe');
		expect(sanitized.ANTIGRAVITY_BRIDGE_TOKEN).toBeUndefined();
		expect(sanitized.N8N_ENCRYPTION_KEY).toBeUndefined();
		expect(sanitized.NPM_TOKEN).toBeUndefined();
		expect(sanitized.GITHUB_TOKEN).toBeUndefined();

		expect(appendCapped('abcdef', 'ghij', 6)).toBe('efghij');

		const baseDir = mkdtempSync(join(tmpdir(), 'agy-cwd-base-'));
		const subDir = join(baseDir, 'sub');
		const outsideDir = mkdtempSync(join(tmpdir(), 'agy-cwd-out-'));
		mkdirSync(subDir);
		try {
			expect(resolveValidatedCwd(subDir, baseDir)).toContain('sub');
			expect(() => resolveValidatedCwd(outsideDir, baseDir)).toThrow(BridgeError);
			expect(() => resolveValidatedCwd(join(baseDir, 'missing'), baseDir)).toThrow(BridgeError);
		} finally {
			rmSync(baseDir, { recursive: true, force: true });
			rmSync(outsideDir, { recursive: true, force: true });
		}
	});

	it('rejects oversized headless prompts on win32 before spawn', () => {
		if (process.platform !== 'win32') return;
		const runner = new AgyRunner();
		expect(() =>
			runner.buildHeadlessArgs({
				model: 'gemini-4-hydrogen',
				messages: [{ role: 'user', content: 'x'.repeat(MAX_HEADLESS_PROMPT_CHARS_WIN32 + 100) }],
			}),
		).toThrowError(BridgeError);
	});
});
