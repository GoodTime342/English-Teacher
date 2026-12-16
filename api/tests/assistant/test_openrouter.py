"""The OpenRouter client: what it sends (the key in a header only) and how it reads the answer."""
import base64
import json

import httpx
import pytest

from app.services.openrouter import OpenRouter, OpenRouterError, model_id


def client_for(handler):
    return httpx.Client(transport=httpx.MockTransport(handler))


def answer(text, **choice):
    return httpx.Response(200, json={"choices": [{"message": {"role": "assistant", "content": text}, **choice}]})


def capture(seen, text="ok"):
    def handler(request: httpx.Request):
        seen.update(url=str(request.url), auth=request.headers.get("authorization"), body=json.loads(request.read()))
        return answer(text)

    return client_for(handler)


def test_it_sends_the_prompt_and_the_key_in_a_header_and_returns_the_text():
    seen = {}
    out = OpenRouter("secret-value", capture(seen, '{"a": 1}')).generate("maker/model-x", "be brief", "hello", 50)
    assert out == '{"a": 1}'
    assert seen["url"] == "https://openrouter.ai/api/v1/chat/completions"  # the key is never in the address
    assert seen["auth"] == "Bearer secret-value"
    assert seen["body"] == {
        "model": "maker/model-x", "max_tokens": 50, "temperature": 0.4, "response_format": {"type": "json_object"},
        "messages": [{"role": "system", "content": "be brief"}, {"role": "user", "content": "hello"}],
    }


def test_the_models_own_turns_are_sent_as_the_assistants_and_a_chat_is_not_asked_for_json():
    seen = {}
    OpenRouter("k", capture(seen)).chat("m", "s", [("user", "hi"), ("model", "hello"), ("user", "bye")])
    assert [m["role"] for m in seen["body"]["messages"]] == ["system", "user", "assistant", "user"] and "response_format" not in seen["body"]


def test_claude_is_told_not_to_think_and_gets_no_temperature():
    seen = {}
    OpenRouter("k", capture(seen)).chat("anthropic/claude-haiku-5.5", "s", [("user", "hi")])
    assert seen["body"]["reasoning"] == {"effort": "none"} and "temperature" not in seen["body"]
    OpenRouter("k", capture(seen)).chat("google/gemini-x", "s", [("user", "hi")])
    assert "reasoning" not in seen["body"] and seen["body"]["temperature"] == 0.8


def test_a_recording_is_sent_inline_with_its_question():
    seen = {}
    OpenRouter("k", capture(seen)).listen("m", "s", "how was it?", b"RIFF-sound")
    text, audio = seen["body"]["messages"][1]["content"]
    assert text == {"type": "text", "text": "how was it?"}
    assert audio["type"] == "input_audio" and audio["input_audio"]["format"] == "wav" and base64.b64decode(audio["input_audio"]["data"]) == b"RIFF-sound"


def test_a_bare_gemini_name_from_before_openrouter_still_works():
    assert model_id("gemini-3.1-flash-lite") == "google/gemini-3.1-flash-lite"
    assert model_id("google/gemini-3.1-flash-lite") == "google/gemini-3.1-flash-lite" and model_id("maker/other") == "maker/other"


@pytest.mark.parametrize("response", [
    httpx.Response(402, json={}), httpx.Response(429, json={}), httpx.Response(500), httpx.Response(200, text="not json"),
    httpx.Response(200, json={"choices": []}), httpx.Response(200, json={"error": {"code": 502, "message": "the model failed"}}),
    answer(None), answer("half an ans", finish_reason="error"),
])
def test_a_bad_answer_is_an_openrouter_error(response):
    with pytest.raises(OpenRouterError):
        OpenRouter("k", client_for(lambda r: response)).generate("m", "s", "p")


def test_a_network_failure_is_an_openrouter_error_without_the_key_in_the_message():
    def handler(request):
        raise httpx.ConnectError("boom with https://x?key=abc")

    with pytest.raises(OpenRouterError) as e:
        OpenRouter("abc", client_for(handler)).generate("m", "s", "p")
    assert "abc" not in str(e.value)


def test_a_busy_answer_is_tried_once_more_and_the_second_try_can_succeed(monkeypatch):
    monkeypatch.setattr("app.services.openrouter.RETRY_PAUSE", 0)
    answers = [httpx.Response(503), answer("hi")]
    calls = []

    def handler(request):
        calls.append(1)
        return answers[len(calls) - 1]

    assert OpenRouter("k", client_for(handler)).chat("m", "s", [("user", "x")]) == "hi" and len(calls) == 2


def test_only_one_retry_and_not_for_a_refused_key(monkeypatch):
    monkeypatch.setattr("app.services.openrouter.RETRY_PAUSE", 0)
    for status, expected in ((503, 2), (403, 1), (400, 1)):
        calls = []

        def handler(request, status=status, calls=calls):
            calls.append(1)
            return httpx.Response(status)

        with pytest.raises(OpenRouterError):
            OpenRouter("k", client_for(handler)).chat("m", "s", [("user", "x")])
        assert len(calls) == expected, status
