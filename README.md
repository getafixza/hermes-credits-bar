# Credits Bar for Hermes Desktop

Monitor AI-provider credit balances and access billing pages from the Hermes Desktop status bar. Built by Chris van der Westhuizen, TreasureLight Media.

## What it does

- Live balance adapters for Kie.ai, Lovable workspaces, OpenRouter and DeepSeek, when their supported balance API and the user's key are available.
- Configurable link-only chips for ChatGPT, Claude, Gemini and other platforms. Subscription usage is not represented as a monetary or credit balance.
- Configurable ordering, thresholds, icons, and refresh preferences.
- A unified desktop and backend package, with startup retries to handle independent backend activation.

## Installation

This package is a release candidate, not yet an approved catalog entry. Install both components using Hermes Desktop's **Capabilities > Plugins > Install from Git** when the repository is published. Select the correct backend (including a remote backend when appropriate) and Desktop target. Enable Credits Bar. In the plugin configuration, configure only the provider keys you need. The backend terminal command is `hermes plugins config credits-bar`.

## Privacy and security

- Credentials are obtained through Hermes' profile-aware secret mechanism and are not stored in Credits Bar's own configuration or returned to the desktop. Four optional credential names are declared in the manifest. Use your own provider keys; never commit them to this repository.
- Authenticated requests are read-only GET requests to fixed API hosts: `api.kie.ai`, `api.lovable.dev`, `openrouter.ai`, and `api.deepseek.com`. Requests have timeouts and bounded response sizes. Redirects to other hosts are refused. No model inference requests are made.
- Balance refresh uses background polling while the desktop UI is mounted. The normally configured interval defaults to five minutes. Missing backend routes use temporary startup retries.
- Platform settings, billing links, and the optional developer donation link are stored in the plugin's own Hermes data directory. The donation link is disabled by default and opens only on click. There is no telemetry.
- User-configured HTTPS custom icons are retrieved by the desktop image renderer; this can reveal connection metadata to the selected image host. Billing links open only upon user interaction.
- For catalog security, arbitrary authenticated custom JSON endpoints and arbitrary environment variable selection are not included. Legacy custom entries are converted to link-only entries, preserving their names and billing links. No changes are made to other credentials or Hermes core files.

## Testing

`python -m unittest discover -s tests` in a Hermes environment checks fixed endpoints, provider key isolation, migration, response normalization, and credential route restrictions, without making provider requests. Run `hermes plugins validate .` with the appropriate Hermes installation before distribution. A live install and remote activation test remain separate from these offline tests.

## Attribution

Original Credits Bar code is released under MIT. Provider names and brand marks identify their respective services; they remain the property of their owners and are not a claim of affiliation, endorsement or trademark license.
