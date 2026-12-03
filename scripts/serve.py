#!/usr/bin/env python3
"""Local server for the Client Book demo.

    python3 scripts/serve.py        # http://localhost:5173

- Serves the page with caching turned off, so edits always show up.
- POST /api/open-whatsapp   opens the WhatsApp desktop app on a chat with the
  message typed in (preview panes ignore whatsapp:// links). Nothing is sent.
- GET  /api/whatsapp-status  says whether auto-send is set up (see .env).
- POST /api/send-whatsapp    sends the message (and product photos) right away
  through Twilio or Meta's WhatsApp Cloud API.
- GET  /api/whatsapp-message?id=…  delivery status of a sent message (Twilio).

API keys live in .env (copy .env.example). The file is re-read on every request,
so edits take effect without a restart. Keys never reach the browser.
"""
import http.server
import json
import os
import re
import subprocess
import sys
import urllib.parse

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
ENV_FILE = os.path.join(ROOT, ".env")
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 5173
PHONE_RE = re.compile(r"\d{11,15}")
IMAGE_PREFIX = "https://cdn.shopify.com/"
TWILIO_SANDBOX_FROM = "whatsapp:+14155238886"

# Friendlier explanations for the errors people hit most while setting up.
TWILIO_ERRORS = {
    63015: "This number hasn't joined your Twilio sandbox yet. From that phone, send the 'join <your-code>' "
           "message shown in the Twilio console to +1 415 523 8886, then try again.",
    63016: "More than 24 hours since this person last messaged you. They need to message you first "
           "(or you need an approved template).",
    63003: "WhatsApp says this number can't receive messages. Check the phone number.",
    21211: "The phone number isn't valid.",
    20003: "Twilio rejected the Account SID / Auth Token in .env.",
}
META_ERRORS = {
    131047: "More than 24 hours since this person last messaged your business number. Ask them to message you "
            "first, or send an approved template.",
    131030: "This number isn't on your test-number allow list. Add it under WhatsApp > API Setup in the Meta "
            "developer dashboard.",
    190: "The META_ACCESS_TOKEN in .env is invalid or expired.",
    100: "Meta rejected the request. Check META_PHONE_NUMBER_ID in .env.",
    10: "The access token can't use your WhatsApp messaging account. In Meta Business settings > Messaging "
        "accounts, assign the system user (e.g. 'Tamannaah CRM') to the account, then try again.",
}


# ---------- config ----------
def load_env():
    env = {}
    try:
        with open(ENV_FILE) as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip().strip('"').strip("'")
    except FileNotFoundError:
        pass
    return env


def provider_config():
    env = load_env()
    p = env.get("WHATSAPP_PROVIDER", "").lower()
    if p == "twilio" and env.get("TWILIO_ACCOUNT_SID") and env.get("TWILIO_AUTH_TOKEN"):
        frm = env.get("TWILIO_WHATSAPP_FROM") or TWILIO_SANDBOX_FROM
        if not frm.startswith("whatsapp:"):
            frm = "whatsapp:" + frm
        return {"provider": "twilio", "sid": env["TWILIO_ACCOUNT_SID"], "token": env["TWILIO_AUTH_TOKEN"],
                "from": frm, "sandbox": frm == TWILIO_SANDBOX_FROM}
    if p == "meta" and env.get("META_ACCESS_TOKEN") and env.get("META_PHONE_NUMBER_ID"):
        return {"provider": "meta", "token": env["META_ACCESS_TOKEN"], "phone_id": env["META_PHONE_NUMBER_ID"],
                "version": env.get("META_API_VERSION") or "v25.0", "from": env.get("META_DISPLAY_NUMBER", "")}
    return None


# ---------- HTTP out (via curl, secrets passed on stdin so they never show in `ps`) ----------
def _q(s):
    return '"' + s.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n").replace("\r", "\\r").replace("\t", "\\t") + '"'


def curl(url, method="POST", user=None, headers=(), form=(), data=None):
    lines = [f"url = {_q(url)}", f"request = {method}", "silent", "show-error", "max-time = 30",
             'write-out = "\\n%{http_code}"']
    if user:
        lines.append(f"user = {_q(user)}")
    lines += [f"header = {_q(h)}" for h in headers]
    lines += [f"data-urlencode = {_q(k + '=' + v)}" for k, v in form]
    if data is not None:
        lines.append(f"data-binary = {_q(data)}")
    r = subprocess.run(["curl", "-K", "-"], input="\n".join(lines), capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(r.stderr.strip() or "Network request failed")
    body, _, code = r.stdout.rpartition("\n")
    try:
        return int(code), json.loads(body or "{}")
    except ValueError:
        return int(code), {"raw": body[:300]}


class SendError(Exception):
    pass


# ---------- providers ----------
def twilio_send(cfg, phone, text, images):
    url = f"https://api.twilio.com/2010-04-01/Accounts/{cfg['sid']}/Messages.json"
    auth = f"{cfg['sid']}:{cfg['token']}"
    to = f"whatsapp:+{phone}"
    ids = []
    for form in [[("Body", text)]] + [[("Body", im["caption"]), ("MediaUrl", im["url"])] for im in images]:
        code, res = curl(url, user=auth, form=[("From", cfg["from"]), ("To", to)] + form)
        if code >= 300:
            c = res.get("code")
            raise SendError(TWILIO_ERRORS.get(c) or res.get("message") or f"Twilio error {code}")
        ids.append(res["sid"])
    return ids


def twilio_status(cfg, sid):
    if not re.fullmatch(r"[A-Z]{2}[0-9a-f]{32}", sid):
        raise SendError("Bad message id")
    code, res = curl(f"https://api.twilio.com/2010-04-01/Accounts/{cfg['sid']}/Messages/{sid}.json",
                     method="GET", user=f"{cfg['sid']}:{cfg['token']}")
    if code >= 300:
        raise SendError(res.get("message") or f"Twilio error {code}")
    err = res.get("error_code")
    return {"status": res.get("status"), "error": (TWILIO_ERRORS.get(err) or res.get("error_message") or f"Error {err}") if err else None}


def meta_send(cfg, phone, text, images):
    url = f"https://graph.facebook.com/{cfg['version']}/{cfg['phone_id']}/messages"
    headers = [f"Authorization: Bearer {cfg['token']}", "Content-Type: application/json"]
    msgs = [{"type": "text", "text": {"body": text, "preview_url": True}}]
    msgs += [{"type": "image", "image": {"link": im["url"], "caption": im["caption"]}} for im in images]
    ids = []
    for m in msgs:
        payload = json.dumps({"messaging_product": "whatsapp", "recipient_type": "individual", "to": phone, **m})
        code, res = curl(url, headers=headers, data=payload)
        if code >= 300:
            e = res.get("error", {})
            raise SendError(META_ERRORS.get(e.get("code")) or e.get("message") or f"Meta error {code}")
        ids.append(res["messages"][0]["id"])
    return ids


# ---------- request handling ----------
class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _json(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        # Never serve secrets or server code as static files.
        name = os.path.basename(urllib.parse.urlparse(self.path).path)
        if name.startswith(".env") and name != ".env.example":
            return self._json(404, {"error": "not found"})
        path = urllib.parse.urlparse(self.path)
        if path.path == "/api/whatsapp-status":
            cfg = provider_config()
            return self._json(200, {"configured": bool(cfg), "provider": cfg and cfg["provider"],
                                    "from": cfg and cfg["from"], "sandbox": bool(cfg and cfg.get("sandbox"))})
        if path.path == "/api/whatsapp-message":
            cfg = provider_config()
            sid = urllib.parse.parse_qs(path.query).get("id", [""])[0]
            if not cfg:
                return self._json(400, {"error": "Auto-send isn't set up"})
            if cfg["provider"] != "twilio":
                return self._json(200, {"status": "accepted", "error": None})
            try:
                return self._json(200, twilio_status(cfg, sid))
            except (SendError, RuntimeError) as e:
                return self._json(502, {"error": str(e)})
        return super().do_GET()

    def _read_json(self):
        # JSON only: a cross-site form can't send this without a CORS preflight,
        # which this server never approves.
        if not self.headers.get("Content-Type", "").startswith("application/json"):
            raise ValueError("expected JSON")
        length = min(int(self.headers.get("Content-Length", 0)), 50000)
        return json.loads(self.rfile.read(length))

    def do_POST(self):
        try:
            body = self._read_json()
            phone, text = str(body["phone"]), str(body["text"])
        except Exception as e:
            return self._json(415 if str(e) == "expected JSON" else 400, {"error": "bad request"})
        if not PHONE_RE.fullmatch(phone):
            return self._json(400, {"error": "invalid phone"})

        if self.path == "/api/open-whatsapp":
            if sys.platform != "darwin":
                return self._json(501, {"error": "only supported on macOS"})
            url = f"whatsapp://send?phone={phone}&text={urllib.parse.quote(text, safe='')}"
            r = subprocess.run(["open", url], capture_output=True, text=True)
            if r.returncode != 0:
                return self._json(500, {"error": r.stderr.strip() or "couldn't open WhatsApp"})
            return self._json(200, {"ok": True})

        if self.path == "/api/send-whatsapp":
            cfg = provider_config()
            if not cfg:
                return self._json(400, {"error": "Auto-send isn't set up. Add your keys to .env (see SETUP-WHATSAPP.md)."})
            images = []
            for im in (body.get("images") or [])[:5]:
                url, cap = str(im.get("url", "")), str(im.get("caption", ""))[:1000]
                if url.startswith(IMAGE_PREFIX):
                    images.append({"url": url, "caption": cap})
            try:
                send = twilio_send if cfg["provider"] == "twilio" else meta_send
                ids = send(cfg, phone, text[:4000], images)
            except (SendError, RuntimeError) as e:
                return self._json(502, {"error": str(e)})
            print(f"WhatsApp: sent {len(ids)} message(s) to +{phone[:4]}…{phone[-2:]} via {cfg['provider']}")
            return self._json(200, {"ok": True, "provider": cfg["provider"], "ids": ids})

        return self._json(404, {"error": "not found"})


if __name__ == "__main__":
    cfg = provider_config()
    with http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler) as httpd:
        print(f"Serving on http://localhost:{PORT}")
        print(f"WhatsApp auto-send: {cfg['provider'] if cfg else 'not set up (see SETUP-WHATSAPP.md)'}")
        httpd.serve_forever()
