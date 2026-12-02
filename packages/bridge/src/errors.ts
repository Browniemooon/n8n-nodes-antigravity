import { redactSecrets } from './redact.js';
import type { BridgeErrorCode } from './types.js';

export class BridgeError extends Error {
	readonly code: BridgeErrorCode;
	readonly status: number;
	readonly details?: string;

	constructor(code: BridgeErrorCode, message: string, status: number, details?: string) {
		super(redactSecrets(message));
		this.name = 'BridgeError';
		this.code = code;
		this.status = status;
		this.details = details ? redactSecrets(details) : undefined;
	}

	toJSON(): { error: { code: BridgeErrorCode; message: string; status: number; details?: string } } {
		return {
			error: {
				code: this.code,
				message: this.message,
				status: this.status,
				...(this.details ? { details: this.details } : {}),
			},
		};
	}
}

export function classifyCliError(rawMessage: string, exitCode?: number | null): BridgeError {
	const cleaned = redactSecrets(rawMessage.trim());
	const lower = cleaned.toLowerCase();

	if (
		lower.includes('enoent') ||
		lower.includes('not recognized as an internal or external command') ||
		lower.includes('command not found')
	) {
		return new BridgeError(
			'CLI_NOT_FOUND',
			'Antigravity CLI (agy) was not found. Install it from https://antigravity.google/docs/getting-started or configure AGY_CLI_PATH.',
			503,
			cleaned,
		);
	}

	if (
		lower.includes('authentication required') ||
		lower.includes('not authenticated') ||
		lower.includes('please sign in') ||
		lower.includes('no credentials') ||
		lower.includes('-32000')
	) {
		return new BridgeError(
			'AUTH_REQUIRED',
			'Antigravity CLI is not authenticated. Run `agy` or `agy acp --login` on the host machine to sign in with your Google account.',
			401,
			cleaned,
		);
	}

	if (
		lower.includes('invalid_grant') ||
		lower.includes('token expired') ||
		lower.includes('session expired') ||
		lower.includes('re-authenticate')
	) {
		return new BridgeError(
			'AUTH_EXPIRED',
			'Antigravity CLI session expired. Run `agy` or `agy acp --login` on the host machine to refresh authentication.',
			401,
			cleaned,
		);
	}

	if (
		lower.includes('invalid model selection') ||
		lower.includes('is not recognized as a known model') ||
		lower.includes('model not found') ||
		lower.includes('not available on your plan') ||
		lower.includes('ineligible')
	) {
		return new BridgeError(
			'MODEL_UNAVAILABLE',
			cleaned || 'The selected Antigravity model is unavailable for the signed-in account.',
			404,
			cleaned,
		);
	}

	if (
		lower.includes('rate limit') ||
		lower.includes('quota exhausted') ||
		lower.includes('too many requests') ||
		lower.includes('429')
	) {
		return new BridgeError(
			'RATE_LIMITED',
			cleaned || 'Antigravity rate limit or quota exceeded. Wait for quota reset or enable AI credits.',
			429,
			cleaned,
		);
	}

	if (
		lower.includes('context length') ||
		lower.includes('context window') ||
		lower.includes('maximum number of tokens') ||
		lower.includes('token limit') ||
		lower.includes('prompt is too long')
	) {
		return new BridgeError(
			'CONTEXT_LENGTH_EXCEEDED',
			cleaned || 'The conversation exceeds the model context window limit.',
			413,
			cleaned,
		);
	}

	if (lower.includes('timed out') || lower.includes('timeout')) {
		return new BridgeError(
			'TIMEOUT',
			cleaned || 'Antigravity CLI execution timed out.',
			504,
			cleaned,
		);
	}

	return new BridgeError(
		'BRIDGE_ERROR',
		cleaned || `Antigravity CLI exited unexpectedly${exitCode !== undefined && exitCode !== null ? ` (exit ${exitCode})` : ''}.`,
		502,
		cleaned,
	);
}
