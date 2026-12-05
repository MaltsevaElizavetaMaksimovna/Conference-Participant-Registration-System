import smtplib
import ssl
from email.message import EmailMessage
from hashlib import sha256
from html import escape

from app.core.config import Settings
from app.models.conference import Conference
from app.signup.invitation import invitation_png

QR_CONTENT_ID = "invitation-qr@regsys"


def build_message(sender: str, recipient: str, conference: Conference, token: str) -> EmailMessage:
    dates = conference.date_from.strftime("%d.%m.%Y")
    if conference.date_from != conference.date_to:
        dates += " – " + conference.date_to.strftime("%d.%m.%Y")
    details = [conference.title, dates]
    if conference.venue:
        details.append(conference.venue)

    message = EmailMessage()
    message["From"] = sender
    message["To"] = recipient
    message["Subject"] = "Вы записались на конференцию"
    message["Message-ID"] = f"<{sha256(token.encode()).hexdigest()}@regsys>"
    instruction = "Покажите QR-код на терминале при входе."
    message.set_content("\n".join(["Вы записались на конференцию.", *details, "", instruction]))
    html_details = "".join(f"<p>{escape(line)}</p>" for line in details)
    message.add_alternative(
        f"<p>Вы записались на конференцию.</p>{html_details}"
        f'<p>{instruction}</p><p><img src="cid:{QR_CONTENT_ID}" alt="QR-приглашение"></p>',
        subtype="html",
    )
    html_part = message.get_body(preferencelist=("html",))
    assert isinstance(html_part, EmailMessage)
    qr = invitation_png(token)
    html_part.add_related(qr, maintype="image", subtype="png", cid=f"<{QR_CONTENT_ID}>")
    message.add_attachment(qr, maintype="image", subtype="png", filename="invitation.png")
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
        connection.send_message(message)
