"""Serving the built frontend (a single page app): an address of a page (/vocabulary, /news/42) has no file of its own, so it gets
index.html and the page draws the right screen. A missing file (a name with a dot, such as an old /assets/x.js) and anything under
/api stay a plain 404."""
from pathlib import PurePosixPath

from starlette.exceptions import HTTPException
from starlette.staticfiles import StaticFiles


class SPAStaticFiles(StaticFiles):
    async def get_response(self, path, scope):
        try:
            return await super().get_response(path, scope)
        except HTTPException as e:
            page = e.status_code == 404 and not path.startswith("api/") and path != "api" and "." not in PurePosixPath(path).name
            if not page:
                raise
            return await super().get_response("index.html", scope)
