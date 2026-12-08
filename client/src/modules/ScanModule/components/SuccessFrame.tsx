import { useAppDispatch, useAppSelector } from "~/hooks/redux";
import { resetToIdle } from "~/store/reducers/TerminalSlice";

export const SuccessFrame = () => {
    const dispatch = useAppDispatch();
    const { message } = useAppSelector(state => state.terminalReducer);

    return (
        <>
            <h1 className="terminal_title">Успешно!</h1>
            <p className="terminal_subtitle">{message}</p>
            <button 
                className="btn btn_primary" 
                style={{ maxWidth: '300px', marginTop: '24px' }}
                onClick={() => dispatch(resetToIdle())}
            >
                Готово
            </button>
        </>
    );
};