import { useState } from 'react';
import type { ChangeEvent, SubmitEvent } from 'react';
import { useAppDispatch } from '~/hooks/redux';
import { approvePairing } from '~/store/reducers/SettingsSlice';
import type { PrinterAdminOut, TerminalOut, TerminalPairingAdminOut } from '~/models/api';
import type { Errors } from '~/models/Errors';

interface PairingApproveModalProps {
    pairing: TerminalPairingAdminOut;
    printers: PrinterAdminOut[];
    terminals: TerminalOut[];
    onClose: () => void;
}

type PrinterMode = 'existing' | 'new' | 'none';

export const PairingApproveModal = ({ pairing, printers, terminals, onClose }: PairingApproveModalProps) => {
    const dispatch = useAppDispatch();
    
    const [name, setName] = useState(pairing.requested_name);
    const [terminalId, setTerminalId] = useState('');
    const [printerMode, setPrinterMode] = useState<PrinterMode>(
        printers.length ? 'existing' : 'new'
    );
    const [printerId, setPrinterId] = useState(printers[0] ? String(printers[0].id) : '');
    const [printerName, setPrinterName] = useState('');
    const [windowsPrinterName, setWindowsPrinterName] = useState('');
    
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const handleNameChange = (e: ChangeEvent<HTMLInputElement>) => setName(e.target.value);
    const handleTerminalChange = (e: ChangeEvent<HTMLSelectElement>) => setTerminalId(e.target.value);
    const handlePrinterChange = (e: ChangeEvent<HTMLSelectElement>) => setPrinterId(e.target.value);
    const handlePrinterNameChange = (e: ChangeEvent<HTMLInputElement>) => setPrinterName(e.target.value);
    const handleWindowsPrinterNameChange = (e: ChangeEvent<HTMLInputElement>) => setWindowsPrinterName(e.target.value);

    const handleSubmit = async (event: SubmitEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (saving) return;
        
        if (!name.trim()) {
            setError('Укажите название терминала');
            return;
        }
        if (printerMode === 'existing' && !printerId) {
            setError('Выберите принтер или создайте новый');
            return;
        }
        if (printerMode === 'new' && !printerName.trim()) {
            setError('Укажите название нового принтера');
            return;
        }

        setSaving(true);
        setError(null);

        try {
            await dispatch(approvePairing({
                pairingId: pairing.id,
                conferenceId: pairing.conference_id,
                data: {
                    name: name.trim(),
                    terminal_id: terminalId ? Number(terminalId) : null,
                    printer_id: printerMode === 'existing' ? Number(printerId) : null,
                    printer_name: printerMode === 'new' ? printerName.trim() : null,
                    windows_printer_name: printerMode === 'new'
                        ? (windowsPrinterName.trim() || null) : null,
                },
            })).unwrap();
            onClose();
        } catch (err) {
            const parsed = err as Errors;
            setError(parsed.message || 'Не удалось подтвердить заявку');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="add_user_modal_container" onClick={onClose}>
            <div className="add_user_modal add_user_modal_md" onClick={e => e.stopPropagation()}>
                <div className="add_user_modal_header">
                    <h2 className="add_user_modal_title">Подтвердить подключение</h2>
                    <button className="icon_btn" onClick={onClose}>✖</button>
                </div>

                <form onSubmit={handleSubmit} className="modal_form">
                    <p className="modal_hint">
                        Конференция: <strong>{pairing.conference_title}</strong>
                        {pairing.ip ? <> · IP {pairing.ip}</> : null}
                    </p>

                    <label className="modal_field">
                        <span>Название терминала</span>
                        <input 
                            className="modal_input" 
                            value={name} 
                            required
                            onChange={handleNameChange} 
                        />
                    </label>

                    <label className="modal_field">
                        <span>Переподключить существующий терминал (необязательно)</span>
                        <select 
                            className="modal_input" 
                            value={terminalId}
                            onChange={handleTerminalChange}
                        >
                            <option value="">Создать новый терминал</option>
                            {terminals.map(terminal => (
                                <option key={terminal.id} value={terminal.id}>
                                    {terminal.name}
                                    {terminal.conference_title ? ` · ${terminal.conference_title}` : ''}
                                </option>
                            ))}
                        </select>
                    </label>

                    <fieldset className="modal_fieldset">
                        <legend className="modal_legend">Принтер терминала</legend>
                        
                        <div className="modal_radio_group">
                            <label className="modal_radio_label">
                                <input 
                                    type="radio" 
                                    name="printer_mode" 
                                    checked={printerMode === 'existing'}
                                    onChange={() => setPrinterMode('existing')} 
                                />
                                Существующий
                            </label>
                            <label className="modal_radio_label">
                                <input 
                                    type="radio" 
                                    name="printer_mode" 
                                    checked={printerMode === 'new'}
                                    onChange={() => setPrinterMode('new')} 
                                />
                                Создать новый
                            </label>
                            <label className="modal_radio_label">
                                <input 
                                    type="radio" 
                                    name="printer_mode" 
                                    checked={printerMode === 'none'}
                                    onChange={() => setPrinterMode('none')} 
                                />
                                Без принтера
                            </label>
                        </div>

                        {printerMode === 'existing' && (
                            <select 
                                className="modal_input" 
                                value={printerId}
                                onChange={handlePrinterChange}
                            >
                                {printers.length === 0 && <option value="">Принтеров нет</option>}
                                {printers.map(printer => (
                                    <option key={printer.id} value={printer.id}>{printer.name}</option>
                                ))}
                            </select>
                        )}

                        {printerMode === 'new' && (
                            <div className="modal_stack">
                                <input 
                                    className="modal_input" 
                                    placeholder="Название принтера, например Принтер 1"
                                    value={printerName} 
                                    onChange={handlePrinterNameChange} 
                                />
                                <input 
                                    className="modal_input" 
                                    placeholder="Имя очереди Windows, например XP-360B"
                                    value={windowsPrinterName}
                                    onChange={handleWindowsPrinterNameChange} 
                                />
                            </div>
                        )}

                        {printerMode === 'none' && (
                            <p className="modal_hint">
                                Наклейки печатать некуда: принтер можно привязать позже в настройках.
                            </p>
                        )}
                    </fieldset>

                    {error && <div className="modal_error">{error}</div>}

                    <button type="submit" className="btn btn_primary" disabled={saving}>
                        {saving ? 'Подтверждение...' : 'Подтвердить'}
                    </button>
                </form>
            </div>
        </div>
    );
};