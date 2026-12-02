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

export function redactSecrets(input: string): string {
	let output = input;
	for (const [pattern, replacement] of SECRET_PATTERNS) {
		output = output.replace(pattern, replacement);
	}
	return output;
}
