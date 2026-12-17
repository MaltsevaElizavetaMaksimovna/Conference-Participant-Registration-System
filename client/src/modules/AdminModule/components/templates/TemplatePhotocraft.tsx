import { useCallback, useEffect, useRef, useState } from 'react';
import { useAppDispatch, useAppSelector } from '~/hooks/redux';
import { applyPhotocraft } from '~/store/reducers/TemplateSlice';
import { TemplateService } from '~/services/TemplateService';
import { parseError } from '~/utils/ParseError';
import type { TemplateOut } from '~/models/api';

const SOURCE = 'regsys-photocraft';
const SAVE_TIMEOUT_MS = 30_000;

interface TemplatePhotocraftProps {
    template: TemplateOut;
    isDirty: boolean;
    onApplied: () => void;
}

interface BridgeMessage {
    source?: string;
    type?: string;
    name?: string;
    blob?: Blob;
}

/**
 * Встроенный PhotoCraft. Шаблон открывается в same-origin iframe автоматически,
 * а сохранение из редактора сразу применяется к шаблону (см. regsys-bridge.js).
 */
export function TemplatePhotocraft({ template, isDirty, onApplied }: TemplatePhotocraftProps) {
    const dispatch = useAppDispatch();
    const { actionStatus } = useAppSelector(state => state.templateReducer);
    const iframeRef = useRef<HTMLIFrameElement>(null);
    const pendingRef = useRef<{ name: string; buffer: ArrayBuffer } | null>(null);
    const modalOpenRef = useRef(false);
    const savingRef = useRef(false);
    const saveTimerRef = useRef<number | null>(null);
    const touchedRef = useRef(false);

    const [preparing, setPreparing] = useState(false);
    const [modalOpen, setModalOpen] = useState(false);
    const [frameReady, setFrameReady] = useState(false);
    const [saving, setSaving] = useState(false);
    const [touched, setTouched] = useState(false);
    const [launchError, setLaunchError] = useState<string | null>(null);
    const [modalError, setModalError] = useState<string | null>(null);

    const loading = actionStatus === 'loading';
    const disabled = isDirty || loading || preparing;

    useEffect(() => {
        setLaunchError(null);
        setModalError(null);
    }, [template.id, template.version]);

    const clearSaveTimer = useCallback(() => {
        if (saveTimerRef.current !== null) {
            window.clearTimeout(saveTimerRef.current);
            saveTimerRef.current = null;
        }
    }, []);

    const closeModal = useCallback(() => {
        clearSaveTimer();
        modalOpenRef.current = false;
        touchedRef.current = false;
        savingRef.current = false;
        pendingRef.current = null;
        setModalOpen(false);
        setFrameReady(false);
        setSaving(false);
        setTouched(false);
        setModalError(null);
    }, [clearSaveTimer]);

    useEffect(() => () => clearSaveTimer(), [clearSaveTimer]);

    // Пока открыт редактор, страница админки под ним не прокручивается.
    useEffect(() => {
        if (!modalOpen) return;
        const previous = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => { document.body.style.overflow = previous; };
    }, [modalOpen]);

    function markTouched() {
        if (touchedRef.current) return;
        touchedRef.current = true;
        setTouched(true);
    }

    function sendToEditor(message: Record<string, unknown>, transfer?: Transferable[]) {
        iframeRef.current?.contentWindow?.postMessage(
            { source: SOURCE, ...message },
            window.location.origin,
            transfer,
        );
    }

    useEffect(() => {
        async function applySaved(name: string, blob: Blob) {
            if (!modalOpenRef.current || savingRef.current) return;
            clearSaveTimer();
            savingRef.current = true;
            setSaving(true);
            setModalError(null);
            const file = new File([blob], name || 'regsys-template.psd', {
                type: blob.type || 'image/vnd.adobe.photoshop',
            });
            try {
                await dispatch(applyPhotocraft({ template, file })).unwrap();
                savingRef.current = false;
                setSaving(false);
                closeModal();
                onApplied();
            } catch (e) {
                savingRef.current = false;
                setSaving(false);
                markTouched();
                const message = (e as { message?: string } | null)?.message;
                setModalError(message || parseError(e).message || 'Не удалось применить макет');
            }
        }

        function onMessage(event: MessageEvent) {
            if (event.origin !== window.location.origin) return;
            if (event.source !== iframeRef.current?.contentWindow) return;
            const data = event.data as BridgeMessage | null;
            if (!data || data.source !== SOURCE) return;

            if (data.type === 'ready') {
                if (!modalOpenRef.current) return;
                setFrameReady(true);
                const pending = pendingRef.current;
                if (pending) {
                    pendingRef.current = null;
                    sendToEditor(
                        { type: 'open', name: pending.name, buffer: pending.buffer },
                        [pending.buffer],
                    );
                }
            } else if (data.type === 'interacted') {
                if (modalOpenRef.current) markTouched();
            } else if (data.type === 'saved' && data.blob instanceof Blob) {
                void applySaved(data.name || 'regsys-template.psd', data.blob);
            }
        }

        window.addEventListener('message', onMessage);
        return () => window.removeEventListener('message', onMessage);
        // template/onApplied нужны актуальными в момент сохранения; при их смене
        // подписка безопасно пересоздаётся.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [dispatch, template, onApplied, clearSaveTimer, closeModal]);

    async function handleOpen() {
        if (disabled) return;
        setLaunchError(null);
        setModalError(null);
        setPreparing(true);
        try {
            const { blob, filename } = await TemplateService.downloadPhotocraft(template);
            const buffer = await blob.arrayBuffer();
            pendingRef.current = { name: filename, buffer };
            touchedRef.current = false;
            setTouched(false);
            setFrameReady(false);
            setSaving(false);
            modalOpenRef.current = true;
            setModalOpen(true);
        } catch (e) {
            setLaunchError(parseError(e).message);
        } finally {
            setPreparing(false);
        }
    }

    function handleTransform() {
        if (!frameReady || saving) return;
        sendToEditor({ type: 'transform' });
    }

    function handleSave() {
        if (!frameReady || saving) return;
        clearSaveTimer();
        setModalError(null);
        setTouched(true);
        touchedRef.current = true;
        saveTimerRef.current = window.setTimeout(() => {
            saveTimerRef.current = null;
            if (!savingRef.current) {
                setModalError(
                    'PhotoCraft не передал сохранённый макет. Нажмите «Сохранить в шаблон» ещё раз '
                    + 'или сохраните через File → Save.',
                );
            }
        }, SAVE_TIMEOUT_MS);
        sendToEditor({ type: 'save' });
    }

    function handleClose() {
        if (saving) return;
        if (touched && !window.confirm('Закрыть без сохранения? Изменения из PhotoCraft не попадут в шаблон.')) {
            return;
        }
        closeModal();
    }

    return (
        <>
            <section className="template_fields template_photocraft" aria-labelledby="photocraft-title">
                <h2 id="photocraft-title">Настройка в PhotoCraft</h2>
                <p className="template_hint">
                    Откройте макет прямо в PhotoCraft: наклейка и палитра полей уже внутри.
                    Перетащите поля мышкой и нажмите «Сохранить в шаблон» — изменения сразу
                    появятся в предпросмотре. Файлы открываются в вашем браузере.
                </p>
                <div className="template_photocraft_actions">
                    <button
                        className="btn btn_primary"
                        type="button"
                        disabled={disabled}
                        onClick={() => void handleOpen()}
                    >
                        {preparing ? 'Готовим макет…' : 'Открыть PhotoCraft'}
                    </button>
                </div>
                <p className="template_photocraft_notes">
                    Auto-Select можно не выключать: фон и подсказка заблокированы, а поля
                    выбираются в любой точке блока. В шаблон попадают только видимые слои внутри
                    рамки; размер холста не меняйте.
                </p>
                {isDirty && (
                    <p className="template_photocraft_hint" role="status">
                        Чтобы открыть PhotoCraft, сначала сохраните изменения в форме ниже или
                        отмените их, открыв шаблон заново.
                    </p>
                )}
                {launchError && (
                    <div role="alert" className="template_error">{launchError}</div>
                )}
            </section>

            {modalOpen && (
                <div
                    className="photocraft_modal"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="photocraft_modal_title"
                >
                    <div className="photocraft_modal_bar">
                        <div className="photocraft_modal_heading">
                            <strong id="photocraft_modal_title">PhotoCraft</strong>
                            <span>
                                {template.name} · {template.width_mm}×{template.height_mm} мм
                            </span>
                        </div>
                        <div className="photocraft_modal_actions">
                            <button
                                className="btn btn_secondary"
                                type="button"
                                disabled={!frameReady || saving}
                                onClick={handleTransform}
                            >
                                Трансформировать
                            </button>
                            <button
                                className="btn btn_primary"
                                type="button"
                                disabled={!frameReady || saving}
                                onClick={handleSave}
                            >
                                {saving ? 'Сохраняем…' : 'Сохранить в шаблон'}
                            </button>
                            <button
                                className="btn btn_secondary"
                                type="button"
                                disabled={saving}
                                onClick={handleClose}
                            >
                                Закрыть
                            </button>
                        </div>
                    </div>
                    <div className="photocraft_modal_hint">
                        <span>
                            Потяните поле из палитры на наклейку; Auto-Select можно не выключать —
                            фон и подсказка заблокированы.
                        </span>
                        <span>
                            Выберите поле на наклейке или в палитре и нажмите «Трансформировать»
                            (вместо Ctrl+T — в браузере он открывает вкладку). В верхней панели
                            нажмите значок звена между W и H — он станет разорванным, и ширина с
                            высотой будут меняться независимо; либо удерживайте Shift при
                            перетаскивании. Enter — применить, Esc — отменить.
                        </span>
                    </div>
                    {modalError && (
                        <div role="alert" className="photocraft_modal_error">{modalError}</div>
                    )}
                    <div className="photocraft_modal_frame">
                        <iframe
                            ref={iframeRef}
                            className="photocraft_modal_iframe"
                            title="PhotoCraft — редактирование макета наклейки"
                            src="/photocraft/index.html?regsys=1"
                            allow="fullscreen; clipboard-read; clipboard-write"
                        />
                        {!frameReady && (
                            <div className="photocraft_modal_loading" role="status">
                                Загружаем PhotoCraft и открываем макет…
                            </div>
                        )}
                    </div>
                </div>
            )}
        </>
    );
}
