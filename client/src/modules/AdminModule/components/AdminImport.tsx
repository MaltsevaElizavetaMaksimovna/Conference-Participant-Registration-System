import { useEffect } from 'react';
import type { ChangeEvent } from 'react';
import { useAppDispatch, useAppSelector } from '~/hooks/redux';
import {
    uploadImportFile,
    fetchImportReport,
    fetchImportHistory,
    openBatch,
    resetImport,
    downloadImportTemplate,
} from '~/store/reducers/ImportSlice';
import type { ImportBatchShort } from '~/models/api';
import { formatDateTime } from '~/utils/formatDate';

const batchStatusLabel: Record<ImportBatchShort['status'], string> = {
    running: 'Идёт',
    done: 'Готово',
    failed: 'Ошибка',
};

export const AdminImport = () => {
    const dispatch = useAppDispatch();

    const conferenceId = useAppSelector(state => state.conferenceReducer.currentId);
    const currentConference = useAppSelector(state =>
        state.conferenceReducer.staffList.find(item => item.id === state.conferenceReducer.currentId) ?? null
    );
    
    const {
        uploadStatus, uploadError, report, reportStatus, reportError, batch,
        history, historyStatus, historyError, isDownloading, downloadError
    } = useAppSelector(state => state.importReducer);

    useEffect(() => {
        if (conferenceId === null) return;
        dispatch(resetImport());
        void dispatch(fetchImportHistory({ conferenceId }));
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

    const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file || conferenceId === null) return;
        e.target.value = '';
        void dispatch(uploadImportFile({ conferenceId, file }));
    };

    const handleDownloadTemplate = async () => {
        if (conferenceId === null) return;
        try {
            const blob = await dispatch(downloadImportTemplate(conferenceId)).unwrap();
            
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'import-template.xlsx';
            document.body.appendChild(a);
            a.click();
            window.URL.revokeObjectURL(url);
            document.body.removeChild(a);
        } catch (error) {
            console.error('Ошибка скачивания шаблона', error);
        }
    };

    const openHistoryBatch = (item: ImportBatchShort) => {
        if (conferenceId === null) return;
        dispatch(openBatch({ conferenceId, batchId: item.id }));
    };

    return (
        <div className="admin_main admin_import_page">
            <div className="admin_import_header">
                <h1>Импорт участников</h1>
                <p className="admin_import_desc">
                    {currentConference
                        ? `Файл загружается в конференцию «${currentConference.title}». Данные других конференций не меняются.`
                        : 'Выберите рабочую конференцию в шапке панели.'}
                </p>
            </div>

            <div className="import_card">
                <h2 className="import_card_title">Загрузить из файла</h2>
                <p className="import_card_desc">
                    Поддерживаются файлы .xlsx и .csv. Первая строка должна содержать заголовки.
                    Шаблон скачивается с дополнительными полями выбранной конференции.
                </p>

                <div className="import_actions">
                    <label
                        className={`btn btn_primary ${uploadStatus === 'loading' || conferenceId === null ? 'btn_disabled' : ''}`}
                    >
                        {uploadStatus === 'loading' ? 'Загрузка...' : 'Выбрать файл'}
                        <input
                            type="file"
                            accept=".xlsx,.csv"
                            onChange={handleFileChange}
                            disabled={uploadStatus === 'loading' || conferenceId === null}
                            className="hidden_input"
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

                {downloadError && <p role="alert" className="import_error">{downloadError.message}</p>}
                {uploadError && <p role="alert" className="import_error">{uploadError.message}</p>}
            </div>

            <div className="import_card">
                <h2 className="import_card_title">История загрузок</h2>
                {historyError && <p role="alert" className="import_error">{historyError.message}</p>}
                
                {historyStatus === 'loading' && history.length === 0 && (
                    <p className="import_loading_text">Загрузка...</p>
                )}
                
                {historyStatus === 'success' && history.length === 0 && (
                    <p className="import_loading_text">Загрузок по этой конференции ещё не было.</p>
                )}
                
                {history.length > 0 && (
                    <div className="table_wrapper" style={{ maxHeight: '280px' }}>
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
                                    <tr 
                                        key={item.id} 
                                        onClick={() => openHistoryBatch(item)}
                                        className="table_row_hover"
                                        style={{ cursor: 'pointer' }}
                                    >
                                        <td>{formatDateTime(item.created_at)}</td>
                                        <td>{item.file_name ?? 'Битрикс24'}</td>
                                        <td>{item.user_login ?? '—'}</td>
                                        <td>
                                            <span className={`badge ${
                                                item.status === 'done' ? 'badge_success' :
                                                item.status === 'failed' ? 'badge_warn' : 'badge_muted'
                                            }`}>
                                                {batchStatusLabel[item.status]}
                                            </span>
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

            {batch && batch.conferenceId === conferenceId && reportStatus !== 'idle' && (
                <div className="import_card">
                    <h2 className="import_card_title">Отчёт об импорте</h2>

                    {reportError && <p role="alert" className="import_error">{reportError.message}</p>}
                    {reportStatus === 'loading' && !report && (
                        <p className="import_loading_text">Обработка файла... Пожалуйста, подождите.</p>
                    )}

                    {report && (
                        <>
                            <div className="import_stats">
                                <div className="badge badge_success">Загружено: {report.loaded}</div>
                                <div className="badge badge_warn">Обновлено: {report.updated}</div>
                                <div className="badge badge_muted">Без изменений: {report.unchanged}</div>
                                {report.skipped > 0 && (
                                    <div className="badge badge_danger">Пропущено: {report.skipped}</div>
                                )}
                            </div>

                            <p className="import_summary">{report.summary}</p>

                            {report.errors.length > 0 && (
                                <div className="import_section">
                                    <h3 className="import_section_title text_danger">Ошибки:</h3>
                                    <ul className="import_list">
                                        {report.errors.map((err, i) => (
                                            <li key={i} className="import_list_item">{err.message}</li>
                                        ))}
                                    </ul>
                                </div>
                            )}

                            {report.conflicts.length > 0 && (
                                <div className="import_section">
                                    <h3 className="import_section_title text_warn">Расхождения (не перезаписаны):</h3>
                                    <ul className="import_list">
                                        {report.conflicts.map((c, i) => (
                                            <li key={i} className="import_list_item">
                                                ID {c.external_id} (поле {c.field}): в системе «{c.system_value}», в файле «{c.file_value}»
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}

                            {report.missing.length > 0 && (
                                <div className="import_section">
                                    <h3 className="import_section_title">Отсутствуют в новом файле:</h3>
                                    <ul className="import_list">
                                        {report.missing.map(p => (
                                            <li key={p.participant_id} className="import_list_item">
                                                {p.full_name} ({p.external_id})
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}

                            {report.warnings.length > 0 && (
                                <div className="import_section">
                                    <h3 className="import_section_title text_warn">Предупреждения:</h3>
                                    <ul className="import_list">
                                        {report.warnings.map((w, i) => (
                                            <li key={i} className="import_list_item">{w}</li>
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