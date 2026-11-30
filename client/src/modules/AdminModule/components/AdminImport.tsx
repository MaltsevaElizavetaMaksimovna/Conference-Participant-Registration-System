import { useState, useEffect } from 'react';
import { useAppDispatch, useAppSelector } from '~/hooks/redux';
import {ImportService} from '~/services/ImportService';
import {parseError} from '~/utils/ParseError';
import {
    uploadImportFile,
    fetchImportReport,
    fetchImportHistory,
    openBatch,
    resetImport,
} from '~/store/reducers/ImportSlice';
import type {ImportBatchShort} from '~/models/api';

const batchStatusLabel: Record<ImportBatchShort['status'], string> = {
    running: 'Идёт',
    done: 'Готово',
    failed: 'Ошибка',
};

function formatDateTime(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleString('ru-RU', {dateStyle: 'short', timeStyle: 'short'});
}

export const AdminImport = () => {
    const dispatch = useAppDispatch();

    const conferenceId = useAppSelector(state => state.conferenceReducer.currentId);
    const currentConference = useAppSelector(state =>
        state.conferenceReducer.staffList.find(item => item.id === state.conferenceReducer.currentId) ?? null);
    const {
        uploadStatus, uploadError, report, reportStatus, reportError, batch,
        history, historyStatus, historyError,
    } = useAppSelector(state => state.importReducer);
    const [isDownloading, setIsDownloading] = useState(false);
    const [downloadError, setDownloadError] = useState('');

    useEffect(() => {
        if (conferenceId === null) return;
        dispatch(resetImport());
        void dispatch(fetchImportHistory({conferenceId}));
    }, [conferenceId, dispatch]);

    useEffect(() => {
        if (!batch || batch.conferenceId !== conferenceId) return;
        let cancelled = false;
        let timer: number | undefined;
        const poll = async () => {
            const result = await dispatch(fetchImportReport(batch));
            if (!cancelled && fetchImportReport.fulfilled.match(result) &&
                (result.payload.status === 'running' || (result.payload.photos?.pending ?? 0) > 0)) {
                timer = window.setTimeout(poll, 2000);
            }
        };
        void poll();
        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [batch, conferenceId, dispatch]);

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file || conferenceId === null) return;
        e.target.value = '';
        void dispatch(uploadImportFile({conferenceId, file}));
    };

    const handleDownloadTemplate = async () => {
        if (conferenceId === null) return;
        setIsDownloading(true);
        try {
            setDownloadError('');
            const {data: blob} = await ImportService.downloadTemplate(conferenceId);
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'import-template.xlsx';
            document.body.appendChild(a);
            a.click();
            window.URL.revokeObjectURL(url);
            document.body.removeChild(a);
        } catch (error) {
            setDownloadError(parseError(error).message);
        } finally {
            setIsDownloading(false);
        }
    };

    const openHistoryBatch = (item: ImportBatchShort) => {
        if (conferenceId === null) return;
        dispatch(openBatch({conferenceId, batchId: item.id}));
    };

    return (
        <div className="admin_main" style={{ padding: '32px' }}>
            <h1 style={{ marginBottom: '8px' }}>Импорт участников</h1>
            <p style={{ color: 'var(--tpu-gray-text)', marginBottom: '24px', fontSize: '14px' }}>
                {currentConference
                    ? `Файл загружается в конференцию «${currentConference.title}». Данные других конференций не меняются.`
                    : 'Выберите рабочую конференцию в шапке панели.'}
            </p>

            <div style={{ background: 'var(--tpu-white)', padding: '24px', borderRadius: '8px', border: '1px solid var(--tpu-border)', marginBottom: '24px' }}>
                <h2 style={{ fontSize: '18px', marginBottom: '16px' }}>Загрузить из файла</h2>
                <p style={{ color: 'var(--tpu-gray-text)', marginBottom: '16px', fontSize: '14px' }}>
                    Поддерживаются файлы .xlsx и .csv. Первая строка должна содержать заголовки.
                    Шаблон скачивается с дополнительными полями выбранной конференции.
                </p>

                <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
                    <label
                        className={`btn btn_primary ${uploadStatus === 'loading' || conferenceId === null ? 'disabled' : ''}`}
                        style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            cursor: (uploadStatus === 'loading' || conferenceId === null) ? 'not-allowed' : 'pointer',
                            opacity: (uploadStatus === 'loading' || conferenceId === null) ? 0.6 : 1
                        }}
                    >
                        {uploadStatus === 'loading' ? 'Загрузка...' : 'Выбрать файл'}
                        <input
                            type="file"
                            accept=".xlsx,.csv"
                            onChange={handleFileChange}
                            disabled={uploadStatus === 'loading' || conferenceId === null}
                            style={{ display: 'none' }}
                        />
                    </label>

                    <button
                        className="btn btn_secondary"
                        onClick={handleDownloadTemplate}
                        disabled={isDownloading || conferenceId === null}
                    >
                        {isDownloading ? 'Скачивание...' : 'Скачать шаблон'}
                    </button>
                </div>

                {downloadError && <p role="alert">{downloadError}</p>}
                {uploadError && <div style={{ color: 'var(--danger)', marginTop: '12px' }}>{uploadError.message}</div>}
            </div>

            {/* История загрузок выбранной конференции */}
            <div style={{ background: 'var(--tpu-white)', padding: '24px', borderRadius: '8px', border: '1px solid var(--tpu-border)', marginBottom: '24px' }}>
                <h2 style={{ fontSize: '18px', marginBottom: '16px' }}>История загрузок</h2>
                {historyError && <p role="alert">{historyError.message}</p>}
                {historyStatus === 'loading' && history.length === 0 && <p>Загрузка...</p>}
                {historyStatus === 'success' && history.length === 0 && (
                    <p style={{ color: 'var(--tpu-gray-text)' }}>Загрузок по этой конференции ещё не было.</p>
                )}
                {history.length > 0 && (
                    <div className="table_wrapper" style={{maxHeight: '280px'}}>
                        <table className="table" aria-label="История загрузок">
                            <thead>
                            <tr>
                                <th>Когда</th>
                                <th>Файл</th>
                                <th>Кто</th>
                                <th>Статус</th>
                                <th>Добавлено</th>
                                <th>Обновлено</th>
                                <th>Пропущено</th>
                            </tr>
                            </thead>
                            <tbody>
                            {history.map(item => (
                                <tr key={item.id} onClick={() => openHistoryBatch(item)}
                                    style={{cursor: 'pointer'}} className="table_row_hover">
                                    <td>{formatDateTime(item.created_at)}</td>
                                    <td>{item.file_name ?? 'Битрикс24'}</td>
                                    <td>{item.user_login ?? '—'}</td>
                                    <td>
                                        <span className={`badge ${
                                            item.status === 'done' ? 'badge_success' :
                                                item.status === 'failed' ? 'badge_warn' : 'badge_muted'
                                        }`}>{batchStatusLabel[item.status]}</span>
                                    </td>
                                    <td>{item.loaded}</td>
                                    <td>{item.updated}</td>
                                    <td>{item.skipped}</td>
                                </tr>
                            ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* Блок отчета */}
            {batch && batch.conferenceId === conferenceId && reportStatus !== 'idle' && (
                <div style={{ background: 'var(--tpu-white)', padding: '24px', borderRadius: '8px', border: '1px solid var(--tpu-border)' }}>
                    <h2 style={{ fontSize: '18px', marginBottom: '16px' }}>Отчёт об импорте</h2>

                    {reportError && <p role="alert">{reportError.message}</p>}
                    {reportStatus === 'loading' && !report && <p>Обработка файла... Пожалуйста, подождите.</p>}

                    {report && (
                        <>
                            <div style={{ display: 'flex', gap: '16px', marginBottom: '24px', flexWrap: 'wrap' }}>
                                <div className="badge badge_success">Загружено: {report.loaded}</div>
                                <div className="badge badge_warn">Обновлено: {report.updated}</div>
                                <div className="badge badge_muted">Без изменений: {report.unchanged}</div>
                                {report.skipped > 0 && <div className="badge" style={{ background: '#fee2e2', color: '#ef4444' }}>Пропущено: {report.skipped}</div>}
                            </div>

                            <p style={{ fontSize: '16px', fontWeight: 'bold', marginBottom: '16px' }}>{report.summary}</p>

                            {report.errors.length > 0 && (
                                <div style={{ marginBottom: '24px' }}>
                                    <h3 style={{ color: 'var(--danger)', marginBottom: '8px' }}>Ошибки:</h3>
                                    <ul style={{ listStyle: 'none', padding: 0 }}>
                                        {report.errors.map((err, i) => (
                                            <li key={i} style={{ fontSize: '14px', marginBottom: '4px' }}>
                                                {err.message}
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}

                            {report.conflicts.length > 0 && (
                                <div style={{ marginBottom: '24px' }}>
                                    <h3 style={{ color: 'var(--warn)', marginBottom: '8px' }}>Расхождения (не перезаписаны):</h3>
                                    <ul style={{ listStyle: 'none', padding: 0 }}>
                                        {report.conflicts.map((c, i) => (
                                            <li key={i} style={{ fontSize: '14px', marginBottom: '4px' }}>
                                                ID {c.external_id} (поле {c.field}): в системе «{c.system_value}», в файле «{c.file_value}»
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}

                            {report.missing.length > 0 && (
                                <div>
                                    <h3>Отсутствуют в новом файле</h3>
                                    <ul>{report.missing.map(p => <li key={p.participant_id}>{p.full_name} ({p.external_id})</li>)}</ul>
                                </div>
                            )}

                            {report.warnings.length > 0 && (
                                <div>
                                    <h3 style={{ color: 'var(--warn)', marginBottom: '8px' }}>Предупреждения:</h3>
                                    <ul style={{ listStyle: 'none', padding: 0 }}>
                                        {report.warnings.map((w, i) => (
                                            <li key={i} style={{ fontSize: '14px', marginBottom: '4px' }}>{w}</li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                        </>
                    )}
                </div>
            )}
        </div>
    );
};
