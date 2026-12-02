import { describe, expect, it } from 'vitest';
import { discoverModels, formatCapabilitiesSummary } from '../nodes/GoogleAntigravityChatModel/core/models';
import type { AntigravityTransport, ResolvedAuthContext } from '../nodes/GoogleAntigravityChatModel/core/types';

describe('Model discovery', () => {
	it('discovers models dynamically from Local Bridge and preserves capabilities', async () => {
		const auth: ResolvedAuthContext = {
			mode: 'bridge',
			credentialType: 'googleAntigravityBridgeApi',
			baseUrl: 'http://127.0.0.1:17420',
		};
		const transport: AntigravityTransport = {
			async requestJson<T>() {
				return {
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
				} as T;
			},
			async requestStream() {
				throw new Error('Unused');
			},
		};

		const result = await discoverModels(auth, transport);
		expect(result.usedFallback).toBe(false);
		expect(result.models).toHaveLength(1);
		expect(result.models[0].id).toBe('gemini-4-neon-xhigh');
		expect(formatCapabilitiesSummary(result.models[0])).toContain('512K ctx');
		expect(formatCapabilitiesSummary(result.models[0])).toContain('streaming');
	});

	it('falls back to curated catalog when live discovery fails', async () => {
		const auth: ResolvedAuthContext = {
			mode: 'bridge',
			credentialType: 'googleAntigravityBridgeApi',
			baseUrl: 'http://127.0.0.1:17420',
		};
		const transport: AntigravityTransport = {
			async requestJson() {
				throw { code: 'ECONNREFUSED', message: 'connect ECONNREFUSED 127.0.0.1:17420' };
			},
			async requestStream() {
				throw new Error('Unused');
			},
		};

		const result = await discoverModels(auth, transport, { allowFallback: true });
		expect(result.usedFallback).toBe(true);
		expect(result.models.some((m) => m.id === 'gemini-4-hydrogen')).toBe(true);
		expect(result.warning).toContain('Network connection failed');
	});

	it('discovers publisher Gemini models on Vertex AI and filters non-chat models', async () => {
		const auth: ResolvedAuthContext = {
			mode: 'googleOAuth2',
			credentialType: 'googleAntigravityOAuth2Api',
			projectId: 'my-project-123',
			location: 'global',
			host: 'aiplatform.googleapis.com',
		};
		const transport: AntigravityTransport = {
			async requestJson<T>() {
				return {
					publisherModels: [
						{ name: 'publishers/google/models/gemini-4-carbon' },
						{ name: 'publishers/google/models/text-embedding-005' },
						{ name: 'publishers/google/models/imagen-3.0-generate-002' },
					],
				} as T;
			},
			async requestStream() {
				throw new Error('Unused');
			},
		};

		const result = await discoverModels(auth, transport);
		expect(result.usedFallback).toBe(false);
		expect(result.models.some((m) => m.id === 'gemini-4-carbon')).toBe(true);
		expect(result.models.some((m) => m.id === 'text-embedding-005')).toBe(false);
		expect(result.models.some((m) => m.id === 'imagen-3.0-generate-002')).toBe(false);
	});

	it('surfaces authentication and expiration failures even when allowFallback is enabled', async () => {
		const auth: ResolvedAuthContext = {
			mode: 'bridge',
			credentialType: 'googleAntigravityBridgeApi',
			baseUrl: 'http://127.0.0.1:17420',
		};
		const unauthorizedTransport: AntigravityTransport = {
			async requestJson() {
				throw { status: 401, message: 'Unauthorized' };
			},
			async requestStream() {
				throw new Error('Unused');
			},
		};
		await expect(discoverModels(auth, unauthorizedTransport, { allowFallback: true })).rejects.toMatchObject({
			code: 'INVALID_CREDENTIALS',
		});

		const expiredTransport: AntigravityTransport = {
			async requestJson() {
				throw { message: 'invalid_grant: Token has been expired' };
			},
			async requestStream() {
				throw new Error('Unused');
			},
		};
		await expect(discoverModels(auth, expiredTransport, { allowFallback: true })).rejects.toMatchObject({
			code: 'AUTH_EXPIRED',
		});
	});
});
