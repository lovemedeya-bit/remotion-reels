const form = document.getElementById("render-form");
const statusEl = document.getElementById("status");
const resultEl = document.getElementById("result");
const submit = document.getElementById("submit");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function readResponse(response) {
  const body = await response.text();
  if (!body) {
    throw new Error(`Сервер вернул пустой ответ (HTTP ${response.status}). Возможно, сервис перезапускается.`);
  }
  try {
    return JSON.parse(body);
  } catch {
    const preview = body.slice(0, 180).replace(/\\s+/g, " ");
    throw new Error(`Сервер вернул не JSON (HTTP ${response.status}): ${preview || "пустое тело"}`);
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  resultEl.replaceChildren();
  const apiKey = document.getElementById("api-key").value.trim();
  const file = document.getElementById("video").files[0];
  // Fetch requires HTTP header values to be ISO-8859-1. API keys are ASCII tokens.
  if (!/^[\\x21-\\x7E]+$/.test(apiKey)) {
    statusEl.textContent = "Ошибка: API-ключ содержит недопустимые символы. Скопируйте его заново из Render → Environment → API_KEY → Reveal; не добавляйте кавычки и пробелы.";
    return;
  }
  const duration = Number(document.getElementById("duration").value);
  const start = Number(document.getElementById("start").value);
  if (!file || !apiKey) return;
  if (file.size > 250 * 1024 * 1024) {
    statusEl.textContent = "Файл больше 250 МБ.";
    return;
  }
  if (!Number.isFinite(duration) || duration < 1 || duration > 60 || !Number.isFinite(start) || start < 0) {
    statusEl.textContent = "Проверьте длительность и время начала фрагмента.";
    return;
  }

  submit.disabled = true;
  statusEl.textContent = "Загружаю видео…";
  try {
    const data = new FormData();
    data.append("video", file);
    data.append("title", document.getElementById("title").value);
    data.append("caption", document.getElementById("caption").value);
    data.append("durationInSeconds", String(duration));
    data.append("startSeconds", String(start));

    const response = await fetch("/v1/reels/upload", {
      method: "POST",
      headers: { Authorization: "Bearer " + apiKey },
      body: data
    });
    const job = await readResponse(response);
    if (!response.ok) throw new Error(job.error || "Ошибка загрузки");
    if (typeof job.jobId !== "string" || !job.jobId) throw new Error("Сервер не вернул номер задания");
    statusEl.textContent = "Видео принято. Создаю вертикальный ролик…";
    // Always poll this page origin. Avoid absolute statusUrl values that may
    // point to an internal Render hostname and fail in mobile Safari.
    const statusPath = "/v1/jobs/" + encodeURIComponent(job.jobId);

    for (let attempt = 0; attempt < 180; attempt++) {
      await sleep(2000);
      const poll = await fetch(statusPath, { headers: { Authorization: "Bearer " + apiKey } });
      const state = await readResponse(poll);
      if (!poll.ok) throw new Error(state.error || "Не удалось проверить статус");
      if (state.status === "completed") {
        statusEl.textContent = "Готово: MP4 создан.";
        const link = document.createElement("a");
        link.href = state.outputUrl;
        link.textContent = "Открыть готовый MP4";
        link.target = "_blank";
        link.rel = "noopener";
        resultEl.append(link);
        return;
      }
      if (state.status === "failed") throw new Error(state.error || "Рендер завершился с ошибкой");
      statusEl.textContent = "Рендер выполняется… (" + (attempt + 1) * 2 + " сек.)";
    }
    throw new Error("Превышено время ожидания. Проверьте статус задания в журнале сервиса.");
  } catch (error) {
    statusEl.textContent = "Ошибка: " + error.message;
  } finally {
    submit.disabled = false;
  }
});
