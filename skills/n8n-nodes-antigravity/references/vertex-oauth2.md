# Google Cloud OAuth2 Setup (Gemini Enterprise / Vertex AI)

Use **Google Cloud OAuth2** when running n8n Cloud, production multi-user automation, or workflows that require **AI Agent external tool calling** and explicit sampling controls (`temperature`, `topP`, `topK`, `maxOutputTokens`).

## Google Cloud Console Setup

1. Open [Google Cloud Console](https://console.cloud.google.com/) and select or create a billing-enabled project.
2. Enable the **Vertex AI API** (`aiplatform.googleapis.com`).
3. In **IAM & Admin -> IAM**, grant the authenticating Google user at least **Vertex AI User** (`roles/aiplatform.user`).
4. Configure **Google Auth Platform / OAuth Consent Screen**:
   - Choose **Internal** (Google Workspace) or **External**.
   - Publish the app to **In production** to avoid 7-day refresh-token expiry in Testing mode.
   - Add scope `https://www.googleapis.com/auth/cloud-platform`.
5. Under **Clients / Credentials -> Create Client (Web application)**:
   - Copy the **OAuth Redirect URL** shown in n8n's **Google Antigravity (Enterprise / Vertex) OAuth2 API** credential modal into **Authorized redirect URIs**.
   - Copy the **Client ID** and **Client Secret**.

## n8n Credential Fields

Create a credential of type **Google Antigravity (Enterprise / Vertex) OAuth2 API** (`googleAntigravityOAuth2Api`):

- **Client ID** & **Client Secret**: From Google Cloud Console.
- **Google Cloud Project ID**: Your GCP Project ID.
- **Region**: `global`, `us`, `eu`, `us-central1`, `europe-west1`, etc. (also overridable per node via **Region Override**).

Click **Connect my account** to complete Google's Authorization Code flow (`access_type=offline&prompt=consent`). n8n encrypts the refresh token and refreshes access tokens automatically.
