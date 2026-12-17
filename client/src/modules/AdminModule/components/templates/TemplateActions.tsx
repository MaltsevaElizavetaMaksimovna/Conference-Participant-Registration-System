import type {SubmitEvent} from 'react';
import type {ConferenceOut, ResizeIn, TemplateOut} from '~/models/api';

interface TemplateActionsProps {
    template: TemplateOut;
    targets: ConferenceOut[];
    blocked: boolean;
    bound: boolean;
    onCopy: (targetId: number) => void;
    onResize: (size: ResizeIn) => void;
    onBind: () => void;
}

export function TemplateActions({template, targets, blocked, bound, onCopy, onResize, onBind}: TemplateActionsProps) {
    function handleResize(event: SubmitEvent<HTMLFormElement>) {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const width_mm = Number(values.get('width'));
        const height_mm = Number(values.get('height'));
        
        if (width_mm > 0 && height_mm > 0) {
            onResize({width_mm, height_mm});
        }
    }

    function handleCopy(event: SubmitEvent<HTMLFormElement>) {
        event.preventDefault();
        const targetId = Number(new FormData(event.currentTarget).get('conference'));
        
        if (targets.some(target => target.id === targetId)) {
            onCopy(targetId);
        }
    }

    return (
        <section className="template_fields" aria-label="Действия с сохранённым шаблоном">
            <div className="template_actions">
                <button 
                    className="btn btn_secondary" 
                    type="button" 
                    disabled={blocked} 
                    onClick={onBind}
                >
                    {bound ? 'Снять назначение' : 'Назначить конференции'}
                </button>
                {bound && <span className="badge badge_success">Используется для печати</span>}
            </div>
            
            <form className="template_actions" onSubmit={handleCopy}>
                <label>
                    Конференция для копии
                    <select 
                        className="input" 
                        name="conference" 
                        defaultValue="" 
                        required
                        disabled={blocked || !targets.length}
                    >
                        <option value="">Выберите конференцию</option>
                        {targets.map(target => (
                            <option key={target.id} value={target.id}>
                                {target.title}
                            </option>
                        ))}
                    </select>
                </label>
                <button 
                    className="btn btn_secondary" 
                    type="submit" 
                    disabled={blocked || !targets.length}
                >
                    Копировать
                </button>
            </form>
            
            <form className="template_actions" key={template.version} onSubmit={handleResize}>
                <label>
                    Ширина наклейки, мм
                    <input 
                        className="input" 
                        name="width" 
                        type="number" 
                        required
                        min="0.01" 
                        max="200" 
                        step="0.01" 
                        defaultValue={template.width_mm} 
                        disabled={blocked}
                    />
                </label>
                <label>
                    Высота наклейки, мм
                    <input 
                        className="input" 
                        name="height" 
                        type="number" 
                        required
                        min="0.01" 
                        max="200" 
                        step="0.01" 
                        defaultValue={template.height_mm} 
                        disabled={blocked}
                    />
                </label>
                <button 
                    className="btn btn_secondary" 
                    type="submit" 
                    disabled={blocked}
                >
                    Масштабировать
                </button>
            </form>
        </section>
    );
}
