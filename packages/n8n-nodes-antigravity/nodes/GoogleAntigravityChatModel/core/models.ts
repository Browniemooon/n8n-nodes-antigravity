import { requestUrl } from 'n8n-workflow';
import { classifyAntigravityError } from './errors';
import type {
	AntigravityModelInfo,
	AntigravityTransport,
	ReasoningEffort,
	ResolvedAuthContext,
} from './types';

const CURATED_ANTIGRAVITY_MODELS: AntigravityModelInfo[] = [
	{
		id: 'gemini-4-neon',
		displayName: 'Gemini 4 Neon',
		description: 'Frontier reasoning model (up to 512K context; thinking: low/medium/high/xhigh)',
		capabilities: {
			contextWindow: 512000,
			thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
			supportsStreaming: true,
			supportsToolCalling: true,
			supportsSamplingParams: true,
			planAvailability: 'Google AI Pro, Google AI Ultra, Gemini Enterprise',
		},
		source: 'catalog',
	},
	{
		id: 'gemini-4-carbon',
		displayName: 'Gemini 4 Carbon',
		description: 'Deep reasoning model for complex engineering (thinking: low/medium/high)',
		capabilities: {
			thinkingLevels: ['low', 'medium', 'high'],
			supportsStreaming: true,
			supportsToolCalling: true,
			supportsSamplingParams: true,
			planAvailability: 'Google AI Pro, Google AI Ultra, Gemini Enterprise',
		},
		source: 'catalog',
	},
	{
		id: 'gemini-4-hydrogen',
		displayName: 'Gemini 4 Hydrogen',
		description: 'Fast everyday Gemini 4 model (thinking: low/medium/high/xhigh)',
		capabilities: {
			thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
			supportsStreaming: true,
			supportsToolCalling: true,
			supportsSamplingParams: true,
			planAvailability: 'Free, Google AI Plus, Pro, Ultra, Gemini Enterprise',
		},
		source: 'catalog',
	},
	{
		id: 'gemini-4-argon',
		displayName: 'Gemini 4 Argon',
		description: 'Efficient Gemini 4 reasoning model (thinking: medium/high)',
		capabilities: {
			thinkingLevels: ['medium', 'high'],
			supportsStreaming: true,
			supportsToolCalling: true,
			supportsSamplingParams: true,
			planAvailability: 'Gemini Enterprise',
		},
		source: 'catalog',
	},
	{
		id: 'gemini-pro-orchestrator-neon',
		displayName: 'Orchestrator (Neon)',
		description: 'Planner/executor Antigravity CLI orchestrator with Gemini 4 Neon',
		capabilities: {
			thinkingLevels: [],
			supportsStreaming: true,
			supportsToolCalling: false,
			supportsSamplingParams: false,
			planAvailability: 'Google AI Pro, Google AI Ultra (Bridge / agy CLI)',
		},
		source: 'catalog',
	},
	{
		id: 'gemini-pro-orchestrator',
		displayName: 'Orchestrator (Carbon)',
		description: 'Planner/executor Antigravity CLI orchestrator with Gemini 4 Carbon',
		capabilities: {
			thinkingLevels: [],
			supportsStreaming: true,
			supportsToolCalling: false,
			supportsSamplingParams: false,
			planAvailability: 'Google AI Pro, Google AI Ultra, Gemini Enterprise (Bridge / agy CLI)',
		},
		source: 'catalog',
	},
	{
		id: 'gemini-3.8-flash',
		displayName: 'Gemini 3.8 Flash',
		description: 'Balanced Gemini 3.8 Flash model (thinking: medium/high)',
		capabilities: {
			thinkingLevels: ['medium', 'high'],
			supportsStreaming: true,
			supportsToolCalling: true,
			supportsSamplingParams: true,
			planAvailability: 'Gemini Enterprise / Vertex AI',
		},
		source: 'catalog',
	},
	{
		id: 'gemini-3.1-pro-preview',
		displayName: 'Gemini 3.1 Pro Preview',
		description: 'Gemini 3.1 Pro reasoning model',
		capabilities: {
			thinkingLevels: ['high'],
			supportsStreaming: true,
			supportsToolCalling: true,
			supportsSamplingParams: true,
			planAvailability: 'Gemini Enterprise / Vertex AI',
		},
		source: 'catalog',
	},
	{
		id: 'gemini-2.5-flash',
		displayName: 'Gemini 2.5 Flash',
		description: 'Fast multimodal Vertex AI Gemini model',
		capabilities: {
			thinkingLevels: ['low', 'medium', 'high'],
			supportsStreaming: true,
			supportsToolCalling: true,
			supportsSamplingParams: true,
			planAvailability: 'Google Cloud Vertex AI',
		},
		source: 'catalog',
	},
	{
		id: 'claude-sonnet-5-5',
		displayName: 'Claude Sonnet 5.5 (Thinking)',
		description: 'Partner model on Pro/Ultra or enabled Enterprise projects',
		capabilities: {
			thinkingLevels: ['low', 'medium', 'high', 'max'],
			supportsStreaming: true,
			supportsToolCalling: false,
			supportsSamplingParams: false,
			planAvailability: 'Google AI Pro, Google AI Ultra, Gemini Enterprise',
		},
		source: 'catalog',
	},
	{
		id: 'claude-opus-5-5',
		displayName: 'Claude Opus 5.5 (Thinking)',
		description: 'Partner model on Pro/Ultra or enabled Enterprise projects',
		capabilities: {
			thinkingLevels: ['low', 'medium', 'high', 'max'],
			supportsStreaming: true,
			supportsToolCalling: false,
			supportsSamplingParams: false,
			planAvailability: 'Google AI Pro, Google AI Ultra, Gemini Enterprise',
		},
		source: 'catalog',
	},
];

export function getCatalogModels(mode?: 'bridge' | 'googleOAuth2'): AntigravityModelInfo[] {
	return CURATED_ANTIGRAVITY_MODELS.map((item) => {
		if (mode === 'bridge') {
			return {
				...item,
				capabilities: {
					...item.capabilities,
					supportsToolCalling: false,
					supportsSamplingParams: false,
				},
			};
		}
		return item;
	}).filter((item) => {
		if (mode === 'googleOAuth2') {
			return !item.id.startsWith('gemini-pro-orchestrator');
		}
		return true;
	});
}

export function findCatalogModel(modelId: string): AntigravityModelInfo | undefined {
	const exact = CURATED_ANTIGRAVITY_MODELS.find((m) => m.id === modelId);
	if (exact) return exact;
	const base = modelId.replace(/-(low|medium|high|xhigh|max)$/i, '');
	return CURATED_ANTIGRAVITY_MODELS.find((m) => m.id === base);
}

interface RawBridgeModelsPayload {
	models?: Array<{
		id?: unknown;
		displayName?: unknown;
		description?: unknown;
		contextWindow?: unknown;
		thinkingLevels?: unknown;
		supportsStreaming?: unknown;
		supportsToolCalling?: unknown;
		supportsSamplingParams?: unknown;
		source?: unknown;
	}>;
}

interface RawVertexModelsPayload {
	publisherModels?: Array<{
		name?: unknown;
		versionId?: unknown;
		launchStage?: unknown;
		supportedActions?: unknown;
	}>;
}

function parseThinkingLevels(raw: unknown, fallback: ReasoningEffort[]): ReasoningEffort[] {
	if (!Array.isArray(raw)) return fallback;
	const valid = raw.filter(
		(v): v is ReasoningEffort =>
			v === 'low' || v === 'medium' || v === 'high' || v === 'xhigh' || v === 'max',
	);
	return valid.length > 0 ? valid : fallback;
}

function isVertexChatModelId(id: string): boolean {
	const lower = id.toLowerCase();
	if (!lower.startsWith('gemini')) return false;
	return !lower.includes('embedding') && !lower.includes('imagen') && !lower.includes('veo');
}

export function formatCapabilitiesSummary(model: AntigravityModelInfo): string {
	const parts: string[] = [];
	if (model.capabilities.contextWindow) {
		parts.push(`${Math.round(model.capabilities.contextWindow / 1000)}K ctx`);
	}
	if (model.capabilities.thinkingLevels.length > 0) {
		parts.push(`thinking: ${model.capabilities.thinkingLevels.join('/')}`);
	}
	parts.push(model.capabilities.supportsToolCalling ? 'tools' : 'chat/agent');
	if (model.capabilities.supportsStreaming) {
		parts.push('streaming');
	}
	return `${model.description} [${parts.join(' · ')}]`;
}

export async function discoverModels(
	auth: ResolvedAuthContext,
	transport: AntigravityTransport,
	options?: { allowFallback?: boolean },
): Promise<{ models: AntigravityModelInfo[]; usedFallback: boolean; warning?: string }> {
	const allowFallback = options?.allowFallback ?? true;

	try {
		if (auth.mode === 'bridge') {
			const payload = await transport.requestJson<RawBridgeModelsPayload>({
				method: 'GET',
				url: requestUrl`${auth.baseUrl}/v1/models`,
				timeout: 15000,
			});
			const list = Array.isArray(payload?.models) ? payload.models : [];
			const models: AntigravityModelInfo[] = [];
			for (const entry of list) {
				if (typeof entry.id !== 'string' || !entry.id.trim()) continue;
				const id = entry.id.trim();
				const catalog = findCatalogModel(id);
				models.push({
					id,
					displayName:
						typeof entry.displayName === 'string' && entry.displayName.trim()
							? entry.displayName.trim()
							: (catalog?.displayName ?? id),
					description:
						typeof entry.description === 'string' && entry.description.trim()
							? entry.description.trim()
							: (catalog?.description ?? `Antigravity model (${id})`),
					capabilities: {
						contextWindow:
							typeof entry.contextWindow === 'number'
								? entry.contextWindow
								: catalog?.capabilities.contextWindow,
						thinkingLevels: parseThinkingLevels(
							entry.thinkingLevels,
							catalog?.capabilities.thinkingLevels ?? [],
						),
						supportsStreaming: entry.supportsStreaming !== false,
						supportsToolCalling: entry.supportsToolCalling === true,
						supportsSamplingParams: entry.supportsSamplingParams === true,
						planAvailability: catalog?.capabilities.planAvailability ?? 'Signed-in Antigravity account',
					},
					source: entry.source === 'catalog' ? 'catalog' : 'live',
				});
			}

			if (models.length > 0) {
				return { models, usedFallback: false };
			}
		} else {
			const payload = await transport.requestJson<RawVertexModelsPayload>({
				method: 'GET',
				url: requestUrl`https://${auth.host}/v1beta1/publishers/google/models`,
				qs: { pageSize: 100 },
				timeout: 15000,
			});
			const rawModels = Array.isArray(payload?.publisherModels) ? payload.publisherModels : [];
			const seen = new Set<string>();
			const discovered: AntigravityModelInfo[] = [];

			for (const item of rawModels) {
				if (typeof item.name !== 'string') continue;
				const id = item.name.split('/').pop()?.trim() ?? '';
				if (!id || seen.has(id) || !isVertexChatModelId(id)) continue;
				seen.add(id);
				const catalog = findCatalogModel(id);
				discovered.push({
					id,
					displayName: catalog?.displayName ?? id,
					description: catalog?.description ?? `Vertex AI Google model (${id})`,
					capabilities: catalog?.capabilities ?? {
						thinkingLevels: ['low', 'medium', 'high'],
						supportsStreaming: true,
						supportsToolCalling: true,
						supportsSamplingParams: true,
						planAvailability: 'Google Cloud / Gemini Enterprise',
					},
					source: 'live',
				});
			}

			for (const curated of getCatalogModels('googleOAuth2')) {
				if (!seen.has(curated.id)) {
					discovered.push(curated);
				}
			}

			if (discovered.length > 0) {
				return { models: discovered, usedFallback: false };
			}
		}
	} catch (err) {
		const classified = classifyAntigravityError(err);
		if (
			!allowFallback ||
			classified.code === 'INVALID_CREDENTIALS' ||
			classified.code === 'AUTH_EXPIRED'
		) {
			return {
				models: allowFallback ? getCatalogModels(auth.mode) : [],
				usedFallback: true,
				warning: classified.message,
			};
		}
		return {
			models: getCatalogModels(auth.mode),
			usedFallback: true,
			warning: classified.message,
		};
	}

	return {
		models: getCatalogModels(auth.mode),
		usedFallback: true,
	};
}
