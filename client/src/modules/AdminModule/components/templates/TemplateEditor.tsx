import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useAppDispatch, useAppSelector } from '~/hooks/redux';
import {
    fetchTemplates, fetchTemplateFields, fetchTargets,
    saveTemplate, copyTemplate, resizeTemplate, bindTemplate,
    selectTemplate,
    deleteTemplate,
    clearSelected,
} from '~/store/reducers/TemplateSlice';
import { fetchConferenceByID } from '~/store/reducers/ConferenceSlice';
import { TemplateActions } from './TemplateActions';
import { TemplateForm, templateKinds } from './TemplateForm';
import { TemplateOutput } from './TemplateOutput';
import { TemplatePhotocraft } from './TemplatePhotocraft';
import { formatConference } from '~/utils/formatConference';
import { resizeTemplateDraft } from '~/utils/resizeTemplateDraft';
import type { TemplateIn, ResizeIn, TemplateOut, TemplateElement } from '~/models/api';

const settings = '/admin/settings';
const bindingForKind = {
    front: 'front_template_id', back: 'back_template_id',
    changed: 'changed_template_id', changed_back: 'changed_back_template_id',
} as const;

const EXAMPLE_ELEMENTS: TemplateElement[] = [
    {
        type: 'field', field: 'full_name', x_mm: 3, y_mm: 4, w_mm: 52, h_mm: 22,
        font_size: 16, min_font_size: 9, max_lines: 3, align: 'center', bold: true,
    },
    {
        type: 'field', field: 'organization', x_mm: 3, y_mm: 27, w_mm: 52, h_mm: 13,
        font_size: 11, min_font_size: 7, max_lines: 3, align: 'left', bold: false,
    },
    {
        type: 'photo', field: null, text: null, x_mm: 4, y_mm: 42, w_mm: 30, h_mm: 36,
        font_size: 14, min_font_size: 8, max_lines: 1, align: 'left', bold: false,
    },
    {
        type: 'qr', field: null, text: null, x_mm: 37, y_mm: 42, w_mm: 18, h_mm: 18,
        font_size: 14, min_font_size: 8, max_lines: 1, align: 'left', bold: false,
    },
];

export function TemplateEditor({ conferenceId }: { conferenceId: number }) {
    const dispatch = useAppDispatch();

    const {
        templates, fields, targets, selected,
        listStatus, listError, actionStatus, actionError, notice,
    } = useAppSelector(state => state.templateReducer);

    const conference = useAppSelector(state =>
        state.conferenceReducer.selected?.id === conferenceId
            ? state.conferenceReducer.selected
            : state.conferenceReducer.list.find(c => c.id === conferenceId)
    );

    const [isDirty, setIsDirty] = useState(false);
    const [editorRevision, setEditorRevision] = useState(0);

    const newTemplate: TemplateOut = {
        id: 0,
        conference_id: conferenceId,
        name: '',
        kind: 'front',
        width_mm: 58,
        height_mm: 80,
        gap_mm: 2,
        version: 1,
        updated_at: new Date().toISOString(),
        elements: [],
        warnings: [],
    };

    useEffect(() => {
        dispatch(clearSelected())
        dispatch(fetchConferenceByID(conferenceId));
        dispatch(fetchTemplates(conferenceId));
        dispatch(fetchTemplateFields(conferenceId));
        dispatch(fetchTargets(conferenceId));
    }, [conferenceId, dispatch]);

    const open = (templateId: number | null) => {
        if (isDirty && !window.confirm('Отменить несохранённые изменения шаблона?')) return;
        const template = templateId ? templates.find(t => t.id === templateId) ?? null : newTemplate;
        dispatch(selectTemplate(template));
        setIsDirty(false);
        setEditorRevision(value => value + 1);
    };

    const openExample = () => {
        if (isDirty && !window.confirm('Отменить несохранённые изменения шаблона?')) return;
        const example: TemplateOut = {
            ...newTemplate,
            name: 'Пример: лицевая сторона',
            kind: 'front',
            elements: EXAMPLE_ELEMENTS,
        };
        dispatch(selectTemplate(example));
        setIsDirty(true);
        setEditorRevision(value => value + 1);
    };

    const handleSave = (draft: TemplateIn) => {
        const isNew = selected?.id === 0;
        // Если в форме поменяли размер наклейки, элементы пересчитываются под него.
        // Раньше старые координаты выходили за новые границы и сохранение отклонялось.
        const data = selected
            && (selected.width_mm !== draft.width_mm || selected.height_mm !== draft.height_mm)
            ? resizeTemplateDraft(draft, selected.width_mm, selected.height_mm)
            : draft;
        dispatch(saveTemplate({
            conferenceId,
            template: isNew ? null : selected,
            data
        }))
            .unwrap()
            .then(() => {
                setIsDirty(false);
                setEditorRevision(value => value + 1);
            })
            .catch(() => { });
    };

    const handleCopy = (targetId: number) => {
        if (selected && selected.id !== 0) dispatch(copyTemplate({ template: selected, targetId }));
    };

    const handleResize = (size: ResizeIn) => {
        if (selected && selected.id !== 0) dispatch(resizeTemplate({ template: selected, size }));
    };

    const handleDelete = () => {
        if (!selected || selected.id === 0) return;
        if (window.confirm('Удалить этот шаблон? Это действие нельзя отменить.')) {
            dispatch(deleteTemplate({ conferenceId, templateId: selected.id }))
                .unwrap()
                .catch(() => { });
        }
    };

    const handleBind = () => {
        if (!selected || selected.id === 0) return;
        const key = bindingForKind[selected.kind];
        const isAssign = conference?.[key] !== selected.id;

        dispatch(bindTemplate({ conferenceId, templateId: selected.id, kind: selected.kind, isAssign }))
            .unwrap()
            .then(() => {
                dispatch(fetchConferenceByID(conferenceId));
            });
    };

    const handlePhotocraftApplied = () => {
        setIsDirty(false);
        setEditorRevision(value => value + 1);
    };

    const bound = !!(selected && selected.id !== 0 && conference?.[bindingForKind[selected.kind]] === selected.id);
    const blocked = actionStatus === 'loading';
    const conferenceMeta = conference ? formatConference(conference) : '';

    if (listStatus === 'loading') return <p role="status">Загрузка шаблонов…</p>;
    if (listStatus === 'error') return <p role="alert">{listError?.message || 'Ошибка загрузки'}</p>;

    return (
        <main className="admin_main template_editor">
            <Link to={settings}>← К настройкам системы</Link>
            <div className="template_heading">
                <h1>Настройка шаблонов наклеек</h1>
                {conference && (
                    <div className="template_conference" aria-label="Конференция">
                        <p className="template_conference_title">{conference.title}</p>
                        {conferenceMeta && conferenceMeta !== conference.title && (
                            <p className="template_conference_meta">{conferenceMeta}</p>
                        )}
                    </div>
                )}
            </div>

            <div className="template_actions">
                <label>
                    <span>Сохранённый шаблон</span> 
                    <select
                        className="input"
                        value={selected?.id || ''}
                        disabled={blocked}
                        onChange={e => open(e.target.value ? Number(e.target.value) : null)}
                    >
                        <option value="" disabled>Выберите шаблон</option>
                        {templates.map(item => (
                            <option key={item.id} value={item.id}>
                                {item.name} · {templateKinds[item.kind]}
                            </option>
                        ))}
                    </select>
                </label>
                <button className="btn btn_secondary new_template" disabled={blocked} onClick={() => open(null)}>
                    Новый шаблон
                </button>
                <button className="btn btn_secondary example_template" disabled={blocked} onClick={openExample}>
                    Пример шаблона
                </button>
            </div>
            {selected?.id === 0 && (
                <p className="template_hint">
                    Пример шаблона — готовая заготовка 58×80 мм с ФИО в три строки,
                    организацией, местом под фото и QR-кодом. Её можно изменить перед
                    сохранением.
                </p>
            )}

            {actionError && <div role="alert" className="template_error">{actionError.message}</div>}
            {notice && <p role="status" className="template_notice">{notice}</p>}

            {selected && selected.id !== 0 && (
                <TemplatePhotocraft
                    template={selected}
                    isDirty={isDirty}
                    onApplied={handlePhotocraftApplied}
                />
            )}

            {selected && (
                <div className="template_columns" key={`editor-${selected.id}`}>
                    <div>
                        <TemplateForm
                            key={`form-${editorRevision}`}
                            initialData={selected}
                            fields={fields}
                            busy={blocked}
                            bound={bound}
                            isDirty={isDirty}
                            onDirtyChange={setIsDirty}
                            onSave={handleSave}
                            onDelete={handleDelete}
                        />

                        {selected.id !== 0 && !!selected.warnings?.length && (
                            <ul className="template_warnings" aria-label="Предупреждения">
                                {selected.warnings.map(w => <li key={w.element}>{w.message}</li>)}
                            </ul>
                        )}

                        {selected.id !== 0 && (
                            <TemplateActions
                                template={selected}
                                targets={targets}
                                blocked={blocked || isDirty}
                                bound={bound}
                                onBind={handleBind}
                                onCopy={handleCopy}
                                onResize={handleResize}
                            />
                        )}
                    </div>

                    {selected.id !== 0 && (
                        <TemplateOutput
                            template={selected}
                            fields={fields}
                            blocked={blocked || isDirty}
                        />
                    )}
                </div>
            )}
        </main>
    );
}
