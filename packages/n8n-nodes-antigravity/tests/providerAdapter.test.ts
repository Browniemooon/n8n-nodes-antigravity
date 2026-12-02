import { describe, expect, it, vi } from 'vitest';
import type { Message, Tool } from '@n8n/ai-node-sdk';
import {
	BridgeProviderAdapter,
	VertexOAuthProviderAdapter,
} from '../nodes/GoogleAntigravityChatModel/core/providerAdapter';
import type { AntigravityTransport } from '../nodes/GoogleAntigravityChatModel/core/types';

async function* chunksFromStrings(items: string[]): AsyncIterable<Uint8Array> {
	const encoder = new TextEncoder();
	for (const item of items) {
		yield encoder.encode(item);
	}
}

describe('Provider adapters', () => {
	it('BridgeProviderAdapter sends chat completions, streams SSE, and rejects external tools', async () => {
		const requestJson = vi.fn(async () => ({
			id: 'b-1',
			model: 'gemini-4-hydrogen',
			content: 'Bridge reply',
			finishReason: 'stop',
			usage: { promptTokens: 8, completionTokens: 2, totalTokens: 10 },
		}));
		const requestStream = vi.fn(async () =>
			chunksFromStrings([
				'data: {"type":"text-delta","delta":"Hello "}\n\n',
				'data: {"type":"text-delta","delta":"n8n"}\n\n',
				'data: {"type":"finish","finishReason":"stop","usage":{"promptTokens":4,"completionTokens":2,"totalTokens":6}}\n\n',
				'data: [DONE]\n\n',
			]),
		);

		const adapter = new BridgeProviderAdapter(
			{
				mode: 'bridge',
				credentialType: 'googleAntigravityBridgeApi',
				baseUrl: 'http://127.0.0.1:17420',
			},
			{ requestJson, requestStream } as AntigravityTransport,
		);

		const messages: Message[] = [
			{ role: 'system', content: [{ type: 'text', text: 'You are helpful.' }] },
			{ role: 'user', content: [{ type: 'text', text: 'Hi' }] },
		];

		const res = await adapter.generate({
			modelId: 'gemini-4-hydrogen',
			messages,
			tools: [],
			config: { connectionMode: 'bridge', reasoningEffort: 'medium', timeout: 5000 },
		});
		expect(res.message.content).toEqual([{ type: 'text', text: 'Bridge reply' }]);
		expect(res.usage?.totalTokens).toBe(10);

		const streamChunks = [];
		for await (const chunk of adapter.stream({
			modelId: 'gemini-4-hydrogen',
			messages,
			tools: [],
			config: { connectionMode: 'bridge', streaming: true },
		})) {
			streamChunks.push(chunk);
		}
		expect(streamChunks.map((c) => c.type)).toEqual(['text-delta', 'text-delta', 'finish']);

		const fakeTool: Tool = {
			type: 'function',
			name: 'get_weather',
			inputSchema: { type: 'object', properties: { city: { type: 'string' } } },
		};
		await expect(
			adapter.generate({
				modelId: 'gemini-4-hydrogen',
				messages,
				tools: [fakeTool],
				config: { connectionMode: 'bridge' },
			}),
		).rejects.toMatchObject({ code: 'UNSUPPORTED_CAPABILITY' });
	});

	it('VertexOAuthProviderAdapter handles tools, temperature, maxTokens, and SSE streaming', async () => {
		let capturedBody: Record<string, unknown> = {};
		const requestJson = vi.fn(async (opts: { body?: unknown }) => {
			capturedBody = (opts.body ?? {}) as Record<string, unknown>;
			return {
				responseId: 'v-1',
				candidates: [
					{
						content: {
							role: 'model',
							parts: [
								{
									functionCall: {
										name: 'lookup_order',
										args: { orderId: 'ORD-42' },
									},
								},
							],
						},
						finishReason: 'STOP',
					},
				],
				usageMetadata: {
					promptTokenCount: 20,
					candidatesTokenCount: 10,
					totalTokenCount: 30,
				},
			};
		});
		const requestStream = vi.fn(async () =>
			chunksFromStrings([
				'data: {"responseId":"v-2","candidates":[{"content":{"parts":[{"text":"Thinking","thought":true}]}}]}\n\n',
				'data: {"responseId":"v-2","candidates":[{"content":{"parts":[{"text":"Final answer"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":10,"candidatesTokenCount":5,"totalTokenCount":15}}\n\n',
			]),
		);

		const adapter = new VertexOAuthProviderAdapter(
			{
				mode: 'googleOAuth2',
				credentialType: 'googleAntigravityOAuth2Api',
				projectId: 'my-gcp-project',
				location: 'global',
				host: 'aiplatform.googleapis.com',
			},
			{ requestJson, requestStream } as AntigravityTransport,
		);

		const tools: Tool[] = [
			{
				type: 'function',
				name: 'lookup_order',
				description: 'Lookup an order',
				inputSchema: {
					type: 'object',
					properties: { orderId: { type: 'string' } },
					required: ['orderId'],
				},
			},
		];

		const messages: Message[] = [
			{ role: 'system', content: [{ type: 'text', text: 'System prompt' }] },
			{ role: 'user', content: [{ type: 'text', text: 'Check order ORD-42' }] },
		];

		const result = await adapter.generate({
			modelId: 'gemini-4-carbon',
			messages,
			tools,
			config: {
				connectionMode: 'googleOAuth2',
				temperature: 0.2,
				maxTokens: 1024,
				reasoningEffort: 'high',
			},
		});

		expect(capturedBody.systemInstruction).toEqual({ parts: [{ text: 'System prompt' }] });
		expect(capturedBody.generationConfig).toMatchObject({
			temperature: 0.2,
			maxOutputTokens: 1024,
			thinkingConfig: { thinkingLevel: 'HIGH' },
		});
		expect(result.finishReason).toBe('tool-calls');
		expect(result.message.content[0]).toMatchObject({
			type: 'tool-call',
			toolName: 'lookup_order',
			input: '{"orderId":"ORD-42"}',
		});

		const streamed = [];
		for await (const chunk of adapter.stream({
			modelId: 'gemini-4-carbon',
			messages,
			tools: [],
			config: { connectionMode: 'googleOAuth2', streaming: true },
		})) {
			streamed.push(chunk);
		}
		expect(streamed).toEqual([
			{ type: 'reasoning-delta', delta: 'Thinking' },
			{ type: 'text-delta', delta: 'Final answer' },
			{
				type: 'finish',
				finishReason: 'stop',
				usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
			},
		]);
	});
});
