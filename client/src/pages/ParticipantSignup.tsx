import {type FormEvent, useEffect, useRef, useState} from 'react';
import {useParams} from 'react-router';
import './participant-signup.css';

type Conference = {
    title: string;
    date_from: string;
    date_to: string;
    venue: string | null;
    consent_text: string;
    consent_revision: string;
};

type Invitation = {
    qr_png_base64: string;
    mail_status: 'pending' | 'accepted' | 'failed' | 'skipped';
};

class SignupError extends Error {
    constructor(readonly code: string, message: string, readonly status: number) {
        super(message);
    }
}

async function signupRequest<T>(url: string, signal: AbortSignal, body?: string): Promise<T> {
    const response = await fetch(url, {
        method: body === undefined ? 'GET' : 'POST',
        headers: body === undefined ? undefined : {'Content-Type': 'application/json'},
        body,
        signal,
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
    });
    if (response.ok) return response.json();
    const error = await response.json().catch(() => null);
    const fields = error?.details?.fields;
    const fieldMessage = fields && Object.values(fields).find(value => typeof value === 'string');
    throw new SignupError(
        typeof error?.code === 'string' ? error.code : '',
        typeof fieldMessage === 'string' ? fieldMessage :
            typeof error?.message === 'string' ? error.message : 'Повторите попытку позже.',
        response.status,
    );
}

const dateFormat = new Intl.DateTimeFormat('ru-RU', {dateStyle: 'long', timeZone: 'UTC'});
const invitationMail = {
    pending: 'Письмо с копией QR-кода готовится к отправке.',
    accepted: 'Письмо с копией QR-кода отправлено.',
    failed: 'Письмо отправить не удалось. Скачайте QR-код сейчас.',
    skipped: 'Подтверждение доступно на этой странице. Скачайте QR-код сейчас.',
};

export function ParticipantSignup() {
    const {conferenceId = ''} = useParams();
    return <main className="participant-signup">
        <title>Запись на конференцию</title>
        <meta name="viewport" content="width=device-width, initial-scale=1"/>
        <meta name="robots" content="noindex,nofollow"/>
        <section className="participant-signup__card">
            {/^[1-9]\d*$/.test(conferenceId) && Number.isSafeInteger(Number(conferenceId))
                ? <SignupContent key={conferenceId} conferenceId={conferenceId}/>
                : <h1>Конференция не найдена</h1>}
        </section>
    </main>;
}

function SignupContent({conferenceId}: {conferenceId: string}) {
    const [conference, setConference] = useState<Conference>();
    const [invitation, setInvitation] = useState<Invitation>();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [unavailable, setUnavailable] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [consent, setConsent] = useState(false);
    const [consentOutdated, setConsentOutdated] = useState(false);
    const lastRequest = useRef<{body: string; id: string} | null>(null);
    const submission = useRef<AbortController | null>(null);
    const resultHeading = useRef<HTMLHeadingElement>(null);
    const endpoint = `/api/public/signup/${conferenceId}`;

    useEffect(() => {
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort('timeout'), 15_000);
        async function load() {
            try {
                const info = await signupRequest<Conference>(endpoint, controller.signal);
                if (!controller.signal.aborted) {
                    setConference(info);
                    setConsentOutdated(false);
                }
            } catch (failure) {
                if (controller.signal.aborted && controller.signal.reason !== 'timeout') return;
                if (failure instanceof SignupError && failure.status === 404) {
                    setUnavailable(true);
                } else {
                    setError('Не удалось загрузить форму. Повторите попытку.');
                }
            } finally {
                window.clearTimeout(timeout);
                if (!controller.signal.aborted || controller.signal.reason === 'timeout') {
                    setLoading(false);
                }
            }
        }
        void load();
        return () => {
            window.clearTimeout(timeout);
            controller.abort();
        };
    }, [endpoint, attempt]);

    useEffect(() => () => submission.current?.abort(), []);

    useEffect(() => {
        if (invitation) resultHeading.current?.focus();
    }, [invitation]);

    function reload() {
        setError('');
        setLoading(true);
        setConsent(false);
        setAttempt(value => value + 1);
    }

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!conference || !consent || consentOutdated || submission.current) return;
        const fields = new FormData(event.currentTarget);
        const value = (name: string) => String(fields.get(name) ?? '').trim();
        const data = {
            last_name: value('last_name'),
            first_name: value('first_name'),
            middle_name: value('middle_name') || null,
            organization: value('organization') || null,
            position: value('position') || null,
            email: value('email').toLowerCase(),
            consent: true,
            consent_revision: conference.consent_revision,
        };
        const body = JSON.stringify(data);
        const controller = new AbortController();
        submission.current = controller;
        const timeout = window.setTimeout(() => controller.abort('timeout'), 15_000);
        setSubmitting(true);
        setError('');
        try {
            if (lastRequest.current?.body !== body) {
                lastRequest.current = {body, id: crypto.randomUUID()};
            }
            const result = await signupRequest<Invitation>(endpoint, controller.signal, JSON.stringify({
                ...data,
                request_id: lastRequest.current.id,
            }));
            if (!controller.signal.aborted) {
                lastRequest.current = null;
                setInvitation(result);
            }
        } catch (failure) {
            if (controller.signal.aborted && controller.signal.reason !== 'timeout') return;
            if (failure instanceof SignupError) {
                if (failure.status === 404) setUnavailable(true);
                setError(failure.message);
                if (failure.code === 'signup_consent_changed') {
                    setConsent(false);
                    setConsentOutdated(true);
                }
            } else {
                setError('Не удалось отправить форму. Попробуйте ещё раз.');
            }
        } finally {
            window.clearTimeout(timeout);
            submission.current = null;
            if (!controller.signal.aborted || controller.signal.reason === 'timeout') setSubmitting(false);
        }
    }

    if (unavailable) return <h1>Запись на конференцию закрыта</h1>;
    if (!conference) {
        if (loading) return <p role="status">Загружаем форму…</p>;
        return <>
            <h1>Не удалось открыть форму записи</h1>
            <p role="alert">{error}</p>
            <button type="button" className="btn btn_secondary" onClick={reload}>Повторить</button>
        </>;
    }
    if (invitation) {
        const png = `data:image/png;base64,${invitation.qr_png_base64}`;
        return <div className="participant-signup__result">
            <h1 ref={resultHeading} tabIndex={-1}>Вы записались на конференцию</h1>
            <p>{conference.title}</p>
            <img src={png} width="240" height="240" alt="QR-приглашение для терминала"/>
            <p>Покажите QR-код на терминале при входе.</p>
            <a className="btn btn_primary" href={png} download="invitation.png">Скачать QR-код</a>
            <p role="status">{invitationMail[invitation.mail_status]}</p>
        </div>;
    }

    const start = dateFormat.format(new Date(conference.date_from));
    const end = dateFormat.format(new Date(conference.date_to));
    return <>
        <h1>{conference.title}</h1>
        <p>{start === end ? start : `${start} — ${end}`}</p>
        {conference.venue && <p>{conference.venue}</p>}
        <form className="participant-signup__form" onSubmit={submit} aria-busy={submitting || loading}>
            <h2>Запись на конференцию</h2>
            <fieldset disabled={submitting || loading || consentOutdated}>
                <label>Фамилия<input name="last_name" autoComplete="family-name" required maxLength={100}/></label>
                <label>Имя<input name="first_name" autoComplete="given-name" required maxLength={100}/></label>
                <label>Отчество <small>(необязательно)</small>
                    <input name="middle_name" autoComplete="additional-name" maxLength={200}/>
                </label>
                <label>Организация <small>(необязательно)</small>
                    <input name="organization" autoComplete="organization" maxLength={200}/>
                </label>
                <label>Должность <small>(необязательно)</small>
                    <input name="position" autoComplete="organization-title" maxLength={200}/>
                </label>
                <label>Электронная почта
                    <input name="email" type="email" autoComplete="email" required maxLength={254}/>
                </label>
                <label className="participant-signup__consent">
                    <input type="checkbox" required checked={consent}
                           onChange={event => setConsent(event.target.checked)}/>
                    <span>{conference.consent_text}</span>
                </label>
                <button className="btn btn_primary" type="submit">
                    {submitting ? 'Отправляем…' : 'Записаться и получить QR-код'}
                </button>
            </fieldset>
            {error && <p role="alert" className="participant-signup__error">{error}</p>}
            {consentOutdated && !loading && <button type="button" className="btn btn_secondary" onClick={reload}>
                Обновить форму
            </button>}
        </form>
    </>;
}
