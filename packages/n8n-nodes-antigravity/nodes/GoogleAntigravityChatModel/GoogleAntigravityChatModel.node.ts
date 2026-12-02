import type {
	IDataObject,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	INodeListSearchResult,
	INodeType,
	INodeTypeDescription,
	ISupplyDataFunctions,
	SupplyData,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';
import { supplyModel } from '@n8n/ai-node-sdk';
import { resolveAuthContext } from './core/auth';
import { AntigravityChatModel } from './core/chatModel';
import { toN8nNodeError } from './core/errors';
import { discoverModels, formatCapabilitiesSummary } from './core/models';
import { createProviderAdapter } from './core/providerAdapter';
import type {
	AntigravityRequestOptions,
	AntigravityTransport,
	ConnectionMode,
	ReasoningEffort,
} from './core/types';

interface NodeModelOptions {
	maxOutputTokens?: number;
	maxRetries?: number;
	reasoningEffort?: ReasoningEffort;
	streaming?: boolean;
	temperature?: number;
	timeout?: number;
	topK?: number;
	topP?: number;
}

function createN8nTransport(
	context: ISupplyDataFunctions | ILoadOptionsFunctions,
	credentialName: string,
): AntigravityTransport {
	return {
		async requestJson<T = unknown>(options: AntigravityRequestOptions): Promise<T> {
			const requestOptions: IHttpRequestOptions = {
				method: options.method,
				url: options.url as unknown as string,
				body: options.body as IDataObject | undefined,
				headers: options.headers,
				qs: options.qs,
				json: true,
				timeout: options.timeout,
			};
			return (await context.helpers.httpRequestWithAuthentication.call(
				context,
				credentialName,
				requestOptions,
			)) as T;
		},
		async requestStream(
			options: AntigravityRequestOptions,
		): Promise<AsyncIterable<Buffer | Uint8Array>> {
			const requestOptions: IHttpRequestOptions = {
				method: options.method,
				url: options.url as unknown as string,
				body: options.body as IDataObject | undefined,
				headers: options.headers,
				qs: options.qs,
				encoding: 'stream',
				timeout: options.timeout,
			};
			return (await context.helpers.httpRequestWithAuthentication.call(
				context,
				credentialName,
				requestOptions,
			)) as AsyncIterable<Buffer | Uint8Array>;
		},
	};
}

export class GoogleAntigravityChatModel implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Google Antigravity Chat Model',
		name: 'googleAntigravityChatModel',
		icon: {
			light: 'file:../../icons/antigravity.svg',
			dark: 'file:../../icons/antigravity.dark.svg',
		},
		group: ['transform'],
		version: [1],
		subtitle: '={{$parameter["model"]?.value || "Select model"}}',
		description:
			'Use Google Antigravity models via the official local agy CLI bridge or Google Cloud OAuth2 (Gemini Enterprise / Vertex AI)',
		defaults: {
			name: 'Google Antigravity Chat Model',
		},
		codex: {
			categories: ['AI'],
			subcategories: {
				AI: ['Language Models'],
				'Language Models': ['Chat Models (Recommended)'],
			},
			resources: {
				primaryDocumentation: [
					{
						url: 'https://antigravity.google/docs/overview',
					},
				],
			},
		},
		inputs: [],
		outputs: [NodeConnectionTypes.AiLanguageModel],
		outputNames: ['Model'],
		credentials: [
			{
				name: 'googleAntigravityBridgeApi',
				required: true,
				displayOptions: {
					show: {
						connectionMode: ['bridge'],
					},
				},
			},
			{
				name: 'googleAntigravityOAuth2Api',
				required: true,
				displayOptions: {
					show: {
						connectionMode: ['googleOAuth2'],
					},
				},
			},
		],
		properties: [
			{
				displayName:
					'Connect this node to the <b>Chat Model</b> input of an AI Agent, Basic LLM Chain, or Memory-backed chain.',
				name: 'connectionNotice',
				type: 'notice',
				default: '',
			},
			{
				displayName: 'Connection Mode',
				name: 'connectionMode',
				type: 'options',
				noDataExpression: true,
				default: 'bridge',
				description:
					'Choose how to connect to Google Antigravity models without a separately purchased Gemini AI Studio key',
				options: [
					{
						name: 'Local Antigravity Bridge (CLI / Google Account)',
						value: 'bridge',
						description:
							'Connects to the locally running n8n-antigravity-bridge wrapping the official agy CLI signed into your Google Antigravity account',
					},
					{
						name: 'Google Cloud OAuth2 (Gemini Enterprise / Vertex AI)',
						value: 'googleOAuth2',
						description:
							'Direct Google OAuth2 connection to aiplatform.googleapis.com with automatic token refresh and full AI Agent tool calling',
					},
				],
			},
			{
				displayName:
					'Local Bridge mode runs the unmodified agy CLI under your Antigravity account. Sampling parameters (temperature, max tokens) are managed by agy, and external AI Agent sub-tools require Google Cloud OAuth2 mode.',
				name: 'bridgeCapabilitiesNotice',
				type: 'notice',
				default: '',
				displayOptions: {
					show: {
						connectionMode: ['bridge'],
					},
				},
			},
			{
				displayName: 'Model',
				name: 'model',
				type: 'resourceLocator',
				default: { mode: 'list', value: 'gemini-4-hydrogen' },
				required: true,
				description:
					'Select a discovered Antigravity model from the list or switch to ID mode to enter a custom model slug manually',
				modes: [
					{
						displayName: 'From List',
						name: 'list',
						type: 'list',
						typeOptions: {
							searchListMethod: 'searchModels',
						},
					},
					{
						displayName: 'ID',
						name: 'id',
						type: 'string',
						placeholder: 'gemini-4-neon',
					},
				],
			},
			{
				displayName: 'Region Override',
				name: 'locationOverride',
				type: 'string',
				default: '',
				placeholder: 'global',
				description:
					'Optional Google Cloud region override (e.g. global, us, eu, us-central1). Leave empty to use the region from your OAuth2 credential.',
				displayOptions: {
					show: {
						connectionMode: ['googleOAuth2'],
					},
				},
			},
			{
				displayName: 'Options',
				name: 'options',
				placeholder: 'Add Option',
				description: 'Additional model configuration options',
				type: 'collection',
				default: {},
				options: [
					{
						displayName: 'Max Retries',
						name: 'maxRetries',
						type: 'number',
						default: 2,
						typeOptions: { minValue: 0, maxValue: 10, numberPrecision: 0 },
						description: 'Maximum number of automatic retries on transient rate-limit or network errors',
					},
					{
						displayName: 'Maximum Output Tokens',
						name: 'maxOutputTokens',
						type: 'number',
						default: 2048,
						typeOptions: { minValue: 1, maxValue: 65536, numberPrecision: 0 },
						description:
							'Maximum number of tokens to generate in the response (supported in Google Cloud OAuth2 mode)',
					},
					{
						displayName: 'Reasoning Effort',
						name: 'reasoningEffort',
						type: 'options',
						default: 'default',
						description: 'Thinking depth for reasoning-capable Gemini and partner models',
						options: [
							{
								name: 'Default',
								value: 'default',
							},
							{
								name: 'Extra High',
								value: 'xhigh',
							},
							{
								name: 'High',
								value: 'high',
							},
							{
								name: 'Low',
								value: 'low',
							},
							{
								name: 'Max',
								value: 'max',
							},
							{
								name: 'Medium',
								value: 'medium',
							},
						],
					},
					{
						displayName: 'Streaming',
						name: 'streaming',
						type: 'boolean',
						default: true,
						description: 'Whether to stream incremental response tokens when the workflow supports streaming',
					},
					{
						displayName: 'Temperature',
						name: 'temperature',
						type: 'number',
						default: 0.7,
						typeOptions: { minValue: 0, maxValue: 2, numberPrecision: 1 },
						description:
							'Sampling temperature controlling randomness (supported in Google Cloud OAuth2 mode)',
					},
					{
						displayName: 'Timeout',
						name: 'timeout',
						type: 'number',
						default: 120000,
						typeOptions: { minValue: 1000, maxValue: 600000, numberPrecision: 0 },
						description: 'Maximum request duration in milliseconds',
					},
					{
						displayName: 'Top K',
						name: 'topK',
						type: 'number',
						default: 32,
						typeOptions: { minValue: -1, maxValue: 100, numberPrecision: 0 },
						description: 'Top-K sampling limit (supported in Google Cloud OAuth2 mode)',
					},
					{
						displayName: 'Top P',
						name: 'topP',
						type: 'number',
						default: 1,
						typeOptions: { minValue: 0, maxValue: 1, numberPrecision: 2 },
						description: 'Nucleus sampling probability mass (supported in Google Cloud OAuth2 mode)',
					},
				],
			},
		],
	};

	methods = {
		listSearch: {
			async searchModels(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				const connectionMode = this.getNodeParameter(
					'connectionMode',
					'bridge',
				) as ConnectionMode;
				const credentialName =
					connectionMode === 'googleOAuth2'
						? 'googleAntigravityOAuth2Api'
						: 'googleAntigravityBridgeApi';

				try {
					const credentials = await this.getCredentials(credentialName);
					const locationOverride =
						connectionMode === 'googleOAuth2'
							? (this.getNodeParameter('locationOverride', '') as string)
							: undefined;
					const auth = resolveAuthContext(connectionMode, credentials, { locationOverride });
					const transport = createN8nTransport(this, credentialName);
					const { models } = await discoverModels(auth, transport, { allowFallback: true });

					const term = filter?.trim().toLowerCase() ?? '';
					const filtered = term
						? models.filter(
								(m) =>
									m.id.toLowerCase().includes(term) ||
									m.displayName.toLowerCase().includes(term) ||
									m.description.toLowerCase().includes(term),
							)
						: models;

					return {
						results: filtered.map((m) => ({
							name: `${m.displayName} (${m.id})`,
							value: m.id,
							description: formatCapabilitiesSummary(m),
						})),
					};
				} catch (error) {
					throw toN8nNodeError(this.getNode(), error);
				}
			},
		},
	};

	async supplyData(this: ISupplyDataFunctions, itemIndex: number): Promise<SupplyData> {
		try {
			const connectionMode = this.getNodeParameter(
				'connectionMode',
				itemIndex,
				'bridge',
			) as ConnectionMode;
			const credentialName =
				connectionMode === 'googleOAuth2'
					? 'googleAntigravityOAuth2Api'
					: 'googleAntigravityBridgeApi';

			const credentials = await this.getCredentials(credentialName);
			const modelId = this.getNodeParameter('model', itemIndex, '', {
				extractValue: true,
			}) as string;
			const locationOverride =
				connectionMode === 'googleOAuth2'
					? (this.getNodeParameter('locationOverride', itemIndex, '') as string)
					: undefined;
			const options = this.getNodeParameter('options', itemIndex, {}) as NodeModelOptions;

			if (!modelId || !modelId.trim()) {
				throw toN8nNodeError(this.getNode(), new Error('Model ID is required.'));
			}

			const auth = resolveAuthContext(connectionMode, credentials, { locationOverride });
			const transport = createN8nTransport(this, credentialName);
			const adapter = createProviderAdapter(auth, transport);

			const model = new AntigravityChatModel(modelId.trim(), adapter, {
				connectionMode,
				temperature: options.temperature,
				maxTokens: options.maxOutputTokens,
				topP: options.topP,
				topK: options.topK,
				reasoningEffort: options.reasoningEffort,
				streaming: options.streaming ?? true,
				timeout: options.timeout ?? 120000,
				maxRetries: options.maxRetries ?? 2,
			});

			return supplyModel(this, model);
		} catch (error) {
			throw toN8nNodeError(this.getNode(), error);
		}
	}
}
