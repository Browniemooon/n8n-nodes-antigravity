import type { IDataObject } from 'n8n-workflow';
import { AntigravityError } from './errors';
import type { BridgeAuthContext, ConnectionMode, GoogleOAuth2AuthContext, ResolvedAuthContext } from './types';

const MULTI_REGION_LOCATIONS = new Set(['us', 'eu']);
const VALID_LOCATION_RE = /^[a-z0-9-]+$/;
const VALID_PROJECT_RE = /^[a-z][a-z0-9-]{4,62}$/;

export function normalizeBridgeBaseUrl(rawUrl: unknown): string {
	const value = typeof rawUrl === 'string' && rawUrl.trim() ? rawUrl.trim() : 'http://127.0.0.1:17420';
	let parsed: URL | null = null;
	try {
		parsed = new URL(value);
	} catch {
		parsed = null;
	}
	if (!parsed) {
		throw new AntigravityError(`Invalid Bridge Base URL: "${value}"`, {
			code: 'INVALID_CREDENTIALS',
			status: 400,
			retryable: false,
		});
	}
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
		throw new AntigravityError('Bridge Base URL must use http:// or https://', {
			code: 'INVALID_CREDENTIALS',
			status: 400,
			retryable: false,
		});
	}
	if (parsed.search || parsed.hash) {
		throw new AntigravityError('Bridge Base URL cannot contain query parameters or fragments', {
			code: 'INVALID_CREDENTIALS',
			status: 400,
			retryable: false,
		});
	}
	return `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, '')}`;
}

export function resolveVertexHost(location: string): string {
	const normalized = location.trim().toLowerCase();
	if (!VALID_LOCATION_RE.test(normalized)) {
		throw new AntigravityError(
			`Invalid Google Cloud location "${location}". Use "global", "us", "eu", or a standard region like "us-central1".`,
			{
				code: 'INVALID_CREDENTIALS',
				status: 400,
				retryable: false,
			},
		);
	}
	if (normalized === 'global') {
		return 'aiplatform.googleapis.com';
	}
	if (MULTI_REGION_LOCATIONS.has(normalized)) {
		return `aiplatform.${normalized}.rep.googleapis.com`;
	}
	return `${normalized}-aiplatform.googleapis.com`;
}

export function validateGcpProjectId(rawProjectId: unknown): string {
	const projectId = typeof rawProjectId === 'string' ? rawProjectId.trim() : '';
	if (!projectId) {
		throw new AntigravityError('Google Cloud Project ID is required for Google Cloud OAuth2 mode.', {
			code: 'INVALID_CREDENTIALS',
			status: 400,
			retryable: false,
		});
	}
	if (!VALID_PROJECT_RE.test(projectId)) {
		throw new AntigravityError(
			`Invalid Google Cloud Project ID "${projectId}". Project IDs must be lowercase letters, digits, or hyphens.`,
			{
				code: 'INVALID_CREDENTIALS',
				status: 400,
				retryable: false,
			},
		);
	}
	return projectId;
}

export function assertOAuthTokenState(credentials: IDataObject): void {
	const oauthTokenData = credentials.oauthTokenData as IDataObject | undefined;
	if (!oauthTokenData) {
		throw new AntigravityError(
			'Google OAuth2 account is not connected yet. Open the credential and click "Connect my account".',
			{
				code: 'INVALID_CREDENTIALS',
				status: 401,
				retryable: false,
			},
		);
	}
	const accessToken = oauthTokenData.access_token;
	const refreshToken = oauthTokenData.refresh_token;
	if (typeof accessToken !== 'string' || !accessToken.trim()) {
		if (typeof refreshToken !== 'string' || !refreshToken.trim()) {
			throw new AntigravityError(
				'Google OAuth2 access token is missing and no refresh token is available. Reconnect the credential.',
				{
					code: 'AUTH_EXPIRED',
					status: 401,
					retryable: false,
				},
			);
		}
	}
}

export function resolveBridgeAuthContext(credentials: IDataObject): BridgeAuthContext {
	const baseUrl = normalizeBridgeBaseUrl(credentials.baseUrl);
	const defaultCwd =
		typeof credentials.workingDirectory === 'string' && credentials.workingDirectory.trim()
			? credentials.workingDirectory.trim()
			: undefined;

	return {
		mode: 'bridge',
		credentialType: 'googleAntigravityBridgeApi',
		baseUrl,
		defaultCwd,
	};
}

export function resolveGoogleOAuth2AuthContext(
	credentials: IDataObject,
	locationOverride?: string,
	projectOverride?: string,
): GoogleOAuth2AuthContext {
	assertOAuthTokenState(credentials);
	const projectId = validateGcpProjectId(projectOverride?.trim() || credentials.projectId);
	const rawLocation =
		(locationOverride?.trim() || (typeof credentials.location === 'string' ? credentials.location.trim() : '')) ||
		'global';
	const location = rawLocation.toLowerCase();
	const host = resolveVertexHost(location);

	return {
		mode: 'googleOAuth2',
		credentialType: 'googleAntigravityOAuth2Api',
		projectId,
		location,
		host,
	};
}

export function resolveAuthContext(
	connectionMode: ConnectionMode,
	credentials: IDataObject,
	options?: { locationOverride?: string; projectOverride?: string },
): ResolvedAuthContext {
	if (connectionMode === 'googleOAuth2') {
		return resolveGoogleOAuth2AuthContext(
			credentials,
			options?.locationOverride,
			options?.projectOverride,
		);
	}
	return resolveBridgeAuthContext(credentials);
}
