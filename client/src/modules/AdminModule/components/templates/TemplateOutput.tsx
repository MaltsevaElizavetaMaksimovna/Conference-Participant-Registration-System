import { useEffect, useState } from 'react';
import type { SubmitEvent } from 'react';
import { useAppDispatch, useAppSelector } from '~/hooks/redux';
import { fetchOverflow, testPrintTemplate } from '~/store/reducers/TemplateSlice';
import { fetchPrinters } from '~/store/reducers/AdminSlice';
import type { PrintJobOut, TemplateFieldOut, TemplateOut, TemplateTestPrintIn } from '~/models/api';
import { PreviewImage } from './PreviewImage';
import { TestPrintStatus } from './TestPrintStatus';

interface TemplateOutputProps {
    template: TemplateOut;
    fields: TemplateFieldOut[];
    blocked: boolean;
}

export function TemplateOutput({ template, fields, blocked }: TemplateOutputProps) {
    const dispatch = useAppDispatch();
    
    const { overflow, overflowStatus, overflowError, testPrintJobId } = useAppSelector(state => state.templateReducer);
    const printers = useAppSelector(state => state.adminReducer.printers);

    const [participantId, setParticipantId] = useState<number | null>(null);
    const fieldLabel = (key: string) => fields.find(field => field.key === key)?.label ?? key;

    const url = `/api/admin/conferences/${template.conference_id}/templates/${template.id}/preview.png?version=${template.version}${participantId ? `&participant_id=${participantId}` : ''}`;

    useEffect(() => {
        dispatch(fetchOverflow(template));
        if (printers.length === 0) {
            dispatch(fetchPrinters());
        }
    }, [dispatch, template, printers.length]);

    function handlePreview(event: SubmitEvent<HTMLFormElement>) {
        event.preventDefault();
        const value = new FormData(event.currentTarget).get('participant');
        setParticipantId(value ? Number(value) : null);
    }

    function handlePrint(event: SubmitEvent<HTMLFormElement>) {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const printerId = Number(data.get('printer'));
        
        if (!printerId || !window.confirm('Поставить пробную наклейку в очередь выбранного принтера?')) return;
        
        dispatch(testPrintTemplate({ 
            template, 
            data: { printer_id: printerId, participant_id: participantId } 
        }));
    }
    return (
        <section className="template_fields" aria-label="Предпросмотр и печать">
            <h2>Предпросмотр · {template.width_mm} × {template.height_mm} мм · версия {template.version}</h2>
            {template.width_mm > template.height_mm && (
                <p className="template_hint">
                    Горизонтальный макет при печати автоматически поворачивается на 90°
                    и печатается в ориентации {template.height_mm} × {template.width_mm} мм
                    (ширина × высота).
                </p>
            )}
            
            <form onSubmit={handlePreview} className="template_actions">
                <label>ID участника для образца
                    <input 
                        name="participant" 
                        className="input" 
                        type="number" 
                        min="1" 
                        step="1"
                        max={Number.MAX_SAFE_INTEGER}
                    />
                </label>
                <button className="btn btn_secondary" type="submit">Обновить предпросмотр</button>
            </form>

            <PreviewImage key={url} url={url} />

            <h3>Переполнение</h3>
            {overflowError && <p role="alert">{overflowError.message}</p>}
            {overflowStatus === 'loading' && <p role="status">Проверяем размеры полей…</p>}
            {overflowStatus === 'success' && overflow.length === 0 && <p>Данные участников помещаются.</p>}
            
            {overflow.length > 0 && (
                <ul className="template_overflow">
                    {overflow.map(item => (
                        <li key={`${item.participant_id}-${item.field}`}>
                            <button 
                                type="button" 
                                className="icon_btn" 
                                onClick={() => setParticipantId(item.participant_id)}
                            >
                                {item.full_name}
                            </button> {fieldLabel(item.field)} — {item.value}
                        </li>
                    ))}
                </ul>
            )}

            <form onSubmit={handlePrint} className="template_actions">
                <label>Принтер для пробы
                    <select 
                        className="input" 
                        name="printer" 
                        defaultValue="" 
                        required 
                        disabled={blocked}
                    >
                        <option value="">Выберите принтер</option>
                        {printers.map(printer => (
                            <option key={printer.id} value={printer.id}>{printer.name}</option>
                        ))}
                    </select>
                </label>
                <button 
                    className="btn btn_secondary" 
                    type="submit" 
                    disabled={blocked || !printers.length}
                >
                    Пробная печать
                </button>
            </form>

            {testPrintJobId !== null && (
                <TestPrintStatus key={testPrintJobId} jobId={testPrintJobId} />
            )}
        </section>
    );
}
