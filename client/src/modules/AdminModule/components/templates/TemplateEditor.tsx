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
import type { TemplateIn, ResizeIn, TemplateOut } from '~/models/api';

const settings = '/admin/settings';
const bindingForKind = {
    front: 'front_template_id', back: 'back_template_id',
    changed: 'changed_template_id', changed_back: 'changed_back_template_id',
} as const;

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

    const newTemplate: TemplateOut = {
        id: 0,
        conference_id: conferenceId,
        name: '',
        kind: 'front',
        width_mm: 60,
        height_mm: 40,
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
    };

    const handleSave = (draft: TemplateIn) => {
        const isNew = selected?.id === 0;
        dispatch(saveTemplate({
            conferenceId,
            template: isNew ? null : selected,
            data: draft
        }))
            .unwrap()
            .then(() => setIsDirty(false))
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

    const bound = !!(selected && selected.id !== 0 && conference?.[bindingForKind[selected.kind]] === selected.id);
    const blocked = actionStatus === 'loading';

    if (listStatus === 'loading') return <p role="status">Загрузка шаблонов…</p>;
    if (listStatus === 'error') return <p role="alert">{listError?.message || 'Ошибка загрузки'}</p>;

    return (
        <main className="admin_main template_editor">
            <Link to={settings}>К списку конференций</Link>
            <h1>Шаблоны наклеек</h1>
            {conference && <p>{conference.title}</p>}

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
            </div>

            {actionError && <div role="alert" className="template_error">{actionError.message}</div>}
            {notice && <p role="status" className="template_notice">{notice}</p>}

            {selected && (
                <div className="template_columns" key={`editor-${selected.id}`}>
                    <div>
                        <TemplateForm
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
                            blocked={blocked || isDirty}
                        />
                    )}
                </div>
            )}
        </main>
    );
}