import { useState } from 'react';
import type { ChangeEvent, SubmitEvent } from 'react';
import { useAppDispatch, useAppSelector } from '~/hooks/redux';
import { createTerminal, fetchTerminals } from '~/store/reducers/SettingsSlice';
import type { TerminalOut } from '~/models/api';
import type { Errors } from '~/models/Errors';
import { AdminService } from '~/services/AdminService';
import { parseError } from '~/utils/ParseError';

interface Props {
    onClose: () => void;
    terminal?: TerminalOut;
}

export const CreateTerminalModal = ({ onClose, terminal }: Props) => {
    const dispatch = useAppDispatch();
    const printers = useAppSelector(state => state.settingsReducer.printers);
    const conferences = useAppSelector(state => state.conferenceReducer.staffList);
    const currentId = useAppSelector(state => state.conferenceReducer.currentId);

    const [formData, setFormData] = useState({
        name: terminal?.name ?? '',
        conference_id: terminal?.conference_id?.toString() ?? '',
        printer_id: terminal?.printer_id?.toString() ?? '',
        enabled: terminal?.enabled ?? true,
    });
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const handleChange = (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value, type, checked } = e.target as HTMLInputElement;
        setFormData(prev => ({
            ...prev,
            [name]: type === 'checkbox' ? checked : value,
        }));
    };

    const handleSubmit = async (e: SubmitEvent<HTMLFormElement>) => {
        e.preventDefault();
        if (saving) return;

        if (!formData.name.trim()) {
            setError('Название терминала обязательно');
            return;
        }

        setSaving(true);
        setError(null);

        const input = {
            name: formData.name.trim(),
            conference_id: formData.conference_id ? Number(formData.conference_id) : null,
            printer_id: formData.printer_id ? Number(formData.printer_id) : null,
            enabled: formData.enabled,
        };

        try {
            if (terminal) {
                await AdminService.updateTerminal(terminal.id, input);
                void dispatch(fetchTerminals());
            } else {
                await dispatch(createTerminal(input)).unwrap();
            }
            onClose();
        } catch (err) {
            setError(terminal ? parseError(err).message : (err as Errors)?.message || 'Не удалось добавить терминал');
        } finally {
            setSaving(false);
        }
    };
    console.log(formData.conference_id)

    return (
        <div className="add_user_modal_container" onClick={onClose}>
            <div className="add_user_modal" onClick={e => e.stopPropagation()}>
                <div className="add_user_modal_header">
                    <h2 className="add_user_modal_title">
                        {terminal ? 'Изменить терминал' : 'Добавить терминал'}
                    </h2>
                    <button className="icon_btn" onClick={onClose}>✖</button>
                </div>

                <form onSubmit={handleSubmit} className="modal_form">
                    <input
                        name="name"
                        className="modal_input"
                        placeholder="Название (например, Терминал 1) *"
                        value={formData.name}
                        onChange={handleChange}
                        required
                    />

                    <label className="modal_field">
                        <span>Конференция терминала</span>
                        <select
                            name="conference_id"
                            className="modal_input"
                            value={formData.conference_id}
                            onChange={handleChange}
                        >
                            <option value="">-- Не привязан --</option>
                            {conferences.map(conference => (
                                <option key={conference.id} value={conference.id}>
                                    {conference.title}
                                </option>
                            ))}
                        </select>
                    </label>

                    <label className="modal_field">
                        <span>Привязанный принтер</span>
                        <select
                            name="printer_id"
                            className="modal_input"
                            value={formData.printer_id}
                            onChange={handleChange}
                        >
                            <option value="">-- Не привязан --</option>
                            {terminal?.printer_id && !printers.some(printer => printer.id === terminal.printer_id) && (
                                <option value={terminal.printer_id}>
                                    Текущий принтер №{terminal.printer_id}
                                </option>
                            )}
                            {printers.map(p => (
                                <option key={p.id} value={p.id}>{p.name} ({p.status})</option>
                            ))}
                        </select>
                    </label>

                    <label className="modal_checkbox">
                        <input
                            type="checkbox"
                            name="enabled"
                            checked={formData.enabled}
                            onChange={handleChange}
                        />
                        Терминал включен (принимает коды)
                    </label>

                    {error && <div className="modal_error">{error}</div>}

                    <button type="submit" className="btn btn_primary modal_submit" disabled={saving}>
                        {terminal ? 'Сохранить' : 'Добавить'}
                    </button>
                </form>
            </div>
        </div>
    );
};