import os

# Tests always run on a throwaway SQLite file, never on the configured database.
os.environ["DATABASE_URL"] = "sqlite:///./test.db"
os.environ["OPENROUTER_API_KEY"] = ""  # never the real key from the local settings file: no test may call the real model
os.environ["IMAGE_STORAGE"] = "off"  # never the real bucket: tests that need pictures use a fake
os.environ["IMAGE_SEARCH"] = "off"  # and never the real picture search
os.environ["NEWS_FULLTEXT"] = "0"  # the local settings may have it on: a test that needs it says so

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db import engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Base  # noqa: E402
from app.services import image_search, storage as image_storage  # noqa: E402
from scripts.seed import seed  # noqa: E402


@pytest.fixture()
def client():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    seed()
    with TestClient(app) as c:
        c.headers["X-Device-Id"] = "test-device-0001"
        yield c


@pytest.fixture(autouse=True)
def _reset_storage():
    image_storage.set_storage(False)
    image_search.set_provider(False)
    yield
    image_storage.set_storage(False)
    image_search.set_provider(False)


@pytest.fixture(autouse=True)
def _no_waiting_between_openrouter_tries(monkeypatch):
    from app.services import openrouter

    monkeypatch.setattr(openrouter, "RETRY_PAUSE", 0)
