import { useState } from 'react';
import { useAppDispatch } from '~/hooks/redux';
import type { PrinterAdminOut } from '~/models/api';
import type { Errors } from '~/models/Errors';
import { deletePrinter, fetchPrinters, issuePrinterCode, issuePrinterToken } from '~/store/reducers/SettingsSlice';
import { TerminalTokenModal } from './modals/TerminalTokenModal';
import { PairingCodeModal } from './modals/PairingCodeModal';

interface Props {
    printers: PrinterAdminOut[];
    onEdit: (printer: PrinterAdminOut) => void;
}

export function PrinterSettings({ printers, onEdit }: Props) {
    const dispatch = useAppDispatch();
    const [issuing, setIssuing] = useState(false);
    const [token, setToken] = useState<string | null>(null);
    const [pairingCode, setPairingCode] = useState<string | null>(null);
    const [error, setError] = useState('');

    const handleIssueToken = async (printer: PrinterAdminOut) => {
        if (issuing) return;
        if (!window.confirm(printer.token_set
            ? 'Заменить токен агента? Предыдущий токен перестанет работать.'
            : 'Выдать токен агенту выбранного принтера?')) return;

        setIssuing(true);
        setError('');

        try {
            const result = await dispatch(issuePrinterToken(printer.id)).unwrap();
            setToken(result.token);
            void dispatch(fetchPrinters());
        } catch (err) {
            const parsed = err as Errors;
            setError(parsed.message || 'Не удалось выдать токен');
        } finally {
            setIssuing(false);
        }
    };

    const handleIssueCode = async (printer: PrinterAdminOut) => {
        if (issuing) return;
        if (!window.confirm(
            'Выдать код подключения агента печати? Он показывается один раз и живёт 30 минут.')) return;

        setIssuing(true);
        setError('');

        try {
            const result = await dispatch(issuePrinterCode(printer.id)).unwrap();
            setPairingCode(result.code);
        } catch (err) {
            const parsed = err as Errors;
            setError(parsed.message || 'Не удалось выдать код');
        } finally {
            setIssuing(false);
        }
    };

    const handleDeletePrinter = (p: PrinterAdminOut) => {
        if (window.confirm(`Удалить принтер "${p.name}"?`)) {
            dispatch(deletePrinter(p.id)).unwrap().catch((err) => {
                alert(err?.message || 'Не удалось удалить принтер. Возможно, он привязан к терминалу.');
            });
        }
    };

    return (
        <section>
            <h2>Принтеры</h2>
            {error && <p role="alert" className="modal_error">{error}</p>}

            <div className="table_wrapper">
                <table className="table" aria-label="Принтеры">
                    <thead>
                        <tr>
                            <th>Название</th>
                            <th>Имя в Windows</th>
                            <th>Токен агента</th>
                            <th>Действия</th>
                        </tr>
                    </thead>
                    <tbody>
                        {printers.map(printer => (
                            <tr key={printer.id}>
                                <td>{printer.name}</td>
                                <td>{printer.windows_printer_name || '—'}</td>
                                <td>{printer.token_set ? 'Выдан' : 'Отсутствует'}</td>
                                <td>
                                    <div className="actions_cell">
                                        <button
                                            className="icon_btn"
                                            onClick={() => onEdit(printer)}
                                        >
                                            Изменить
                                        </button>
                                        <button
                                            className="icon_btn"
                                            disabled={issuing}
                                            onClick={() => handleIssueToken(printer)}
                                        >
                                            {printer.token_set ? 'Заменить токен' : 'Выдать токен'}
                                        </button>
                                        <button
                                            className="icon_btn"
                                            disabled={issuing}
                                            onClick={() => handleIssueCode(printer)}
                                        >
                                            Код агента
                                        </button>
                                        <button
                                            className="icon_btn icon_btn_danger"
                                            onClick={() => handleDeletePrinter(printer)}
                                        >
                                            Удалить
                                        </button>
                                    </div>
                                </td>
                            </tr>
                        ))}
                        {printers.length === 0 && (
                            <tr>
                                <td colSpan={4} className="table_empty">Принтеров пока нет</td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            {token && (
                <TerminalTokenModal
                    token={token}
                    title="Токен агента печати"
                    onClose={() => setToken(null)}
                />
            )}

            {pairingCode && (
                <PairingCodeModal
                    code={pairingCode}
                    title="Код подключения агента печати"
                    hint="Введите код в агенте печати на терминале: он обменяет код на токен и сохранит его сам. Код одноразовый, срок — 30 минут."
                    onClose={() => setPairingCode(null)}
                />
            )}
        </section>
    );
}