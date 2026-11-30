import React, {useState} from 'react';
import {useAppDispatch, useAppSelector} from '~/hooks/redux';
import {claimTerminalPairing} from '~/store/reducers/TerminalSlice';

/** Экран подключения: код конференции из панели и имя терминала. */
export const ConnectionFrame = () => {
    const dispatch = useAppDispatch();
    const {pairing, ping} = useAppSelector(state => state.terminalReducer);
    const [code, setCode] = useState('');
    const [name, setName] = useState(pairing.name);
    const [submitting, setSubmitting] = useState(false);

    const unbound = ping !== null && ping.conference === null;

    const handleSubmit = async (event: React.SubmitEvent) => {
        event.preventDefault();
        if (submitting) return;
        setSubmitting(true);
        try {
            await dispatch(claimTerminalPairing({code, name})).unwrap();
        } catch {
            // ошибка показана из состояния pairing.error
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <>
            <h1 className="terminal_title">Подключение терминала</h1>
            <p className="terminal_subtitle">
                {unbound
                    ? 'Терминал не привязан к конференции. Введите код, который выдал администратор в панели.'
                    : 'Введите код конференции и имя терминала. Администратор подтвердит подключение.'}
            </p>

            <form onSubmit={handleSubmit} className="terminal_connect_form">
                <label>
                    Код подключения
                    <input
                        className="modal_input terminal_connect_input"
                        value={code}
                        onChange={e => setCode(e.target.value)}
                        placeholder="Например K7F2-QMX9"
                        autoComplete="off"
                        autoFocus
                        required
                    />
                </label>
                <label>
                    Имя терминала
                    <input
                        className="modal_input terminal_connect_input"
                        value={name}
                        onChange={e => setName(e.target.value)}
                        placeholder="Например Терминал 1"
                        maxLength={100}
                        required
                    />
                </label>

                {pairing.error && (
                    <p role="alert" className="terminal_connect_error">
                        {pairing.error.message}
                    </p>
                )}

                <button type="submit" className="btn btn_primary" disabled={submitting}>
                    {submitting ? 'Отправляем заявку…' : 'Подключить терминал'}
                </button>
            </form>

            <p className="terminal_connect_hint">
                Код выдаётся в панели: «Настройки → Конференции → Код подключения».
            </p>
        </>
    );
};
