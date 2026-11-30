import {useAppDispatch, useAppSelector} from '~/hooks/redux';
import {resetPairing, resumePairing} from '~/store/reducers/TerminalSlice';

/** Ожидание подтверждения и понятные экраны для отклонённой/просроченной заявки. */
export const PairingStatusFrame = () => {
    const dispatch = useAppDispatch();
    const {pairing} = useAppSelector(state => state.terminalReducer);

    if (pairing.status === 'claiming') {
        return (
            <>
                <div className="terminal_spinner"/>
                <h1 className="terminal_title">Отправляем заявку</h1>
                <p className="terminal_subtitle">Подождите несколько секунд…</p>
            </>
        );
    }

    if (pairing.status === 'pending') {
        return (
            <>
                <div className="terminal_spinner"/>
                <h1 className="terminal_title">Ожидайте подтверждения</h1>
                <p className="terminal_subtitle">
                    Заявка на подключение отправлена администратору.
                    {pairing.name ? ` Терминал: «${pairing.name}».` : ''}
                </p>
                <button className="btn btn_secondary" onClick={() => dispatch(resetPairing())}>
                    Ввести другой код
                </button>
            </>
        );
    }

    if (pairing.status === 'rejected') {
        return (
            <>
                <div className="terminal_error_icon">!</div>
                <h1 className="terminal_title">Заявка отклонена</h1>
                <p className="terminal_subtitle">
                    {pairing.message ?? 'Администратор отклонил подключение этого терминала.'}
                    {' '}Запросите новый код и попробуйте ещё раз.
                </p>
                <button className="btn btn_primary" onClick={() => dispatch(resetPairing())}>
                    Ввести новый код
                </button>
            </>
        );
    }

    if (pairing.status === 'expired') {
        return (
            <>
                <div className="terminal_error_icon">!</div>
                <h1 className="terminal_title">Срок заявки истёк</h1>
                <p className="terminal_subtitle">
                    {pairing.message ?? 'Заявка на подключение устарела.'}
                    {' '}Запросите у администратора новый код.
                </p>
                <button className="btn btn_primary" onClick={() => dispatch(resetPairing())}>
                    Ввести новый код
                </button>
            </>
        );
    }

    // status === 'error': не удалось узнать статус; заявка могла остаться в силе
    return (
        <>
            <div className="terminal_error_icon">!</div>
            <h1 className="terminal_title">Нет ответа от сервера</h1>
            <p className="terminal_subtitle">
                {pairing.message ?? 'Не удалось узнать статус заявки. Проверьте связь.'}
            </p>
            <div className="terminal_actions">
                {pairing.requestId !== null && (
                    <button className="btn btn_primary" onClick={() => dispatch(resumePairing())}>
                        Продолжить ожидание
                    </button>
                )}
                <button className="btn btn_secondary" onClick={() => dispatch(resetPairing())}>
                    Ввести новый код
                </button>
            </div>
        </>
    );
};
