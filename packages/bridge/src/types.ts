export type BridgeTransportMode = 'auto' | 'acp' | 'headless';

export type ReasoningEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface BridgeMessage {
	role: 'system' | 'user' | 'assistant' | 'tool';
	content: string;
}

export interface BridgeChatRequest {
	model: string;
	messages: BridgeMessage[];
	systemInstruction?: string;
	reasoningEffort?: ReasoningEffort;
	stream?: boolean;
	timeoutMs?: number;
	cwd?: string;
}

export interface BridgeTokenUsage {
	promptTokens: number;
	completionTokens: number;
	thinkingTokens?: number;
	cacheReadTokens?: number;
	totalTokens: number;
}

export interface BridgeChatResponse {
	id: string;
	model: string;
	content: string;
	reasoning?: string;
	finishReason: 'stop' | 'length' | 'content-filter' | 'error';
	usage?: BridgeTokenUsage;
	transport: 'acp' | 'headless';
}

export type BridgeStreamChunk =
	| {
			type: 'text-delta';
			delta: string;
	  }
	| {
			type: 'reasoning-delta';
			delta: string;
	  }
	| {
			type: 'finish';
			finishReason: 'stop' | 'length' | 'content-filter' | 'error';
			usage?: BridgeTokenUsage;
	  }
	| {
			type: 'error';
			code: BridgeErrorCode;
			message: string;
			status: number;
	  };

export interface BridgeModelDescriptor {
	id: string;
	displayName: string;
	description: string;
	contextWindow?: number;
	thinkingLevels: ReasoningEffort[];
	supportsStreaming: boolean;
	supportsToolCalling: boolean;
	supportsSamplingParams: boolean;
	source: 'cli' | 'catalog';
}

export type BridgeErrorCode =
	| 'AUTH_REQUIRED'
	| 'AUTH_EXPIRED'
	| 'CLI_NOT_FOUND'
	| 'MODEL_UNAVAILABLE'
	| 'RATE_LIMITED'
	| 'CONTEXT_LENGTH_EXCEEDED'
	| 'UNSUPPORTED_CAPABILITY'
	| 'TIMEOUT'
	| 'BAD_REQUEST'
	| 'UNAUTHORIZED'
	| 'FORBIDDEN'
	| 'UNSUPPORTED_MEDIA_TYPE'
	| 'BRIDGE_ERROR';

export interface BridgeHealthStatus {
	status: 'ok' | 'degraded';
	bridgeVersion: string;
	transport: BridgeTransportMode;
	cliAvailable: boolean;
	cliVersion?: string;
	authenticated: boolean;
	authMessage?: string;
	discoveredModelCount: number;
}
