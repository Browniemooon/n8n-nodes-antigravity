import { requestUrl } from 'n8n-workflow';
import {
	getParametersJsonSchema,
	parseSSEStream,
	type ContentToolCall,
	type FinishReason,
	type GenerateResult,
	type Message,
	type MessageContent,
	type StreamChunk,
	type TokenUsage,
	type Tool,
} from '@n8n/ai-node-sdk';
import { AntigravityError, classifyAntigravityError } from './errors';
import type {
	AntigravityChatModelConfig,
	AntigravityTransport,
	BridgeAuthContext,
	GoogleOAuth2AuthContext,
	ReasoningEffort,
	ResolvedAuthContext,
} from './types';

export interface ProviderGenerationRequest {
	modelId: string;
	messages: Message[];
	tools: Tool[];
	config: AntigravityChatModelConfig;
}

export interface AntigravityProviderAdapter {
	generate(request: ProviderGenerationRequest): Promise<GenerateResult>;
	stream(request: ProviderGenerationRequest): AsyncIterable<StreamChunk>;
}

interface BridgeChatMessage {
	role: 'system' | 'user' | 'assistant' | 'tool';
	content: string;
}

interface BridgeChatResponsePayload {
	id?: string;
	model?: string;
	content?: string;
	reasoning?: string;
	finishReason?: 'stop' | 'length' | 'content-filter' | 'error';
	usage?: {
		promptTokens?: number;
		completionTokens?: number;
		thinkingTokens?: number;
		cacheReadTokens?: number;
		totalTokens?: number;
	};
}

interface BridgeStreamPayload {
	type?: string;
	delta?: string;
	finishReason?: 'stop' | 'length' | 'content-filter' | 'error';
	usage?: {
		promptTokens?: number;
		completionTokens?: number;
		thinkingTokens?: number;
		cacheReadTokens?: number;
		totalTokens?: number;
	};
	code?: string;
	message?: string;
	status?: number;
}

function serializeGenericContent(content: MessageContent[]): string {
	const parts: string[] = [];
	for (const block of content) {
		if (block.type === 'text') {
			parts.push(block.text);
		} else if (block.type === 'tool-call') {
			parts.push(`[Tool Call ${block.toolName}: ${block.input}]`);
		} else if (block.type === 'tool-result') {
			const resultText =
				typeof block.result === 'string' ? block.result : JSON.stringify(block.result);
			parts.push(`[Tool Result ${block.toolCallId}: ${resultText}]`);
		}
	}
	return parts.join('\n');
}

function toBridgeMessages(messages: Message[]): {
	systemInstruction?: string;
	messages: BridgeChatMessage[];
} {
	const systemParts: string[] = [];
	const converted: BridgeChatMessage[] = [];

	for (const msg of messages) {
		const text = serializeGenericContent(msg.content).trim();
		if (!text) continue;
		if (msg.role === 'system') {
			systemParts.push(text);
		} else {
			converted.push({ role: msg.role, content: text });
		}
	}

	return {
		systemInstruction: systemParts.length > 0 ? systemParts.join('\n\n') : undefined,
		messages: converted,
	};
}

function mapReasoningEffortForCli(effort?: ReasoningEffort): string | undefined {
	if (!effort || effort === 'default') return undefined;
	return effort;
}

function toAsyncIterator<T>(iterable: AsyncIterable<T>): AsyncIterableIterator<T> {
	return (async function* () {
		yield* iterable;
	})();
}

export class BridgeProviderAdapter implements AntigravityProviderAdapter {
	constructor(
		private readonly auth: BridgeAuthContext,
		private readonly transport: AntigravityTransport,
	) {}

	private assertSupportedCapabilities(request: ProviderGenerationRequest): void {
		if (request.tools.length > 0) {
			throw new AntigravityError(
				'External LangChain function tool calling is not supported in Local Antigravity Bridge (`agy`) mode under Google Antigravity Terms of Service.',
				{
					code: 'UNSUPPORTED_CAPABILITY',
					status: 400,
					retryable: false,
					description:
						'Disconnect sub-tools from the AI Agent (or use Basic LLM Chain), or switch Connection Mode to Google Cloud OAuth2 (Gemini Enterprise / Vertex AI) for full tool calling.',
				},
			);
		}
	}

	async generate(request: ProviderGenerationRequest): Promise<GenerateResult> {
		this.assertSupportedCapabilities(request);
		const { systemInstruction, messages } = toBridgeMessages(request.messages);

		const response = await this.transport.requestJson<BridgeChatResponsePayload>({
			method: 'POST',
			url: requestUrl`${this.auth.baseUrl}/v1/chat/completions`,
			timeout: request.config.timeout,
			body: {
				model: request.modelId,
				messages,
				systemInstruction,
				reasoningEffort: mapReasoningEffortForCli(request.config.reasoningEffort),
				stream: false,
				timeoutMs: request.config.timeout,
				cwd: this.auth.defaultCwd,
			},
		});

		const content: MessageContent[] = [];
		if (response.reasoning) {
			content.push({ type: 'reasoning', text: response.reasoning });
		}
		content.push({ type: 'text', text: response.content ?? '' });

		const usage: TokenUsage | undefined = response.usage
			? {
					promptTokens: response.usage.promptTokens ?? 0,
					completionTokens: response.usage.completionTokens ?? 0,
					totalTokens: response.usage.totalTokens ?? 0,
					...(response.usage.cacheReadTokens !== undefined
						? { inputTokenDetails: { cacheRead: response.usage.cacheReadTokens } }
						: {}),
					...(response.usage.thinkingTokens !== undefined
						? { outputTokenDetails: { reasoning: response.usage.thinkingTokens } }
						: {}),
				}
			: undefined;

		return {
			id: response.id,
			finishReason: response.finishReason ?? 'stop',
			usage,
			message: {
				role: 'assistant',
				content,
				id: response.id,
			},
		};
	}

	async *stream(request: ProviderGenerationRequest): AsyncIterable<StreamChunk> {
		this.assertSupportedCapabilities(request);
		const { systemInstruction, messages } = toBridgeMessages(request.messages);

		const bodyStream = await this.transport.requestStream({
			method: 'POST',
			url: requestUrl`${this.auth.baseUrl}/v1/chat/completions`,
			timeout: request.config.timeout,
			body: {
				model: request.modelId,
				messages,
				systemInstruction,
				reasoningEffort: mapReasoningEffortForCli(request.config.reasoningEffort),
				stream: true,
				timeoutMs: request.config.timeout,
				cwd: this.auth.defaultCwd,
			},
		});

		for await (const sse of parseSSEStream(toAsyncIterator(bodyStream))) {
			if (!sse.data || sse.data === '[DONE]') continue;
			let event: BridgeStreamPayload;
			try {
				event = JSON.parse(sse.data) as BridgeStreamPayload;
			} catch {
				continue;
			}

			if (event.type === 'text-delta' && typeof event.delta === 'string') {
				yield { type: 'text-delta', delta: event.delta };
			} else if (event.type === 'reasoning-delta' && typeof event.delta === 'string') {
				yield { type: 'reasoning-delta', delta: event.delta };
			} else if (event.type === 'error') {
				throw classifyAntigravityError({
					status: event.status,
					message: event.message ?? 'Bridge stream failed',
					error: { code: event.code, message: event.message },
				});
			} else if (event.type === 'finish') {
				yield {
					type: 'finish',
					finishReason: event.finishReason ?? 'stop',
					usage: event.usage
						? {
								promptTokens: event.usage.promptTokens ?? 0,
								completionTokens: event.usage.completionTokens ?? 0,
								totalTokens: event.usage.totalTokens ?? 0,
								...(event.usage.cacheReadTokens !== undefined
									? { inputTokenDetails: { cacheRead: event.usage.cacheReadTokens } }
									: {}),
								...(event.usage.thinkingTokens !== undefined
									? { outputTokenDetails: { reasoning: event.usage.thinkingTokens } }
									: {}),
							}
						: undefined,
				};
			}
		}
	}
}

type VertexPart =
	| { text: string; thought?: boolean }
	| { inlineData: { mimeType: string; data: string } }
	| { functionCall: { name: string; args: Record<string, unknown> } }
	| { functionResponse: { name: string; response: Record<string, unknown> } };

interface VertexContent {
	role: 'user' | 'model';
	parts: VertexPart[];
}

interface VertexGenerateResponse {
	responseId?: string;
	candidates?: Array<{
		content?: { role?: string; parts?: VertexPart[] };
		finishReason?: string;
	}>;
	usageMetadata?: {
		promptTokenCount?: number;
		candidatesTokenCount?: number;
		thoughtsTokenCount?: number;
		cachedContentTokenCount?: number;
		totalTokenCount?: number;
	};
	promptFeedback?: {
		blockReason?: string;
	};
}

function toBase64Data(data: string | Uint8Array): string {
	if (typeof data === 'string') {
		const commaIdx = data.indexOf(',');
		if (data.startsWith('data:') && commaIdx !== -1) {
			return data.slice(commaIdx + 1);
		}
		return data;
	}
	return Buffer.from(data).toString('base64');
}

function toVertexRequestParts(messages: Message[]): {
	systemInstruction?: { parts: Array<{ text: string }> };
	contents: VertexContent[];
} {
	const systemTexts: string[] = [];
	const contents: VertexContent[] = [];
	const callIdToName = new Map<string, string>();

	for (const msg of messages) {
		if (msg.role === 'system') {
			for (const block of msg.content) {
				if (block.type === 'text' && block.text) {
					systemTexts.push(block.text);
				}
			}
			continue;
		}

		const parts: VertexPart[] = [];
		for (const block of msg.content) {
			if (block.type === 'text') {
				if (block.text.length > 0) {
					parts.push({ text: block.text });
				}
			} else if (block.type === 'file') {
				parts.push({
					inlineData: {
						mimeType: block.mediaType ?? 'application/octet-stream',
						data: toBase64Data(block.data),
					},
				});
			} else if (block.type === 'tool-call') {
				if (block.toolCallId) {
					callIdToName.set(block.toolCallId, block.toolName);
				}
				let parsedArgs: Record<string, unknown> = {};
				try {
					parsedArgs = JSON.parse(block.input) as Record<string, unknown>;
				} catch {
					parsedArgs = {};
				}
				parts.push({
					functionCall: {
						name: block.toolName,
						args: parsedArgs,
					},
				});
			} else if (block.type === 'tool-result') {
				const fnName = callIdToName.get(block.toolCallId) ?? block.toolCallId;
				const responseObj =
					typeof block.result === 'object' && block.result !== null && !Array.isArray(block.result)
						? (block.result as Record<string, unknown>)
						: { result: block.result };
				parts.push({
					functionResponse: {
						name: fnName,
						response: responseObj,
					},
				});
			}
		}

		if (parts.length > 0) {
			contents.push({
				role: msg.role === 'assistant' ? 'model' : 'user',
				parts,
			});
		}
	}

	return {
		...(systemTexts.length > 0 ? { systemInstruction: { parts: [{ text: systemTexts.join('\n\n') }] } } : {}),
		contents,
	};
}

function mapVertexFinishReason(reason?: string): FinishReason {
	switch (reason) {
		case 'STOP':
			return 'stop';
		case 'MAX_TOKENS':
			return 'length';
		case 'SAFETY':
		case 'RECITATION':
		case 'BLOCKLIST':
		case 'PROHIBITED_CONTENT':
			return 'content-filter';
		default:
			return 'other';
	}
}

function mapVertexUsage(usage?: VertexGenerateResponse['usageMetadata']): TokenUsage | undefined {
	if (!usage) return undefined;
	const promptTokens = usage.promptTokenCount ?? 0;
	const completionTokens = usage.candidatesTokenCount ?? 0;
	const totalTokens = usage.totalTokenCount ?? promptTokens + completionTokens;
	return {
		promptTokens,
		completionTokens,
		totalTokens,
		...(usage.cachedContentTokenCount !== undefined
			? { inputTokenDetails: { cacheRead: usage.cachedContentTokenCount } }
			: {}),
		...(usage.thoughtsTokenCount !== undefined
			? { outputTokenDetails: { reasoning: usage.thoughtsTokenCount } }
			: {}),
	};
}

function toVertexThinkingLevel(effort?: ReasoningEffort): string | undefined {
	switch (effort) {
		case 'low':
			return 'LOW';
		case 'medium':
			return 'MEDIUM';
		case 'high':
		case 'xhigh':
		case 'max':
			return 'HIGH';
		default:
			return undefined;
	}
}

function sanitizeJsonSchemaForVertex(schema: unknown): Record<string, unknown> {
	if (typeof schema !== 'object' || schema === null) {
		return { type: 'object', properties: {} };
	}
	const copy: Record<string, unknown> = {};
	for (const [key, val] of Object.entries(schema as Record<string, unknown>)) {
		if (key === '$schema' || key === 'additionalProperties') continue;
		if (key === 'properties' && typeof val === 'object' && val !== null) {
			const nested: Record<string, unknown> = {};
			for (const [propKey, propVal] of Object.entries(val as Record<string, unknown>)) {
				nested[propKey] = sanitizeJsonSchemaForVertex(propVal);
			}
			copy[key] = nested;
		} else if (key === 'items' && typeof val === 'object' && val !== null) {
			copy[key] = sanitizeJsonSchemaForVertex(val);
		} else {
			copy[key] = val;
		}
	}
	return copy;
}

export class VertexOAuthProviderAdapter implements AntigravityProviderAdapter {
	constructor(
		private readonly auth: GoogleOAuth2AuthContext,
		private readonly transport: AntigravityTransport,
	) {}

	private buildRequestBody(request: ProviderGenerationRequest): Record<string, unknown> {
		const { systemInstruction, contents } = toVertexRequestParts(request.messages);
		const generationConfig: Record<string, unknown> = {};

		if (request.config.temperature !== undefined) {
			generationConfig.temperature = request.config.temperature;
		}
		if (request.config.maxTokens !== undefined && request.config.maxTokens > 0) {
			generationConfig.maxOutputTokens = request.config.maxTokens;
		}
		if (request.config.topP !== undefined) {
			generationConfig.topP = request.config.topP;
		}
		if (request.config.topK !== undefined && request.config.topK > 0) {
			generationConfig.topK = request.config.topK;
		}
		if (request.config.stopSequences?.length) {
			generationConfig.stopSequences = request.config.stopSequences;
		}

		const thinkingLevel = toVertexThinkingLevel(request.config.reasoningEffort);
		if (thinkingLevel) {
			generationConfig.thinkingConfig = { thinkingLevel };
		}

		const functionDeclarations = request.tools
			.filter((t): t is Extract<Tool, { type: 'function' }> => t.type === 'function')
			.map((tool) => ({
				name: tool.name,
				description: tool.description ?? '',
				parameters: sanitizeJsonSchemaForVertex(getParametersJsonSchema(tool)),
			}));

		return {
			...(systemInstruction ? { systemInstruction } : {}),
			contents,
			...(Object.keys(generationConfig).length > 0 ? { generationConfig } : {}),
			...(functionDeclarations.length > 0 ? { tools: [{ functionDeclarations }] } : {}),
		};
	}

	async generate(request: ProviderGenerationRequest): Promise<GenerateResult> {
		const body = this.buildRequestBody(request);
		const url = requestUrl`https://${this.auth.host}/v1/projects/${this.auth.projectId}/locations/${this.auth.location}/publishers/google/models/${request.modelId}:generateContent`;

		const response = await this.transport.requestJson<VertexGenerateResponse>({
			method: 'POST',
			url,
			body,
			timeout: request.config.timeout,
		});

		if (response.promptFeedback?.blockReason) {
			throw new AntigravityError(
				`Prompt blocked by safety policy (${response.promptFeedback.blockReason})`,
				{
					code: 'PROVIDER_ERROR',
					status: 400,
					retryable: false,
				},
			);
		}

		const candidate = response.candidates?.[0];
		const parts = candidate?.content?.parts ?? [];
		const content: MessageContent[] = [];
		let hasToolCall = false;

		for (let idx = 0; idx < parts.length; idx += 1) {
			const part = parts[idx];
			if ('text' in part && typeof part.text === 'string') {
				if (part.thought) {
					content.push({ type: 'reasoning', text: part.text });
				} else {
					content.push({ type: 'text', text: part.text });
				}
			} else if ('functionCall' in part && part.functionCall) {
				hasToolCall = true;
				const toolCall: ContentToolCall = {
					type: 'tool-call',
					toolCallId: `call_${response.responseId ?? 'vertex'}_${idx}`,
					toolName: part.functionCall.name,
					input: JSON.stringify(part.functionCall.args ?? {}),
				};
				content.push(toolCall);
			}
		}

		if (content.length === 0) {
			content.push({ type: 'text', text: '' });
		}

		return {
			id: response.responseId,
			finishReason: hasToolCall ? 'tool-calls' : mapVertexFinishReason(candidate?.finishReason),
			usage: mapVertexUsage(response.usageMetadata),
			message: {
				role: 'assistant',
				content,
				id: response.responseId,
			},
		};
	}

	async *stream(request: ProviderGenerationRequest): AsyncIterable<StreamChunk> {
		const body = this.buildRequestBody(request);
		const url = requestUrl`https://${this.auth.host}/v1/projects/${this.auth.projectId}/locations/${this.auth.location}/publishers/google/models/${request.modelId}:streamGenerateContent`;

		const streamBody = await this.transport.requestStream({
			method: 'POST',
			url,
			qs: { alt: 'sse' },
			body,
			timeout: request.config.timeout,
		});

		let lastFinishReason: FinishReason = 'stop';
		let lastUsage: TokenUsage | undefined;
		let callCounter = 0;

		for await (const sse of parseSSEStream(toAsyncIterator(streamBody))) {
			if (!sse.data || sse.data === '[DONE]') continue;
			let chunk: VertexGenerateResponse;
			try {
				chunk = JSON.parse(sse.data) as VertexGenerateResponse;
			} catch {
				continue;
			}

			if (chunk.promptFeedback?.blockReason) {
				throw new AntigravityError(
					`Prompt blocked by safety policy (${chunk.promptFeedback.blockReason})`,
					{
						code: 'PROVIDER_ERROR',
						status: 400,
						retryable: false,
					},
				);
			}

			const candidate = chunk.candidates?.[0];
			const parts = candidate?.content?.parts ?? [];
			for (const part of parts) {
				if ('text' in part && typeof part.text === 'string' && part.text.length > 0) {
					if (part.thought) {
						yield { type: 'reasoning-delta', delta: part.text };
					} else {
						yield { type: 'text-delta', delta: part.text };
					}
				} else if ('functionCall' in part && part.functionCall) {
					const callId = `call_${chunk.responseId ?? 'vertex'}_${callCounter++}`;
					lastFinishReason = 'tool-calls';
					yield {
						type: 'tool-call-delta',
						id: callId,
						name: part.functionCall.name,
						argumentsDelta: JSON.stringify(part.functionCall.args ?? {}),
					};
				}
			}

			if (candidate?.finishReason && lastFinishReason !== 'tool-calls') {
				lastFinishReason = mapVertexFinishReason(candidate.finishReason);
			}
			if (chunk.usageMetadata) {
				lastUsage = mapVertexUsage(chunk.usageMetadata);
			}
		}

		yield {
			type: 'finish',
			finishReason: lastFinishReason,
			usage: lastUsage,
		};
	}
}

export function createProviderAdapter(
	auth: ResolvedAuthContext,
	transport: AntigravityTransport,
): AntigravityProviderAdapter {
	if (auth.mode === 'googleOAuth2') {
		return new VertexOAuthProviderAdapter(auth, transport);
	}
	return new BridgeProviderAdapter(auth, transport);
}
