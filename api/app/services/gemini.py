"""A small client for Google's Gemini API (generateContent over HTTPS, no extra package).

The key (GEMINI_API_KEY) is sent in a header, never in the address, so it does not end up in logs.
"""

import httpx

URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"


class GeminiError(Exception):
    pass


class Gemini:
    def __init__(self, api_key: str, client: httpx.Client | None = None):
        self.api_key = api_key
        self.client = client or httpx.Client(timeout=60)

    def generate(self, model: str, system: str, prompt: str, max_tokens: int = 1200) -> str:
        """The model's text answer to `prompt`, asked to reply with JSON (a JSON mime type, so no prose around it)."""
        return self.chat(model, system, [("user", prompt)], max_tokens, as_json=True, temperature=0.4)

    def chat(self, model: str, system: str, turns: list[tuple[str, str]], max_tokens: int = 300, as_json: bool = False, temperature: float = 0.8) -> str:
        """The model's next turn in a conversation. `turns` is [("user" | "model", text), ...], ending with the user's turn."""
        config: dict = {"maxOutputTokens": max_tokens, "temperature": temperature}
        if as_json:
            config["responseMimeType"] = "application/json"
        body = {
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [{"role": role, "parts": [{"text": text}]} for role, text in turns],
            "generationConfig": config,
        }
        try:
            r = self.client.post(URL.format(model=model), json=body, headers={"x-goog-api-key": self.api_key})
        except httpx.HTTPError as e:
            raise GeminiError(f"could not reach Gemini: {type(e).__name__}") from e
        if r.status_code != 200:
            raise GeminiError(f"Gemini answered {r.status_code}")
        try:
            parts = r.json()["candidates"][0]["content"]["parts"]
            return "".join(p.get("text", "") for p in parts)
        except (KeyError, IndexError, TypeError, ValueError) as e:
            raise GeminiError("Gemini gave no answer (blocked or empty)") from e
