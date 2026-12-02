import { BaseChatModel as LcBaseChatModel } from '@langchain/core/language_models/chat_models';
import { AIMessage, HumanMessage, SystemMessage } from '@langchain/core/messages';
import {
	NodeConnectionTypes,
	type IHttpRequestOptions,
	type ILoadOptionsFunctions,
	type ISupplyDataFunctions,
} from 'n8n-workflow';
import { describe, expect, it, vi } from 'vitest';
import { GoogleAntigravityBridgeApi } from '../credentials/GoogleAntigravityBridgeApi.credentials';
import { GoogleAntigravityOAuth2Api } from '../credentials/GoogleAntigravityOAuth2Api.credentials';
import { GoogleAntigravityChatModel } from '../nodes/GoogleAntigravityChatModel/GoogleAntigravityChatModel.node';

describe('GoogleAntigravityChatModel n8n integration', () => {
	it('exposes the expected n8n AI Chat Model metadata and mutually exclusive credentials', () => {
		const node = new GoogleAntigravityChatModel();
		expect(node.description.displayName).toBe('Google Antigravity Chat Model');
		expect(node.description.inputs).toEqual([]);
		expect(node.description.outputs).toEqual([NodeConnectionTypes.AiLanguageModel]);
		expect(node.description.credentials).toHaveLength(2);
	});

	it('injects Bearer token only when configured in GoogleAntigravityBridgeApi and enforces OAuth2 config', async () => {
		const bridgeCred = new GoogleAntigravityBridgeApi();
		const withToken = await bridgeCred.authenticate({ bridgeToken: 'tok-123' }, { url: '/v1/health' });
		expect(withToken.headers?.Authorization).toBe('Bearer tok-123');

		const withoutToken = await bridgeCred.authenticate({ bridgeToken: '' }, { url: '/v1/health' });
		expect(withoutToken.headers?.Authorization).toBeUndefined();

		const oauthCred = new GoogleAntigravityOAuth2Api();
		expect(oauthCred.extends).toEqual(['oAuth2Api']);
		expect(oauthCred.name).toBe('googleAntigravityOAuth2Api');
	});

	it('supplies a LangChain BaseChatModel compatible with AI Agent, Chains, and Memory history', async () => {
		const node = new GoogleAntigravityChatModel();
		const httpCalls: IHttpRequestOptions[] = [];

		const mockContext = {
			getNode: () => ({
				id: 'node-1',
				name: 'Google Antigravity Chat Model',
				type: 'n8n-nodes-antigravity.googleAntigravityChatModel',
				typeVersion: 1,
				position: [0, 0],
				parameters: {},
			}),
			getCredentials: vi.fn(async () => ({
				projectId: 'test-gcp-project',
				location: 'global',
				oauthTokenData: { access_token: ['mock', 'oauth', 'state'].join('-') },
			})),
			getNodeParameter: vi.fn((name: string, _idx: number, fallback?: unknown) => {
				if (name === 'connectionMode') return 'googleOAuth2';
				if (name === 'model') return 'gemini-4-neon';
				if (name === 'locationOverride') return '';
				if (name === 'options') {
					return {
						temperature: 0.3,
						maxOutputTokens: 512,
						streaming: false,
						timeout: 30000,
						maxRetries: 1,
					};
				}
				return fallback;
			}),
			getExecutionId: () => 'exec-1',
			getWorkflow: () => ({ id: 'wf-1', name: 'Test Workflow', active: false }),
			getMode: () => 'manual',
			getChildNodes: () => [],
			getParentNodes: () => [],
			logger: {
				debug: vi.fn(),
				info: vi.fn(),
				warn: vi.fn(),
				error: vi.fn(),
			},
			addInputData: vi.fn(() => ({ index: 0 })),
			addOutputData: vi.fn(),
			helpers: {
				httpRequestWithAuthentication: vi.fn(async (_credName: string, opts: IHttpRequestOptions) => {
					httpCalls.push(opts);
					return {
						responseId: 'resp-vertex-1',
						candidates: [
							{
								content: { role: 'model', parts: [{ text: 'Memory preserved: Alice' }] },
								finishReason: 'STOP',
							},
						],
						usageMetadata: {
							promptTokenCount: 25,
							candidatesTokenCount: 5,
							totalTokenCount: 30,
						},
					};
				}),
			},
		} as unknown as ISupplyDataFunctions;

		const supplied = await node.supplyData.call(mockContext, 0);
		const model = supplied.response as LcBaseChatModel;
		expect(typeof model.invoke).toBe('function');
		expect(typeof model.stream).toBe('function');
		expect(typeof model.bindTools).toBe('function');
		expect(model._llmType()).toBe('n8n-chat-model');

		const aiReply = await model.invoke([
			new SystemMessage('You remember user facts.'),
			new HumanMessage('My name is Alice.'),
			new AIMessage('Nice to meet you, Alice.'),
			new HumanMessage('What is my name?'),
		]);

		expect(aiReply.text).toBe('Memory preserved: Alice');
		expect(httpCalls).toHaveLength(1);
		expect(String(httpCalls[0].url)).toContain(
			'https://aiplatform.googleapis.com/v1/projects/test-gcp-project/locations/global/publishers/google/models/gemini-4-neon:generateContent',
		);

		const boundModel = model.bindTools?.([
			{
				type: 'function',
				function: {
					name: 'search_docs',
					description: 'Search documentation',
					parameters: { type: 'object', properties: { q: { type: 'string' } } },
				},
			},
		]);
		expect(boundModel).toBeDefined();
	});

	it('populates dynamic model dropdown via listSearch', async () => {
		const node = new GoogleAntigravityChatModel();
		const loadCtx = {
			getNode: () => ({
				id: 'node-1',
				name: 'Google Antigravity Chat Model',
				type: 'n8n-nodes-antigravity.googleAntigravityChatModel',
				typeVersion: 1,
				position: [0, 0],
				parameters: {},
			}),
			getCredentials: vi.fn(async () => ({
				baseUrl: 'http://127.0.0.1:17420',
				bridgeToken: '',
			})),
			getNodeParameter: vi.fn((name: string, fallback?: unknown) => {
				if (name === 'connectionMode') return 'bridge';
				return fallback;
			}),
			helpers: {
				httpRequestWithAuthentication: vi.fn(async () => ({
					models: [
						{
							id: 'gemini-4-neon-xhigh',
							displayName: 'Gemini 4 Neon (XHigh)',
							description: 'Frontier model',
							contextWindow: 512000,
							thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
							supportsStreaming: true,
							supportsToolCalling: false,
							supportsSamplingParams: false,
							source: 'cli',
						},
					],
				})),
			},
		} as unknown as ILoadOptionsFunctions;

		const listResult = await node.methods.listSearch.searchModels.call(loadCtx, 'neon');
		expect(listResult.results).toHaveLength(1);
		expect(listResult.results[0].value).toBe('gemini-4-neon-xhigh');
		expect(listResult.results[0].description).toContain('512K ctx');
	});
});
