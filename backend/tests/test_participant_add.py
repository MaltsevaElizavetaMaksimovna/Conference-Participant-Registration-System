"""Добавление участника на месте и поиск дублей: `POST /api/participants` (B1-13, RG-07).

`POST /api/participants` по умолчанию только добавляет участника в список конференции
(`not_registered`, без печати); `register=true` сразу регистрирует его на стойке.
"""

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.participant import EventLog, Participant
from app.models.printing import PrintJob
from app.models.staff import StaffUser
from tests.conftest import Devices, LoginAs
from tests.registration_helpers import make_conference, make_participant

CHECK_DUPLICATES = "/api/participants/check-duplicates"
ADD = "/api/participants"

# ---------------------------------------------------------------------------
# A. POST /api/participants/check-duplicates
# ---------------------------------------------------------------------------


# 1. RG-07: Добавить «Иванов Пётр», когда есть «Иванов Пётр Сергеевич» -> возможный дубль
async def test_check_duplicates_finds_similar_participant(
    login_as: LoginAs, db: AsyncSession
) -> None:
    c = await login_as("participants.add")
    conf = await make_conference(db)
    p = await make_participant(
        db,
        conf,
        "B24-1001",
        last_name="Иванов",
        first_name="Пётр",
        middle_name="Сергеевич",
        organization="ООО Ромашка",
    )

    r = await c.post(
        CHECK_DUPLICATES,
        json={"conference_id": conf.id, "last_name": "Иванов", "first_name": "Пётр"},
    )
    assert r.status_code == 200, r.text
    items = r.json()["items"]
    assert len(items) == 1
    item = items[0]
    assert item["id"] == p.id
    assert item["full_name"] == "Иванов Пётр Сергеевич"
    assert item["organization"] == "ООО Ромашка"
    assert item["status"] == "not_registered"
    assert isinstance(item["flags"], list)


# 2. Регистр и буква ё
async def test_check_duplicates_case_and_yo_insensitive(
    login_as: LoginAs, db: AsyncSession
) -> None:
    c = await login_as("participants.add")
    conf = await make_conference(db)
    p = await make_participant(
        db,
        conf,
        "B24-1002",
        last_name="Иванов",
        first_name="Пётр",
        middle_name="Сергеевич",
    )

    r = await c.post(
        CHECK_DUPLICATES,
        json={"conference_id": conf.id, "last_name": "ИВАНОВ", "first_name": "петр"},
    )
    assert r.status_code == 200, r.text
    items = r.json()["items"]
    assert any(item["id"] == p.id for item in items)


# 3. Опечатка в фамилии
async def test_check_duplicates_typo_tolerance(login_as: LoginAs, db: AsyncSession) -> None:
    c = await login_as("participants.add")
    conf = await make_conference(db)
    p = await make_participant(
        db,
        conf,
        "B24-1003",
        last_name="Иванов",
        first_name="Пётр",
        middle_name="Сергеевич",
    )

    r = await c.post(
        CHECK_DUPLICATES,
        json={"conference_id": conf.id, "last_name": "Ивнов", "first_name": "Пётр"},
    )
    assert r.status_code == 200, r.text
    items = r.json()["items"]
    assert any(item["id"] == p.id for item in items)


# 4. Перестановка фамилии и имени
async def test_check_duplicates_swapped_names(login_as: LoginAs, db: AsyncSession) -> None:
    c = await login_as("participants.add")
    conf = await make_conference(db)
    p = await make_participant(
        db,
        conf,
        "B24-1004",
        last_name="Иванов",
        first_name="Пётр",
        middle_name="Сергеевич",
    )

    r = await c.post(
        CHECK_DUPLICATES,
        json={"conference_id": conf.id, "last_name": "Пётр", "first_name": "Иванов"},
    )
    assert r.status_code == 200, r.text
    items = r.json()["items"]
    assert any(item["id"] == p.id for item in items)


# 5. Не дубли: «Петров Пётр» и «Иванов Олег» не попадают в выдачу
async def test_check_duplicates_different_people_not_found(
    login_as: LoginAs, db: AsyncSession
) -> None:
    c = await login_as("participants.add")
    conf = await make_conference(db)
    p1 = await make_participant(db, conf, "B24-1005", last_name="Петров", first_name="Пётр")
    p2 = await make_participant(db, conf, "B24-1006", last_name="Иванов", first_name="Олег")

    r = await c.post(
        CHECK_DUPLICATES,
        json={"conference_id": conf.id, "last_name": "Иванов", "first_name": "Пётр"},
    )
    assert r.status_code == 200, r.text
    found_ids = [item["id"] for item in r.json()["items"]]
    assert p1.id not in found_ids
    assert p2.id not in found_ids


# 6. Порядок: точное совпадение идёт раньше опечатки
async def test_check_duplicates_sort_order_exact_match_first(
    login_as: LoginAs, db: AsyncSession
) -> None:
    c = await login_as("participants.add")
    conf = await make_conference(db)
    p_exact = await make_participant(
        db,
        conf,
        "B24-1007",
        last_name="Иванов",
        first_name="Пётр",
        middle_name="Сергеевич",
    )
    p_similar = await make_participant(
        db,
        conf,
        "B24-1008",
        last_name="Иванова",
        first_name="Пётр",
        middle_name="Ильич",
    )

    r = await c.post(
        CHECK_DUPLICATES,
        json={"conference_id": conf.id, "last_name": "Иванов", "first_name": "Пётр"},
    )
    assert r.status_code == 200, r.text
    items = r.json()["items"]
    assert len(items) >= 2
    assert items[0]["id"] == p_exact.id
    assert items[1]["id"] == p_similar.id


# 7. Дубли ищутся только в выбранной конференции: у каждой свой список
async def test_check_duplicates_are_per_conference(login_as: LoginAs, db: AsyncSession) -> None:
    c = await login_as("participants.add")
    conf_old = await make_conference(db, active=False, title="Прошлая")
    old = await make_participant(
        db,
        conf_old,
        "B24-OLD",
        last_name="Иванов",
        first_name="Пётр",
        middle_name="Сергеевич",
    )
    conf_act = await make_conference(db, active=True, title="Текущая")

    r_act = await c.post(
        CHECK_DUPLICATES,
        json={"conference_id": conf_act.id, "last_name": "Иванов", "first_name": "Пётр"},
    )
    assert r_act.status_code == 200, r_act.text
    assert r_act.json()["items"] == []

    r_old = await c.post(
        CHECK_DUPLICATES,
        json={"conference_id": conf_old.id, "last_name": "Иванов", "first_name": "Пётр"},
    )
    assert r_old.status_code == 200, r_old.text
    assert [item["id"] for item in r_old.json()["items"]] == [old.id]


# 8. Не больше 10 похожих участников
async def test_check_duplicates_limit_ten(login_as: LoginAs, db: AsyncSession) -> None:
    c = await login_as("participants.add")
    conf = await make_conference(db)
    for i in range(12):
        await make_participant(
            db,
            conf,
            f"B24-10{i:02d}",
            last_name="Иванов",
            first_name="Пётр",
            middle_name=f"Отчество{i}",
        )

    r = await c.post(
        CHECK_DUPLICATES,
        json={"conference_id": conf.id, "last_name": "Иванов", "first_name": "Пётр"},
    )
    assert r.status_code == 200, r.text
    assert len(r.json()["items"]) == 10


# 9. Валидация: пустая фамилия и отсутствующий conference_id -> 422 validation_error
async def test_check_duplicates_validation(login_as: LoginAs, db: AsyncSession) -> None:
    c = await login_as("participants.add")
    conf = await make_conference(db)

    r = await c.post(
        CHECK_DUPLICATES,
        json={"conference_id": conf.id, "last_name": "", "first_name": "Пётр"},
    )
    assert r.status_code == 422, r.text
    assert r.json()["code"] == "validation_error"

    r_no_conf = await c.post(CHECK_DUPLICATES, json={"last_name": "Иванов", "first_name": "Пётр"})
    assert r_no_conf.status_code == 422, r_no_conf.text
    assert "conference_id" in r_no_conf.json()["details"]["fields"]


# 10. Без права participants.add -> 403 forbidden
async def test_check_duplicates_forbidden_without_permission(
    login_as: LoginAs, db: AsyncSession
) -> None:
    c_view = await login_as("participants.view")
    conf = await make_conference(db)

    r = await c_view.post(
        CHECK_DUPLICATES,
        json={"conference_id": conf.id, "last_name": "Иванов", "first_name": "Пётр"},
    )
    assert r.status_code == 403, r.text
    assert r.json()["code"] == "forbidden"


# ---------------------------------------------------------------------------
# B. POST /api/participants
# ---------------------------------------------------------------------------


# 1. Добавление без регистрации: `not_registered`, без печати и пометки «Наклейка не напечатана»
async def test_add_participant_does_not_register(login_as: LoginAs, db: AsyncSession) -> None:
    c = await login_as("participants.add")
    conf = await make_conference(db)

    r = await c.post(
        ADD, json={"conference_id": conf.id, "last_name": "Кузнецов", "first_name": "Алексей"}
    )
    assert r.status_code == 201, r.text
    data = r.json()
    card = data["participant"]
    assert card["status"] == "not_registered"
    assert card["registration"] is None
    assert data["print_job_id"] is None
    assert card["conference_id"] == conf.id
    assert card["conference_title"] == conf.title
    flag_codes = [f["code"] for f in card["flags"]]
    assert "manual_added" in flag_codes
    assert "data_changed" in flag_codes
    assert "sticker_not_printed" not in flag_codes


# 2. RG-07: регистрация сразу на стойке с печатью наклейки на принтер панели
async def test_register_participant_with_sticker_and_printer(
    login_as: LoginAs, db: AsyncSession, devices: Devices
) -> None:
    c = await login_as(
        "participants.view", "participants.add", "registration.desk", "stickers.print"
    )
    conf = await make_conference(db, badge_type="single")
    printer, _ = await devices.printer("Принтер 1")
    await db.execute(
        update(StaffUser).where(StaffUser.id == c.user_id).values(panel_printer_id=printer.id)
    )
    await db.commit()

    r = await c.post(
        ADD,
        json={
            "conference_id": conf.id,
            "register": True,
            "last_name": "Смирнова",
            "first_name": "Анна",
        },
    )
    assert r.status_code == 201, r.text
    data = r.json()
    card = data["participant"]
    assert card["status"] == "registered"
    assert card["external_id"] is None
    assert card["registration"] is not None
    assert card["registration"]["source"] == "desk"
    assert card["registration"]["user_login"] == c.login
    assert card["registration"]["terminal_name"] is None

    print_job_id = data["print_job_id"]
    assert isinstance(print_job_id, int)
    job = await db.scalar(select(PrintJob).where(PrintJob.id == print_job_id))
    assert job is not None
    assert job.participant_id == card["id"]
    assert job.printer_id == printer.id

    search_r = await c.get("/api/participants", params={"conference_id": conf.id, "q": "смирнова"})
    assert search_r.status_code == 200, search_r.text
    items = search_r.json()["items"]
    matched = [it for it in items if it["id"] == card["id"]]
    assert len(matched) == 1
    assert matched[0]["status"] == "registered"
    assert "manual_added" in matched[0]["flags"]


# 3. Регистрация без наклейки: with_sticker=false
async def test_register_participant_without_sticker(login_as: LoginAs, db: AsyncSession) -> None:
    c = await login_as("participants.add", "registration.desk")
    conf = await make_conference(db, badge_type="single")

    r = await c.post(
        ADD,
        json={
            "conference_id": conf.id,
            "register": True,
            "with_sticker": False,
            "last_name": "Кузнецов",
            "first_name": "Алексей",
        },
    )
    assert r.status_code == 201, r.text
    data = r.json()
    assert data["participant"]["status"] == "registered_no_sticker"
    assert data["print_job_id"] is None


# 4. register=true без права stickers.print и with_sticker -> 403, участник не создан
async def test_register_with_sticker_missing_print_permission(
    login_as: LoginAs, db: AsyncSession
) -> None:
    c = await login_as("participants.add", "registration.desk")
    conf = await make_conference(db, badge_type="single")

    r = await c.post(
        ADD,
        json={
            "conference_id": conf.id,
            "register": True,
            "with_sticker": True,
            "last_name": "Николаев",
            "first_name": "Илья",
        },
    )
    assert r.status_code == 403, r.text
    data = r.json()
    assert data["code"] == "forbidden"
    assert "stickers.print" in data["details"]["missing"]

    p = await db.scalar(select(Participant).where(Participant.last_name == "Николаев"))
    assert p is None


# 5. register=true без registration.desk -> 403
async def test_register_without_desk_permission(login_as: LoginAs, db: AsyncSession) -> None:
    c = await login_as("participants.add")
    conf = await make_conference(db)

    r = await c.post(
        ADD,
        json={
            "conference_id": conf.id,
            "register": True,
            "with_sticker": False,
            "last_name": "Фомин",
            "first_name": "Игорь",
        },
    )
    assert r.status_code == 403, r.text
    assert "registration.desk" in r.json()["details"]["missing"]


# 6. Нет принтера в панели -> 201, registered, sticker_not_printed во flags
async def test_register_participant_no_panel_printer_selected(
    login_as: LoginAs, db: AsyncSession
) -> None:
    c = await login_as("participants.add", "registration.desk", "stickers.print")
    conf = await make_conference(db, badge_type="single")

    r = await c.post(
        ADD,
        json={
            "conference_id": conf.id,
            "register": True,
            "with_sticker": True,
            "last_name": "Попов",
            "first_name": "Михаил",
        },
    )
    assert r.status_code == 201, r.text
    data = r.json()
    card = data["participant"]
    assert card["status"] == "registered"
    assert data["print_job_id"] is None
    flag_codes = [f["code"] for f in card["flags"]]
    assert "sticker_not_printed" in flag_codes


# 7. Конференция без бейджей (badge_type="none") -> registered_no_sticker
async def test_register_in_conference_without_badges(
    login_as: LoginAs, db: AsyncSession, devices: Devices
) -> None:
    c = await login_as("participants.add", "registration.desk", "stickers.print")
    conf = await make_conference(db, badge_type="none")
    printer, _ = await devices.printer("Принтер 1")
    await db.execute(
        update(StaffUser).where(StaffUser.id == c.user_id).values(panel_printer_id=printer.id)
    )
    await db.commit()

    r = await c.post(
        ADD,
        json={
            "conference_id": conf.id,
            "register": True,
            "with_sticker": True,
            "last_name": "Григорьев",
            "first_name": "Павел",
        },
    )
    assert r.status_code == 201, r.text
    data = r.json()
    assert data["participant"]["status"] == "registered_no_sticker"
    assert data["print_job_id"] is None


# 8. Пробелы в полях и валидация обязательных полей
async def test_add_participant_whitespace_stripping_and_validation(
    login_as: LoginAs, db: AsyncSession
) -> None:
    c = await login_as("participants.add")
    conf = await make_conference(db)

    r_ok = await c.post(
        ADD,
        json={
            "conference_id": conf.id,
            "last_name": "Васильев",
            "first_name": "Сергей",
            "middle_name": "   ",
            "organization": "  ООО Ромашка  ",
        },
    )
    assert r_ok.status_code == 201, r_ok.text
    card = r_ok.json()["participant"]
    assert card["middle_name"] is None
    assert card["organization"] == "ООО Ромашка"

    r_blank_last = await c.post(
        ADD, json={"conference_id": conf.id, "last_name": "  ", "first_name": "Сергей"}
    )
    assert r_blank_last.status_code == 422, r_blank_last.text
    assert r_blank_last.json()["code"] == "validation_error"
    assert r_blank_last.json()["details"]["fields"]["last_name"] == "Укажите фамилию"

    r_no_first = await c.post(ADD, json={"conference_id": conf.id, "last_name": "Васильев"})
    assert r_no_first.status_code == 422, r_no_first.text
    assert r_no_first.json()["code"] == "validation_error"

    r_no_conf = await c.post(ADD, json={"last_name": "Васильев", "first_name": "Сергей"})
    assert r_no_conf.status_code == 422, r_no_conf.text
    assert "conference_id" in r_no_conf.json()["details"]["fields"]


# 9. События manual_added и (при register=true) registered в event_log
async def test_add_participant_creates_manual_added_and_registered_events(
    login_as: LoginAs, db: AsyncSession
) -> None:
    c = await login_as("participants.add", "registration.desk")
    conf = await make_conference(db)

    r = await c.post(
        ADD,
        json={
            "conference_id": conf.id,
            "register": True,
            "with_sticker": False,
            "last_name": "Семенов",
            "first_name": "Константин",
        },
    )
    assert r.status_code == 201, r.text
    pid = r.json()["participant"]["id"]

    ev_manual = await db.scalar(
        select(EventLog).where(EventLog.participant_id == pid, EventLog.type == "manual_added")
    )
    assert ev_manual is not None
    assert ev_manual.user_id == c.user_id
    assert ev_manual.conference_id == conf.id

    ev_registered = await db.scalar(
        select(EventLog).where(EventLog.participant_id == pid, EventLog.type == "registered")
    )
    assert ev_registered is not None
    assert ev_registered.user_id == c.user_id


# 10. Счётчик выбранной конференции: добавление растит total, регистрация — и registered
async def test_add_participant_increments_stats_counters(
    login_as: LoginAs, db: AsyncSession
) -> None:
    c = await login_as("participants.view", "participants.add", "registration.desk")
    conf = await make_conference(db)

    r_before = await c.get("/api/participants/stats", params={"conference_id": conf.id})
    assert r_before.status_code == 200, r_before.text
    stats_before = r_before.json()

    r_add = await c.post(
        ADD, json={"conference_id": conf.id, "last_name": "Зайцев", "first_name": "Роман"}
    )
    assert r_add.status_code == 201, r_add.text
    stats_added = (await c.get("/api/participants/stats", params={"conference_id": conf.id})).json()
    assert stats_added["total"] == stats_before["total"] + 1
    assert stats_added["registered"] == stats_before["registered"]

    r_reg = await c.post(
        ADD,
        json={
            "conference_id": conf.id,
            "register": True,
            "with_sticker": False,
            "last_name": "Орлов",
            "first_name": "Денис",
        },
    )
    assert r_reg.status_code == 201, r_reg.text
    stats_after = (await c.get("/api/participants/stats", params={"conference_id": conf.id})).json()
    assert stats_after["total"] == stats_before["total"] + 2
    assert stats_after["registered"] == stats_before["registered"] + 1


# 11. Несуществующая конференция -> 404 conference_not_found
async def test_add_participant_unknown_conference_is_404(
    login_as: LoginAs, db: AsyncSession
) -> None:
    c = await login_as("participants.add")

    r = await c.post(
        ADD, json={"conference_id": 999999, "last_name": "Борисов", "first_name": "Глеб"}
    )
    assert r.status_code == 404, r.text
    assert r.json()["code"] == "conference_not_found"


# 12. Добавление в неактивную (вторую) конференцию — это штатный сценарий
async def test_add_participant_to_inactive_conference(login_as: LoginAs, db: AsyncSession) -> None:
    c = await login_as("participants.add", "participants.view")
    old = await make_conference(db, active=False, title="Прошлая")
    active = await make_conference(db, active=True, title="Текущая")

    r = await c.post(
        ADD, json={"conference_id": old.id, "last_name": "Мельников", "first_name": "Артём"}
    )
    assert r.status_code == 201, r.text
    assert r.json()["participant"]["conference_id"] == old.id

    other = await c.get("/api/participants", params={"conference_id": active.id})
    assert other.json()["total"] == 0


# 13. Без права participants.add -> 403 forbidden
async def test_add_participant_forbidden_without_permission(
    login_as: LoginAs, db: AsyncSession
) -> None:
    c = await login_as("participants.view")
    conf = await make_conference(db)

    r = await c.post(
        ADD, json={"conference_id": conf.id, "last_name": "Тихонов", "first_name": "Егор"}
    )
    assert r.status_code == 403, r.text
    assert r.json()["code"] == "forbidden"
