import {useAppDispatch, useAppSelector} from "~/hooks/redux";
import {resetToIdle} from "~/store/reducers/TerminalSlice";

export const ErrorFrame = () => {
    const {message} = useAppSelector(state => state.terminalReducer);
    const dispatch = useAppDispatch();
    return (
        <>
            <div className="terminal_error_icon">!</div>
            <h1 className="terminal_title">Внимание</h1>
            <p className="terminal_subtitle">{message}</p>
            <button
                className="btn btn_secondary"
                style={{marginTop: '24px', maxWidth: '300px'}}
                onClick={() => dispatch(resetToIdle())}
            >
                Готово
            </button>
        </>
    );
};
