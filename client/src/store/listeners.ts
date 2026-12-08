import { isAnyOf } from '@reduxjs/toolkit';
import { startAppListening } from "~/store/listenerMiddleware";
import {
    claimTerminalPairing,
    confirmRegistration,
    fetchTerminalJob,
    pingTerminal,
    pollTerminalPairing,
    resetPairing,
    resetToIdle,
    resumePairing,
    showResult,
    terminalMounted,
    terminalUnmounted,
} from "~/store/reducers/TerminalSlice";
import {
    registerParticipantFromDesk,
    reprintSticker,
    foreignCode,
    getPrintJob,
} from "~/store/reducers/AdminSlice";
import { setTerminalToken } from "~/api/terminalApi";
import { AUTO_RESET_TIMEOUT, FINISH_OR_ERROR_RESET_TIMEOUT } from "~/config/consts";

export function registerListeners() {
    startAppListening({
        matcher: isAnyOf(terminalMounted, terminalUnmounted),
        effect: async (action, api) => {
            api.cancelActiveListeners();
            if (terminalUnmounted.match(action)) return;

            while (!api.signal.aborted) {
                const request = api.dispatch(pingTerminal());
                const cancel = () => request.abort();
                api.signal.addEventListener('abort', cancel, { once: true });
                const result = await request;
                api.signal.removeEventListener('abort', cancel);
                if (api.signal.aborted) return;

                if (pingTerminal.rejected.match(result) &&
                    ['invalid_device_token', 'not_found'].includes(result.payload?.code ?? '')) {
                    const { pairing } = api.getState().terminalReducer;
                    if (pairing.requestId === null) api.dispatch(resetPairing());
                    return;
                }
                await api.delay(3000);
            }
        },
    });

    startAppListening({
        matcher: isAnyOf(claimTerminalPairing.fulfilled, resumePairing),
        effect: async (_, api) => {
            api.cancelActiveListeners();

            while (!api.signal.aborted) {
                const state = api.getState().terminalReducer;
                if (!state.mounted) return;
                if (state.pairing.requestId === null || state.pairing.secret === null) return;
                if (state.pairing.status === 'idle' || state.pairing.status === 'approved') return;
                const requestId = state.pairing.requestId;

                const result = await api.dispatch(pollTerminalPairing());
                if (api.signal.aborted) return;
                if (!api.getState().terminalReducer.mounted) return;

                if (pollTerminalPairing.rejected.match(result)) {
                    const { code, kind } = result.payload ?? {};
                    if (code === 'pairing_not_found') return;
                    if (kind === 'system') {
                        if (api.getState().terminalReducer.pairing.requestId !== requestId) return;
                        await api.delay(3000);
                        continue;
                    }
                    return;
                }

                const { status, token } = result.payload;
                if (status === 'approved' || status === 'claimed') {
                    if (token) {
                        setTerminalToken(token);
                        api.dispatch(terminalMounted());
                    }
                    return;
                }
                if (status === 'rejected' || status === 'expired') return;
                if (api.getState().terminalReducer.pairing.requestId !== requestId) return;

                await api.delay(3000);
            }
        },
    });

    startAppListening({
        predicate: (_, currentState, previousState) => {
            return (
                previousState.terminalReducer.screen !== 'confirm' &&
                currentState.terminalReducer.screen === 'confirm'
            );
        },
        effect: async (_, api) => {
            api.cancelActiveListeners();

            const timeout = api.getState().terminalReducer.ping?.settings.idle_timeout_s
                ? api.getState().terminalReducer.ping!.settings.idle_timeout_s * 1000
                : AUTO_RESET_TIMEOUT;

            const acted = await api.condition(
                (_, state) => state.terminalReducer.screen !== 'confirm',
                timeout
            );

            if (!acted) {
                api.dispatch(resetToIdle());
            }
        },
    });

    startAppListening({
        predicate: (_, currentState, previousState) => {
            const wasFinal = previousState.terminalReducer.screen === 'success' || previousState.terminalReducer.screen === 'error';
            const isFinal = currentState.terminalReducer.screen === 'success' || currentState.terminalReducer.screen === 'error';
            return !wasFinal && isFinal;
        },
        effect: async (_, api) => {
            api.cancelActiveListeners();

            const timeout = api.getState().terminalReducer.ping?.settings.result_screen_s
                ? api.getState().terminalReducer.ping!.settings.result_screen_s * 1000
                : FINISH_OR_ERROR_RESET_TIMEOUT;

            const returned = await api.condition((_, state) =>
                !['success', 'error'].includes(state.terminalReducer.screen), timeout);

            if (!returned) {
                api.dispatch(resetToIdle());
            }
        },
    });

    startAppListening({
        actionCreator: confirmRegistration.fulfilled,
        effect: async (action, api) => {
            if (!action.payload.print_job_id) return;

            const printJobId = action.payload.print_job_id;
            const timeout = 15_000;
            const startedAt = Date.now();

            while (Date.now() - startedAt < timeout) {
                await api.delay(500);

                const res = await api.dispatch(fetchTerminalJob(printJobId));

                if (fetchTerminalJob.fulfilled.match(res)) {
                    const status = res.payload.status;
                    if (status === 'done' || status === 'error') {
                        return;
                    }
                }
            }

            api.dispatch(showResult({
                screen: 'error',
                message: 'Вы зарегистрированы, но наклейку напечатать не удалось. Обратитесь к стойке регистрации',
            }));
        },
    });

    startAppListening({
        matcher: isAnyOf(
            registerParticipantFromDesk.fulfilled,
            reprintSticker.fulfilled,
            foreignCode.fulfilled
        ),
        effect: async (action, api) => {
            if (!('payload' in action) || !action.payload || typeof action.payload !== 'object') return;
            
            const printJobId = 'print_job_id' in action.payload 
                ? (action.payload as { print_job_id: number | null }).print_job_id 
                : null;

            if (!printJobId) return;

            const timeout = 15_000;
            const startedAt = Date.now();

            while (Date.now() - startedAt < timeout) {
                await api.delay(500);

                const res = await api.dispatch(getPrintJob(printJobId));
                
                if (getPrintJob.fulfilled.match(res)) {
                    const status = res.payload.status;
                    if (status === 'done' || status === 'error') {
                        if (status === 'error') {
                            console.warn(`Ошибка печати на стойке: ${res.payload.error}`);
                        }
                        return;
                    }
                }
            }
        },
    });
}