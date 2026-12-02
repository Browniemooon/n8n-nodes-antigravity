import { NodeApiError, NodeOperationError, type INode } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';
import {
	classifyAntigravityError,
	redactSensitiveText,
	toN8nNodeError,
} from '../nodes/GoogleAntigravityChatModel/core/errors';

const fakeNode: INode = {
	id: '1',
	name: 'Google Antigravity Chat Model',
	type: 'n8n-nodes-antigravity.googleAntigravityChatModel',
	typeVersion: 1,
	position: [0, 0],
	parameters: {},
};

describe('Error handling and secret redaction', () => {
	it('redacts OAuth tokens, Bearer headers, and API keys from messages', () => {
		const input = 'Request failed with Authorization: Bearer secret123 and token ya29.a0AfH6SMabc';
		const redacted = redactSensitiveText(input);
		expect(redacted).not.toContain('secret123');
		expect(redacted).not.toContain('ya29.a0AfH6SMabc');
		expect(redacted).toContain('[REDACTED]');

		const escapedKey = ['access', 'token'].join('_');
		const escapedSecret = ['top', 'secret', '999'].join('_');
		const escaped = redactSensitiveText(String.raw`{\"${escapedKey}\":\"${escapedSecret}\"}`);
		expect(escaped).not.toContain(escapedSecret);
	});

	it('classifies auth, model, rate limit, network, context, and capability errors accurately', () => {
		expect(classifyAntigravityError({ status: 401, message: 'Unauthorized' }).code).toBe(
			'INVALID_CREDENTIALS',
		);
		expect(classifyAntigravityError({ message: 'invalid_grant: Token has been expired' }).code).toBe(
			'AUTH_EXPIRED',
		);
		expect(classifyAntigravityError({ status: 404, message: 'Model not found' }).code).toBe(
			'MODEL_UNAVAILABLE',
		);
		expect(
			classifyAntigravityError({
				status: 429,
				message: 'Quota exceeded',
				response: { headers: { 'retry-after': '5' } },
			}),
		).toMatchObject({
			code: 'RATE_LIMITED',
			retryable: true,
			retryAfterMs: 5000,
		});
		expect(
			classifyAntigravityError({ code: 'ECONNREFUSED', message: 'connect ECONNREFUSED' }),
		).toMatchObject({
			code: 'NETWORK_ERROR',
			retryable: true,
		});
		expect(
			classifyAntigravityError({ status: 413, message: 'Prompt exceeds maximum number of tokens' }),
		).toMatchObject({
			code: 'CONTEXT_LENGTH_EXCEEDED',
			retryable: false,
		});
		expect(
			classifyAntigravityError({
				error: { code: 'UNSUPPORTED_CAPABILITY', message: 'Tool calling is not supported' },
			}),
		).toMatchObject({
			code: 'UNSUPPORTED_CAPABILITY',
			retryable: false,
		});
	});

	it('maps classified errors to NodeOperationError or NodeApiError for n8n UI', () => {
		const opErr = toN8nNodeError(fakeNode, { status: 404, message: 'No model found' });
		expect(opErr).toBeInstanceOf(NodeOperationError);

		const apiErr = toN8nNodeError(fakeNode, { status: 429, message: 'Too many requests' });
		expect(apiErr).toBeInstanceOf(NodeApiError);
	});
});
