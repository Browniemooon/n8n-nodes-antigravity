import { describe, expect, it } from 'vitest';
import {
	assertOAuthTokenState,
	normalizeBridgeBaseUrl,
	resolveAuthContext,
	resolveVertexHost,
	validateGcpProjectId,
} from '../nodes/GoogleAntigravityChatModel/core/auth';

describe('Authentication and configuration validation', () => {
	it('normalizes local bridge URLs and rejects invalid protocols or query strings', () => {
		expect(normalizeBridgeBaseUrl(undefined)).toBe('http://127.0.0.1:17420');
		expect(normalizeBridgeBaseUrl('http://localhost:17420/')).toBe('http://localhost:17420');
		expect(() => normalizeBridgeBaseUrl('ftp://127.0.0.1:17420')).toThrow();
		expect(() => normalizeBridgeBaseUrl('http://127.0.0.1:17420?foo=bar')).toThrow();
	});

	it('resolves official Vertex AI / Gemini Enterprise endpoints cleanly', () => {
		expect(resolveVertexHost('global')).toBe('aiplatform.googleapis.com');
		expect(resolveVertexHost('us')).toBe('aiplatform.us.rep.googleapis.com');
		expect(resolveVertexHost('eu')).toBe('aiplatform.eu.rep.googleapis.com');
		expect(resolveVertexHost('us-central1')).toBe('us-central1-aiplatform.googleapis.com');
		expect(() => resolveVertexHost('us-central1/evil.com')).toThrow();
	});

	it('validates Google Cloud project IDs and OAuth token presence', () => {
		expect(validateGcpProjectId('my-antigravity-proj-1')).toBe('my-antigravity-proj-1');
		expect(() => validateGcpProjectId('')).toThrow();
		expect(() => validateGcpProjectId('Bad_Project!')).toThrow();

		expect(() => assertOAuthTokenState({})).toThrow();
		expect(() => assertOAuthTokenState({ oauthTokenData: {} })).toThrow();
		expect(() =>
			assertOAuthTokenState({
				oauthTokenData: { refresh_token: ['mock', 'refresh', 'state'].join('-') },
			}),
		).not.toThrow();
		expect(() =>
			assertOAuthTokenState({
				oauthTokenData: { access_token: ['mock', 'access', 'state'].join('-') },
			}),
		).not.toThrow();
	});

	it('resolves bridge and Google OAuth2 auth contexts', () => {
		const bridgeCtx = resolveAuthContext('bridge', {
			baseUrl: 'http://127.0.0.1:17420/',
			workingDirectory: '/work',
		});
		expect(bridgeCtx).toEqual({
			mode: 'bridge',
			credentialType: 'googleAntigravityBridgeApi',
			baseUrl: 'http://127.0.0.1:17420',
			defaultCwd: '/work',
		});

		const oauthCtx = resolveAuthContext(
			'googleOAuth2',
			{
				projectId: 'corp-ai-proj',
				location: 'global',
				oauthTokenData: { access_token: ['mock', 'access', 'state'].join('-') },
			},
			{ locationOverride: 'eu' },
		);
		expect(oauthCtx).toEqual({
			mode: 'googleOAuth2',
			credentialType: 'googleAntigravityOAuth2Api',
			projectId: 'corp-ai-proj',
			location: 'eu',
			host: 'aiplatform.eu.rep.googleapis.com',
		});
	});
});
