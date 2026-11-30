import React, {useState} from 'react';
import {useAppDispatch} from '~/hooks/redux';
import {approvePairing} from '~/store/reducers/SettingsSlice';
import type {PrinterAdminOut, TerminalOut, TerminalPairingAdminOut} from '~/models/api';

interface Props {
    pairing: TerminalPairingAdminOut;
    printers: PrinterAdminOut[];
    terminals: TerminalOut[];
    onClose: () => void;
}

export const PairingApproveModal = ({pairing, printers, terminals, onClose}: Props) => {
    const dispatch = useAppDispatch();
    const [name, setName] = useState(pairing.requested_name);
    const [terminalId, setTerminalId] = useState('');
    const [printerMode, setPrinterMode] = useState<'existing' | 'new' | 'none'>(
        printers.length ? 'existing' : 'new');
    const [printerId, setPrinterId] = useState(printers[0] ? String(printers[0].id) : '');
    const [printerName, setPrinterName] = useState('');
    const [windowsPrinterName, setWindowsPrinterName] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const handleSubmit = async (event: React.SubmitEvent) => {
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
        } catch (err: any) {
            setError(err?.message || 'Не удалось подтвердить заявку');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="add_user_modal_container" onClick={onClose}>
            <div className="add_user_modal" onClick={e => e.stopPropagation()} style={{maxWidth: '560px'}}>
                <div className="add_user_modal_header">
                    <h2 className="add_user_modal_title">Подтвердить подключение</h2>
                    <button className="icon_btn" onClick={onClose}>✖</button>
                </div>

                <form onSubmit={handleSubmit}
                      style={{padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px'}}>
                    <p style={{fontSize: '14px', color: 'var(--tpu-gray-text)', margin: 0}}>
                        Конференция: <strong>{pairing.conference_title}</strong>
                        {pairing.ip ? <> · IP {pairing.ip}</> : null}
                    </p>

                    <label style={{fontSize: '13px', color: 'var(--tpu-gray-text)'}}>
                        Название терминала
                        <input className="modal_input" value={name} required
                               onChange={e => setName(e.target.value)}/>
                    </label>

                    <label style={{fontSize: '13px', color: 'var(--tpu-gray-text)'}}>
                        Переподключить существующий терминал (необязательно)
                        <select className="modal_input" value={terminalId}
                                onChange={e => setTerminalId(e.target.value)}>
                            <option value="">Создать новый терминал</option>
                            {terminals.map(terminal => (
                                <option key={terminal.id} value={terminal.id}>
                                    {terminal.name}{terminal.conference_title ? ` · ${terminal.conference_title}` : ''}
                                </option>
                            ))}
                        </select>
                    </label>

                    <fieldset style={{border: '1px solid var(--tpu-border)', borderRadius: '6px', padding: '12px'}}>
                        <legend style={{fontSize: '13px', color: 'var(--tpu-gray-text)', padding: '0 4px'}}>
                            Принтер терминала
                        </legend>
                        <div style={{display: 'flex', gap: '16px', marginBottom: '12px', flexWrap: 'wrap'}}>
                            <label style={{display: 'flex', gap: '6px', alignItems: 'center', fontSize: '14px'}}>
                                <input type="radio" name="printer_mode" checked={printerMode === 'existing'}
                                       onChange={() => setPrinterMode('existing')}/>
                                Существующий
                            </label>
                            <label style={{display: 'flex', gap: '6px', alignItems: 'center', fontSize: '14px'}}>
                                <input type="radio" name="printer_mode" checked={printerMode === 'new'}
                                       onChange={() => setPrinterMode('new')}/>
                                Создать новый
                            </label>
                            <label style={{display: 'flex', gap: '6px', alignItems: 'center', fontSize: '14px'}}>
                                <input type="radio" name="printer_mode" checked={printerMode === 'none'}
                                       onChange={() => setPrinterMode('none')}/>
                                Без принтера
                            </label>
                        </div>

                        {printerMode === 'existing' && (
                            <select className="modal_input" aria-label="Принтер" value={printerId}
                                    onChange={e => setPrinterId(e.target.value)}>
                                {printers.length === 0 && <option value="">Принтеров нет</option>}
                                {printers.map(printer => (
                                    <option key={printer.id} value={printer.id}>{printer.name}</option>
                                ))}
                            </select>
                        )}

                        {printerMode === 'new' && (
                            <div style={{display: 'flex', flexDirection: 'column', gap: '8px'}}>
                                <input className="modal_input" placeholder="Название принтера, например Принтер 1"
                                       value={printerName} onChange={e => setPrinterName(e.target.value)}/>
                                <input className="modal_input" placeholder="Имя очереди Windows, например XP-360B"
                                       value={windowsPrinterName}
                                       onChange={e => setWindowsPrinterName(e.target.value)}/>
                            </div>
                        )}

                        {printerMode === 'none' && (
                            <p style={{fontSize: '13px', color: 'var(--tpu-gray-text)', margin: 0}}>
                                Наклейки печатать некуда: принтер можно привязать позже в настройках.
                            </p>
                        )}
                    </fieldset>

                    {error && <div style={{color: 'var(--danger)', fontSize: '14px'}}>{error}</div>}

                    <button type="submit" className="btn btn_primary" disabled={saving}>
                        {saving ? 'Подтверждение...' : 'Подтвердить'}
                    </button>
                </form>
            </div>
        </div>
    );
};
