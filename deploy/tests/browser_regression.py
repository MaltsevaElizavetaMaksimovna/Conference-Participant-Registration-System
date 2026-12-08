"""Browser checks for a locally served client. API and device input are simulated."""

import argparse
import re
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import Browser, Page, Route, expect, sync_playwright

INVITE = "B24-8872"
NAME = "Иванова Анна"
PNG = (
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAF"
    "gAI/ScL1WQAAAABJRU5ErkJggg=="
)


class TerminalAPI:
    def __init__(self) -> None:
        self.offline = False
        self.print_fails = False
        self.confirmed = False
        self.calls: list[tuple[str, dict]] = []

    def handle(self, route: Route) -> None:
        path = urlsplit(route.request.url).path.rsplit("/", 1)[-1]
        body = route.request.post_data_json or {}
        self.calls.append((path, body))
        if path == "ping":
            if self.offline:
                route.abort()
                return
            data = {
                "terminal_name": "Тестовый терминал",
                "enabled": True,
                "conference": {
                    "id": 1,
                    "title": "QA",
                    "date_from": "2026-12-08",
                    "date_to": "2026-12-08",
                    "badge_type": "single" if self.print_fails else "none",
                },
                "printer_online": True,
                "settings": {"idle_timeout_s": 3, "result_screen_s": 3},
            }
        elif path == "scan":
            if body != {"raw": INVITE}:
                data = {"result": "not_found", "message": "Участник не найден"}
            elif self.confirmed:
                data = {
                    "result": "already_registered",
                    "message": "Вы уже зарегистрированы",
                }
            else:
                data = {
                    "result": "found",
                    "scan_id": "test-scan",
                    "participant": {
                        "id": 17,
                        "full_name": NAME,
                        "position": "Инженер",
                        "organization": "Тестовая организация",
                    },
                }
        elif path in {"confirm", "report-error"}:
            assert body == {"participant_id": 17, "scan_id": "test-scan"}, body
            if path == "report-error":
                data = {"message": "Обратитесь к стойке регистрации"}
            else:
                assert route.request.headers.get("idempotency-key")
                self.confirmed = True
                data = {
                    "result": "registered",
                    "print_job_id": 23 if self.print_fails else None,
                    "message": "Вы зарегистрированы",
                }
        elif path == "23" and self.print_fails:
            data = {"status": "error", "message": "Наклейку напечатать не удалось"}
        else:
            raise AssertionError(f"Unexpected API request: {route.request.url}")
        route.fulfill(json=data)

    def count(self, name: str) -> int:
        return sum(path == name for path, _ in self.calls)


def open_terminal(page: Page, base: str, api: TerminalAPI) -> None:
    page.route("**/api/terminal/**", api.handle)
    page.goto(base)
    expect(page.get_by_role("heading", name="Приложите QR-код")).to_be_visible()


def scan(page: Page, code: str = INVITE) -> None:
    for key in code:
        page.keyboard.press(f"Shift+Key{key}" if "A" <= key <= "Z" else key)
    page.keyboard.press("Enter")


def terminal_scenario(page: Page, base: str, scenario: str) -> None:
    api = TerminalAPI()
    api.print_fails = scenario == "print_failure"
    open_terminal(page, base, api)
    if scenario == "offline":
        api.offline = True
        expect(page.get_by_text("Нет связи", exact=True).first).to_be_visible(
            timeout=25000
        )
        scan(page)
        api.offline = False
        expect(page.get_by_role("heading", name="Приложите QR-код")).to_be_visible(
            timeout=15000
        )
        assert api.count("scan") == 0
        scan(page)
        expect(page.get_by_text(NAME, exact=True)).to_be_visible()
        assert api.count("scan") == 1
        return
    scan(page, "UNKNOWN" if scenario == "unknown_code" else INVITE)
    if scenario == "unknown_code":
        expect(page.get_by_text("Участник не найден", exact=True)).to_be_visible()
    else:
        expect(page.get_by_text(NAME, exact=True)).to_be_visible()
        if scenario == "report_error":
            page.get_by_role("button", name="Есть ошибка").click()
            expect(
                page.get_by_text("Обратитесь к стойке регистрации", exact=True)
            ).to_be_visible()
            assert api.count("report-error") == 1
        elif scenario != "idle_timeout":
            page.get_by_role("button", name="Да, всё верно").click()
            if api.print_fails:
                expect(
                    page.get_by_text("Наклейку напечатать не удалось", exact=True)
                ).to_be_visible()
                assert api.count("23") >= 1
            else:
                expect(page.get_by_role("heading", name="Успешно!")).to_be_visible()
                expect(
                    page.get_by_text("Вы зарегистрированы", exact=True)
                ).to_be_visible()
                if scenario == "duplicate":
                    scan(page)
                    expect(
                        page.get_by_text("Вы уже зарегистрированы", exact=True)
                    ).to_be_visible()
    expect(page.get_by_role("heading", name="Приложите QR-код")).to_be_visible()
    expect(page.get_by_text(NAME, exact=True)).to_have_count(0)
    assert api.count("confirm") == int(
        scenario in {"success", "duplicate", "print_failure"}
    )


def signup_scenario(page: Page, base: str) -> None:
    submissions = []

    def handle(route: Route) -> None:
        if route.request.method == "GET":
            revision = "b" if submissions else "a"
            route.fulfill(
                json={
                    "title": "QA",
                    "date_from": "2026-12-08",
                    "date_to": "2026-12-08",
                    "venue": None,
                    "consent_text": f"Согласие {revision}",
                    "consent_revision": revision * 64,
                }
            )
            return
        data = route.request.post_data_json
        submissions.append(data)
        if len(submissions) == 1:
            route.fulfill(
                status=409,
                json={
                    "code": "signup_consent_changed",
                    "message": "Согласие изменилось",
                },
            )
        else:
            route.fulfill(json={"qr_png_base64": PNG, "mail_status": "skipped"})

    page.route("**/api/public/signup/1", handle)
    page.goto(f"{base}/register/1")
    page.get_by_label("Фамилия", exact=True).fill("Иванова")
    page.get_by_label("Имя", exact=True).fill("Анна")
    page.get_by_label("Электронная почта").fill("ANNA@example.test")
    submit = page.get_by_role("button", name="Записаться и получить QR-код")
    submit.click()
    assert not submissions
    page.get_by_role("checkbox").check()
    submit.click()
    expect(page.get_by_role("alert")).to_have_text("Согласие изменилось")
    expect(submit).to_be_disabled()
    page.get_by_role("button", name="Обновить форму").click()
    expect(page.get_by_text("Согласие b", exact=True)).to_be_visible()
    consent = page.get_by_role("checkbox")
    expect(consent).not_to_be_checked()
    consent.check()
    submit.click()
    expect(
        page.get_by_role("heading", name="Вы записались на конференцию")
    ).to_be_focused()
    expect(page.get_by_alt_text("QR-приглашение для терминала")).to_be_visible()
    expect(page.get_by_role("link", name="Скачать QR-код")).to_have_attribute(
        "download", "invitation.png"
    )
    expect(page.get_by_role("status")).to_have_text(
        re.compile("Скачайте QR-код сейчас")
    )
    assert [data["consent_revision"] for data in submissions] == ["a" * 64, "b" * 64]
    assert submissions[1]["email"] == "anna@example.test"
    assert submissions[0]["request_id"] != submissions[1]["request_id"]


def registrar_scenario(page: Page, base: str) -> None:
    queries = []
    people = [
        {
            "id": 17,
            "full_name": NAME,
            "organization": "ТПУ",
            "status": "registered",
            "flags": [],
        },
        {
            "id": 18,
            "full_name": "Петров Иван",
            "organization": None,
            "status": "not_registered",
            "flags": [],
        },
    ]

    def handle(route: Route) -> None:
        url = urlsplit(route.request.url)
        if url.path == "/api/auth/me":
            data = {
                "id": 1,
                "full_name": "Регистратор QA",
                "login": "qa",
                "role": {"id": 1, "name": "Регистратор"},
                "permissions": ["participants.view"],
                "panel_printer_id": None,
            }
        elif url.path == "/api/conferences":
            data = [
                {
                    "id": 1,
                    "title": "QA",
                    "is_active": True,
                    "date_from": "2026-12-08",
                    "date_to": "2026-12-08",
                    "time_from": None,
                    "venue": None,
                }
            ]
        elif url.path == "/api/participants/stats":
            data = {"registered": 1, "total": 2}
        elif url.path == "/api/participants":
            query = parse_qs(url.query)
            queries.append(query)
            name = query.get("q", [""])[0].casefold()
            status = query.get("filter", ["all"])[0]
            items = [
                person
                for person in people
                if name in person["full_name"].casefold()
                and (status == "all" or status == person["status"])
            ]
            data = {"items": items, "total": len(items), "limit": 20, "offset": 0}
        elif url.path == "/api/events/stream":
            route.fulfill(content_type="text/event-stream", body=": QA\n\n")
            return
        else:
            raise AssertionError(f"Unexpected API request: {route.request.url}")
        route.fulfill(json=data)

    page.route("**/api/**", handle)
    page.goto(f"{base}/admin")
    page.get_by_label("Рабочая конференция").select_option("1")
    expect(page.get_by_text("Зарегистрировано: 1 из 2", exact=True)).to_be_visible()
    expect(page.get_by_role("cell", name=NAME)).to_be_visible()
    expect(page.get_by_role("cell", name="Петров Иван")).to_be_visible()
    page.get_by_role("button", name="Зарегистрированы", exact=True).click()
    expect(page.get_by_role("cell", name="Петров Иван")).to_have_count(0)
    search = page.get_by_placeholder("Поиск по ФИО...")
    search.fill("Петров")
    expect(page.get_by_text("Ничего не найдено")).to_be_visible()
    page.get_by_role("button", name="Все", exact=True).click()
    expect(page.get_by_role("cell", name="Петров Иван")).to_be_visible()
    expect(page.get_by_role("cell", name=NAME)).to_have_count(0)
    assert any(
        q.get("q") == ["Петров"] and q.get("filter") == ["registered"] for q in queries
    )
    assert all(q.get("conference_id") == ["1"] for q in queries)


def run(browser: Browser, base: str) -> None:
    scenarios = (
        "success",
        "duplicate",
        "report_error",
        "unknown_code",
        "idle_timeout",
        "print_failure",
        "offline",
        "signup_consent",
        "registrar_filters",
    )
    for scenario in scenarios:
        page = browser.new_page()
        try:
            if scenario == "signup_consent":
                signup_scenario(page, base)
            elif scenario == "registrar_filters":
                registrar_scenario(page, base)
            else:
                terminal_scenario(page, base, scenario)
            print(f"PASS {scenario}", flush=True)
        finally:
            page.context.close()
    print(f"{len(scenarios)} browser scenarios passed")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://127.0.0.1:4173")
    parser.add_argument(
        "--channel", help="Installed browser channel, for example msedge"
    )
    args = parser.parse_args()
    base = args.base_url.rstrip("/")
    url = urlsplit(base)
    if url.hostname not in {"localhost", "127.0.0.1", "::1"} or url.scheme != "http":
        parser.error("Use a local HTTP client preview")
    with (
        sync_playwright() as playwright,
        playwright.chromium.launch(channel=args.channel) as browser,
    ):
        run(browser, base)


if __name__ == "__main__":
    main()
