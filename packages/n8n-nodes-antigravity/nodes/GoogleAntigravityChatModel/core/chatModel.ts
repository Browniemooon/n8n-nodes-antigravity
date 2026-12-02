import { sleep } from 'n8n-workflow';
import {
	BaseChatModel,
	type GenerateResult,
	type Message,
	type StreamChunk,
} from '@n8n/ai-node-sdk';
import { classifyAntigravityError } from './errors';
import type { AntigravityProviderAdapter } from './providerAdapter';
import type { AntigravityChatModelConfig } from './types';

function computeRetryDelayMs(attempt: number, retryAfterMs?: number): number {
	if (retryAfterMs !== undefined && retryAfterMs > 0) {
		return Math.min(retryAfterMs, 30_000);
	}
	return Math.min(500 * 2 ** attempt, 10_000);
}

export class AntigravityChatModel extends BaseChatModel<AntigravityChatModelConfig> {
	constructor(
		modelId: string,
		private readonly adapter: AntigravityProviderAdapter,
		defaultConfig: AntigravityChatModelConfig,
	) {
		super('google-antigravity', modelId, defaultConfig);
	}

	async generate(messages: Message[], config?: AntigravityChatModelConfig): Promise<GenerateResult> {
		const merged = this.mergeConfig(config) as AntigravityChatModelConfig;
		const maxRetries = Math.max(0, merged.maxRetries ?? 2);

		let attempt = 0;
		while (true) {
			try {
				return await this.adapter.generate({
					modelId: this.modelId,
					messages,
					tools: this.tools,
					config: merged,
				});
			} catch (err) {
				const classified = classifyAntigravityError(err);
				if (!classified.retryable || attempt >= maxRetries || merged.abortSignal?.aborted) {
					throw classified;
				}
				await sleep(computeRetryDelayMs(attempt, classified.retryAfterMs));
				attempt += 1;
			}
		}
	}

	async *stream(
		messages: Message[],
		config?: AntigravityChatModelConfig,
	): AsyncIterable<StreamChunk> {
		const merged = this.mergeConfig(config) as AntigravityChatModelConfig;

		if (merged.streaming === false) {
			const result = await this.generate(messages, merged);
			for (const block of result.message.content) {
				if (block.type === 'reasoning' && block.text) {
					yield { type: 'reasoning-delta', delta: block.text };
				} else if (block.type === 'text' && block.text) {
					yield { type: 'text-delta', delta: block.text };
				} else if (block.type === 'tool-call') {
					yield {
						type: 'tool-call-delta',
						id: block.toolCallId,
						name: block.toolName,
						argumentsDelta: block.input,
					};
				}
			}
			yield {
				type: 'finish',
				finishReason: result.finishReason ?? 'stop',
				usage: result.usage,
			};
			return;
		}

		const maxRetries = Math.max(0, merged.maxRetries ?? 2);
		let attempt = 0;

		while (true) {
			let emittedAnyChunk = false;
			try {
				for await (const chunk of this.adapter.stream({
					modelId: this.modelId,
					messages,
					tools: this.tools,
					config: merged,
				})) {
					emittedAnyChunk = true;
					yield chunk;
				}
				return;
			} catch (err) {
				const classified = classifyAntigravityError(err);
				if (
					emittedAnyChunk ||
					!classified.retryable ||
					attempt >= maxRetries ||
					merged.abortSignal?.aborted
				) {
					throw classified;
				}
				await sleep(computeRetryDelayMs(attempt, classified.retryAfterMs));
				attempt += 1;
			}
		}
	}
}
