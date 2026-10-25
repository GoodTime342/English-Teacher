import os

# Tests always run on a throwaway SQLite file, never on the configured database.
os.environ["DATABASE_URL"] = "sqlite:///./test.db"
os.environ["ANTHROPIC_API_KEY"] = ""
os.environ["IMAGE_STORAGE"] = "off"  # never the real bucket: tests that need pictures use a fake

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db import engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Base  # noqa: E402
from app.services import storage as image_storage  # noqa: E402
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
    yield
    image_storage.set_storage(False)
