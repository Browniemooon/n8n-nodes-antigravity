import type { IHttpRequestMethods, IHttpRequestOptions, INode, RequestUrl } from 'n8n-workflow';
import type { ChatModelConfig } from '@n8n/ai-node-sdk';

export type ConnectionMode = 'bridge' | 'googleOAuth2';

export type ReasoningEffort = 'default' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export type AntigravityErrorCode =
	| 'INVALID_CREDENTIALS'
	| 'AUTH_EXPIRED'
	| 'MODEL_UNAVAILABLE'
	| 'RATE_LIMITED'
	| 'NETWORK_ERROR'
	| 'TIMEOUT'
	| 'UNSUPPORTED_CAPABILITY'
	| 'CONTEXT_LENGTH_EXCEEDED'
	| 'PROVIDER_ERROR';

export interface AntigravityModelCapabilities {
	contextWindow?: number;
	thinkingLevels: ReasoningEffort[];
	supportsStreaming: boolean;
	supportsToolCalling: boolean;
	supportsSamplingParams: boolean;
	planAvailability: string;
}

export interface AntigravityModelInfo {
	id: string;
	displayName: string;
	description: string;
	capabilities: AntigravityModelCapabilities;
	source: 'live' | 'catalog';
}

export interface BridgeAuthContext {
	mode: 'bridge';
	credentialType: 'googleAntigravityBridgeApi';
	baseUrl: string;
	defaultCwd?: string;
}

export interface GoogleOAuth2AuthContext {
	mode: 'googleOAuth2';
	credentialType: 'googleAntigravityOAuth2Api';
	projectId: string;
	location: string;
	host: string;
}

export type ResolvedAuthContext = BridgeAuthContext | GoogleOAuth2AuthContext;

export interface AntigravityChatModelConfig extends ChatModelConfig {
	connectionMode: ConnectionMode;
	reasoningEffort?: ReasoningEffort;
	streaming?: boolean;
	timeout?: number;
	maxRetries?: number;
}

export interface AntigravityRequestOptions {
	method: IHttpRequestMethods;
	url: RequestUrl;
	body?: unknown;
	headers?: Record<string, string>;
	qs?: IHttpRequestOptions['qs'];
	timeout?: number;
}

export interface AntigravityTransport {
	requestJson<T = unknown>(options: AntigravityRequestOptions): Promise<T>;
	requestStream(options: AntigravityRequestOptions): Promise<AsyncIterable<Buffer | Uint8Array>>;
}

export interface ErrorNodeContext {
	node: INode;
}
