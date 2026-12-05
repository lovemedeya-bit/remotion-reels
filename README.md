# ChatGPT + Remotion Reels starter

This is a starter backend, not a deployed/connected integration yet. It renders vertical 1080x1920 MP4 videos from publicly reachable video URLs.

## Deploy
1. Create a private GitHub repository and upload this folder.
2. In Render choose **New → Blueprint**, connect the repo and apply `render.yaml`.
3. Copy the generated `API_KEY` from Render's Environment page; keep it secret.
4. Replace `YOUR-RENDER-SERVICE.onrender.com` in `openapi.yaml` with the actual Render hostname.
5. Test `GET /health`.

## Connect ChatGPT
Create a GPT → Configure → Actions → Add action. Paste `openapi.yaml`, set the actual server URL, configure API Key authentication as Bearer, and enter the Render `API_KEY`. Save privately.

## Request example
```json
{"title":"Зимние воспоминания","clips":[{"src":"https://public-host.example/clip.mp4","startSeconds":0,"durationInSeconds":4,"caption":"Лучшие моменты"}]}
```

The current MVP accepts public video URLs, not private files attached directly in ChatGPT. Direct attachment upload requires a secure upload bridge/object storage or a custom MCP app. For production, add a persistent job queue, signed download URLs, source-host allowlists, and protected output URLs. Do not expose or commit API keys.
