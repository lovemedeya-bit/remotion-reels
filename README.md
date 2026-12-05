# ChatGPT + Remotion Reels

A small Remotion rendering API deployed on Render.

## Live service

- API base URL: https://chatgpt-remotion-reels-jrl6.onrender.com
- Health endpoint: https://chatgpt-remotion-reels-jrl6.onrender.com/health
- OpenAPI Actions schema: [openapi.yaml](./openapi.yaml)

## What it does

- Accepts a JSON request containing 1–20 publicly reachable video URLs.
- Renders a vertical 1080×1920 H.264 MP4 with optional title and captions.
- Returns a job ID; poll `GET /v1/jobs/{id}` until the render is complete.

## ChatGPT connection

The OpenAPI schema is configured with the deployed Render URL. To connect it to a Custom GPT, add it under **Configure → Actions → Add action**, configure HTTP Bearer authentication, and enter the service's `API_KEY` from the Render Dashboard. Keep the key private. The backend is deployed, but the Action still has to be added to a GPT by an account that has access to GPT Actions.

## Request example

```json
{
  "title": "Зимние воспоминания",
  "clips": [
    {
      "src": "https://public-host.example/clip.mp4",
      "startSeconds": 0,
      "durationInSeconds": 4,
      "caption": "Лучшие моменты"
    }
  ]
}
```

## Important limitations of the free MVP

- The API currently accepts **public video URLs**, not private video attachments uploaded in a ChatGPT conversation.
- Render's free service may sleep when idle. The first request after inactivity can be slower.
- Render's free filesystem is ephemeral and this service has no persistent disk. Rendered files and in-memory job status are not durable; a restart or sleep can lose them.
- This is a starter integration, not yet a robust production workflow. Direct ChatGPT attachment upload needs a secure upload bridge or object storage, and durable jobs/results need persistent storage.
- Only use video URLs you own or have permission to process.

## Deployment

The service is connected to this repository and deploys automatically when the main branch changes. It uses the free Render plan.
