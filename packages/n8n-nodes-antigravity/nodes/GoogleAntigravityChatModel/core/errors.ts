import { NodeApiError, NodeOperationError, type INode, type JsonObject } from 'n8n-workflow';
import type { AntigravityErrorCode } from './types';

const SECRET_PATTERNS: Array<[RegExp, string]> = [
	[/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]'],
	[/ya29\.[A-Za-z0-9\-._~+/]+/g, '[REDACTED_OAUTH_TOKEN]'],
	[/1\/\/[A-Za-z0-9\-._~+/]+/g, '[REDACTED_REFRESH_TOKEN]'],
	[/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_API_KEY]'],
	[
		/((?:authorization|x-goog-api-key|api[_-]?key|access[_-]?token|refresh[_-]?token|token)\s*(?:\\?["'])?\s*[:=]\s*(?:\\?["'])?)[^\s"',}\\]+/gi,
		'$1[REDACTED]',
	],
];

export function redactSensitiveText(input: string): string {
	let output = input;
	for (const [pattern, replacement] of SECRET_PATTERNS) {
		output = output.replace(pattern, replacement);
	}
	return output;
}

export interface AntigravityErrorDetails {
	code: AntigravityErrorCode;
	status?: number;
	retryable: boolean;
	retryAfterMs?: number;
	description?: string;
}

export class AntigravityError extends Error {
	readonly code: AntigravityErrorCode;
	readonly status?: number;
	readonly retryable: boolean;
	readonly retryAfterMs?: number;
	readonly description?: string;

	constructor(message: string, details: AntigravityErrorDetails) {
		super(redactSensitiveText(message));
		this.name = 'AntigravityError';
		this.code = details.code;
		this.status = details.status;
		this.retryable = details.retryable;
		this.retryAfterMs = details.retryAfterMs;
		this.description = details.description ? redactSensitiveText(details.description) : undefined;
	}
}

interface ExtractedErrorPayload {
	status?: number;
	code?: string;
	networkCode?: string;
	message: string;
	retryAfterMs?: number;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
	if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
		return value as Record<string, unknown>;
	}
	return undefined;
}

function parseRetryAfterHeader(headers: unknown): number | undefined {
	const rec = asRecord(headers);
	if (!rec) return undefined;
	const raw = rec['retry-after'] ?? rec['Retry-After'];
	if (typeof raw !== 'string' && typeof raw !== 'number') return undefined;
	const numeric = Number(raw);
	if (!Number.isNaN(numeric) && numeric >= 0) {
		return Math.round(numeric * 1000);
	}
	return undefined;
}

function extractNestedError(data: unknown): { code?: string; message?: string; statusText?: string } {
	const root = Array.isArray(data) ? asRecord(data[0]) : asRecord(data);
	if (!root) return {};
	const nested = asRecord(root.error) ?? root;
	return {
		code: typeof nested.code === 'string' ? nested.code : undefined,
		message: typeof nested.message === 'string' ? nested.message : undefined,
		statusText: typeof nested.status === 'string' ? nested.status : undefined,
	};
}

export function extractErrorPayload(error: unknown): ExtractedErrorPayload {
	if (error instanceof AntigravityError) {
		return {
			status: error.status,
			code: error.code,
			message: error.message,
			retryAfterMs: error.retryAfterMs,
		};
	}

	const rec = asRecord(error);
	const response = asRecord(rec?.response);
	const cause = asRecord(rec?.cause);
	const context = asRecord(rec?.context);
	const nested = extractNestedError(response?.data ?? context?.data ?? rec?.error ?? rec);

	const rawStatus =
		rec?.httpCode ??
		rec?.statusCode ??
		rec?.status ??
		response?.status ??
		response?.statusCode;
	const status = typeof rawStatus === 'number' ? rawStatus : Number(rawStatus) || undefined;

	const networkCode =
		(typeof rec?.code === 'string' ? rec.code : undefined) ??
		(typeof cause?.code === 'string' ? cause.code : undefined);

	const rawMessage =
		nested.message ??
		(typeof rec?.description === 'string' ? rec.description : undefined) ??
		(typeof rec?.message === 'string' ? rec.message : undefined) ??
		(typeof error === 'string' ? error : 'Unknown Antigravity error');

	return {
		status,
		code: nested.code ?? nested.statusText,
		networkCode,
		message: redactSensitiveText(rawMessage),
		retryAfterMs: parseRetryAfterHeader(response?.headers ?? rec?.headers),
	};
}

export function classifyAntigravityError(error: unknown): AntigravityError {
	if (error instanceof AntigravityError) {
		return error;
	}

	const extracted = extractErrorPayload(error);
	const lower = extracted.message.toLowerCase();
	const codeUpper = (extracted.code ?? '').toUpperCase();

	if (
		codeUpper === 'UNSUPPORTED_CAPABILITY' ||
		lower.includes('tool calling is not supported') ||
		lower.includes('unsupported capability')
	) {
		return new AntigravityError(extracted.message, {
			code: 'UNSUPPORTED_CAPABILITY',
			status: extracted.status ?? 400,
			retryable: false,
		});
	}

	if (
		extracted.status === 413 ||
		codeUpper === 'CONTEXT_LENGTH_EXCEEDED' ||
		lower.includes('context length') ||
		lower.includes('context window') ||
		lower.includes('maximum number of tokens') ||
		lower.includes('token limit') ||
		lower.includes('exceeds the maximum') ||
		lower.includes('prompt is too long')
	) {
		return new AntigravityError(
			`Maximum context length exceeded: ${extracted.message}`,
			{
				code: 'CONTEXT_LENGTH_EXCEEDED',
				status: extracted.status ?? 413,
				retryable: false,
				description: 'Reduce message history length or lower Maximum Output Tokens.',
			},
		);
	}

	if (
		codeUpper === 'AUTH_EXPIRED' ||
		lower.includes('invalid_grant') ||
		lower.includes('token has been expired') ||
		lower.includes('token expired') ||
		lower.includes('session expired') ||
		lower.includes('could not refresh') ||
		lower.includes('refresh token')
	) {
		return new AntigravityError(
			'Authentication expired or revoked. Reconnect your credentials (OAuth2 re-authorize or run `agy` / `agy acp --login`).',
			{
				code: 'AUTH_EXPIRED',
				status: extracted.status ?? 401,
				retryable: false,
				description: extracted.message,
			},
		);
	}

	if (
		extracted.status === 401 ||
		extracted.status === 403 ||
		codeUpper === 'AUTH_REQUIRED' ||
		codeUpper === 'UNAUTHORIZED' ||
		codeUpper === 'PERMISSION_DENIED' ||
		codeUpper === 'UNAUTHENTICATED' ||
		lower.includes('authentication required') ||
		lower.includes('invalid credentials') ||
		lower.includes('unauthorized') ||
		lower.includes('permission_denied')
	) {
		return new AntigravityError(
			`Authentication failed or access denied: ${extracted.message}`,
			{
				code: 'INVALID_CREDENTIALS',
				status: extracted.status ?? 401,
				retryable: false,
				description:
					'Verify your Antigravity Local Bridge token / `agy` login or Google Cloud OAuth2 project permissions (`roles/aiplatform.user`).',
			},
		);
	}

	if (
		extracted.status === 404 ||
		codeUpper === 'MODEL_UNAVAILABLE' ||
		codeUpper === 'NOT_FOUND' ||
		lower.includes('model not found') ||
		lower.includes('invalid model selection') ||
		lower.includes('not recognized as a known model') ||
		lower.includes('not available on your plan') ||
		lower.includes('not supported in the selected location')
	) {
		return new AntigravityError(
			`Selected model is unavailable: ${extracted.message}`,
			{
				code: 'MODEL_UNAVAILABLE',
				status: extracted.status ?? 404,
				retryable: false,
				description: 'Choose an available model for your account tier or region.',
			},
		);
	}

	if (
		extracted.status === 429 ||
		codeUpper === 'RATE_LIMITED' ||
		codeUpper === 'RESOURCE_EXHAUSTED' ||
		lower.includes('rate limit') ||
		lower.includes('quota') ||
		lower.includes('too many requests')
	) {
		return new AntigravityError(
			`Rate limit or quota exceeded: ${extracted.message}`,
			{
				code: 'RATE_LIMITED',
				status: 429,
				retryable: true,
				retryAfterMs: extracted.retryAfterMs,
				description: 'Wait for the quota window to reset or reduce request concurrency.',
			},
		);
	}

	if (
		extracted.status === 408 ||
		extracted.status === 504 ||
		codeUpper === 'TIMEOUT' ||
		extracted.networkCode === 'ETIMEDOUT' ||
		extracted.networkCode === 'ESOCKETTIMEDOUT' ||
		lower.includes('timed out') ||
		lower.includes('timeout')
	) {
		return new AntigravityError(
			`Request timed out: ${extracted.message}`,
			{
				code: 'TIMEOUT',
				status: extracted.status ?? 504,
				retryable: true,
				description: 'Increase the Timeout option if the model requires longer reasoning time.',
			},
		);
	}

	if (
		extracted.networkCode === 'ECONNREFUSED' ||
		extracted.networkCode === 'ENOTFOUND' ||
		extracted.networkCode === 'ECONNRESET' ||
		extracted.networkCode === 'EAI_AGAIN' ||
		lower.includes('econnrefused') ||
		lower.includes('fetch failed') ||
		lower.includes('network')
	) {
		return new AntigravityError(
			`Network connection failed (${extracted.networkCode ?? 'unreachable'}): ${extracted.message}`,
			{
				code: 'NETWORK_ERROR',
				status: extracted.status ?? 503,
				retryable: true,
				description:
					'If using Local Bridge mode, verify `n8n-antigravity-bridge` is running and reachable from n8n.',
			},
		);
	}

	if (extracted.status !== undefined && extracted.status >= 500) {
		return new AntigravityError(extracted.message, {
			code: 'PROVIDER_ERROR',
			status: extracted.status,
			retryable: true,
		});
	}

	return new AntigravityError(extracted.message, {
		code: 'PROVIDER_ERROR',
		status: extracted.status,
		retryable: false,
	});
}

export function toN8nNodeError(node: INode, error: unknown): NodeApiError | NodeOperationError {
	if (error instanceof NodeApiError || error instanceof NodeOperationError) {
		return error;
	}

	const classified = classifyAntigravityError(error);
	if (
		classified.code === 'UNSUPPORTED_CAPABILITY' ||
		classified.code === 'MODEL_UNAVAILABLE' ||
		classified.code === 'CONTEXT_LENGTH_EXCEEDED'
	) {
		return new NodeOperationError(node, classified.message, {
			description: classified.description,
		});
	}

	const errorResponse: JsonObject = {
		message: classified.message,
		...(classified.status !== undefined ? { statusCode: classified.status } : {}),
		code: classified.code,
	};

	return new NodeApiError(node, errorResponse, {
		message: classified.message,
		description: classified.description,
		httpCode: classified.status !== undefined ? String(classified.status) : undefined,
	});
}
