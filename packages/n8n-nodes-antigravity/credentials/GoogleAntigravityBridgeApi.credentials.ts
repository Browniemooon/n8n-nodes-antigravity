import type {
	IAuthenticate,
	ICredentialDataDecryptedObject,
	ICredentialTestRequest,
	ICredentialType,
	IHttpRequestOptions,
	INodeProperties,
	Icon,
} from 'n8n-workflow';

export class GoogleAntigravityBridgeApi implements ICredentialType {
	name = 'googleAntigravityBridgeApi';

	displayName = 'Google Antigravity Local Bridge API';

	documentationUrl =
		'https://github.com/Browniemooon/n8n-nodes-antigravity#mode-a-google-antigravity-local-bridge-api';

	icon: Icon = {
		light: 'file:../icons/antigravity.svg',
		dark: 'file:../icons/antigravity.dark.svg',
	};

	properties: INodeProperties[] = [
		{
			displayName: 'Bridge Base URL',
			name: 'baseUrl',
			type: 'string',
			required: true,
			default: 'http://127.0.0.1:17420',
			placeholder: 'http://127.0.0.1:17420',
			description:
				'URL of the locally running n8n-antigravity-bridge server wrapping the official agy CLI',
		},
		{
			displayName: 'Bridge Bearer Token',
			name: 'bridgeToken',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			description:
				'Bearer token printed by n8n-antigravity-bridge on startup (or passed via --token)',
		},
		{
			displayName: 'Default Working Directory',
			name: 'workingDirectory',
			type: 'string',
			default: '',
			placeholder: '/path/to/workspace',
			description:
				'Optional workspace directory passed to agy sessions (must sit inside the bridge --cwd root unless --allow-custom-cwd is enabled)',
		},
	];

	authenticate: IAuthenticate = async (
		credentials: ICredentialDataDecryptedObject,
		requestOptions: IHttpRequestOptions,
	): Promise<IHttpRequestOptions> => {
		const token = typeof credentials.bridgeToken === 'string' ? credentials.bridgeToken.trim() : '';
		if (!token) {
			return requestOptions;
		}
		return {
			...requestOptions,
			headers: {
				...requestOptions.headers,
				Authorization: `Bearer ${token}`,
			},
		};
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl}}',
			url: '/v1/health',
			method: 'GET',
		},
	};
}
