"""Шаблон файла для загрузки участников (IM-03): заголовки берутся из словаря `columns.py`.

Для конкретной конференции в шаблон добавляются её дополнительные поля, чтобы загрузка
не заводила их заново под другими названиями.
"""

import io
from collections.abc import Sequence

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from app.imports.columns import FIELDS, match_header, template_header

SHEET_TITLE = "Участники"
MAX_EXTRA_COLUMNS = 50


def _extra_headers(labels: Sequence[str]) -> list[str]:
    """Доп. столбцы без повторов стандартных заголовков и без пустых подписей."""
    seen: set[str] = set()
    out: list[str] = []
    for label in labels:
        clean = label.strip()
        key = clean.lower()
        if not clean or key in seen or match_header(clean) is not None:
            continue
        seen.add(key)
        out.append(clean)
        if len(out) >= MAX_EXTRA_COLUMNS:
            break
    return out


def build_template(extra_labels: Sequence[str] = ()) -> bytes:
    extras = _extra_headers(extra_labels)
    headers = [template_header(f) for f in FIELDS] + extras
    example = [f.example for f in FIELDS] + [""] * len(extras)

    wb = Workbook()
    ws = wb.active
    assert ws is not None
    ws.title = SHEET_TITLE
    ws.append(headers)
    ws.append(example)

    head_fill = PatternFill("solid", start_color="DDEBF7")
    for col, head_label in enumerate(headers, 1):
        head = ws.cell(row=1, column=col)
        head.font = Font(bold=True)
        head.fill = head_fill
        head.alignment = Alignment(vertical="center", wrap_text=True)
        example_len = len(example[col - 1])
        width = max(len(head_label), min(example_len, 40)) + 4
        ws.column_dimensions[get_column_letter(col)].width = width
        # весь столбец в текстовом формате: ID вида 00123 или 1E5 Excel не «исправит»
        ws.column_dimensions[get_column_letter(col)].number_format = "@"
        ws.cell(row=2, column=col).number_format = "@"
    ws.freeze_panes = "A2"

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
