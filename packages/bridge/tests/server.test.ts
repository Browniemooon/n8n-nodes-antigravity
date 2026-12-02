import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgyRunner } from '../src/agyRunner.js';
import { BridgeError } from '../src/errors.js';
import { AntigravityBridgeServer } from '../src/server.js';

function createMockRunner(): AgyRunner {
	return {
		checkVersion: vi.fn(async () => '1.5.14'),
		listModels: vi.fn(async () => [
			{
				id: 'gemini-4-hydrogen',
				displayName: 'Gemini 4 Hydrogen',
				description: 'Fast everyday model',
				thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
				supportsStreaming: true,
				supportsToolCalling: false,
				supportsSamplingParams: false,
				source: 'cli' as const,
			},
		]),
		runHeadless: vi.fn(async (req) => ({
			id: 'resp-1',
			model: req.model,
			content: `Echo: ${req.messages[0]?.content ?? ''}`,
			finishReason: 'stop' as const,
			usage: { promptTokens: 5, completionTokens: 2, totalTokens: 7 },
			transport: 'headless' as const,
		})),
		async *streamHeadless() {
			yield { type: 'text-delta' as const, delta: 'Streamed ' };
			yield { type: 'text-delta' as const, delta: 'chunk' };
			yield {
				type: 'finish' as const,
				finishReason: 'stop' as const,
				usage: { promptTokens: 3, completionTokens: 2, totalTokens: 5 },
			};
		},
	} as unknown as AgyRunner;
}

describe('AntigravityBridgeServer', () => {
	const servers: AntigravityBridgeServer[] = [];

	afterEach(async () => {
		while (servers.length > 0) {
			const s = servers.pop();
			await s?.stop();
		}
	});

	it('enforces Bearer token authentication and serves health, models, JSON, and SSE', async () => {
		const server = new AntigravityBridgeServer({
			host: '127.0.0.1',
			port: 0,
			authToken: 'secret-bridge-token',
			runner: createMockRunner(),
		});
		servers.push(server);
		const { port } = await server.start();
		const baseUrl = `http://127.0.0.1:${port}`;

		const unauth = await fetch(`${baseUrl}/v1/health`);
		expect(unauth.status).toBe(401);

		const health = await fetch(`${baseUrl}/v1/health`, {
			headers: { Authorization: 'Bearer secret-bridge-token' },
		});
		expect(health.status).toBe(200);
		expect(await health.json()).toMatchObject({
			status: 'ok',
			cliAvailable: true,
			authenticated: true,
			discoveredModelCount: 1,
		});

		const models = await fetch(`${baseUrl}/v1/models`, {
			headers: { Authorization: 'Bearer secret-bridge-token' },
		});
		expect(models.status).toBe(200);
		const modelsJson = (await models.json()) as { models: Array<{ id: string }> };
		expect(modelsJson.models[0]?.id).toBe('gemini-4-hydrogen');

		const chat = await fetch(`${baseUrl}/v1/chat/completions`, {
			method: 'POST',
			headers: {
				Authorization: 'Bearer secret-bridge-token',
				'Content-Type': 'application/json',
			},
			body: JSON.stringify({
				model: 'gemini-4-hydrogen',
				messages: [{ role: 'user', content: 'test' }],
				stream: false,
			}),
		});
		expect(chat.status).toBe(200);
		expect(await chat.json()).toMatchObject({
			content: 'Echo: test',
			finishReason: 'stop',
		});

		const sse = await fetch(`${baseUrl}/v1/chat/completions`, {
			method: 'POST',
			headers: {
				Authorization: 'Bearer secret-bridge-token',
				'Content-Type': 'application/json',
			},
			body: JSON.stringify({
				model: 'gemini-4-hydrogen',
				messages: [{ role: 'user', content: 'stream' }],
				stream: true,
			}),
		});
		expect(sse.status).toBe(200);
		const text = await sse.text();
		expect(text).toContain('"delta":"Streamed "');
		expect(text).toContain('"delta":"chunk"');
		expect(text).toContain('data: [DONE]');
	});

	it('falls back to catalog models if CLI is temporarily unavailable on non-auth errors', async () => {
		const runner = createMockRunner();
		(runner.listModels as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
			new BridgeError('CLI_NOT_FOUND', 'agy missing', 503),
		);
		const server = new AntigravityBridgeServer({ host: '127.0.0.1', port: 0, runner });
		servers.push(server);
		const { port } = await server.start();

		const res = await fetch(`http://127.0.0.1:${port}/v1/models`);
		expect(res.status).toBe(200);
		const body = (await res.json()) as { source: string; models: unknown[] };
		expect(body.source).toBe('catalog');
		expect(body.models.length).toBeGreaterThan(0);
	});
});
