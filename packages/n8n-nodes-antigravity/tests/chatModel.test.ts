import { describe, expect, it, vi } from 'vitest';
import { AntigravityChatModel } from '../nodes/GoogleAntigravityChatModel/core/chatModel';
import { AntigravityError } from '../nodes/GoogleAntigravityChatModel/core/errors';
import type { AntigravityProviderAdapter } from '../nodes/GoogleAntigravityChatModel/core/providerAdapter';

describe('AntigravityChatModel', () => {
	it('retries transient rate-limit failures up to maxRetries', async () => {
		let calls = 0;
		const adapter: AntigravityProviderAdapter = {
			generate: vi.fn(async () => {
				calls += 1;
				if (calls < 2) {
					throw new AntigravityError('Rate limited', {
						code: 'RATE_LIMITED',
						status: 429,
						retryable: true,
						retryAfterMs: 10,
					});
				}
				return {
					finishReason: 'stop',
					message: { role: 'assistant', content: [{ type: 'text', text: 'Recovered' }] },
				};
			}),
			async *stream() {
				yield { type: 'finish', finishReason: 'stop' };
			},
		};

		const model = new AntigravityChatModel('gemini-4-hydrogen', adapter, {
			connectionMode: 'bridge',
			maxRetries: 2,
		});

		const res = await model.generate([{ role: 'user', content: [{ type: 'text', text: 'hi' }] }]);
		expect(calls).toBe(2);
		expect(res.message.content[0]).toEqual({ type: 'text', text: 'Recovered' });
	});

	it('does not retry permanent authentication errors', async () => {
		const generate = vi.fn(async () => {
			throw new AntigravityError('Unauthorized', {
				code: 'INVALID_CREDENTIALS',
				status: 401,
				retryable: false,
			});
		});

		const model = new AntigravityChatModel(
			'gemini-4-hydrogen',
			{
				generate,
				async *stream() {
					yield { type: 'finish', finishReason: 'stop' };
				},
			},
			{ connectionMode: 'bridge', maxRetries: 3 },
		);

		await expect(
			model.generate([{ role: 'user', content: [{ type: 'text', text: 'hi' }] }]),
		).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
		expect(generate).toHaveBeenCalledTimes(1);
	});

	it('honors streaming: false by falling back to non-streaming generate()', async () => {
		const generate = vi.fn(async () => ({
			finishReason: 'stop' as const,
			usage: { promptTokens: 5, completionTokens: 3, totalTokens: 8 },
			message: { role: 'assistant' as const, content: [{ type: 'text' as const, text: 'Single shot' }] },
		}));
		const streamSpy = vi.fn();

		const model = new AntigravityChatModel(
			'gemini-4-hydrogen',
			{
				generate,
				stream: streamSpy,
			},
			{ connectionMode: 'googleOAuth2', streaming: false },
		);

		const chunks = [];
		for await (const chunk of model.stream([
			{ role: 'user', content: [{ type: 'text', text: 'Hello' }] },
		])) {
			chunks.push(chunk);
		}

		expect(generate).toHaveBeenCalledTimes(1);
		expect(streamSpy).not.toHaveBeenCalled();
		expect(chunks).toEqual([
			{ type: 'text-delta', delta: 'Single shot' },
			{
				type: 'finish',
				finishReason: 'stop',
				usage: { promptTokens: 5, completionTokens: 3, totalTokens: 8 },
			},
		]);
	});
});
