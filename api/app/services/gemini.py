"""A small client for Google's Gemini API (generateContent over HTTPS, no extra package).

The key (GEMINI_API_KEY) is sent in a header, never in the address, so it does not end up in logs.
"""

import time

import httpx

LISTEN_TIMEOUT = 30  # seconds to wait for it to listen to a recording: a person is waiting, and a slow answer is rarely worth more waiting
RETRIES = 1  # extra tries when Gemini is busy or unreachable
RETRY_PAUSE = 0.8  # seconds before it
BUSY = (429, 500, 502, 503, 504)
URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"


class GeminiError(Exception):
    pass


# How the last call to Gemini went (any call: a chat answer, an analysis, a probe), for the status light next to the version.
last_call: dict = {"ok": None, "at": 0.0, "detail": ""}


def _record(ok: bool, detail: str = "") -> None:
    last_call.update(ok=ok, at=time.time(), detail=detail)


class Gemini:
    def __init__(self, api_key: str, client: httpx.Client | None = None):
        self.api_key = api_key
        self.client = client or httpx.Client(timeout=60)

    def generate(self, model: str, system: str, prompt: str, max_tokens: int = 1200) -> str:
        """The model's text answer to `prompt`, asked to reply with JSON (a JSON mime type, so no prose around it)."""
        return self.chat(model, system, [("user", prompt)], max_tokens, as_json=True, temperature=0.4)

    def listen(self, model: str, system: str, prompt: str, audio: bytes, mime: str = "audio/wav", max_tokens: int = 1500, timeout: float = LISTEN_TIMEOUT) -> str:
        """The model's JSON answer about a recording: it is given the audio (inline) and the question about it."""
        import base64

        body_turn = {"role": "user", "parts": [{"text": prompt}, {"inlineData": {"mimeType": mime, "data": base64.b64encode(audio).decode()}}]}
        return self._post(model, system, [body_turn], max_tokens, as_json=True, temperature=0.2, timeout=timeout)

    def chat(self, model: str, system: str, turns: list[tuple[str, str]], max_tokens: int = 300, as_json: bool = False, temperature: float = 0.8, timeout: float | None = None, retries: int | None = None) -> str:
        """The model's next turn in a conversation. `turns` is [("user" | "model", text), ...], ending with the user's turn."""
        return self._post(model, system, [{"role": role, "parts": [{"text": text}]} for role, text in turns], max_tokens, as_json, temperature, timeout, retries)

    def _post(self, model: str, system: str, contents: list[dict], max_tokens: int, as_json: bool, temperature: float, timeout: float | None = None, retries: int | None = None) -> str:
        config: dict = {"maxOutputTokens": max_tokens, "temperature": temperature}
        if as_json:
            config["responseMimeType"] = "application/json"
        body = {"systemInstruction": {"parts": [{"text": system}]}, "contents": contents, "generationConfig": config}
        tries = 1 + (RETRIES if retries is None else retries)
        for attempt in range(tries):
            try:
                r = self.client.post(URL.format(model=model.removeprefix("google/")), json=body, headers={"x-goog-api-key": self.api_key}, **({"timeout": timeout} if timeout else {}))
            except httpx.HTTPError as e:
                if attempt < tries - 1:
                    time.sleep(RETRY_PAUSE)
                    continue
                _record(False, f"could not reach Gemini: {type(e).__name__}")
                raise GeminiError(f"could not reach Gemini: {type(e).__name__}") from e
            if r.status_code in BUSY and attempt < tries - 1:  # Gemini is often briefly overloaded (503): once more usually works
                time.sleep(RETRY_PAUSE)
                continue
            break
        if r.status_code != 200:
            _record(False, f"Gemini answered {r.status_code}")
            raise GeminiError(f"Gemini answered {r.status_code}")
        try:
            parts = r.json()["candidates"][0]["content"]["parts"]
            text = "".join(p.get("text", "") for p in parts)
        except (KeyError, IndexError, TypeError, ValueError) as e:
            _record(False, "Gemini gave no answer (blocked or empty)")
            raise GeminiError("Gemini gave no answer (blocked or empty)") from e
        _record(True)
        return text
