import {useAppDispatch, useAppSelector} from "~/hooks/redux";
import {resetToIdle} from "~/store/reducers/TerminalSlice";

export const SuccessFrame = () => {
    const {message} = useAppSelector(state => state.terminalReducer);
    const dispatch = useAppDispatch();
    return (
        <>
            <h1 className="terminal_title">Успешно!</h1>
            <p className="terminal_subtitle">{message}</p>
            <button
                className="btn btn_primary"
                style={{marginTop: '24px', maxWidth: '300px'}}
                onClick={() => dispatch(resetToIdle())}
            >
                Готово
            </button>
        </>
    );
};
