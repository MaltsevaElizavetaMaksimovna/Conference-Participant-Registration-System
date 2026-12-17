import { useState } from 'react';
import type { SubmitEvent } from 'react';
import type { TemplateElement, TemplateFieldOut, TemplateIn, TemplateOut } from '~/models/api';

export const templateKinds: Record<TemplateIn['kind'], string> = {
    front: 'Лицевая сторона', back: 'Оборотная сторона',
    changed: 'Лицевая для изменённых данных', changed_back: 'Оборотная для изменённых данных',
};

const elementTypes: Record<TemplateElement['type'], string> = {
    field: 'Поле', text: 'Текст', qr: 'QR', photo: 'Фото участника',
};

const geometry = [
    ['x_mm', 'Слева, мм', 0], ['y_mm', 'Сверху, мм', 0],
    ['w_mm', 'Ширина элемента, мм', 0.01], ['h_mm', 'Высота элемента, мм', 0.01],
] as const;

const typography = [
    ['font_size', 'Кегль, pt', 0.01, 0.01], ['min_font_size', 'Мин. кегль, pt', 0.01, 0.01],
    ['max_lines', 'Макс. строк', 1, 1],
] as const;

const fieldGroupOrder: TemplateFieldOut['group'][] = ['standard', 'english', 'extra', 'special'];
const fieldGroupTitles: Record<TemplateFieldOut['group'], string> = {
    standard: 'Основные поля',
    english: 'Английские поля (EN)',
    extra: 'Дополнительные поля',
    special: 'Служебные поля',
};

function NumberField({ label, value, min, max, step = 0.01, onChange }: {
    label: string; value: number; min: number; max?: number; step?: number;
    onChange: (value: number) => void;
}) {
    return (
        <label>{label}
            <input
                className="input"
                type="number"
                required
                min={min}
                max={max}
                step={step}
                value={Number.isFinite(value) ? value : ''}
                onChange={e => onChange(e.target.valueAsNumber)}
            />
        </label>
    );
}

interface TemplateFormProps {
    initialData: TemplateOut;
    fields: TemplateFieldOut[];
    busy: boolean;
    bound: boolean;
    isDirty: boolean;
    onDirtyChange: (dirty: boolean) => void;
    onSave: (draft: TemplateIn) => void;
    onDelete: () => void
}

export function TemplateForm({ initialData, fields, busy, bound, isDirty, onDirtyChange, onSave, onDelete }: TemplateFormProps) {
    const [draft, setDraft] = useState<TemplateIn>(() => {
        const { name, kind, width_mm, height_mm, gap_mm, elements } = initialData;
        return { name, kind, width_mm, height_mm, gap_mm, elements };
    });

    const elements = draft.elements ?? [];
    const participantFields = fields.filter(field => field.key !== 'text' && field.key !== 'qr');
    const groupedFields = fieldGroupOrder
        .map(group => ({
            group,
            title: fieldGroupTitles[group],
            fields: participantFields.filter(field => field.group === group),
        }))
        .filter(item => item.fields.length > 0);
    const defaultField = participantFields.find(field => field.key === 'full_name')?.key ?? participantFields[0]?.key;

    const updateDraft = (newDraft: TemplateIn) => {
        setDraft(newDraft);
        if (!isDirty) onDirtyChange(true);
    };

    function editElement(index: number, patch: Partial<TemplateElement>) {
        updateDraft({
            ...draft,
            elements: elements.map((element, i) => i === index ? { ...element, ...patch } : element)
        });
    }

    function addElement() {
        updateDraft({
            ...draft,
            elements: [...elements, {
                type: 'field',
                field: defaultField ?? '',
                x_mm: 5,
                y_mm: 3,
                w_mm: draft.width_mm - 10,
                h_mm: draft.height_mm - 10,
                font_size: 14,
                min_font_size: 8,
                max_lines: 2,
                bold: false,
                align: 'center',
            }]
        });
    }

    function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
        event.preventDefault();
        onSave(draft);
    }

    return (
        <form onSubmit={handleSubmit}>
            <fieldset disabled={busy} className="template_fields">
                <legend>Параметры шаблона</legend>
                <div className="template_grid">
                    <label>Название
                        <input
                            className="input"
                            value={draft.name}
                            required
                            maxLength={100}
                            onChange={e => updateDraft({ ...draft, name: e.target.value })}
                        />
                    </label>
                    <label>Сторона
                        <select
                            aria-label="Сторона"
                            className="input"
                            value={draft.kind}
                            disabled={bound}
                            onChange={e => updateDraft({ ...draft, kind: e.target.value as TemplateIn['kind'] })}
                        >
                            {Object.entries(templateKinds).map(([kind, title]) => (
                                <option key={kind} value={kind}>{title}</option>
                            ))}
                        </select>
                    </label>
                    <NumberField
                        label="Ширина наклейки, мм"
                        value={draft.width_mm}
                        min={0.01}
                        max={200}
                        onChange={width_mm => updateDraft({ ...draft, width_mm })}
                    />
                    <NumberField
                        label="Высота наклейки, мм"
                        value={draft.height_mm}
                        min={0.01}
                        max={200}
                        onChange={height_mm => updateDraft({ ...draft, height_mm })}
                    />
                    <NumberField
                        label="Зазор, мм"
                        value={draft.gap_mm ?? 2}
                        min={0}
                        max={20}
                        onChange={gap_mm => updateDraft({ ...draft, gap_mm })}
                    />
                </div>
                <p className="template_hint">
                    Ширина и высота — размеры наклейки в макете. Если ширина больше высоты,
                    наклейка горизонтальная: при печати она автоматически поворачивается на 90°.
                    При сохранении с новым размером элементы пропорционально пересчитаются
                    под него — вручную двигать каждый не нужно.
                </p>

                {elements.map((element, i) => (
                    <fieldset key={i} className="template_fields">
                        <legend>Элемент {i + 1}</legend>
                        <div className="template_grid">
                            <label>Тип элемента
                                <select
                                    className="input"
                                    value={element.type}
                                    onChange={e => {
                                        const type = e.target.value as TemplateElement['type'];
                                        editElement(i, {
                                            type,
                                            field: type === 'field' ? element.field || defaultField : null,
                                            text: type === 'text' ? element.text : null
                                        });
                                    }}
                                >
                                    {Object.entries(elementTypes).map(([type, label]) => (
                                        <option key={type} value={type}>{label}</option>
                                    ))}
                                </select>
                            </label>

                            {element.type === 'field' && (
                                <label>Поле участника
                                    <select
                                        className="input"
                                        required
                                        value={element.field ?? ''}
                                        onChange={e => editElement(i, { field: e.target.value })}
                                    >
                                        <option value="">Выберите поле</option>
                                        {element.field && !participantFields.some(field => field.key === element.field) && (
                                            <option value={element.field}>{element.field}</option>
                                        )}
                                        {groupedFields.map(({ group, title, fields: groupFields }) => (
                                            <optgroup key={group} label={title}>
                                                {groupFields.map(field => (
                                                    <option key={field.key} value={field.key}>{field.label}</option>
                                                ))}
                                            </optgroup>
                                        ))}
                                    </select>
                                </label>
                            )}

                            {element.type === 'text' && (
                                <label>Надпись
                                    <input
                                        className="input"
                                        required
                                        maxLength={500}
                                        value={element.text ?? ''}
                                        onChange={e => editElement(i, { text: e.target.value })}
                                    />
                                </label>
                            )}

                            {geometry.map(([key, label, min]) => (
                                <NumberField
                                    key={key}
                                    label={label}
                                    value={element[key]}
                                    min={min}
                                    onChange={value => editElement(i, { [key]: value })}
                                />
                            ))}

                            {element.type !== 'qr' && element.type !== 'photo' && typography.map(([key, label, min, step]) => (
                                <NumberField
                                    key={key}
                                    label={label}
                                    value={element[key]}
                                    min={min}
                                    step={step}
                                    onChange={value => editElement(i, { [key]: value })}
                                />
                            ))}

                            {element.type !== 'qr' && element.type !== 'photo' && (
                                <label>Выравнивание
                                    <select
                                        className="input"
                                        value={element.align}
                                        onChange={e => editElement(i, { align: e.target.value as TemplateElement['align'] })}
                                    >
                                        <option value="left">Слева</option>
                                        <option value="center">По центру</option>
                                        <option value="right">Справа</option>
                                    </select>
                                </label>
                            )}
                        </div>
                        {element.type === 'photo' && (
                            <p className="template_hint">
                                Фото берётся из карточки участника или онлайн-записи и заполняет
                                рамку без искажения (лишнее обрезается по центру). Если фото нет,
                                место останется пустым.
                            </p>
                        )}

                        <div className="template_actions">
                            {element.type !== 'qr' && element.type !== 'photo' && (
                                <label className="template_checkbox">
                                    <input
                                        type="checkbox"
                                        checked={element.bold}
                                        onChange={e => editElement(i, { bold: e.target.checked })}
                                    />
                                    <span>Полужирный</span>
                                </label>
                            )}
                            <button
                                className="icon_btn"
                                type="button"
                                onClick={() => {
                                    const newElements = elements.filter((_, index) => index !== i);
                                    updateDraft({ ...draft, elements: newElements });
                                }}
                            >
                                Удалить элемент {i + 1}
                            </button>
                        </div>
                    </fieldset>
                ))}

                <div className="template_actions template_actions_bottom">
                    <button
                        className="btn btn_secondary"
                        type="button"
                        disabled={elements.length >= 50}
                        onClick={addElement}
                    >
                        Добавить элемент
                    </button>

                    <div className="template_actions_right">
                        {onDelete && initialData.id !== 0 && (
                            <button
                                className="btn btn_danger"
                                type="button"
                                onClick={onDelete}
                                disabled={busy}
                            >
                                Удалить шаблон
                            </button>
                        )}
                        <button
                            className="btn btn_primary"
                            type="submit"
                            disabled={!isDirty || busy}
                        >
                            Сохранить шаблон
                        </button>
                    </div>
                </div>
            </fieldset>
        </form>
    );
}
