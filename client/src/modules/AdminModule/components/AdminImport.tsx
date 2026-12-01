import React, {useState, useEffect} from 'react';
import {useAppDispatch, useAppSelector} from '~/hooks/redux';
import {uploadImportFile, fetchImportReport, resetImport, downloadImportTemplate} from '~/store/reducers/ImportSlice';

export const AdminImport = () => {
    const dispatch = useAppDispatch();

    const activeConference = useAppSelector(state => state.conferenceReducer.active);
    const {
        uploadStatus,
        uploadError,
        report,
        reportStatus,
        isDownloading,
        downloadError
    } = useAppSelector(state => state.importReducer);

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (!e.target.files?.[0] || !activeConference) return;
        const file = e.target.files[0];

        dispatch(resetImport());

        try {
            const result = await dispatch(uploadImportFile({
                conferenceId: activeConference.id,
                file,
            })).unwrap();

            startPolling(activeConference.id, result.batch_id);
        } catch (err) {
            console.error('Ошибка загрузки файла:', err);
        }
    };

    const startPolling = (conferenceId: number, batchId: number) => {
        if ((window as any)._importInterval) {
            clearInterval((window as any)._importInterval);
        }

        (window as any)._importInterval = setInterval(async () => {
            const action = await dispatch(fetchImportReport({conferenceId, batchId}));

            if (fetchImportReport.fulfilled.match(action)) {
                const status = action.payload.status;
                if (status !== 'running') {
                    clearInterval((window as any)._importInterval);
                    (window as any)._importInterval = null;
                }
            } else {
                clearInterval((window as any)._importInterval);
                (window as any)._importInterval = null;
            }
        }, 2000);
    };

    const handleDownloadTemplate = async () => {
        try {
            const action = await dispatch(downloadImportTemplate()).unwrap();
            const url = window.URL.createObjectURL(action);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'import-template.xlsx';
            document.body.appendChild(a);
            a.click();
            window.URL.revokeObjectURL(url);
            document.body.removeChild(a);
        } catch (e) {
            console.error('Ошибка скачивания', e);
        }
    };

    return (
        <div className="admin_main admin_import_page">
            <h1 className="admin_import_title">Импорт участников</h1>

            <div className="import_card">
                <h2 className="import_card_title">Загрузить из файла</h2>
                <p className="import_card_desc">
                    Поддерживаются файлы .xlsx и .csv. Первая строка должна содержать заголовки.
                </p>

                <div className="import_actions">
                    <label
                        className={`btn btn_primary ${uploadStatus === 'loading' || !activeConference ? 'btn_disabled' : ''}`}
                    >
                        {uploadStatus === 'loading' ? 'Загрузка...' : 'Выбрать файл'}
                        <input
                            type="file"
                            accept=".xlsx,.csv"
                            onChange={handleFileChange}
                            disabled={uploadStatus === 'loading' || !activeConference}
                            className="hidden_input"
                        />
                    </label>

                    <button
                        className="btn btn_secondary"
                        onClick={handleDownloadTemplate}
                        disabled={isDownloading}
                    >
                        {isDownloading ? 'Скачивание...' : 'Скачать шаблон'}
                    </button>
                </div>

                {!activeConference && <div className="import_error">Нет активной конференции</div>}
                {uploadError && <div className="import_error">{uploadError.message}</div>}
                {downloadError && <div className="import_error">{downloadError.message}</div>}
            </div>

            {reportStatus !== 'idle' && (
                <div className="import_card import_card_margin">
                    <h2 className="import_card_title">Отчёт об импорте</h2>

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
                                            <li key={i} className="import_list_item">
                                                {err.row ? `Строка ${err.row}: ` : ''} {err.message}
                                            </li>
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
                                                ID {c.external_id} (поле {c.field}): в системе «{c.system_value}», в
                                                файле «{c.file_value}»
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
    )
};
