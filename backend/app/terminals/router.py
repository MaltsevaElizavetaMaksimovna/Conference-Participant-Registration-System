"""Эндпоинты терминала самообслуживания и админка терминалов (B2-01, B2-03..06, B2-11)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Header, Query, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.common import Limit, Offset, Page, err
from app.api.deps import staff, terminal
from app.auth.deps import CurrentStaff, get_current_staff
from app.core.config import Settings
from app.core.db import get_session
from app.core.errors import AppError
from app.core.permissions import Permission
from app.terminals import confirm_flow, pairing, print_status, report_flow, scan_flow, service
from app.terminals.deps import CurrentTerminal, get_current_terminal
from app.terminals.ratelimit import get_pairing_limiter, get_terminal_write_limiter
from app.terminals.schemas import (
    AgentPairIn,
    AgentPairOut,
    ConfirmIn,
    ConfirmOut,
    PingOut,
    ReportErrorIn,
    ReportErrorOut,
    ScanAlreadyRegistered,
    ScanFound,
    ScanIn,
    ScanNotFound,
    ScanOut,
    TerminalIn,
    TerminalOut,
    TerminalPairingAdminOut,
    TerminalPairingApproveIn,
    TerminalPairingClaimOut,
    TerminalPairingIn,
    TerminalPairingStatusIn,
    TerminalPairingStatusOut,
    TerminalPrintJobOut,
    TerminalTokenOut,
)

terminal_router = APIRouter(prefix="/terminal", tags=["terminal"])
admin_router = APIRouter(prefix="/admin/terminals", tags=["admin: terminals"])

Session = Annotated[AsyncSession, Depends(get_session)]

_DISABLED = (423, "`terminal_disabled`: «Терминал не работает, воспользуйтесь соседним»")
_INVALID_TOKEN = (401, "`invalid_device_token`: токен терминала отсутствует или неверный")


async def _limit_terminal_writes(
    request: Request, current: CurrentTerminal = Depends(get_current_terminal)
) -> None:
    """Не больше N scan/confirm/report-error с одного терминала за окно."""
    retry_after = get_terminal_write_limiter(request.app).hit(str(current.terminal_id))
    if retry_after is not None:
        raise AppError(
            "too_many_requests",
            "Слишком много запросов с терминала. Повторите позже",
            429,
            {"retry_after_s": retry_after},
        )


@terminal_router.get(
    "/ping",
    operation_id="terminal_ping",
    summary="Проверка связи и состояния терминала",
    description=(
        "`Authorization: Terminal <token>`. Вызывать каждые 3 с; после 2 неудач подряд "
        "показывать «Нет связи с сервером» и не принимать коды (NF-05). `printer_online` — "
        "принтер этого терминала прислал heartbeat со статусом `ready` не позже чем 30 с назад. "
        "Отключённый терминал получает `423 terminal_disabled`."
    ),
    response_model=PingOut,
    dependencies=terminal(),
    responses=err(_INVALID_TOKEN, _DISABLED),
)
async def terminal_ping(
    request: Request,
    session: Session,
    current: CurrentTerminal = Depends(get_current_terminal),
) -> PingOut:
    settings: Settings = request.app.state.settings
    return await service.build_ping(session, current, settings)


@terminal_router.post(
    "/scan",
    operation_id="terminal_scan",
    summary="Отправить отсканированный код",
    description=(
        "`Authorization: Terminal <token>`. Результат в поле `result`: `found` (показать "
        "данные и кнопки «Да, всё верно» / «Есть ошибка»; `scan_id` передать в confirm и "
        "report-error), `not_found`, `already_registered`. Поиск идёт только среди участников "
        "активной конференции; если её нет, всегда `not_found`. Строка нормализуется "
        "(раскладка, пробелы), из ссылки берётся ID приглашения (регулярка конференции "
        "`invite_id_regex`, иначе `RS_INVITE_ID_REGEX`); ссылка, из которой ID не достать, "
        "и QR с наклейки дают `not_found`. Пустые должность и организация приходят как "
        "«не указано». Не найденный код пишется в журнал, повторный скан зарегистрированного "
        "увеличивает счётчик в карточке. Время в сообщении — в часовом поясе `RS_TIMEZONE`. "
        "`scan_id` подписан, привязан к терминалу и участнику и живёт `idle_timeout_s + 30` с."
    ),
    response_model=ScanOut,
    dependencies=[*terminal(), Depends(_limit_terminal_writes)],
    responses=err(_INVALID_TOKEN, 422, _DISABLED, 429),
)
async def terminal_scan(
    body: ScanIn,
    request: Request,
    session: Session,
    current: CurrentTerminal = Depends(get_current_terminal),
) -> ScanFound | ScanNotFound | ScanAlreadyRegistered:
    settings: Settings = request.app.state.settings
    return await scan_flow.scan(session, current, body.raw, settings)


@terminal_router.post(
    "/confirm",
    operation_id="terminal_confirm",
    summary="Подтвердить регистрацию",
    description=(
        "`Authorization: Terminal <token>` + обязательный заголовок `Idempotency-Key` (UUID, "
        "один на экран подтверждения; повторные нажатия отправлять с тем же ключом, ответ "
        "будет тот же и наклейка одна). Результат `registered` (с `print_job_id`, если "
        "наклейка отправлена на печать) или `already_registered` (200, не ошибка: кто-то "
        "успел раньше). `message` показывать на экране как есть. Если принтер не привязан, "
        "регистрация всё равно проходит, `print_job_id = null`, в `message` текст TR-08. "
        "Для конференции «без бейджа» печати нет. После `print_job_id` опрашивайте "
        "`GET /api/terminal/print-jobs/{id}` раз в 500 мс, не дольше 15 с. "
        "Ошибки: `409 scan_expired` («Отсканируйте код ещё раз»), "
        "`404 participant_not_found` (участник не из активной конференции)."
    ),
    response_model=ConfirmOut,
    dependencies=[*terminal(), Depends(_limit_terminal_writes)],
    responses=err(
        _INVALID_TOKEN,
        422,
        429,
        (404, "`participant_not_found`: участника нет в активной конференции"),
        (
            409,
            "`scan_expired`: `scan_id` просрочен или чужой, отсканируйте код ещё раз; "
            "`idempotency_key_reused`: ключ уже использован для другого участника",
        ),
        _DISABLED,
    ),
)
async def terminal_confirm(
    body: ConfirmIn,
    request: Request,
    session: Session,
    idempotency_key: Annotated[
        str,
        Header(
            alias="Idempotency-Key",
            min_length=1,
            max_length=128,
            description="Ключ идемпотентности (UUID)",
            examples=["3f2b8c1e-5a6d-4e7f-9b0a-1c2d3e4f5a6b"],
        ),
    ],
    current: CurrentTerminal = Depends(get_current_terminal),
) -> ConfirmOut:
    settings: Settings = request.app.state.settings
    return await confirm_flow.confirm(
        session,
        current,
        settings,
        participant_id=body.participant_id,
        scan_id=body.scan_id,
        idempotency_key=idempotency_key,
    )


@terminal_router.post(
    "/report-error",
    operation_id="terminal_report_error",
    summary="Сообщить, что данные участника неверны",
    description=(
        "`Authorization: Terminal <token>`. Ставит в карточке пометку «Сообщил об ошибке» "
        "с временем (ER-01); регистрации нет, наклейка не печатается. После исправления "
        "данных участник может отсканировать код снова. Если участник уже зарегистрирован, "
        "ничего не меняется и в `message` текст «Вы уже зарегистрированы…». "
        "Ошибки: `409 scan_expired`, `404 participant_not_found`."
    ),
    response_model=ReportErrorOut,
    dependencies=[*terminal(), Depends(_limit_terminal_writes)],
    responses=err(
        _INVALID_TOKEN,
        422,
        429,
        (404, "`participant_not_found`: участника нет в активной конференции"),
        (409, "`scan_expired`: `scan_id` просрочен или чужой, отсканируйте код ещё раз"),
        _DISABLED,
    ),
)
async def terminal_report_error(
    body: ReportErrorIn,
    request: Request,
    session: Session,
    current: CurrentTerminal = Depends(get_current_terminal),
) -> ReportErrorOut:
    settings: Settings = request.app.state.settings
    return await report_flow.report_error(
        session, current, settings, participant_id=body.participant_id, scan_id=body.scan_id
    )


@terminal_router.get(
    "/print-jobs/{print_job_id}",
    operation_id="terminal_print_job",
    summary="Статус печати для экрана терминала",
    description=(
        "`Authorization: Terminal <token>`. Только задания этого терминала. "
        "`message` показывать на экране как есть: при `error` — текст TR-08."
    ),
    response_model=TerminalPrintJobOut,
    dependencies=terminal(),
    responses=err(_INVALID_TOKEN, 404, _DISABLED),
)
async def terminal_print_job(
    print_job_id: int,
    session: Session,
    current: CurrentTerminal = Depends(get_current_terminal),
) -> TerminalPrintJobOut:
    return await print_status.get_terminal_print_job(session, current.terminal_id, print_job_id)


_ADMIN = Permission.DEVICES_MANAGE


@admin_router.get(
    "",
    operation_id="admin_terminals_list",
    summary="Терминалы",
    description="Разрешение: `devices.manage`.",
    response_model=Page[TerminalOut],
    dependencies=staff(_ADMIN),
    responses=err(401, 403),
)
async def admin_terminals_list(
    session: Session, limit: Limit = 50, offset: Offset = 0
) -> Page[TerminalOut]:
    items, total = await service.list_terminals(session, limit, offset)
    return Page[TerminalOut](items=items, total=total)


@admin_router.post(
    "",
    operation_id="admin_terminals_create",
    summary="Добавить терминал",
    description=(
        "Разрешение: `devices.manage`. Токен выдаётся отдельным запросом. "
        "`printer_id` должен существовать (`422 printer_not_found`)."
    ),
    status_code=201,
    response_model=TerminalOut,
    dependencies=staff(_ADMIN, write=True),
    responses=err(
        401,
        403,
        (422, "`validation_error` или `printer_not_found`: принтер не существует"),
        (409, "`name_taken`: терминал с таким именем уже есть"),
    ),
)
async def admin_terminals_create(body: TerminalIn, session: Session) -> TerminalOut:
    return await service.create_terminal(session, body)


@admin_router.put(
    "/{terminal_id}",
    operation_id="admin_terminals_update",
    summary="Изменить терминал",
    description=(
        "Разрешение: `devices.manage`. `enabled=false` отключает терминал (423). "
        "Меняются только переданные поля (`name` обязателен); чтобы отвязать принтер, "
        "передайте `printer_id: null`."
    ),
    response_model=TerminalOut,
    dependencies=staff(_ADMIN, write=True),
    responses=err(
        401,
        403,
        (404, "`terminal_not_found`: терминала нет"),
        (422, "`validation_error` или `printer_not_found`: принтер не существует"),
        (409, "`name_taken`: терминал с таким именем уже есть"),
    ),
)
async def admin_terminals_update(
    terminal_id: int, body: TerminalIn, session: Session
) -> TerminalOut:
    return await service.update_terminal(session, terminal_id, body)


@admin_router.post(
    "/{terminal_id}/token",
    operation_id="admin_terminals_token",
    summary="Выдать новый токен терминала",
    description=(
        "Разрешение: `devices.manage`. Токен показывается **один раз** (в базе только его "
        "хэш); предыдущий перестаёт работать."
    ),
    response_model=TerminalTokenOut,
    dependencies=staff(_ADMIN, write=True),
    responses=err(401, 403, (404, "`terminal_not_found`: терминала нет")),
)
async def admin_terminals_token(terminal_id: int, session: Session) -> TerminalTokenOut:
    return await service.issue_terminal_token(session, terminal_id)


@admin_router.delete(
    "/{terminal_id}",
    operation_id="admin_terminals_delete",
    summary="Удалить терминал",
    description=(
        "Разрешение: `devices.manage`. Удалить можно только отключённый терминал "
        "(`enabled=false`); включённый сначала отключают. Ссылки в истории (регистрации, "
        "задания печати, журнал, заявки) сохраняются и обнуляются."
    ),
    status_code=204,
    response_class=Response,
    dependencies=staff(_ADMIN, write=True),
    responses=err(
        401,
        403,
        (404, "`terminal_not_found`: терминала нет"),
        (409, "`terminal_enabled`: терминал включён, сначала отключите его"),
    ),
)
async def admin_terminals_delete(terminal_id: int, session: Session) -> None:
    await service.delete_terminal(session, terminal_id)


pairing_router = APIRouter(prefix="/pairing", tags=["pairing"])
admin_pairing_router = APIRouter(prefix="/admin/terminal-pairings", tags=["admin: terminals"])


def _limit_pairing(request: Request) -> None:
    ip = request.client.host if request.client else "unknown"
    retry_after = get_pairing_limiter(request.app).hit(ip)
    if retry_after is not None:
        raise AppError(
            "too_many_requests",
            "Слишком много попыток подключения. Повторите позже",
            429,
            {"retry_after_s": retry_after},
        )


@pairing_router.post(
    "/terminal",
    operation_id="pairing_terminal_claim",
    summary="Заявка терминала на подключение",
    description=(
        "Без токена. Терминал присылает код конференции из панели, своё имя и секрет "
        "(32+ символа, хранится только у терминала), создаёт заявку и опрашивает "
        "`POST /api/pairing/terminal/status`. Администратор подтверждает заявку в панели. "
        "Код ищется по хешу; лимит попыток с одного IP."
    ),
    status_code=201,
    response_model=TerminalPairingClaimOut,
    responses=err(404, (429, "`too_many_requests`: слишком много попыток")),
)
async def pairing_terminal_claim(
    body: TerminalPairingIn, request: Request, session: Session
) -> TerminalPairingClaimOut:
    _limit_pairing(request)
    row = await pairing.claim(
        session,
        code=body.code,
        name=body.name,
        secret=body.secret,
        ip=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
        secret_key=request.app.state.settings.secret_key,
    )
    return TerminalPairingClaimOut(request_id=row.id, status="pending", expires_at=row.expires_at)


@pairing_router.post(
    "/terminal/status",
    operation_id="pairing_terminal_status",
    summary="Статус заявки терминала",
    description=(
        "Без токена. Секрет заявки обязателен. Пока `pending` — ждите; `approved`/`claimed` — "
        "в ответе `token`, сохраните его и работайте с `Authorization: Terminal <token>`; "
        "`rejected`/`expired` — покажите сообщение и запросите новый код. Токен выводится из "
        "секрета. До истечения срока заявки повторный опрос вернёт действующий токен. "
        "Если токен отозван или срок выдачи истёк, вернётся `410 pairing_expired`."
    ),
    response_model=TerminalPairingStatusOut,
    responses=err(404, 410),
)
async def pairing_terminal_status(
    body: TerminalPairingStatusIn, request: Request, session: Session
) -> TerminalPairingStatusOut:
    settings: Settings = request.app.state.settings
    row, token = await pairing.status(
        session, settings, request_id=body.request_id, secret=body.secret
    )
    message = None
    if row.status == "rejected":
        message = "Заявка отклонена администратором"
    elif row.status == "expired":
        message = "Срок действия заявки истёк. Запросите новый код"
    return TerminalPairingStatusOut(
        status=row.status,  # type: ignore[arg-type]
        token=token,
        message=message,
    )


@pairing_router.post(
    "/agent",
    operation_id="pairing_agent",
    summary="Обменять код на токен агента печати",
    description=(
        "Без авторизации. Код выдаёт администратор на принтер (показывается один раз, "
        "живёт 30 минут). В ответе токен `agt_…`; агент сохраняет его у себя. Повторный "
        "обмен того же кода невозможен."
    ),
    response_model=AgentPairOut,
    responses=err(404, 410, (429, "`too_many_requests`: слишком много попыток")),
)
async def pairing_agent(body: AgentPairIn, request: Request, session: Session) -> AgentPairOut:
    _limit_pairing(request)
    token = await pairing.pair_agent(session, body.code, request.app.state.settings.secret_key)
    return AgentPairOut(token=token)


@admin_pairing_router.get(
    "",
    operation_id="admin_terminal_pairings_list",
    summary="Заявки терминалов",
    description="Разрешение: `devices.manage`. Новые сверху; фильтры по конференции и статусу.",
    response_model=list[TerminalPairingAdminOut],
    dependencies=staff(_ADMIN),
    responses=err(401, 403),
)
async def admin_terminal_pairings_list(
    session: Session,
    conference_id: Annotated[int | None, Query(description="Только эта конференция")] = None,
    status: Annotated[str | None, Query(description="pending/approved/...")] = None,
    limit: Limit = 50,
) -> list[TerminalPairingAdminOut]:
    items = await pairing.list_pairings(
        session, conference_id=conference_id, status=status, limit=limit
    )
    return [TerminalPairingAdminOut.model_validate(item) for item in items]


@admin_pairing_router.post(
    "/{pairing_id}/approve",
    operation_id="admin_terminal_pairings_approve",
    summary="Подтвердить заявку терминала",
    description=(
        "Разрешение: `devices.manage`. Создаёт терминал (или перепривязывает существующий "
        "`terminal_id`) и при необходимости создаёт принтер. Терминал получит токен при "
        "следующем опросе статуса. Повторное подтверждение — `409 pairing_already_processed`."
    ),
    response_model=TerminalPairingAdminOut,
    dependencies=staff(_ADMIN, write=True),
    responses=err(
        401,
        403,
        404,
        (409, "`pairing_already_processed`, `name_taken`"),
        (410, "`pairing_expired`: срок заявки истёк"),
        422,
    ),
)
async def admin_terminal_pairings_approve(
    pairing_id: int,
    body: TerminalPairingApproveIn,
    request: Request,
    session: Session,
    current: CurrentStaff = Depends(get_current_staff),
) -> TerminalPairingAdminOut:
    item = await pairing.approve(
        session,
        request.app.state.settings,
        pairing_id,
        name=body.name,
        terminal_id=body.terminal_id,
        printer_id=body.printer_id,
        printer_name=body.printer_name,
        windows_printer_name=body.windows_printer_name,
        user_id=current.user_id,
    )
    return TerminalPairingAdminOut.model_validate(item)


@admin_pairing_router.post(
    "/{pairing_id}/reject",
    operation_id="admin_terminal_pairings_reject",
    summary="Отклонить заявку терминала",
    description="Разрешение: `devices.manage`. Терминал получит `rejected`.",
    status_code=204,
    dependencies=staff(_ADMIN, write=True),
    responses=err(401, 403, 404, (409, "`pairing_already_processed`")),
)
async def admin_terminal_pairings_reject(pairing_id: int, session: Session) -> None:
    await pairing.reject(session, pairing_id)


router = APIRouter()
router.include_router(terminal_router)
router.include_router(admin_router)
router.include_router(pairing_router)
router.include_router(admin_pairing_router)
