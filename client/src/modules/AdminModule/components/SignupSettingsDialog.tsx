import { useEffect, useState } from 'react';
import { useAppDispatch, useAppSelector } from '~/hooks/redux';
import { fetchSignupSettings, saveSignupSettings } from '~/store/reducers/SettingsSlice';
import type { ConferenceOut } from '~/models/api';

interface Props {
    conference: Pick<ConferenceOut, 'id' | 'title'>;
    onClose: () => void;
}

export function SignupSettingsDialog({ conference, onClose }: Props) {
    const dispatch = useAppDispatch();
    
    const { 
        signupSettings, 
        signupSettingsStatus, 
        signupSettingsError 
    } = useAppSelector(state => state.settingsReducer);
    
    const [consentText, setConsentText] = useState('');
    const [copyStatus, setCopyStatus] = useState('');
    
    const saving = signupSettingsStatus === 'loading';
    const signupUrl = new URL(`/register/${conference.id}`, window.location.origin).href;

    useEffect(() => {
        dispatch(fetchSignupSettings(conference.id));
    }, [dispatch, conference.id]);

    useEffect(() => {
        if (signupSettings) {
            setConsentText(signupSettings.consent_text ?? '');
        }
    }, [signupSettings]);

    const editedConsent = consentText.trim();
    const consentChanged = editedConsent !== (signupSettings?.consent_text?.trim() ?? '');

    const handleSave = (enabled: boolean) => {
        dispatch(saveSignupSettings({
            conferenceId: conference.id,
            enabled,
            consent_text: enabled && consentChanged ? editedConsent : undefined,
        }));
    };

    const handleCopyLink = async () => {
        try {
            await navigator.clipboard.writeText(signupUrl);
            setCopyStatus('Ссылка скопирована.');
        } catch {
            setCopyStatus('Выделите ссылку и скопируйте её вручную.');
        }
    };

    return (
        <div className="add_user_modal_container" onClick={onClose}>
            <div className="add_user_modal add_user_modal_lg" onClick={e => e.stopPropagation()}>
                <div className="add_user_modal_header">
                    <h2 className="add_user_modal_title">Онлайн-запись участников</h2>
                    <button className="icon_btn" onClick={onClose}>✖</button>
                </div>

                <div className="modal_content">
                    <h1 className="modal_hint">{conference.title}</h1>
                    
                    {signupSettings ? (
                        <>
                            <p role="status" className="modal_hint">
                                {signupSettings.enabled ? 'Запись открыта.' : 'Запись закрыта.'}
                            </p>
                            
                            <label className="signup_settings_consent">
                                <span>Текст согласия на обработку персональных данных</span>
                                <textarea
                                    rows={5}
                                    maxLength={4000}
                                    value={consentText}
                                    disabled={saving}
                                    onChange={e => setConsentText(e.target.value)}
                                    className="modal_input"
                                />
                            </label>

                            <div className="signup_settings_controls">
                                {(!signupSettings.enabled || consentChanged) && (
                                    <button
                                        type="button"
                                        className="icon_btn"
                                        disabled={saving || !editedConsent}
                                        onClick={() => handleSave(true)}
                                    >
                                        {signupSettings.enabled ? 'Сохранить текст' : 'Открыть запись'}
                                    </button>
                                )}
                                {signupSettings.enabled && (
                                    <button
                                        type="button"
                                        className="icon_btn"
                                        disabled={saving}
                                        onClick={() => handleSave(false)}
                                    >
                                        Закрыть запись
                                    </button>
                                )}
                                {saving && <span role="status">Сохраняем…</span>}
                            </div>

                            {signupSettings.enabled && (
                                <div className="signup_settings_link">
                                    <a href={signupUrl} target="_blank" rel="noopener noreferrer">
                                        {signupUrl}
                                    </a>
                                    <button type="button" className="icon_btn" onClick={handleCopyLink}>
                                        Скопировать ссылку
                                    </button>
                                    {copyStatus && <p role="status" className="modal_hint">{copyStatus}</p>}
                                </div>
                            )}
                        </>
                    ) : signupSettingsError ? (
                        <div className="modal_error">
                            <p role="alert">{signupSettingsError.message}</p>
                            <button 
                                type="button" 
                                className="icon_btn" 
                                onClick={() => dispatch(fetchSignupSettings(conference.id))}
                            >
                                Повторить
                            </button>
                        </div>
                    ) : (
                        <p role="status">Загружаем настройки…</p>
                    )}

                    <div className="signup_settings_actions">
                        <button type="button" className="icon_btn" onClick={onClose} disabled={saving}>
                            Готово
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}