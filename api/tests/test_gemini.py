"""The Gemini client: what it sends (the key in a header only) and how it reads the answer."""
import httpx
import pytest

from app.services.gemini import Gemini, GeminiError


def client_for(handler):
    return httpx.Client(transport=httpx.MockTransport(handler))


def test_it_sends_the_prompt_and_the_key_in_a_header_and_returns_the_text():
    seen = {}

    def handler(request: httpx.Request):
        seen["url"], seen["key"], seen["body"] = str(request.url), request.headers.get("x-goog-api-key"), request.read().decode()
        return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": '{"a": '}, {"text": "1}"}]}}]})

    out = Gemini("secret-value", client_for(handler)).generate("gemini-x", "be brief", "hello", 50)
    assert out == '{"a": 1}'
    assert seen["url"].endswith("/models/gemini-x:generateContent") and "secret-value" not in seen["url"]  # never in the address
    assert seen["key"] == "secret-value"
    assert "be brief" in seen["body"] and "hello" in seen["body"] and "application/json" in seen["body"]


@pytest.mark.parametrize("response", [httpx.Response(429, json={}), httpx.Response(500), httpx.Response(200, json={"candidates": []}), httpx.Response(200, json={"promptFeedback": {"blockReason": "SAFETY"}})])
def test_a_bad_answer_is_a_gemini_error(response):
    with pytest.raises(GeminiError):
        Gemini("k", client_for(lambda r: response)).generate("m", "s", "p")


def test_a_network_failure_is_a_gemini_error_without_the_key_in_the_message():
    def handler(request):
        raise httpx.ConnectError("boom with https://x?key=abc")

    with pytest.raises(GeminiError) as e:
        Gemini("abc", client_for(handler)).generate("m", "s", "p")
    assert "abc" not in str(e.value)
