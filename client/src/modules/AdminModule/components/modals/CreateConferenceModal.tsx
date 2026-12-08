import { useState } from 'react';
import type { ChangeEvent, SubmitEvent } from 'react';
import { useAppDispatch } from '~/hooks/redux';
import { createConference, fetchConferences, updateConference } from '~/store/reducers/ConferenceSlice';
import type { ConferenceIn, ConferenceOut } from '~/models/api';
import type { Errors } from '~/models/Errors';

interface Props {
    onClose: () => void;
    conference?: ConferenceOut;
}

export const CreateConferenceModal = ({ onClose, conference }: Props) => {
    const dispatch = useAppDispatch();
    
    const [formData, setFormData] = useState<ConferenceIn>({
        title: conference?.title ?? '',
        date_from: conference?.date_from ?? '',
        date_to: conference?.date_to ?? '',
        time_from: conference?.time_from?.slice(0, 5) ?? '',
        time_to: conference?.time_to?.slice(0, 5) ?? '',
        venue: conference?.venue ?? '',
        badge_type: conference?.badge_type ?? 'single',
        invite_id_regex: conference?.invite_id_regex,
        front_template_id: conference?.front_template_id,
        back_template_id: conference?.back_template_id,
        changed_template_id: conference?.changed_template_id,
        changed_back_template_id: conference?.changed_back_template_id,
    });

    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const handleChange = (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    const handleSubmit = async (e: SubmitEvent<HTMLFormElement>) => {
        e.preventDefault();
        if (saving) return;

        if (!formData.title.trim() || !formData.date_from || !formData.date_to) {
            setError('Заполните все обязательные поля');
            return;
        }
        
        const timeFrom = formData.time_from?.trim() || null;
        const timeTo = formData.time_to?.trim() || null;
        
        if ((timeFrom === null) !== (timeTo === null)) {
            setError('Укажите и время начала, и время окончания (или ни одного)');
            return;
        }
        
        if (timeFrom && timeTo && formData.date_from === formData.date_to && timeTo < timeFrom) {
            setError('Время окончания раньше времени начала');
            return;
        }
        
        if (formData.date_to < formData.date_from) {
            setError('Дата окончания раньше даты начала');
            return;
        }

        const payload: ConferenceIn = {
            ...formData,
            time_from: timeFrom,
            time_to: timeTo,
            venue: formData.venue?.trim() || null,
        };

        setSaving(true);
        setError(null);

        try {
            if (conference) {
                await dispatch(updateConference({ id: conference.id, data: payload })).unwrap();
            } else {
                await dispatch(createConference(payload)).unwrap();
            }
            dispatch(fetchConferences({ limit: 100, offset: 0 }));
            onClose();
        } catch (err) {
            const parsed = err as Errors;
            setError(parsed.message || 'Не удалось сохранить конференцию');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="add_user_modal_container" onClick={onClose}>
            <div className="add_user_modal" onClick={e => e.stopPropagation()}>
                <div className="add_user_modal_header">
                    <h2 className="add_user_modal_title">
                        {conference ? 'Изменить конференцию' : 'Создать конференцию'}
                    </h2>
                    <button className="icon_btn" onClick={onClose}>✖</button>
                </div>

                <form onSubmit={handleSubmit} className="modal_form">
                    <input
                        name="title"
                        className="modal_input"
                        placeholder="Название конференции *"
                        value={formData.title}
                        onChange={handleChange}
                        required
                    />

                    <div className="modal_row">
                        <label className="modal_field">
                            <span>Дата начала *</span>
                            <input
                                type="date"
                                name="date_from"
                                className="modal_input"
                                value={formData.date_from}
                                onChange={handleChange}
                                required
                            />
                        </label>
                        <label className="modal_field">
                            <span>Дата окончания *</span>
                            <input
                                type="date"
                                name="date_to"
                                className="modal_input"
                                value={formData.date_to}
                                onChange={handleChange}
                                required
                            />
                        </label>
                    </div>

                    <div className="modal_row">
                        <label className="modal_field">
                            <span>Время начала</span>
                            <input
                                type="time"
                                name="time_from"
                                className="modal_input"
                                value={formData.time_from ?? ''}
                                onChange={handleChange}
                            />
                        </label>
                        <label className="modal_field">
                            <span>Время окончания</span>
                            <input
                                type="time"
                                name="time_to"
                                className="modal_input"
                                value={formData.time_to ?? ''}
                                onChange={handleChange}
                            />
                        </label>
                    </div>

                    <label className="modal_field">
                        <span>Место проведения</span>
                        <input
                            name="venue"
                            className="modal_input"
                            placeholder="Корпус, аудитория, адрес"
                            value={formData.venue ?? ''}
                            onChange={handleChange}
                        />
                    </label>

                    <label className="modal_field">
                        <span>Тип бейджа</span>
                        <select
                            name="badge_type"
                            className="modal_input"
                            value={formData.badge_type}
                            onChange={handleChange}
                        >
                            <option value="single">Односторонний</option>
                            <option value="double">Двусторонний</option>
                            <option value="none">Без бейджа</option>
                        </select>
                    </label>

                    {error && <div className="modal_error">{error}</div>}

                    <button type="submit" className="btn btn_primary modal_submit" disabled={saving}>
                        {conference ? 'Сохранить' : 'Создать'}
                    </button>
                </form>
            </div>
        </div>
    );
};