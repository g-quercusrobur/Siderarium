"""The daily letter, sent: the html with the sky inline, and a plain-text twin, through Gmail with an app password.

usage: python3 tools/newsletter/send.py <out dir>      (after build.mjs has written it)
environment: MAIL_USER (the sending Gmail address), MAIL_APP_PASSWORD (its 16-letter app password), MAIL_TO.

PRIVATE BY DESIGN: it prints "letter: sent" or the name of the step that failed, never an address, a message from
the server or a traceback. The password reaches only Gmail, over TLS."""
import os
import smtplib
import ssl
import sys
from email.message import EmailMessage
from email.utils import formataddr, make_msgid

step = "start"
try:
    out = sys.argv[1]
    step = "read"
    html = open(os.path.join(out, "letter.html"), encoding="utf-8").read()
    text = open(os.path.join(out, "letter.txt"), encoding="utf-8").read()
    subject = open(os.path.join(out, "subject.txt"), encoding="utf-8").read().strip()
    art = open(os.path.join(out, "sky.jpg"), "rb").read()
    step = "compose"
    user = os.environ["MAIL_USER"].strip()
    to = os.environ["MAIL_TO"].strip()
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = formataddr(("Siderarium", user))
    msg["To"] = to
    cid = make_msgid(domain="siderarium.com")
    msg.set_content(text)
    msg.add_alternative(html.replace("cid:sky", "cid:" + cid[1:-1]), subtype="html")
    msg.get_payload()[1].add_related(art, maintype="image", subtype="jpeg", cid=cid, filename="sky.jpg")
    step = "send"
    with smtplib.SMTP_SSL("smtp.gmail.com", 465, context=ssl.create_default_context(), timeout=60) as s:
        s.login(user, os.environ["MAIL_APP_PASSWORD"].replace(" ", "").strip())
        s.send_message(msg)
    print("letter: sent")
except Exception:  # noqa: BLE001 — a message could carry an address: only the step is told
    print("letter: failed at " + step)
    sys.exit(1)
