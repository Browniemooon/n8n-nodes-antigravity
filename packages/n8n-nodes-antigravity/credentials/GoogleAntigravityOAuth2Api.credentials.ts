import type { ICredentialType, INodeProperties, Icon } from 'n8n-workflow';

export class GoogleAntigravityOAuth2Api implements ICredentialType {
	name = 'googleAntigravityOAuth2Api';

	extends = ['oAuth2Api'];

	displayName = 'Google Antigravity (Enterprise / Vertex) OAuth2 API';

	documentationUrl =
		'https://github.com/Browniemooon/n8n-nodes-antigravity#mode-b-google-antigravity-enterprise--vertex-oauth2-api';

	icon: Icon = {
		light: 'file:../icons/antigravity.svg',
		dark: 'file:../icons/antigravity.dark.svg',
	};

	properties: INodeProperties[] = [
		{
			displayName: 'Grant Type',
			name: 'grantType',
			type: 'hidden',
			default: 'authorizationCode',
		},
		{
			displayName: 'Authorization URL',
			name: 'authUrl',
			type: 'hidden',
			default: 'https://accounts.google.com/o/oauth2/v2/auth',
		},
		{
			displayName: 'Access Token URL',
			name: 'accessTokenUrl',
			type: 'hidden',
			default: 'https://oauth2.googleapis.com/token',
		},
		{
			displayName: 'Auth URI Query Parameters',
			name: 'authQueryParameters',
			type: 'hidden',
			default: 'access_type=offline&prompt=consent',
		},
		{
			displayName: 'Scope',
			name: 'scope',
			type: 'hidden',
			default:
				'https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/userinfo.email',
		},
		{
			displayName: 'Authentication',
			name: 'authentication',
			type: 'hidden',
			default: 'header',
		},
		{
			displayName: 'Google Cloud Project ID',
			name: 'projectId',
			type: 'string',
			required: true,
			default: '',
			placeholder: 'my-gcp-project-id',
			description:
				'Google Cloud Project ID with Vertex AI / Gemini Enterprise API enabled (aiplatform.googleapis.com)',
		},
		{
			displayName: 'Region',
			name: 'location',
			type: 'options',
			default: 'global',
			description:
				'Google Cloud region or multi-region endpoint for model execution',
			options: [
				{
					name: 'Asia Northeast 1 (Tokyo)',
					value: 'asia-northeast1',
				},
				{
					name: 'EU (Multi-Region)',
					value: 'eu',
				},
				{
					name: 'Europe West 1 (Belgium)',
					value: 'europe-west1',
				},
				{
					name: 'Europe West 4 (Netherlands)',
					value: 'europe-west4',
				},
				{
					name: 'Global',
					value: 'global',
				},
				{
					name: 'US (Multi-Region)',
					value: 'us',
				},
				{
					name: 'US Central 1 (Iowa)',
					value: 'us-central1',
				},
			],
		},
	];
}
