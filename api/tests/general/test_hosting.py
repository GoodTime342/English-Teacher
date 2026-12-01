"""The app knows when it runs on a host (Render or Railway): the testing-only switches stay off there and the site's own address is found."""
import pytest

from app.config import get_settings, host_url, on_host
from app.main import refuse_fake_tokens_on_render
from app.services import auth, mailer, secret_store

RAILWAY_NAMES = ["RAILWAY_ENVIRONMENT", "RAILWAY_ENVIRONMENT_NAME", "RAILWAY_PROJECT_ID", "RAILWAY_SERVICE_ID", "RAILWAY_PUBLIC_DOMAIN"]


@pytest.mark.parametrize("env,expected", [
    ({}, False),
    ({"HOME": "/home/dev", "PATH": "/usr/bin"}, False),
    ({"RENDER": "true"}, True),
    ({"RENDER": ""}, False),
    *[({name: "x"}, True) for name in RAILWAY_NAMES],
])
def test_on_host(env, expected):
    assert on_host(env) is expected


@pytest.mark.parametrize("env,expected", [
    ({}, ""),
    ({"RENDER_EXTERNAL_URL": " https://parlavo.onrender.com "}, "https://parlavo.onrender.com"),
    ({"RAILWAY_PUBLIC_DOMAIN": "parlavo-production.up.railway.app"}, "https://parlavo-production.up.railway.app"),
    ({"RAILWAY_PUBLIC_DOMAIN": "  "}, ""),
    ({"RENDER_EXTERNAL_URL": "https://a.example", "RAILWAY_PUBLIC_DOMAIN": "b.example"}, "https://a.example"),
])
def test_host_url(env, expected):
    assert host_url(env) == expected


@pytest.mark.parametrize("env", [{"RENDER": "true"}, {"RAILWAY_ENVIRONMENT": "production"}, {"RAILWAY_PROJECT_ID": "abc"}])
def test_the_app_will_not_start_with_the_testing_switch_on_a_host(env):
    refuse_fake_tokens_on_render(False, env)
    with pytest.raises(RuntimeError, match="Railway"):
        refuse_fake_tokens_on_render(True, env)
    refuse_fake_tokens_on_render(True, {})  # a developer's computer is fine


def test_fake_google_credentials_are_never_allowed_on_railway(monkeypatch):
    monkeypatch.setattr(get_settings(), "google_fake_tokens", True)
    monkeypatch.delenv("RENDER", raising=False)
    for name in RAILWAY_NAMES:
        monkeypatch.delenv(name, raising=False)
    assert auth.fake_tokens_allowed() is True
    monkeypatch.setenv("RAILWAY_ENVIRONMENT", "production")
    assert auth.fake_tokens_allowed() is False


def test_the_log_mail_provider_is_off_on_railway(monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "email_from", "hello@example.com")
    monkeypatch.setattr(settings, "email_provider", "log")
    for name in ["RENDER", *RAILWAY_NAMES]:
        monkeypatch.delenv(name, raising=False)
    assert mailer.provider_name() == "log"
    monkeypatch.setenv("RAILWAY_ENVIRONMENT", "production")
    assert mailer.provider_name() == ""  # a log line is never a way to reach a learner


def test_email_links_use_public_url_then_the_railway_address(monkeypatch):
    settings = get_settings()
    for name in ["RENDER_EXTERNAL_URL", *RAILWAY_NAMES]:
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(settings, "public_url", "")
    monkeypatch.setenv("RAILWAY_PUBLIC_DOMAIN", "parlavo-production.up.railway.app")
    assert mailer.public_url() == "https://parlavo-production.up.railway.app"
    monkeypatch.setattr(settings, "public_url", "https://parlavo.example.com/")
    assert mailer.public_url() == "https://parlavo.example.com"  # the address the admin set wins


@pytest.mark.parametrize("name", ["RAILWAY_PUBLIC_DOMAIN", "RAILWAY_ENVIRONMENT", "RAILWAY_STATIC_URL"])
def test_the_keys_page_cannot_set_railway_variables(name):
    """RAILWAY_PUBLIC_DOMAIN decides where email links point: a hijacked admin session must not be able to change it."""
    with pytest.raises(ValueError, match="reserved_key"):
        secret_store.kind_of(name)
