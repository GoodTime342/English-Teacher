"""A small client for OpenRouter (chat completions over HTTPS, no extra package), which passes each call on to the model named in it.

The key (OPENROUTER_API_KEY) is sent in a header, never in the address, so it does not end up in logs.
"""

import base64
import time

import httpx

LISTEN_TIMEOUT = 30  # seconds to wait for it to listen to a recording: a person is waiting, and a slow answer is rarely worth more waiting
RETRIES = 1  # extra tries when the model is busy or unreachable
RETRY_PAUSE = 0.8  # seconds before it
BUSY = (429, 500, 502, 503, 504)
URL = "https://openrouter.ai/api/v1/chat/completions"


class OpenRouterError(Exception):
    pass


# How the last call went (any call: a chat answer, an analysis, a probe), for the status light next to the version.
last_call: dict = {"ok": None, "at": 0.0, "detail": ""}


def _record(ok: bool, detail: str = "") -> None:
    last_call.update(ok=ok, at=time.time(), detail=detail)


def model_id(name: str) -> str:
    """OpenRouter's id for a model. A bare Gemini name ("gemini-3.1-flash-lite", as ANALYSIS_MODEL was written when the app called Google
    directly, and may still be on a server or the keys page) gets its maker in front; any other name is used as it is."""
    return f"google/{name}" if name.startswith("gemini-") else name


class OpenRouter:
    def __init__(self, api_key: str, client: httpx.Client | None = None):
        self.api_key = api_key
        self.client = client or httpx.Client(timeout=60)

    def generate(self, model: str, system: str, prompt: str, max_tokens: int = 1200) -> str:
        """The model's text answer to `prompt`, asked to reply with JSON (JSON mode, so no prose around it)."""
        return self.chat(model, system, [("user", prompt)], max_tokens, as_json=True, temperature=0.4)

    def listen(self, model: str, system: str, prompt: str, audio: bytes, audio_format: str = "wav", max_tokens: int = 1500, timeout: float = LISTEN_TIMEOUT) -> str:
        """The model's JSON answer about a recording: it is given the audio (inline) and the question about it. The model must take audio."""
        content = [{"type": "text", "text": prompt}, {"type": "input_audio", "input_audio": {"data": base64.b64encode(audio).decode(), "format": audio_format}}]
        return self._post(model, system, [{"role": "user", "content": content}], max_tokens, as_json=True, temperature=0.2, timeout=timeout)

    def chat(self, model: str, system: str, turns: list[tuple[str, str]], max_tokens: int = 300, as_json: bool = False, temperature: float = 0.8, timeout: float | None = None, retries: int | None = None) -> str:
        """The model's next turn in a conversation. `turns` is [("user" | "model", text), ...], ending with the user's turn."""
        messages = [{"role": "assistant" if role == "model" else role, "content": text} for role, text in turns]
        return self._post(model, system, messages, max_tokens, as_json, temperature, timeout, retries)

    def _post(self, model: str, system: str, messages: list[dict], max_tokens: int, as_json: bool, temperature: float, timeout: float | None = None, retries: int | None = None) -> str:
        body: dict = {"model": model_id(model), "messages": [{"role": "system", "content": system}, *messages], "max_tokens": max_tokens}
        if body["model"].startswith("anthropic/"):
            # Claude thinks first unless told not to, and that counts as output: it would use up a short answer's max_tokens. Newer ones take no temperature.
            body["reasoning"] = {"effort": "none"}
        else:
            body["temperature"] = temperature
        if as_json:
            body["response_format"] = {"type": "json_object"}
        tries = 1 + (RETRIES if retries is None else retries)
        for attempt in range(tries):
            try:
                r = self.client.post(URL, json=body, headers={"Authorization": f"Bearer {self.api_key}"}, **({"timeout": timeout} if timeout else {}))
            except httpx.HTTPError as e:
                if attempt < tries - 1:
                    time.sleep(RETRY_PAUSE)
                    continue
                _record(False, f"could not reach OpenRouter: {type(e).__name__}")
                raise OpenRouterError(f"could not reach OpenRouter: {type(e).__name__}") from e
            if r.status_code in BUSY and attempt < tries - 1:  # a model is often briefly overloaded (503): once more usually works
                time.sleep(RETRY_PAUSE)
                continue
            break
        if r.status_code != 200:
            _record(False, f"OpenRouter answered {r.status_code}")
            raise OpenRouterError(f"OpenRouter answered {r.status_code}")
        try:
            choice = r.json()["choices"][0]  # a model that fails after the call was accepted gives a 200 with an "error" and no choices ...
            text = choice["message"]["content"]
            if not isinstance(text, str) or choice.get("finish_reason") == "error":  # ... or a choice cut short by the error
                raise ValueError("no text")
        except (KeyError, IndexError, TypeError, ValueError) as e:
            _record(False, "OpenRouter gave no answer (blocked or empty)")
            raise OpenRouterError("OpenRouter gave no answer (blocked or empty)") from e
        _record(True)
        return text
