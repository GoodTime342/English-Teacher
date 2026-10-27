"""The built frontend is served for the address of every page, so a reload or a shared link opens that page."""
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.spa import SPAStaticFiles


def site(tmp_path):
    (tmp_path / "index.html").write_text("<html>app</html>")
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets" / "app.js").write_text("console.log(1)")
    api = FastAPI()

    @api.get("/api/ping")
    def ping():
        return {"ok": True}

    api.mount("/", SPAStaticFiles(directory=tmp_path, html=True), name="web")
    return TestClient(api)


def test_the_address_of_a_page_gets_the_app(tmp_path):
    c = site(tmp_path)
    for path in ("/", "/vocabulary", "/vocabulary/test", "/news/42", "/scenarios/talk"):
        r = c.get(path)
        assert r.status_code == 200 and "app" in r.text, path


def test_files_are_served_and_a_missing_file_or_api_address_is_still_a_404(tmp_path):
    c = site(tmp_path)
    assert c.get("/assets/app.js").text == "console.log(1)"
    assert c.get("/assets/old-1234.js").status_code == 404
    assert c.get("/favicon.png").status_code == 404
    assert c.get("/api/ping").json() == {"ok": True}
    assert c.get("/api/nothing-here").status_code == 404
    assert c.get("/api/nothing/deeper").status_code == 404
