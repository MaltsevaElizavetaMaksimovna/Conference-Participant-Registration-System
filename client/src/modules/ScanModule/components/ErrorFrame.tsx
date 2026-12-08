import { useAppDispatch, useAppSelector } from "~/hooks/redux";
import { resetToIdle } from "~/store/reducers/TerminalSlice";

export const ErrorFrame = () => {
    const dispatch = useAppDispatch();
    const { message } = useAppSelector(state => state.terminalReducer);

    return (
        <>
            <div className="terminal_error_icon">!</div>
            <h1 className="terminal_title">Внимание</h1>
            <p className="terminal_subtitle">{message}</p>
            <button 
                className="btn btn_secondary" 
                style={{ maxWidth: '300px', marginTop: '24px' }}
                onClick={() => dispatch(resetToIdle())}
            >
                Готово
            </button>
        </>
    );
};