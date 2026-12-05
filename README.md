# ChatGPT + Remotion Reels

A small Remotion rendering API deployed on Render.

## Live service

- API base URL: https://chatgpt-remotion-reels-jrl6.onrender.com
- Health endpoint: https://chatgpt-remotion-reels-jrl6.onrender.com/health
- OpenAPI Actions schema: [openapi.yaml](./openapi.yaml)

## What it does

- Accepts one uploaded video via `POST /v1/reels/upload` (MP4, MOV, WebM or MKV, up to 250 MB).
- Also accepts 1–20 publicly reachable video URLs via `POST /v1/reels`.
- Renders a vertical 1080×1920 H.264 MP4 with optional title and caption.
- Returns a job ID; poll `GET /v1/jobs/{id}` until the render is complete.

## ChatGPT connection

The OpenAPI schema is configured with the deployed Render URL. To connect it to a Custom GPT, add it under **Configure → Actions → Add action**, configure HTTP Bearer authentication, and enter the service's `API_KEY` from the Render Dashboard. Keep the key private. The Action still has to be added to a GPT by an account that has access to GPT Actions.

The upload endpoint accepts multipart form data. Whether a ChatGPT Action can pass a particular chat attachment directly depends on the client's file/action handoff support; the endpoint alone does not grant an Action access to private conversation attachments.

## Upload fields

- `video` — required video file (multipart field)
- `title` — optional title
- `caption` — optional caption
- `startSeconds` — optional trim start, default 0
- `durationInSeconds` — optional clip duration, 1–60 seconds, default 30

## Important limitations of the free MVP

- Render's free service may sleep when idle. The first request after inactivity can be slower.
- Render's free filesystem is ephemeral and there is no persistent disk. Uploaded files, rendered MP4s and in-memory job status are not durable; a restart can lose them.
- The upload endpoint is useful for direct API clients, but a secure attachment handoff and durable storage are still needed for a reliable ChatGPT workflow.
- Only upload videos you own or have permission to process.

## Deployment

The service is connected to this repository and deploys automatically when the main branch changes. It uses the free Render plan.
