import { useEffect, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import { useParams } from 'react-router';
import { PublicService, type ConferenceSignupInfo, type SignupInvitation } from '~/services/PublicService';
import { parseError } from '~/utils/ParseError';

const dateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long', timeZone: 'UTC' });
const invitationMail = {
    pending: 'Письмо с копией QR-кода готовится к отправке.',
    accepted: 'Письмо с копией QR-кода отправлено.',
    failed: 'Письмо отправить не удалось. Скачайте QR-код сейчас.',
    skipped: 'Подтверждение доступно на этой странице. Скачайте QR-код сейчас.',
};

export function ParticipantSignup() {
    const { conferenceId = '' } = useParams();
    return (
        <main className="participant-signup">
            <title>Запись на конференцию</title>
            <meta name="viewport" content="width=device-width, initial-scale=1" />
            <meta name="robots" content="noindex,nofollow" />
            <section className="participant-signup__card">
                {/^[1-9]\d*$/.test(conferenceId) && Number.isSafeInteger(Number(conferenceId))
                    ? <SignupContent key={conferenceId} conferenceId={conferenceId} />
                    : <h1>Конференция не найдена</h1>}
            </section>
        </main>
    );
}

function SignupContent({ conferenceId }: { conferenceId: string }) {
    const [conference, setConference] = useState<ConferenceSignupInfo>();
    const [invitation, setInvitation] = useState<SignupInvitation>();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [unavailable, setUnavailable] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [consent, setConsent] = useState(false);
    const [consentOutdated, setConsentOutdated] = useState(false);
    const [photoFile, setPhotoFile] = useState<File | null>(null);
    const [photoPreview, setPhotoPreview] = useState('');
    const [photoUpload, setPhotoUpload] = useState<'idle' | 'uploading' | 'done' | 'failed'>('idle');
    const [photoError, setPhotoError] = useState('');
    
    const lastRequest = useRef<{ body: string; id: string } | null>(null);
    const resultHeading = useRef<HTMLHeadingElement>(null);

    useEffect(() => {
        let active = true;
        setLoading(true);
        
        PublicService.getSignupInfo(conferenceId)
            .then((info) => {
                if (active) {
                    setConference(info);
                    setConsentOutdated(false);
                }
            })
            .catch((err) => {
                if (!active) return;
                const parsed = parseError(err);
                if (parsed.statusCode === 404) {
                    setUnavailable(true);
                } else {
                    setError('Не удалось загрузить форму. Повторите попытку.');
                }
            })
            .finally(() => {
                if (active) setLoading(false);
            });

        return () => { active = false; };
    }, [conferenceId, attempt]);

    useEffect(() => {
        if (invitation) resultHeading.current?.focus();
    }, [invitation]);

    useEffect(() => {
        if (!photoFile) {
            setPhotoPreview('');
            return;
        }
        const url = URL.createObjectURL(photoFile);
        setPhotoPreview(url);
        return () => URL.revokeObjectURL(url);
    }, [photoFile]);

    function reload() {
        setError('');
        setLoading(true);
        setConsent(false);
        setPhotoFile(null);
        setPhotoUpload('idle');
        setPhotoError('');
        setAttempt(value => value + 1);
    }

    async function retryPhotoUpload() {
        if (!invitation || !photoFile || photoUpload === 'uploading') return;
        setPhotoUpload('uploading');
        setPhotoError('');
        try {
            await PublicService.uploadSignupPhoto(conferenceId, invitation.photo_upload_token, photoFile);
            setPhotoUpload('done');
        } catch (err) {
            setPhotoUpload('failed');
            setPhotoError(parseError(err).message || 'Не удалось загрузить фото');
        }
    }

    async function submit(event: SubmitEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!conference || !consent || consentOutdated || submitting) return;

        const fields = new FormData(event.currentTarget);
        const value = (name: string) => String(fields.get(name) ?? '').trim();
        
        const data = {
            last_name: value('last_name'),
            first_name: value('first_name'),
            middle_name: value('middle_name') || null,
            organization: value('organization') || null,
            position: value('position') || null,
            last_name_en: value('last_name_en') || null,
            first_name_en: value('first_name_en') || null,
            middle_name_en: value('middle_name_en') || null,
            organization_en: value('organization_en') || null,
            position_en: value('position_en') || null,
            email: value('email').toLowerCase(),
            consent: true,
            consent_revision: conference.consent_revision,
        };
        
        const bodyStr = JSON.stringify(data);
        if (lastRequest.current?.body !== bodyStr) {
            lastRequest.current = { body: bodyStr, id: crypto.randomUUID() };
        }
        
        const requestBody = { ...data, request_id: lastRequest.current.id };

        setSubmitting(true);
        setError('');

        try {
            const result = await PublicService.submitSignup(conferenceId, requestBody);
            lastRequest.current = null;
            if (photoFile) {
                setPhotoUpload('uploading');
                setPhotoError('');
            }
            setInvitation(result);
            if (photoFile) {
                try {
                    await PublicService.uploadSignupPhoto(conferenceId, result.photo_upload_token, photoFile);
                    setPhotoUpload('done');
                } catch (photoErr) {
                    setPhotoUpload('failed');
                    setPhotoError(parseError(photoErr).message || 'Не удалось загрузить фото');
                }
            }
        } catch (err) {
            const parsed = parseError(err);
            if (parsed.statusCode === 404) {
                setUnavailable(true);
            }
            
            setError(parsed.message);
            
            if (parsed.code === 'signup_consent_changed') {
                setConsent(false);
                setConsentOutdated(true);
            }
        } finally {
            setSubmitting(false);
        }
    }

    if (unavailable) return <h1>Запись на конференцию закрыта</h1>;

    if (!conference) {
        if (loading) return <p role="status">Загружаем форму…</p>;
        return (
            <>
                <h1>Не удалось открыть форму записи</h1>
                <p role="alert">{error}</p>
                <button type="button" className="btn btn_secondary" onClick={reload}>Повторить</button>
            </>
        );
    }

    if (invitation) {
        const png = `data:image/png;base64,${invitation.qr_png_base64}`;
        return (
            <div className="participant-signup__result">
                <h1 ref={resultHeading} tabIndex={-1}>Вы записались на конференцию</h1>
                <p>{conference.title}</p>
                <img src={png} width="240" height="240" alt="QR-приглашение для терминала" />
                <p>Покажите QR-код на терминале при входе.</p>
                <a className="btn btn_primary" href={png} download="invitation.png">Скачать QR-код</a>
                <p role="status">{invitationMail[invitation.mail_status]}</p>
                {photoUpload === 'uploading' && (
                    <p role="status">Загружаем фото участника…</p>
                )}
                {photoUpload === 'done' && (
                    <p role="status">Фото прикреплено к заявке — оно будет использовано на бейдже.</p>
                )}
                {photoUpload === 'failed' && (
                    <>
                        <p role="alert" className="participant-signup__error">
                            Фото загрузить не удалось{photoError ? `: ${photoError}` : ''}. Заявка при этом сохранена.
                        </p>
                        <button type="button" className="btn btn_secondary" onClick={retryPhotoUpload}>
                            Повторить загрузку фото
                        </button>
                    </>
                )}
            </div>
        );
    }

    const start = dateFormat.format(new Date(conference.date_from));
    const end = dateFormat.format(new Date(conference.date_to));

    return (
        <>
            <h1>{conference.title}</h1>
            <p>{start === end ? start : `${start} — ${end}`}</p>
            {conference.venue && <p>{conference.venue}</p>}
            
            <form className="participant-signup__form" onSubmit={submit} aria-busy={submitting || loading}>
                <h2>Запись на конференцию</h2>
                <fieldset disabled={submitting || loading || consentOutdated}>
                    <label>Фамилия<input name="last_name" autoComplete="family-name" required maxLength={100} /></label>
                    <label>Имя<input name="first_name" autoComplete="given-name" required maxLength={100} /></label>
                    <label>Отчество <small>(необязательно)</small><input name="middle_name" autoComplete="additional-name" maxLength={200} /></label>
                    <label>Организация <small>(необязательно)</small><input name="organization" autoComplete="organization" maxLength={200} /></label>
                    <label>Должность <small>(необязательно)</small><input name="position" autoComplete="organization-title" maxLength={200} /></label>
                    <label>Электронная почта<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
                    <details className="participant-signup__extra">
                        <summary>Данные на английском (необязательно)</summary>
                        <label>Фамилия (EN)<input name="last_name_en" autoComplete="family-name" maxLength={100} /></label>
                        <label>Имя (EN)<input name="first_name_en" autoComplete="given-name" maxLength={100} /></label>
                        <label>Отчество (EN)<input name="middle_name_en" maxLength={100} /></label>
                        <label>Организация (EN)<input name="organization_en" autoComplete="organization" maxLength={200} /></label>
                        <label>Должность (EN)<input name="position_en" autoComplete="organization-title" maxLength={200} /></label>
                    </details>

                    <div className="participant-signup__photo">
                        <label>
                            Фото для бейджа <small>(необязательно)</small>
                            <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp"
                                onChange={e => {
                                    setPhotoFile(e.target.files?.[0] ?? null);
                                    setPhotoUpload('idle');
                                    setPhotoError('');
                                }}
                            />
                        </label>
                        <p className="participant-signup__photo_hint">
                            JPEG, PNG или WebP. Фото можно добавить после записи, если загрузка не удалась.
                        </p>
                        {photoPreview && (
                            <div className="participant-signup__photo_preview">
                                <img src={photoPreview} alt="Выбранное фото для бейджа" />
                                <button
                                    type="button"
                                    className="btn btn_secondary"
                                    onClick={() => setPhotoFile(null)}
                                >
                                    Убрать фото
                                </button>
                            </div>
                        )}
                    </div>
                    
                    <label className="participant-signup__consent">
                        <input 
                            type="checkbox" 
                            required 
                            checked={consent}
                            onChange={event => setConsent(event.target.checked)} 
                        />
                        <span>{conference.consent_text}</span>
                    </label>
                    
                    <button className="btn btn_primary" type="submit">
                        {submitting ? 'Отправляем…' : 'Записаться и получить QR-код'}
                    </button>
                </fieldset>
                
                {error && <p role="alert" className="participant-signup__error">{error}</p>}
                {consentOutdated && !loading && (
                    <button type="button" className="btn btn_secondary" onClick={reload}>
                        Обновить форму
                    </button>
                )}
            </form>
        </>
    );
}
