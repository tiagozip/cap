import django
from django.conf import settings

from conftest import BROWSER, GATE_PORT

settings.configure(
    DEBUG=False,
    ALLOWED_HOSTS=["*"],
    ROOT_URLCONF=__name__,
    MIDDLEWARE=["cap_gate.django.CapGateMiddleware"],
    CAP_GATE_URL=f"http://127.0.0.1:{GATE_PORT}",
)
django.setup()

from django.http import HttpResponse
from django.test import Client
from django.urls import path

urlpatterns = [path("", lambda request: HttpResponse(b"app"))]


def test_django(gate_url):
    client = Client()
    assert client.get("/", HTTP_USER_AGENT="curl/8.5.0").content == b"app"
    res = client.get("/", HTTP_USER_AGENT=BROWSER, HTTP_ACCEPT="text/html")
    assert res.status_code == 200 and res["X-Cap-Gate-Action"] == "CHALLENGE" and b"<cap-widget" in res.content
    assert not res.has_header("X-Cap-Gate-Status")
    assert client.get("/", HTTP_USER_AGENT="Mozilla/5.0 HeadlessChrome/131.0").status_code == 403
    assert client.get("/.cap/cap.min.js").status_code == 200
    res = client.post("/.cap/api/challenge", b"{}", content_type="application/json", HTTP_USER_AGENT=BROWSER)
    assert "json" in res["Content-Type"]
