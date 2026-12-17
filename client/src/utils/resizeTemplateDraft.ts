import type { TemplateElement, TemplateIn } from '~/models/api';

const MIN_READABLE_PT = 6;

function round1(value: number): number {
    return Math.round(value * 10) / 10;
}

function roundPt(value: number): number {
    return Math.round(value * 2) / 2;
}

/**
 * Пересчитывает элементы черновика под новый размер наклейки — так же, как это делает
 * backend `resize_spec`: координаты и рамки масштабируются по осям, кегли — по меньшей
 * стороне, с обрезкой по краям и минимальным читаемым кеглем 6 pt.
 *
 * Нужно при сохранении формы, если пользователь поменял размер наклейки: иначе старые
 * элементы выходят за новые границы и backend отвечает `validation_error`.
 */
export function resizeTemplateDraft(
    draft: TemplateIn,
    fromWidth: number,
    fromHeight: number,
): TemplateIn {
    if (fromWidth <= 0 || fromHeight <= 0) return draft;
    const sx = draft.width_mm / fromWidth;
    const sy = draft.height_mm / fromHeight;
    const k = Math.min(sx, sy);
    const width = draft.width_mm;
    const height = draft.height_mm;

    const elements: TemplateElement[] = (draft.elements ?? []).map(el => {
        let x = Math.max(0, round1(el.x_mm * sx));
        if (round1(x + 0.1) > width) x = Math.max(0, round1(width - 0.1));

        let y = Math.max(0, round1(el.y_mm * sy));
        if (round1(y + 0.1) > height) y = Math.max(0, round1(height - 0.1));

        let w = Math.max(0.1, round1(el.w_mm * sx));
        if (Math.round((x + w) * 1e6) / 1e6 > width) {
            w = Math.max(0.1, round1(width - x));
            if (Math.round((x + w) * 1e6) / 1e6 > width && w > 0.1) {
                w = Math.max(0.1, round1(w - 0.1));
            }
        }

        let h = Math.max(0.1, round1(el.h_mm * sy));
        if (Math.round((y + h) * 1e6) / 1e6 > height) {
            h = Math.max(0.1, round1(height - y));
            if (Math.round((y + h) * 1e6) / 1e6 > height && h > 0.1) {
                h = Math.max(0.1, round1(h - 0.1));
            }
        }

        const font_size = Math.max(MIN_READABLE_PT, roundPt(el.font_size * k));
        const min_font_size = Math.min(
            font_size,
            Math.max(MIN_READABLE_PT, roundPt(el.min_font_size * k)),
        );

        return { ...el, x_mm: x, y_mm: y, w_mm: w, h_mm: h, font_size, min_font_size };
    });

    return { ...draft, elements };
}
