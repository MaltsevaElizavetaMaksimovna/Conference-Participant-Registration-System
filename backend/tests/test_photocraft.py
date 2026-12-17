"""PhotoCraft: выдача .ora, импорт PSD из PhotoCraft и применение к шаблону."""

import io
import zipfile
from pathlib import Path
from typing import Any
from xml.etree import ElementTree

import httpx
import pytest
from PIL import Image
from psd_tools import PSDImage
from psd_tools.api.layers import Group, PixelLayer

from app.core.errors import AppError
from app.templates.photocraft import MAX_IMPORT_BYTES, _layout, build_workbench, import_workbench
from app.templates.schemas import TemplateFieldOut, TemplateIn
from tests.conftest import LoginAs, StaffClient

FIXTURE = Path(__file__).parent / "fixtures" / "photocraft-sample.psd"

# Шаблон, для которого снят fixtures/photocraft-sample.psd в PhotoCraft 0.23.1.
# В PSD: last_name перенесён из палитры, QR скрыт, добавлен текст.
SPEC: dict[str, Any] = {
    "name": "UI тест",
    "kind": "front",
    "width_mm": 64,
    "height_mm": 40,
    "gap_mm": 2,
    "elements": [
        {
            "type": "field",
            "field": "full_name",
            "x_mm": 4,
            "y_mm": 4,
            "w_mm": 56,
            "h_mm": 10,
            "font_size": 16,
            "min_font_size": 9,
            "max_lines": 2,
            "align": "center",
            "bold": True,
        },
        {
            "type": "field",
            "field": "organization",
            "x_mm": 4,
            "y_mm": 16,
            "w_mm": 40,
            "h_mm": 12,
            "font_size": 11,
            "min_font_size": 7,
            "max_lines": 3,
        },
        {"type": "qr", "x_mm": 46, "y_mm": 20, "w_mm": 14, "h_mm": 14},
    ],
}
CONF_BODY: dict[str, Any] = {
    "title": "PhotoCraft-2026",
    "date_from": "2026-11-20",
    "date_to": "2026-11-21",
    "badge_type": "single",
}


def _fields() -> list[TemplateFieldOut]:
    return [
        TemplateFieldOut(key="last_name", label="Фамилия", group="standard"),
        TemplateFieldOut(key="position", label="Должность", group="standard"),
        TemplateFieldOut(key="extra.section", label="Секция", group="extra"),
        TemplateFieldOut(key="full_name", label="ФИО полностью", group="special"),
    ]


def _spec() -> TemplateIn:
    return TemplateIn.model_validate(SPEC)


def _workbench_size() -> tuple[int, int]:
    with zipfile.ZipFile(io.BytesIO(build_workbench(_spec(), _fields()))) as z:
        root = ElementTree.fromstring(z.read("stack.xml"))
    return int(root.attrib["w"]), int(root.attrib["h"])


def _layer(
    parent: Any, name: str, left: int, top: int, w: int, h: int, visible: bool = True
) -> Any:
    layer = PixelLayer.frompil(
        Image.new("RGBA", (w, h), (15, 23, 42, 255)), parent, name, top=top, left=left
    )
    layer.visible = visible
    return layer


def _psd_bytes(size: tuple[int, int], add_layers: Any) -> bytes:
    psd = PSDImage.new("RGBA", size, color=(255, 255, 255, 255))
    add_layers(psd)
    out = io.BytesIO()
    psd.save(out)
    return out.getvalue()


def _app_error(fn: Any, *args: Any) -> AppError:
    with pytest.raises(AppError) as exc:
        fn(*args)
    return exc.value


# ---------------------------------------------------------------- build_workbench


def test_workbench_is_openraster_with_named_layers_and_palette() -> None:
    spec = _spec()
    fields = _fields()
    data = build_workbench(spec, fields)
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        assert z.namelist()[0] == "mimetype"
        assert z.read("mimetype") == b"image/openraster"
        root = ElementTree.fromstring(z.read("stack.xml"))
        layers = {layer.attrib["name"]: layer for layer in root.findall("stack/layer")}
        assert root.attrib["w"] == "1032"
        assert root.attrib["h"] == "728"
        assert set(layers) == {
            "__background__",
            "__guide__",
            "@el:0",
            "@el:1",
            "@el:2",
            "@add:field:last_name",
            "@add:field:position",
            "@add:field:extra.section",
            "@add:qr",
            "@add:photo",
        }
        # Полный ФИО уже стоит в шаблоне — второй раз в палитру не попадает.
        assert "@add:field:full_name" not in layers
        for layer in layers.values():
            assert layer.attrib["src"] in z.namelist()
        # Геометрия считается от фиксированной рамки: left/top = 32 + 8 * мм.
        assert (layers["@el:0"].attrib["x"], layers["@el:0"].attrib["y"]) == ("64", "96")
        assert (layers["@el:2"].attrib["x"], layers["@el:2"].attrib["y"]) == ("400", "224")
        assert (
            layers["@add:field:last_name"].attrib["x"],
            layers["@add:field:last_name"].attrib["y"],
        ) == (
            "584",
            "64",
        )
        # Палитра — настоящие блоки: поле 52×4.5 мм, квадратный QR 18 мм, портрет 30×40 мм.
        assert (
            layers["@add:field:last_name"].attrib["x"],
            layers["@add:field:last_name"].attrib["y"],
            layers["@add:qr"].attrib["x"],
            layers["@add:qr"].attrib["y"],
            layers["@add:photo"].attrib["x"],
            layers["@add:photo"].attrib["y"],
        ) == ("584", "64", "584", "216", "584", "376")
        # Фон и подсказка заблокированы: Auto-Select их пропускает, а поля выбираются.
        assert layers["__background__"].attrib["edit-locked"] == "true"
        assert layers["__guide__"].attrib["edit-locked"] == "true"
        assert "edit-locked" not in layers["@el:0"].attrib
        assert "edit-locked" not in layers["@add:field:last_name"].attrib
        # Почти прозрачная подложка alpha=1 по всему блоку: слой можно схватить в любой
        # точке, а PhotoCraft не обрежет прозрачные поля рамки.
        with Image.open(io.BytesIO(z.read(layers["@el:0"].attrib["src"]))) as el:
            assert el.size == (448, 80)
            assert el.getpixel((0, 0))[3] == 1
            assert el.getpixel((447, 79))[3] == 1
            assert el.getextrema()[3] == (1, 255)
        with Image.open(io.BytesIO(z.read(layers["@add:field:last_name"].attrib["src"]))) as chip:
            assert chip.size == (416, 36)
            assert chip.getpixel((0, 0))[3] == 1
            assert chip.getextrema()[3] == (1, 255)
        with Image.open(io.BytesIO(z.read(layers["@add:qr"].attrib["src"]))) as qr:
            assert qr.size == (144, 144)
            assert qr.getextrema()[3] == (1, 255)
        with Image.open(io.BytesIO(z.read(layers["@add:photo"].attrib["src"]))) as photo:
            assert photo.size == (240, 320)
            assert photo.getextrema()[3] == (255, 255)


def test_workbench_palette_is_wysiwyg_with_three_line_full_name() -> None:
    """Все поля в палитре — реальные блоки, ФИО — три строки, сетка в две колонки."""
    spec = TemplateIn(name="58×80", kind="front", width_mm=58, height_mm=80)
    fields = [
        TemplateFieldOut(key=k, label=label, group="standard")
        for k, label in [
            ("last_name", "Фамилия"),
            ("first_name", "Имя"),
            ("middle_name", "Отчество"),
            ("position", "Должность"),
            ("organization", "Организация"),
            ("last_name_en", "Last name"),
            ("first_name_en", "First name"),
            ("middle_name_en", "Middle name"),
            ("position_en", "Position"),
            ("organization_en", "Organization"),
            ("full_name", "ФИО полностью"),
        ]
    ] + [TemplateFieldOut(key="extra.section", label="Секция", group="extra")]
    data = build_workbench(spec, fields)
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        root = ElementTree.fromstring(z.read("stack.xml"))
        layers = {layer.attrib["name"]: layer for layer in root.findall("stack/layer")}
        assert (root.attrib["w"], root.attrib["h"]) == ("1416", "967")
        # Две колонки по 52 мм с зазором 2 мм; поля выровнены по верху.
        last_name = layers["@add:field:last_name"]
        assert (last_name.attrib["x"], last_name.attrib["y"]) == ("536", "64")
        assert layers["@add:field:middle_name_en"].attrib["x"] == "968"
        assert layers["@add:field:full_name"].attrib["y"] == "281"
        assert "@add:field:full_name" in layers
        full = layers["@add:field:full_name"]
        with Image.open(io.BytesIO(z.read(full.attrib["src"]))) as full_name:
            assert full_name.size == (416, 108)
            assert full_name.getextrema()[3] == (1, 255)
        with Image.open(io.BytesIO(z.read(layers["@add:field:organization"].attrib["src"]))) as org:
            assert org.size == (416, 105)
        with Image.open(io.BytesIO(z.read(layers["@add:qr"].attrib["src"]))) as qr:
            assert qr.size == (144, 144)
        with Image.open(io.BytesIO(z.read(layers["@add:photo"].attrib["src"]))) as photo:
            assert photo.size == (240, 320)


# ---------------------------------------------------------------- import_workbench


def test_import_real_photocraft_psd() -> None:
    out = import_workbench(FIXTURE.read_bytes(), _spec(), _fields())
    assert out.name == "UI тест"
    assert out.kind == "front"
    assert (out.width_mm, out.height_mm, out.gap_mm) == (64, 40, 2)
    assert [(e.type, e.field) for e in out.elements] == [
        ("field", "full_name"),
        ("field", "organization"),
        ("field", "last_name"),
        ("text", None),
    ]
    full_name, organization, last_name, text = out.elements
    # Не тронутый слой: геометрия и стиль совпали с исходным шаблоном.
    assert full_name.model_dump() == {
        "type": "field",
        "field": "full_name",
        "text": None,
        "x_mm": 4.0,
        "y_mm": 4.0,
        "w_mm": 56.0,
        "h_mm": 10.0,
        "font_size": 16.0,
        "min_font_size": 9.0,
        "max_lines": 2,
        "align": "center",
        "bold": True,
    }
    # Не тронутые слои: геометрия и стиль совпали с исходным шаблоном.
    assert (organization.x_mm, organization.y_mm) == (4.0, 16.0)
    assert (organization.w_mm, organization.h_mm) == (40.0, 12.0)
    assert (organization.font_size, organization.min_font_size) == (11.0, 7.0)
    assert (organization.max_lines, organization.align, organization.bold) == (3, "left", False)
    # Поле, перенесённое из палитры в том же размере: кегль, жирность и одна строка — как
    # в WYSIWYG-блоке «Фамилия»; слой обрезан по правому краю рамки.
    assert (last_name.x_mm, last_name.y_mm, last_name.w_mm, last_name.h_mm) == (
        24.0,
        30.62,
        40.0,
        4.5,
    )
    assert (last_name.font_size, last_name.min_font_size, last_name.max_lines) == (11.5, 8.0, 1)
    assert (last_name.align, last_name.bold) == ("left", True)
    # Текст инструментом T: кириллица, кегль 10 pt и выравнивание из PSD.
    assert text.text == "Оргкомитет 2026"
    assert (text.x_mm, text.y_mm, text.w_mm, text.h_mm) == (2.38, 32.5, 29.88, 3.38)
    assert (text.font_size, text.min_font_size, text.max_lines) == (10.0, 7.0, 1)
    assert (text.align, text.bold) == ("left", False)
    # Скрытый @el:2 (QR) в шаблон не попал.
    assert not any(e.type == "qr" for e in out.elements)


def test_import_ignores_hidden_outside_and_handles_qr_photo() -> None:
    size = _workbench_size()

    def add(psd: Any) -> None:
        _layer(psd, "__background__", 0, 0, *size)
        _layer(psd, "__guide__", 0, 0, *size)
        _layer(psd, "@el:0", 64, 96, 448, 80)
        hidden = _layer(psd, "@el:2", 400, 224, 112, 112)
        hidden.visible = False
        group = Group.new(psd, "hidden-group")
        _layer(group, "@el:1", 64, 192, 320, 96)
        group.visible = False
        _layer(psd, "@add:qr", 32 + 40 * 8, 64 + 25 * 8, 80, 80)
        _layer(psd, "@add:photo", 32 + 2 * 8, 64 + 30 * 8, 80, 64)
        _layer(psd, "@add:field:last_name", 32 + 4 * 8, 64 + 28 * 8, 160, 40)
        _layer(psd, "@add:field:position", 584, 116, 416, 34)  # палитра вне рамки
        _layer(psd, "decor", 584, 300, 100, 50)  # неизвестный слой вне рамки

    out = import_workbench(_psd_bytes(size, add), _spec(), _fields())
    assert [(e.type, e.field) for e in out.elements] == [
        ("field", "full_name"),
        ("qr", None),
        ("field", "last_name"),
        ("photo", None),
    ]
    full_name, qr, last_name, photo = out.elements
    assert (full_name.x_mm, full_name.y_mm, full_name.w_mm, full_name.h_mm) == (
        4.0,
        4.0,
        56.0,
        10.0,
    )
    assert (qr.x_mm, qr.y_mm, qr.w_mm, qr.h_mm) == (40.0, 25.0, 10.0, 10.0)
    assert (photo.x_mm, photo.y_mm, photo.w_mm, photo.h_mm) == (2.0, 30.0, 10.0, 8.0)
    assert (last_name.x_mm, last_name.y_mm, last_name.w_mm, last_name.h_mm) == (
        4.0,
        28.0,
        20.0,
        5.0,
    )
    # Кегль и стиль нового поля масштабируются от WYSIWYG-блока палитры (52×4.5 мм).
    assert last_name.font_size == 12.78
    assert last_name.min_font_size == 8.89
    assert (last_name.max_lines, last_name.align, last_name.bold) == (1, "left", True)


def test_import_full_name_from_palette_keeps_three_lines() -> None:
    spec = TemplateIn(name="58×80 с ФИО", kind="front", width_mm=58, height_mm=80)
    fields = [
        TemplateFieldOut(key="full_name", label="ФИО полностью", group="special"),
    ]
    layout = _layout(spec, fields)
    size = (layout.width, layout.height)
    full = next(e for e in layout.entries if e.kind == "field")
    assert (full.w, full.h) == (416, 108)
    # Переносим блок ФИО из палитры на наклейку без изменения размера.
    left = 32 + 3 * 8
    top = 64 + 4 * 8

    def add(psd: Any) -> None:
        _layer(psd, "@add:field:full_name", left, top, full.w, full.h)

    out = import_workbench(_psd_bytes(size, add), spec, fields)
    el = out.elements[0]
    assert (el.w_mm, el.h_mm) == (52.0, 13.5)
    assert (el.font_size, el.min_font_size, el.max_lines) == (11.5, 8.0, 3)
    assert (el.align, el.bold) == ("center", True)


def test_import_clips_layer_to_label_edge() -> None:
    size = _workbench_size()

    def add(psd: Any) -> None:
        # Поле заходит за правый и нижний край рамки: геометрия должна обрезаться.
        _layer(psd, "@add:field:last_name", 32 + 60 * 8, 64 + 36 * 8, 80, 64)

    out = import_workbench(_psd_bytes(size, add), _spec(), _fields())
    assert len(out.elements) == 1
    el = out.elements[0]
    assert (el.x_mm, el.y_mm, el.w_mm, el.h_mm) == (60.0, 36.0, 4.0, 4.0)
    assert el.x_mm + el.w_mm == 64.0
    assert el.y_mm + el.h_mm == 40.0


def test_import_rejects_unknown_and_duplicate_layers() -> None:
    size = _workbench_size()

    def unknown(psd: Any) -> None:
        _layer(psd, "extra-decor", 64, 96, 40, 40)

    err = _app_error(import_workbench, _psd_bytes(size, unknown), _spec(), _fields())
    assert (err.code, err.status_code) == ("photocraft_invalid", 422)
    assert err.details["reason"] == "unknown_layers"
    assert err.details["layers"] == ["extra-decor"]

    def duplicate(psd: Any) -> None:
        _layer(psd, "@add:field:last_name", 64, 300, 80, 40)
        _layer(psd, "@add:field:last_name", 200, 300, 80, 40)

    err = _app_error(import_workbench, _psd_bytes(size, duplicate), _spec(), _fields())
    assert err.code == "photocraft_invalid"
    assert err.details["reason"] == "duplicate_layers"


def test_import_rejects_wrong_canvas_not_psd_and_oversize() -> None:
    small = _psd_bytes((100, 100), lambda psd: _layer(psd, "anything", 0, 0, 10, 10))
    err = _app_error(import_workbench, small, _spec(), _fields())
    assert (err.code, err.status_code) == ("photocraft_invalid", 422)
    assert err.details["reason"] == "canvas_size"
    assert err.details["expected"] == [1032, 728]
    assert err.details["actual"] == [100, 100]

    err = _app_error(import_workbench, b"not a psd", _spec(), _fields())
    assert (err.code, err.details["reason"]) == ("photocraft_invalid", "not_psd")
    err = _app_error(import_workbench, FIXTURE.read_bytes()[:4] + b"broken", _spec(), _fields())
    assert err.code == "photocraft_invalid"
    assert err.details["reason"] == "unreadable"

    err = _app_error(import_workbench, b"x" * (MAX_IMPORT_BYTES + 1), _spec(), _fields())
    assert (err.code, err.status_code) == ("photocraft_too_large", 413)


# ---------------------------------------------------------------- API


async def _manager(login_as: LoginAs) -> StaffClient:
    return await login_as("conferences.manage")


async def _template(c: StaffClient) -> tuple[int, int]:
    r = await c.post("/api/admin/conferences", json=CONF_BODY)
    assert r.status_code == 201, r.text
    conference_id = r.json()["id"]
    r = await c.post(f"/api/admin/conferences/{conference_id}/templates", json=SPEC)
    assert r.status_code == 201, r.text
    return conference_id, r.json()["id"]


async def test_api_workbench_and_apply_photocraft(login_as: LoginAs) -> None:
    c = await _manager(login_as)
    conference_id, template_id = await _template(c)
    base = f"/api/admin/conferences/{conference_id}/templates/{template_id}/photocraft"

    r = await c.get(base)
    assert r.status_code == 200, r.text
    assert r.headers["content-type"].startswith("image/openraster")
    assert "regsys-template-" in r.headers["content-disposition"]
    assert ".ora" in r.headers["content-disposition"]
    with zipfile.ZipFile(io.BytesIO(r.content)) as z:
        assert z.read("mimetype") == b"image/openraster"
        stack = z.read("stack.xml")
        assert b"@add:field:last_name" in stack
        root = ElementTree.fromstring(stack)
        canvas = (int(root.attrib["w"]), int(root.attrib["h"]))

    def add_layers(psd: Any) -> None:
        # Реальный макет для API содержит все стандартные поля конференции, поэтому
        # холст шире, чем в фикстуре юнит-теста. Собираем PSD того же размера.
        _layer(psd, "@el:0", 64, 96, 448, 80)
        _layer(psd, "@add:field:last_name", 64, 64 + 28 * 8, 160, 48)

    psd_bytes = _psd_bytes(canvas, add_layers)
    r = await c.post(
        base,
        files={"file": ("photocraft.psd", psd_bytes, "image/vnd.adobe.photoshop")},
    )
    assert r.status_code == 200, r.text
    saved = r.json()
    assert saved["version"] == 2
    assert saved["overflow"] == []
    assert [e["type"] for e in saved["elements"]] == ["field", "field"]
    assert [e["field"] for e in saved["elements"]] == ["full_name", "last_name"]
    assert saved["elements"][0]["font_size"] == 16.0
    assert saved["elements"][1]["x_mm"] == 4.0
    assert (saved["elements"][1]["y_mm"], saved["elements"][1]["font_size"]) == (28.0, 15.33)
    assert saved["elements"][1]["bold"] is True
    assert saved["elements"][1]["max_lines"] == 1

    got = await c.get(f"/api/admin/conferences/{conference_id}/templates/{template_id}")
    assert got.status_code == 200, got.text
    assert got.json()["elements"] == saved["elements"]
    assert got.json()["version"] == 2

    preview = await c.get(
        f"/api/admin/conferences/{conference_id}/templates/{template_id}/preview.png"
    )
    assert preview.status_code == 200, preview.text
    assert preview.headers["content-type"] == "image/png"


async def test_api_photocraft_errors_and_permissions(login_as: LoginAs) -> None:
    c = await _manager(login_as)
    conference_id, template_id = await _template(c)
    base = f"/api/admin/conferences/{conference_id}/templates/{template_id}/photocraft"

    async def info(r: httpx.Response) -> tuple[str, dict[str, Any]]:
        return str(r.json()["code"]), dict(r.json()["details"])

    r = await c.post(base, files={"file": ("note.txt", b"not a psd", "text/plain")})
    code, details = await info(r)
    assert (r.status_code, code, details["reason"]) == (422, "photocraft_invalid", "not_psd")

    wrong = _psd_bytes((100, 100), lambda psd: _layer(psd, "x", 0, 0, 10, 10))
    r = await c.post(base, files={"file": ("wrong.psd", wrong, "image/vnd.adobe.photoshop")})
    code, details = await info(r)
    assert (r.status_code, code, details["reason"]) == (422, "photocraft_invalid", "canvas_size")

    r = await c.post(
        base,
        files={
            "file": (
                "big.psd",
                b"8BPS" + b"\x00" * (MAX_IMPORT_BYTES + 10),
                "image/vnd.adobe.photoshop",
            )
        },
    )
    code, _ = await info(r)
    assert (r.status_code, code) == (413, "photocraft_too_large")

    r = await c.get(f"/api/admin/conferences/{conference_id}/templates/999999/photocraft")
    code, _ = await info(r)
    assert (r.status_code, code) == (404, "template_not_found")
    r = await c.post(
        f"/api/admin/conferences/{conference_id}/templates/999999/photocraft",
        files={"file": ("x.psd", FIXTURE.read_bytes(), "image/vnd.adobe.photoshop")},
    )
    assert r.status_code == 404

    viewer = await login_as("participants.view")
    assert (await viewer.get(base)).status_code == 403
    assert (
        await viewer.post(
            base,
            files={"file": ("x.psd", FIXTURE.read_bytes(), "image/vnd.adobe.photoshop")},
        )
    ).status_code == 403
    assert (await c.get(base)).status_code == 200
    # После неудачных загрузок шаблон не изменился.
    got = await c.get(f"/api/admin/conferences/{conference_id}/templates/{template_id}")
    body = got.json()
    assert body["version"] == 1
    assert [e["type"] for e in body["elements"]] == ["field", "field", "qr"]
    assert [e["field"] for e in body["elements"]] == ["full_name", "organization", None]
    assert body["elements"][0]["font_size"] == 16.0
