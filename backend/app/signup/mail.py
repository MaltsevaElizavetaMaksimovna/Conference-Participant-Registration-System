import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formatdate, parseaddr
from hashlib import sha256
from html import escape

from app.core.config import Settings
from app.models.conference import Conference
from app.signup.invitation import invitation_png

QR_FILENAME = "invitation.png"
INTRO = "Вы записались на конференцию."
INSTRUCTION = f"Откройте вложение {QR_FILENAME} и покажите QR-код на терминале при входе."
SAVE_HINT = "Сохраните файл заранее, чтобы открыть его без интернета."


def _html_body(title: str, dates: str, venue: str | None) -> str:
    place = (
        f'<p style="margin:6px 0 0"><strong>Место:</strong> {escape(venue)}</p>' if venue else ""
    )
    return f"""<!doctype html>
<html lang="ru">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>QR-приглашение</title></head>
<body style="margin:0;padding:0;background:#f3f6f5;color:#182721;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"
       style="background:#f3f6f5;font-family:Arial,sans-serif;font-size:16px;line-height:1.55;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"
       style="max-width:560px;border:1px solid #dce5e0;border-radius:12px;background:#ffffff;">
<tr><td style="padding:16px 24px;background:#125c40;color:#ffffff;border-radius:11px 11px 0 0;">
<strong>Regsys</strong> <span style="font-size:14px;">· Приглашение на конференцию</span>
</td></tr>
<tr><td align="left" style="padding:24px;">
<p style="margin:0 0 6px;font-size:14px;color:#226044;">Регистрация подтверждена</p>
<h1 style="margin:0 0 16px;font-size:26px;line-height:1.25;overflow-wrap:anywhere;">
{escape(title)}</h1>
<p style="margin:0;"><strong>Дата:</strong> {escape(dates)}</p>
{place}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"
       style="margin:24px 0 0;background:#eaf5ee;border:1px solid #cfe6d7;border-radius:8px;">
<tr><td style="padding:16px;color:#182721;">
<h2 style="margin:0 0 6px;font-size:18px;">Как пройти на конференцию</h2>
<p style="margin:0;">{INSTRUCTION}</p>
</td></tr></table>
<p style="margin:16px 0 0;color:#41534a;">{SAVE_HINT}</p>
</td></tr></table>
</td></tr></table>
</body></html>"""


def build_message(sender: str, recipient: str, conference: Conference, token: str) -> EmailMessage:
    dates = conference.date_from.strftime("%d.%m.%Y")
    if conference.date_from != conference.date_to:
        dates += " – " + conference.date_to.strftime("%d.%m.%Y")
    title = " ".join(conference.title.split())
    details = [title, f"Дата: {dates}"]
    if conference.venue:
        details.append(f"Место: {conference.venue}")

    message = EmailMessage()
    message["From"] = sender
    message["To"] = recipient
    message["Subject"] = f"QR-приглашение: {title}"
    message["Date"] = formatdate(localtime=False)
    # Message-ID с доменом отправителя: идентификаторы вида @regsys почтовые фильтры
    # считают подозрительными, и письмо может не дойти до получателя.
    domain = parseaddr(sender)[1].rpartition("@")[2].strip().lower()
    if "." not in domain:
        domain = f"{domain or 'regsys'}.local"
    message["Message-ID"] = f"<{sha256(token.encode()).hexdigest()}@{domain}>"
    message["Auto-Submitted"] = "auto-generated"
    message.set_content("\n".join([INTRO, "", *details, "", INSTRUCTION, SAVE_HINT]))
    message.add_alternative(_html_body(title, dates, conference.venue), subtype="html")
    message.add_attachment(
        invitation_png(token), maintype="image", subtype="png", filename=QR_FILENAME
    )
    return message


def send_message(settings: Settings, message: EmailMessage) -> None:
    context = ssl.create_default_context()
    host = settings.signup_smtp_host
    port = settings.signup_smtp_port
    implicit = settings.signup_smtp_tls == "implicit"
    connection = (
        smtplib.SMTP_SSL(host, port, timeout=10, context=context)
        if implicit
        else smtplib.SMTP(host, port, timeout=10)
    )
    with connection:
        if not implicit:
            connection.starttls(context=context)
        if settings.signup_smtp_user:
            connection.login(
                settings.signup_smtp_user, settings.signup_smtp_password.get_secret_value()
            )
        envelope_from = parseaddr(message["From"])[1] or None
        connection.send_message(message, from_addr=envelope_from)
