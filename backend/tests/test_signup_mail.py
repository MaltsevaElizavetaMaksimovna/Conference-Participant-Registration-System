from datetime import date
from email import policy
from email.parser import BytesParser

from app.models.conference import Conference
from app.signup.invitation import invitation_png
from app.signup.mail import build_message


def test_invitation_has_one_named_qr_attachment_and_readable_bodies() -> None:
    conference = Conference(
        title="Роботы & люди <2026>\nСекция ТПУ",
        venue="Корпус <1>",
        date_from=date(2026, 12, 10),
        date_to=date(2026, 12, 11),
    )
    token = "test-invitation"
    built = build_message("regsys@example.test", "attendee@example.test", conference, token)
    parsed = BytesParser(policy=policy.default).parsebytes(built.as_bytes(policy=policy.SMTP))

    assert str(parsed["Subject"]) == "QR-приглашение: Роботы & люди <2026> Секция ТПУ"
    assert parsed["Date"] is not None
    assert str(parsed["Message-ID"]).endswith("@example.test>")
    assert str(parsed["Auto-Submitted"]) == "auto-generated"
    (qr,) = [part for part in parsed.walk() if part.get_content_maintype() == "image"]
    assert qr.get_filename() == "invitation.png"
    assert qr.get_content_disposition() == "attachment"
    assert qr.get_payload(decode=True) == invitation_png(token)
    assert all(part["Content-ID"] is None for part in parsed.walk())

    plain = parsed.get_body(preferencelist=("plain",))
    html = parsed.get_body(preferencelist=("html",))
    assert plain is not None and html is not None
    assert "Откройте вложение invitation.png" in plain.get_content()
    content = html.get_content()
    assert "Роботы &amp; люди &lt;2026&gt; Секция ТПУ" in content
    assert "Корпус &lt;1&gt;" in content
    assert "10.12.2026 – 11.12.2026" in content
    assert "invitation.png" in content
    assert "<img" not in content and "cid:" not in content


def test_invitation_omits_unspecified_venue_for_single_day() -> None:
    conference = Conference(
        title="Научная сессия", date_from=date(2026, 12, 10), date_to=date(2026, 12, 10)
    )
    msg = build_message("regsys@example.test", "attendee@example.test", conference, "test-qr")
    for kind in ("plain", "html"):
        part = msg.get_body(preferencelist=(kind,))
        assert part is not None
        assert "10.12.2026" in part.get_content()
        assert "Место:" not in part.get_content()
