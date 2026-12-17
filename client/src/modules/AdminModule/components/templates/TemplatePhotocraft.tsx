import { useEffect, useRef, useState } from 'react';
import { useAppDispatch, useAppSelector } from '~/hooks/redux';
import { applyPhotocraft } from '~/store/reducers/TemplateSlice';
import { TemplateService } from '~/services/TemplateService';
import { parseError } from '~/utils/ParseError';
import type { TemplateOut } from '~/models/api';

interface TemplatePhotocraftProps {
    template: TemplateOut;
    isDirty: boolean;
    onApplied: () => void;
}

export function TemplatePhotocraft({ template, isDirty, onApplied }: TemplatePhotocraftProps) {
    const dispatch = useAppDispatch();
    const { actionStatus } = useAppSelector(state => state.templateReducer);
    const fileInput = useRef<HTMLInputElement>(null);
    const [downloading, setDownloading] = useState(false);
    const [downloadError, setDownloadError] = useState<string | null>(null);

    const loading = actionStatus === 'loading';
    const disabled = isDirty || loading;

    useEffect(() => {
        setDownloadError(null);
    }, [template.id, template.version]);

    async function handleDownload() {
        setDownloadError(null);
        setDownloading(true);
        try {
            const { blob, filename } = await TemplateService.downloadPhotocraft(template);
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = filename;
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (e) {
            setDownloadError(parseError(e).message);
        } finally {
            setDownloading(false);
        }
    }

    function handleFile(file: File | undefined) {
        if (!file || disabled) return;
        dispatch(applyPhotocraft({ template, file }))
            .unwrap()
            .then(() => onApplied())
            .catch(() => { /* ошибка уже показана в actionError */ });
    }

    return (
        <section className="template_fields template_photocraft" aria-labelledby="photocraft-title">
            <h2 id="photocraft-title">Настройка в PhotoCraft</h2>
            <p className="template_hint">
                Разложите поля мышкой в PhotoCraft и загрузите сохранённый PSD — шаблон обновится
                и сразу появится в предпросмотре. Файлы открываются в вашем браузере.
            </p>
            <ol className="template_photocraft_steps">
                <li>
                    <b>Скачайте макет</b>
                    <span>Кнопка «Скачать макет (.ora)» — внутри наклейка и палитра свободных полей.</span>
                </li>
                <li>
                    <b>Откройте PhotoCraft</b>
                    <span>Нажмите «Открыть PhotoCraft», затем File → Open (Ctrl+O) и выберите скачанный .ora.</span>
                </li>
                <li>
                    <b>Разложите поля</b>
                    <span>
                        Снимите Auto-Select вверху слева, выделите слой в панели Layers справа
                        и перетащите по холсту. Масштаб: Ctrl+T, потянуть за угол, Enter.
                        Новое поле — перенесите его плашку из правой палитры на наклейку.
                        Новый текст — инструмент T и кегль 8–12 pt в верхней панели.
                    </span>
                </li>
                <li>
                    <b>Сохраните PSD</b>
                    <span>Ctrl+S — PhotoCraft скачает файл .psd.</span>
                </li>
                <li>
                    <b>Примените его здесь</b>
                    <span>Кнопка «Применить PSD из PhotoCraft» — выберите этот файл.</span>
                </li>
            </ol>
            <div className="template_photocraft_actions">
                <button
                    className="btn btn_secondary"
                    type="button"
                    disabled={disabled || downloading}
                    onClick={handleDownload}
                >
                    {downloading ? 'Готовим макет…' : 'Скачать макет (.ora)'}
                </button>
                <a
                    className="btn btn_secondary"
                    href="/photocraft/index.html"
                    target="_blank"
                    rel="noreferrer"
                >
                    Открыть PhotoCraft ↗
                </a>
                <button
                    className="btn btn_primary"
                    type="button"
                    disabled={disabled}
                    onClick={() => fileInput.current?.click()}
                >
                    {loading ? 'Применяем…' : 'Применить PSD из PhotoCraft'}
                </button>
                <input
                    ref={fileInput}
                    className="template_photocraft_file"
                    type="file"
                    accept=".psd,image/vnd.adobe.photoshop"
                    tabIndex={-1}
                    aria-hidden="true"
                    onChange={event => {
                        const file = event.currentTarget.files?.[0];
                        event.currentTarget.value = '';
                        handleFile(file);
                    }}
                />
            </div>
            <p className="template_photocraft_notes">
                В шаблон попадают только видимые слои внутри рамки. Фон и подсказки служебные;
                плашки полей — заготовки, на печать идёт само поле. Размер холста не меняйте.
            </p>
            {isDirty && (
                <p className="template_photocraft_hint" role="status">
                    Чтобы скачать или применить макет, сначала сохраните изменения в форме ниже
                    или отмените их, открыв шаблон заново.
                </p>
            )}
            {downloadError && (
                <div role="alert" className="template_error">{downloadError}</div>
            )}
        </section>
    );
}
