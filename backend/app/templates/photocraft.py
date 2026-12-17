"""Обмен макетом наклейки с PhotoCraft (self-hosted web-редактор).

Редактор PhotoCraft не имеет API для управления из браузера, поэтому обмен идёт файлами:

1. `build_workbench` собирает OpenRaster (.ora): рамка наклейки, слой-подложка и по слою на
   каждый элемент шаблона. В правой части холста — палитра свободных полей (`@add:…`), QR и
   фото; её слои можно перетаскивать на наклейку. Слои шаблона называются `@el:<номер>`,
   служебные (подложка и подсказки) — `__…`.
2. Пользователь открывает .ora в PhotoCraft, двигает/масштабирует слои и сохраняет PSD.
3. `import_workbench` читает PSD: геометрия слоёв внутри рамки становится элементами шаблона,
   стиль существующих элементов сохраняется. Новые поля из палитры получают разумные
   значения по умолчанию, а текстовые слои, набранные инструментом «Текст», — тип `text`.

Всё, что вне белой рамки наклейки или скрыто, в шаблон не попадает. Размер холста не должен
меняться: координаты считаются от фиксированных полей макета.
"""

from __future__ import annotations

import io
import math
import re
import zipfile
from dataclasses import dataclass
from typing import Any
from xml.sax.saxutils import quoteattr

from PIL import Image, ImageDraw
from psd_tools.constants import Tag
from pydantic import ValidationError

from app.badges.render.data import SAMPLE, LabelData
from app.badges.render.fonts import font
from app.badges.render.label import DPI, render_label
from app.badges.render.text_fit import fit_text
from app.core.errors import AppError
from app.templates.schemas import MAX_ELEMENTS, TemplateElement, TemplateFieldOut, TemplateIn

PX_PER_MM = 8.0  # рабочий холст: 8 px/мм (203.2 dpi), удобно переводить в миллиметры
PALETTE_W_MM = 44.0
PALETTE_H_MM = 6.0
PALETTE_PITCH_MM = 7.0
PALETTE_FONT_PT = 10.0
ROWS_PER_COLUMN = 8
SIDE_MARGIN = 32
TOP_MARGIN = 64
LABEL_GAP = 40
COLUMN_GAP = 24
MAX_IMPORT_BYTES = 10 * 1024 * 1024
MAX_LAYERS = 500
_EL = re.compile(r"^@el:(\d+)$")
_ADD_FIELD = re.compile(r"^@add:field:(.+)$")
_TEXT_COLOR = (17, 24, 39, 255)
PALETTE_BG = (238, 242, 247, 255)
PALETTE_BORDER = (148, 163, 184, 255)
PALETTE_HINT = (100, 116, 139, 255)


@dataclass(frozen=True)
class PaletteEntry:
    kind: str  # "field" | "qr" | "photo"
    key: str
    label: str
    value: str
    x: int
    y: int


@dataclass(frozen=True)
class Layout:
    width: int
    height: int
    label_x: int
    label_y: int
    label_w: int
    label_h: int
    palette_x: int
    palette_w: int
    palette_h: int
    entries: tuple[PaletteEntry, ...]


def _px(mm: float) -> int:
    return round(mm * PX_PER_MM)


def _palette_fields(spec: TemplateIn, fields: list[TemplateFieldOut]) -> list[TemplateFieldOut]:
    used = {el.field for el in spec.elements if el.type == "field" and el.field}
    return [f for f in fields if f.key not in ("qr", "text", "photo") and f.key not in used]


def _layout(spec: TemplateIn, fields: list[TemplateFieldOut]) -> Layout:
    label_w, label_h = _px(spec.width_mm), _px(spec.height_mm)
    label_x, label_y = SIDE_MARGIN, TOP_MARGIN
    candidates = _palette_fields(spec, fields)
    items = [
        PaletteEntry("field", f.key, f.label, SAMPLE.value(f.key) or f.label, 0, 0)
        for f in candidates
    ]
    items.append(PaletteEntry("qr", "qr", "QR-код", "", 0, 0))
    items.append(PaletteEntry("photo", "photo", "Фото участника", "", 0, 0))
    columns = max(1, math.ceil(len(items) / ROWS_PER_COLUMN))
    rows_used = min(ROWS_PER_COLUMN, len(items))
    palette_x = label_x + label_w + LABEL_GAP
    palette_w = columns * _px(PALETTE_W_MM) + max(0, columns - 1) * COLUMN_GAP if columns else 0
    palette_h = rows_used * _px(PALETTE_PITCH_MM) if rows_used else 0
    width = palette_x + palette_w + SIDE_MARGIN if columns else label_x + label_w + SIDE_MARGIN
    height = TOP_MARGIN + max(label_h, palette_h) + SIDE_MARGIN
    entries: list[PaletteEntry] = []
    for i, item in enumerate(items):
        col, row = divmod(i, ROWS_PER_COLUMN)
        entries.append(
            PaletteEntry(
                kind=item.kind,
                key=item.key,
                label=item.label,
                value=item.value,
                x=palette_x + col * (_px(PALETTE_W_MM) + COLUMN_GAP),
                y=label_y + row * _px(PALETTE_PITCH_MM),
            )
        )
    return Layout(
        width=width,
        height=height,
        label_x=label_x,
        label_y=label_y,
        label_w=label_w,
        label_h=label_h,
        palette_x=palette_x,
        palette_w=palette_w,
        palette_h=palette_h,
        entries=tuple(entries),
    )


def _add_anchors(img: Image.Image) -> None:
    """Крошечные точки в углах рамки: PhotoCraft обрезает прозрачные поля слоя, а нам нужна
    вся рамка элемента, включая выравнивание и пустое место вокруг текста."""
    w, h = img.size
    for pos in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)):
        pixel = img.getpixel(pos)
        if isinstance(pixel, tuple) and pixel[3] == 0:
            img.putpixel(pos, (0, 0, 0, 1))


def _render_text_layer(el: TemplateElement, value: str, w: int, h: int) -> Image.Image:
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    fitted = fit_text(
        value,
        w,
        h,
        font_size=el.font_size,
        min_font_size=el.min_font_size,
        max_lines=el.max_lines,
        bold=el.bold,
        dpi=DPI,
    )
    draw = ImageDraw.Draw(img)
    y = 0
    for line in fitted.lines:
        line_w = fitted.font.getlength(line)
        if el.align == "center":
            x = (w - line_w) / 2
        elif el.align == "right":
            x = w - line_w
        else:
            x = 0
        draw.text((round(x), y), line, font=fitted.font, fill=_TEXT_COLOR)
        y += fitted.line_height
    _add_anchors(img)
    return img


def _qr_layer(w: int, h: int) -> Image.Image:
    element = TemplateElement(type="qr", x_mm=0, y_mm=0, w_mm=w / PX_PER_MM, h_mm=h / PX_PER_MM)
    mini = TemplateIn(
        name="qr",
        kind="front",
        width_mm=w / PX_PER_MM,
        height_mm=h / PX_PER_MM,
        gap_mm=0,
        elements=[element],
    )
    rendered = render_label(mini, LabelData(profile_url=SAMPLE.profile_url), dpi=DPI).image
    mask = rendered.convert("L").resize((w, h), Image.Resampling.NEAREST)
    mask = mask.point(lambda p: 255 if p < 128 else 0)
    layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    layer.paste(Image.new("RGBA", (w, h), _TEXT_COLOR), mask=mask)
    _add_anchors(layer)
    return layer


def _photo_layer(w: int, h: int) -> Image.Image:
    layer = Image.new("RGBA", (w, h), (229, 231, 235, 255))
    draw = ImageDraw.Draw(layer)
    draw.rectangle((0, 0, w - 1, h - 1), outline=(156, 163, 175, 255), width=max(1, w // 80))
    icon = max(8, min(w, h) // 4)
    cx, cy = w // 2, int(h * 0.42)
    draw.ellipse(
        (cx - icon // 3, cy - icon, cx + icon // 3, cy - icon // 3), fill=(156, 163, 175, 255)
    )
    draw.pieslice(
        (cx - icon, cy - icon // 5, cx + icon, cy + icon * 2), 180, 360, fill=(156, 163, 175, 255)
    )
    label_font = font(8, bold=True, dpi=DPI)
    text = "ФОТО"
    tw = label_font.getlength(text)
    draw.text((max(0, (w - tw) / 2), int(h * 0.72)), text, font=label_font, fill=(75, 85, 99, 255))
    _add_anchors(layer)
    return layer


def _element_value(el: TemplateElement) -> str:
    if el.type == "text":
        return el.text or ""
    return SAMPLE.value(el.field or "")


def _draw_line(
    draw: ImageDraw.ImageDraw,
    text: str,
    x: int,
    y: int,
    width: int,
    *,
    pt: float,
    bold: bool,
    fill: tuple[int, int, int, int],
    align: str = "left",
) -> None:
    """Одна строка, которая при необходимости уменьшается под доступную ширину."""
    if width <= 0 or not text:
        return
    fitted = fit_text(
        text,
        width,
        max(1, round(pt * DPI / 72 * 1.5)),
        font_size=pt,
        min_font_size=4.0,
        max_lines=1,
        bold=bold,
        dpi=DPI,
    )
    if not fitted.lines:
        return
    line = fitted.lines[0]
    line_w = fitted.font.getlength(line)
    if align == "center":
        x += round((width - line_w) / 2)
    elif align == "right":
        x += round(width - line_w)
    draw.text((x, y), line, font=fitted.font, fill=fill)


def _guide_layer(spec: TemplateIn, layout: Layout) -> Image.Image:
    img = Image.new("RGBA", (layout.width, layout.height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    draw.rectangle(
        (
            layout.label_x - 1,
            layout.label_y - 1,
            layout.label_x + layout.label_w,
            layout.label_y + layout.label_h,
        ),
        outline=(156, 163, 175, 255),
        width=2,
    )
    _draw_line(
        draw,
        f"НАКЛЕЙКА {spec.width_mm:g} × {spec.height_mm:g} мм",
        layout.label_x,
        10,
        layout.label_w,
        pt=10,
        bold=True,
        fill=(55, 65, 81, 255),
    )
    _draw_line(
        draw,
        "Двигайте и масштабируйте слои внутри рамки.",
        layout.label_x,
        37,
        layout.label_w,
        pt=8,
        bold=False,
        fill=(107, 114, 128, 255),
    )
    if layout.entries:
        _draw_line(
            draw,
            "ПОЛЯ: перетащите на наклейку",
            layout.palette_x,
            10,
            layout.palette_w,
            pt=10,
            bold=True,
            fill=(55, 65, 81, 255),
        )
        _draw_line(
            draw,
            "Слой вне рамки или скрытый в шаблон не попадёт.",
            layout.palette_x,
            37,
            layout.palette_w,
            pt=8,
            bold=False,
            fill=(107, 114, 128, 255),
        )
    return img


def _palette_layer(entry: PaletteEntry, w: int, h: int) -> Image.Image:
    """Плашка палитры: непрозрачная, чтобы её было удобно выделить и перетащить."""
    img = Image.new("RGBA", (w, h), PALETTE_BG)
    draw = ImageDraw.Draw(img)
    draw.rectangle((0, 0, w - 1, h - 1), outline=PALETTE_BORDER, width=2)
    pad = 10
    if entry.kind == "field":
        _draw_line(
            draw,
            entry.label.upper(),
            pad,
            2,
            w - 2 * pad,
            pt=6.5,
            bold=True,
            fill=PALETTE_HINT,
        )
        _draw_line(
            draw,
            entry.value,
            pad,
            18,
            w - 2 * pad,
            pt=9.5,
            bold=True,
            fill=_TEXT_COLOR,
        )
    else:
        title = "QR-код" if entry.kind == "qr" else "Фото участника"
        _draw_line(
            draw,
            title,
            pad,
            15,
            w - 2 * pad,
            pt=10,
            bold=True,
            fill=_TEXT_COLOR,
            align="center",
        )
    return img


def _background_layer(spec: TemplateIn, layout: Layout) -> Image.Image:
    img = Image.new("RGBA", (layout.width, layout.height), (243, 244, 246, 255))
    draw = ImageDraw.Draw(img)
    draw.rectangle(
        (
            layout.label_x,
            layout.label_y,
            layout.label_x + layout.label_w - 1,
            layout.label_y + layout.label_h - 1,
        ),
        fill=(255, 255, 255, 255),
    )
    if layout.entries:
        draw.rectangle(
            (
                layout.palette_x - 12,
                layout.label_y - 8,
                layout.palette_x + layout.palette_w + 4,
                layout.label_y + layout.palette_h + 4,
            ),
            fill=(255, 255, 255, 255),
        )
    return img


def _stack_xml(width: int, height: int, entries: list[tuple[str, int, int]]) -> bytes:
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        f'<image version="0.0.3" w="{width}" h="{height}" xres="203" yres="203">',
        " <stack>",
    ]
    for i, (name, x, y) in enumerate(entries):
        src = quoteattr(f"data/layer{i}.png")
        lines.append(
            f'  <layer name={quoteattr(name)} src={src} x="{x}" y="{y}" opacity="1.0" '
            'visibility="visible" composite-op="svg:src-over"/>'
        )
    lines += [" </stack>", "</image>"]
    return "\n".join(lines).encode("utf-8")


def build_workbench(spec: TemplateIn, fields: list[TemplateFieldOut]) -> bytes:
    """Собрать .ora для открытия в PhotoCraft."""
    layout = _layout(spec, fields)
    # Слои снизу вверх: подложка, подсказки, элементы шаблона, палитра.
    layers: list[tuple[str, Image.Image, int, int]] = [
        ("__background__", _background_layer(spec, layout), 0, 0),
        ("__guide__", _guide_layer(spec, layout), 0, 0),
    ]
    for i, el in enumerate(spec.elements):
        w, h = _px(el.w_mm), _px(el.h_mm)
        if w <= 0 or h <= 0:
            continue
        if el.type in ("field", "text"):
            img = _render_text_layer(el, _element_value(el), w, h)
        elif el.type == "qr":
            img = _qr_layer(w, h)
        elif el.type == "photo":
            img = _photo_layer(w, h)
        else:
            continue
        layers.append(
            (
                f"@el:{i}",
                img,
                layout.label_x + _px(el.x_mm),
                layout.label_y + _px(el.y_mm),
            )
        )
    for entry in layout.entries:
        w, h = _px(PALETTE_W_MM), _px(PALETTE_H_MM)
        if entry.kind == "field":
            name = f"@add:field:{entry.key}"
        elif entry.kind == "qr":
            name = "@add:qr"
        else:
            name = "@add:photo"
        layers.append((name, _palette_layer(entry, w, h), entry.x, entry.y))
    entries = [(name, x, y) for name, _, x, y in reversed(layers)]
    xml = _stack_xml(layout.width, layout.height, entries)
    merged = Image.new("RGBA", (layout.width, layout.height), (255, 255, 255, 255))
    for _, img, x, y in layers:
        merged.alpha_composite(img, (x, y))
    out_png = io.BytesIO()
    merged.convert("RGB").save(out_png, format="PNG")
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        z.writestr("mimetype", "image/openraster", compress_type=zipfile.ZIP_STORED)
        z.writestr("stack.xml", xml, compress_type=zipfile.ZIP_DEFLATED)
        for i, (_, img, _, _) in enumerate(reversed(layers)):
            buf = io.BytesIO()
            img.save(buf, format="PNG")
            z.writestr(f"data/layer{i}.png", buf.getvalue(), compress_type=zipfile.ZIP_DEFLATED)
        z.writestr("mergedimage.png", out_png.getvalue(), compress_type=zipfile.ZIP_DEFLATED)
    return out.getvalue()


# ---------------------------------------------------------------- импорт .psd из PhotoCraft


def _invalid(message: str, reason: str, **details: Any) -> AppError:
    return AppError("photocraft_invalid", message, 422, {"reason": reason, **details})


def _layer_name(layer: Any) -> str:
    """Имя слоя из Unicode-блока PSD (ASCII-имена PhotoCraft сохраняет как есть)."""
    try:
        unicode_name = layer._record.tagged_blocks.get_data(Tag.UNICODE_LAYER_NAME)
    except Exception:  # повреждённый/неполный тег не должен ронять импорт
        unicode_name = None
    name = unicode_name if isinstance(unicode_name, str) and unicode_name else layer.name
    return str(name).rstrip("\x00")


def _layer_text(layer: Any) -> str:
    """Текст type-слоя из Txt-дескриптора: `layer.text` может испортить кириллицу."""
    try:
        block = layer._record.tagged_blocks.get_data(Tag.TYPE_TOOL_OBJECT_SETTING)
        raw = block.text_data.get(b"Txt ")
        value = raw.value if raw is not None else ""
        if isinstance(value, bytes):
            value = value.decode(
                "utf-16-be" if value[:2] in (b"\xfe\xff", b"\xff\xfe") else "utf-8"
            )
    except Exception:
        value = ""
    text = str(value).replace("\x00", "").replace("\r\n", "\n").replace("\r", "\n")
    return text.strip()


def _text_style(layer: Any, line_count: int, box_h: int) -> tuple[float, bool, str]:
    """Кегль (pt для 203 dpi), жирность и выравнивание нового type-слоя PhotoCraft."""
    px_size: float | None = None
    bold = False
    align = "left"
    try:
        engine = layer.engine_dict
        style_runs = engine.get("StyleRun", {}).get("RunArray", [])
        if style_runs:
            data = style_runs[0].get("StyleSheet", {}).get("StyleSheetData", {})
            raw_size = float(data.get("FontSize", 0) or 0)
            if raw_size > 0:
                px_size = raw_size
            bold = bool(data.get("FauxBold", False))
        paragraph_runs = engine.get("ParagraphRun", {}).get("RunArray", [])
        if paragraph_runs:
            props = paragraph_runs[0].get("ParagraphSheet", {}).get("Properties", {})
            # Photoshop: 0 — слева, 1 — справа, 2 — по центру
            align = {1: "right", 2: "center"}.get(int(props.get("Justification", 0) or 0), "left")
    except Exception:
        pass
    if px_size is None:
        # запасной вариант: высота рамки / число строк / межстрочный интервал
        px_size = max(1.0, box_h / max(1, line_count) / 1.12)
    font_pt = round(max(0.1, px_size * 72.0 / DPI), 2)
    return font_pt, bold, align


def _visible_in_psd(layer: Any, psd: Any) -> bool:
    """Скрытый слой или слой внутри скрытой группы не попадает в шаблон."""
    node: Any = layer
    while node is not None and not isinstance(node, type(psd)):
        if not getattr(node, "visible", True):
            return False
        node = getattr(node, "parent", None)
    return True


@dataclass(frozen=True)
class _Geometry:
    x_mm: float
    y_mm: float
    w_mm: float
    h_mm: float
    px_w: int
    px_h: int


def _geometry(layer: Any, layout: Layout, width_mm: float, height_mm: float) -> _Geometry | None:
    """Пересечение bbox слоя с рамкой наклейки в мм (в сотых долях, без выхода за край)."""
    try:
        x0, y0, x1, y1 = (int(v) for v in layer.bbox)
    except Exception:
        return None
    lx, ly = layout.label_x, layout.label_y
    ix0, iy0 = max(x0, lx), max(y0, ly)
    ix1, iy1 = min(x1, lx + layout.label_w), min(y1, ly + layout.label_h)
    if ix1 <= ix0 or iy1 <= iy0:
        return None
    max_w100 = round(width_mm * 100)
    max_h100 = round(height_mm * 100)
    x100 = min(max(0, round((ix0 - lx) * 100 / PX_PER_MM)), max_w100 - 1)
    y100 = min(max(0, round((iy0 - ly) * 100 / PX_PER_MM)), max_h100 - 1)
    w100 = max(1, min(round((ix1 - ix0) * 100 / PX_PER_MM), max_w100 - x100))
    h100 = max(1, min(round((iy1 - iy0) * 100 / PX_PER_MM), max_h100 - y100))
    return _Geometry(
        x_mm=x100 / 100,
        y_mm=y100 / 100,
        w_mm=w100 / 100,
        h_mm=h100 / 100,
        px_w=ix1 - ix0,
        px_h=iy1 - iy0,
    )


def _scaled(value: float, scale: float) -> float:
    return round(max(0.1, value * scale), 2)


def _new_field_element(key: str, geom: _Geometry) -> TemplateElement:
    """Поле из палитры: кегль и минимальный кегль пропорциональны высоте чипа 6 мм."""
    scale = geom.px_h / _px(PALETTE_H_MM)
    font_size = _scaled(PALETTE_FONT_PT, scale)
    return TemplateElement(
        type="field",
        field=key,
        x_mm=geom.x_mm,
        y_mm=geom.y_mm,
        w_mm=geom.w_mm,
        h_mm=geom.h_mm,
        font_size=font_size,
        min_font_size=min(font_size, _scaled(7.0, scale)),
        max_lines=1,
        align="left",
        bold=False,
    )


def _new_text_element(layer: Any, text: str, geom: _Geometry) -> TemplateElement:
    lines = max(1, text.count("\n") + 1)
    font_size, bold, align = _text_style(layer, lines, geom.px_h)
    min_font_size = round(max(0.1, min(font_size, font_size * 0.7)), 2)
    if len(text) > 500:
        raise _invalid(
            "Текст в макете длиннее 500 символов. Сократите его в PhotoCraft и повторите.",
            "text_too_long",
        )
    return TemplateElement(
        type="text",
        text=text,
        x_mm=geom.x_mm,
        y_mm=geom.y_mm,
        w_mm=geom.w_mm,
        h_mm=geom.h_mm,
        font_size=font_size,
        min_font_size=min_font_size,
        max_lines=lines,
        align=align,  # type: ignore[arg-type]  # значения задаёт _text_style
        bold=bold,
    )


def import_workbench(data: bytes, spec: TemplateIn, fields: list[TemplateFieldOut]) -> TemplateIn:
    """Прочитать PSD, сохранённый PhotoCraft, и собрать из слоёв новый шаблон.

    В шаблон попадают только видимые слои, пересекающие рамку наклейки:
    `@el:<i>` — существующий элемент (стиль сохраняется, геометрия и кегли — из макета),
    `@add:field:<key>` — новое поле, `@add:qr`/`@add:photo` — QR/фото,
    type-слой (инструмент T) — постоянный текст. Слои `__…` (фон и подсказка) служебные.
    Неизвестный слой внутри рамки — ошибка `photocraft_invalid`: данные не теряются молча.
    """
    if len(data) > MAX_IMPORT_BYTES:
        limit_mb = MAX_IMPORT_BYTES // (1024 * 1024)
        raise AppError(
            "photocraft_too_large",
            f"Файл из PhotoCraft больше {limit_mb} МБ. Уменьшите холст или число слоёв.",
            413,
        )
    if not data:
        raise _invalid(
            "Файл пустой. Сохраните макет в PhotoCraft (Ctrl+S) и загрузите .psd.", "empty"
        )
    if data[:4] != b"8BPS":
        raise _invalid(
            "Это не PSD. Откройте макет в PhotoCraft, сохраните его (Ctrl+S) и загрузите .psd.",
            "not_psd",
        )

    try:
        from psd_tools import PSDImage

        psd = PSDImage.open(io.BytesIO(data))
        actual_size = (int(psd.size[0]), int(psd.size[1]))
        all_layers = list(psd.descendants())
    except Exception:
        raise _invalid(
            "Не удалось прочитать PSD. Сохраните макет в PhotoCraft заново и повторите.",
            "unreadable",
        ) from None

    if len(all_layers) > MAX_LAYERS:
        raise _invalid(
            f"В макете слишком много слоёв ({len(all_layers)}). Уберите лишние и сохраните заново.",
            "too_many_layers",
        )
    layout = _layout(spec, fields)
    if actual_size != (layout.width, layout.height):
        raise _invalid(
            f"Размер холста изменился: ожидался {layout.width}×{layout.height} px, "
            f"получен {actual_size[0]}×{actual_size[1]} px. Скачайте макет заново и не меняйте "
            "размер холста (Image → Image Size).",
            "canvas_size",
            expected=list((layout.width, layout.height)),
            actual=list(actual_size),
        )

    try:
        known_keys = {f.key for f in _palette_fields(spec, fields)} | {"qr", "photo"}
        collected: list[tuple[float, float, int, TemplateElement]] = []
        used_names: set[str] = set()
        unknown_inside: list[str] = []
        invalid_names: list[str] = []

        for order, layer in enumerate(all_layers):
            if getattr(layer, "is_group", lambda: False)():
                continue
            if not _visible_in_psd(layer, psd):
                continue
            name = _layer_name(layer)
            if name.startswith("__"):
                continue
            geom = _geometry(layer, layout, spec.width_mm, spec.height_mm)
            kind = str(getattr(layer, "kind", ""))

            if kind == "type":
                if geom is None:
                    continue
                text = _layer_text(layer)
                if not text:
                    continue
                element = _new_text_element(layer, text, geom)
                collected.append((element.y_mm, element.x_mm, order, element))
                continue
            if kind != "pixel":
                if geom is not None:
                    unknown_inside.append(f"{name or 'без имени'} ({kind or 'слой'})")
                continue

            el_match = _EL.fullmatch(name)
            add_field_match = _ADD_FIELD.fullmatch(name)
            if el_match:
                index = int(el_match.group(1))
                if geom is None:
                    continue
                if name in used_names:
                    invalid_names.append(name)
                    continue
                used_names.add(name)
                if index >= len(spec.elements):
                    unknown_inside.append(name)
                    continue
                original = spec.elements[index]
                scale = geom.px_h / max(1, _px(original.h_mm))
                font_size = _scaled(original.font_size, scale)
                element = original.model_copy(
                    update={
                        "x_mm": geom.x_mm,
                        "y_mm": geom.y_mm,
                        "w_mm": geom.w_mm,
                        "h_mm": geom.h_mm,
                        "font_size": font_size,
                        "min_font_size": min(font_size, _scaled(original.min_font_size, scale)),
                    }
                )
            elif add_field_match:
                key = add_field_match.group(1)
                if geom is None:
                    continue
                if name in used_names:
                    invalid_names.append(name)
                    continue
                used_names.add(name)
                if key not in known_keys or key in ("qr", "photo"):
                    unknown_inside.append(name)
                    continue
                element = _new_field_element(key, geom)
            elif name in ("@add:qr", "@add:photo"):
                if geom is None:
                    continue
                if name in used_names:
                    invalid_names.append(name)
                    continue
                used_names.add(name)
                element = TemplateElement(
                    type="qr" if name == "@add:qr" else "photo",
                    x_mm=geom.x_mm,
                    y_mm=geom.y_mm,
                    w_mm=geom.w_mm,
                    h_mm=geom.h_mm,
                )
            else:
                if geom is not None:
                    unknown_inside.append(name or "без имени")
                continue

            collected.append((element.y_mm, element.x_mm, order, element))

        if unknown_inside:
            names = ", ".join(dict.fromkeys(unknown_inside))
            raise _invalid(
                "Внутри рамки есть слои, которые нельзя применить к шаблону: "
                f"{names}. Переименуйте или уберите их (или вынесите за рамку) и повторите.",
                "unknown_layers",
                layers=list(dict.fromkeys(unknown_inside)),
            )
        if invalid_names:
            names = ", ".join(dict.fromkeys(invalid_names))
            raise _invalid(
                f"В макете несколько слоёв с одним именем: {names}. "
                "Оставьте по одному и повторите.",
                "duplicate_layers",
                layers=list(dict.fromkeys(invalid_names)),
            )
        collected.sort(key=lambda item: (item[0], item[1], item[2]))
        elements = [item[3] for item in collected]
        if len(elements) > MAX_ELEMENTS:
            raise _invalid(
                f"На наклейке получилось {len(elements)} элементов, а можно не больше "
                f"{MAX_ELEMENTS}. Уберите лишние слои и повторите.",
                "too_many_elements",
            )
        return TemplateIn(
            name=spec.name,
            kind=spec.kind,
            width_mm=spec.width_mm,
            height_mm=spec.height_mm,
            gap_mm=spec.gap_mm,
            elements=elements,
        )
    except AppError:
        raise
    except ValidationError as exc:
        first: dict[str, Any] = dict(exc.errors()[0]) if exc.errors() else {}
        message = str(first.get("msg", "некорректный элемент")).removeprefix("Value error, ")
        raise _invalid(
            f"Не удалось применить макет: {message}. Проверьте поля и слои в PhotoCraft.",
            "invalid_elements",
        ) from None
    except Exception:
        raise _invalid(
            "Не удалось прочитать слои PSD. Сохраните макет в PhotoCraft заново и повторите.",
            "unreadable",
        ) from None
