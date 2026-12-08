import { useState } from 'react';
import type { ChangeEvent, SubmitEvent } from 'react';
import { useAppDispatch } from '~/hooks/redux';
import { createPrinter, fetchPrinters } from '~/store/reducers/SettingsSlice';
import type { PrinterAdminOut } from '~/models/api';
import type { Errors } from '~/models/Errors';
import { AdminService } from '~/services/AdminService';
import { parseError } from '~/utils/ParseError';

const printerFields = [
    ['dpi', 'Разрешение, DPI', 100, 1200, 1],
    ['density', 'Плотность', 0, 15, 1],
    ['speed', 'Скорость', 1, 6, 1],
    ['offset_x_mm', 'Сдвиг по X, мм', -50, 50, 0.01],
    ['offset_y_mm', 'Сдвиг по Y, мм', -50, 50, 0.01],
] as const;

interface Props {
    onClose: () => void;
    printer?: PrinterAdminOut;
}

export const CreatePrinterModal = ({ onClose, printer }: Props) => {
    const dispatch = useAppDispatch();

    const [formData, setFormData] = useState({
        name: printer?.name ?? '',
        windows_printer_name: printer?.windows_printer_name ?? '',
        dpi: printer?.dpi ?? 203,
        density: printer?.density ?? 10,
        speed: printer?.speed ?? 3,
        offset_x_mm: printer?.offset_x_mm ?? 0,
        offset_y_mm: printer?.offset_y_mm ?? 0,
    });

    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
        const { name, value, type } = e.target;
        setFormData(prev => ({
            ...prev,
            [name]: type === 'number' ? e.target.valueAsNumber : value,
        }));
    };

    const handleSubmit = async (e: SubmitEvent<HTMLFormElement>) => {
        e.preventDefault();
        if (saving) return;

        if (!formData.name.trim()) {
            setError('Название принтера обязательно');
            return;
        }

        setSaving(true);
        setError(null);

        const input = {
            ...formData,
            windows_printer_name: formData.windows_printer_name.trim() || null,
        };

        try {
            if (printer) {
                await AdminService.updatePrinter(printer.id, input);
                void dispatch(fetchPrinters());
            } else {
                await dispatch(createPrinter(input)).unwrap();
            }
            onClose();
        } catch (err) {
            setError(printer ? parseError(err).message : (err as Errors)?.message || 'Не удалось добавить принтер');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="add_user_modal_container" onClick={onClose}>
            <div className="add_user_modal" onClick={e => e.stopPropagation()}>
                <div className="add_user_modal_header">
                    <h2 className="add_user_modal_title">
                        {printer ? 'Изменить принтер' : 'Добавить принтер'}
                    </h2>
                    <button className="icon_btn" onClick={onClose}>✖</button>
                </div>

                <form onSubmit={handleSubmit} className="modal_form">
                    <input
                        name="name"
                        className="modal_input"
                        placeholder="Название принтера (например, Принтер 1) *"
                        value={formData.name}
                        onChange={handleChange}
                        required
                    />

                    <input
                        name="windows_printer_name"
                        className="modal_input"
                        placeholder="Имя в Windows (например, XP-360B)"
                        value={formData.windows_printer_name}
                        onChange={handleChange}
                    />

                    <div className="modal_grid">
                        {printerFields.map(([key, label, min, max, step]) => (
                            <label key={key} className="modal_field">
                                <span>{label}</span>
                                <input
                                    name={key}
                                    className="modal_input"
                                    type="number"
                                    required
                                    min={min}
                                    max={max}
                                    step={step}
                                    value={Number.isFinite(formData[key]) ? formData[key] : ''}
                                    onChange={handleChange}
                                />
                            </label>
                        ))}
                    </div>

                    {error && <div className="modal_error">{error}</div>}

                    <button type="submit" className="btn btn_primary modal_submit" disabled={saving}>
                        {printer ? 'Сохранить' : 'Добавить принтер'}
                    </button>
                </form>
            </div>
        </div>
    );
};