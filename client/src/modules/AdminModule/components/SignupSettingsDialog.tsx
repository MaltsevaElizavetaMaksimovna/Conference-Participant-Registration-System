import {isAxiosError} from 'axios';
import {useEffect, useRef, useState} from 'react';
import {adminApi} from '~/api/adminApi';
import type {ConferenceOut} from '~/models/api';
import './signup-settings.css';

type Settings = {enabled: boolean};

function messageFrom(error: unknown, fallback: string): string {
    if (isAxiosError<{message?: unknown}>(error)) {
        const message = error.response?.data?.message;
        if (typeof message === 'string') return message;
    }
    return fallback;
}

export function SignupSettingsDialog({conference, onClose}: {
    conference: Pick<ConferenceOut, 'id' | 'title'>;
    onClose: () => void;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const updateRequest = useRef<AbortController | null>(null);
    const [settings, setSettings] = useState<Settings>();
    const [error, setError] = useState('');
    const [attempt, setAttempt] = useState(0);
    const [saving, setSaving] = useState(false);
    const [copyStatus, setCopyStatus] = useState('');
    const endpoint = `/admin/conferences/${conference.id}/signup`;
    const signupUrl = new URL(`/register/${conference.id}`, window.location.origin).href;

    useEffect(() => {
        const element = dialog.current;
        element?.showModal();
        return () => {
            updateRequest.current?.abort();
            element?.close();
        };
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        async function load() {
            try {
                const {data} = await adminApi.get<Settings>(endpoint, {signal: controller.signal});
                if (!controller.signal.aborted) setSettings(data);
            } catch (failure) {
                if (!controller.signal.aborted) {
                    setError(messageFrom(failure, 'Не удалось загрузить настройки записи.'));
                }
            }
        }
        void load();
        return () => controller.abort();
    }, [endpoint, attempt]);

    async function toggle() {
        if (!settings || updateRequest.current) return;
        const controller = new AbortController();
        updateRequest.current = controller;
        setSaving(true);
        setError('');
        setCopyStatus('');
        try {
            const {data} = await adminApi.put<Settings>(endpoint, {enabled: !settings.enabled}, {
                signal: controller.signal,
            });
            if (!controller.signal.aborted) setSettings(data);
        } catch (failure) {
            if (!controller.signal.aborted) {
                setError(messageFrom(failure, 'Не удалось изменить состояние записи.'));
            }
        } finally {
            updateRequest.current = null;
            if (!controller.signal.aborted) setSaving(false);
        }
    }

    async function copyLink() {
        try {
            await navigator.clipboard.writeText(signupUrl);
            setCopyStatus('Ссылка скопирована.');
        } catch {
            setCopyStatus('Выделите ссылку и скопируйте её вручную.');
        }
    }

    return <dialog
        ref={dialog}
        className="signup-settings"
        aria-labelledby="signup-settings-title"
        onCancel={event => {
            event.preventDefault();
            if (!saving) onClose();
        }}
    >
        <h2 id="signup-settings-title">Онлайн-запись участников</h2>
        <p>{conference.title}</p>
        {settings ? <>
            <p role="status">{settings.enabled ? 'Запись открыта.' : 'Запись закрыта.'}</p>
            <button type="button" className="icon_btn" disabled={saving} onClick={() => void toggle()}>
                {saving ? 'Сохраняем…' : settings.enabled ? 'Закрыть запись' : 'Открыть запись'}
            </button>
            {settings.enabled && <div className="signup-settings__link">
                <a href={signupUrl} target="_blank" rel="noopener noreferrer">{signupUrl}</a>
                <button type="button" className="icon_btn" onClick={() => void copyLink()}>Скопировать ссылку</button>
                {copyStatus && <p role="status">{copyStatus}</p>}
            </div>}
        </> : error ? <button type="button" className="icon_btn" onClick={() => {
            setError('');
            setAttempt(value => value + 1);
        }}>Повторить</button> : <p role="status">Загружаем настройки…</p>}
        {error && <p className="signup-settings__error" role="alert">{error}</p>}
        <div className="signup-settings__actions">
            <button type="button" className="icon_btn" onClick={onClose} disabled={saving}>Готово</button>
        </div>
    </dialog>;
}
