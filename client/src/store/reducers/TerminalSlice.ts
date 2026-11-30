import {createAsyncThunk, createSlice, type PayloadAction} from "@reduxjs/toolkit";
import type {Errors} from "~/models/Errors";
import {parseError} from "~/utils/ParseError";
import type {
    ConfirmIn,
    ConfirmOut,
    PingOut,
    ReportErrorIn,
    ReportErrorOut,
    ScanFound,
    TerminalPairingClaimOut,
    TerminalPairingStatusOut,
    TerminalPrintJobOut
} from "~/models/api";
import {type ScanResult, TerminalService} from "~/services/TerminalService";
import {setTerminalToken} from "~/api/terminalApi";

export type TerminalScreen =
    | 'idle'
    | 'scanning'
    | 'confirm'
    | 'printing'
    | 'success'
    | 'error';

export type TerminalConnection = 'online' | 'offline' | 'disabled' | 'unpaired' | 'unknown';

/** Экран подключения терминала по коду конференции. */
export type PairingStatus = 'idle' | 'claiming' | 'pending' | 'approved' | 'rejected' | 'expired' | 'error';

export interface PairingState {
    status: PairingStatus;
    requestId: number | null;
    secret: string | null;
    name: string;
    expiresAt: string | null;
    message: string | null;
    error: Errors | null;
}

export interface TerminalState {
    connection: TerminalConnection;
    ping: PingOut | null;
    pingFailures: number;
    /** Экран терминала открыт: опрос сервера нужен только пока он смонтирован. */
    mounted: boolean;

    pairing: PairingState;

    screen: TerminalScreen;
    message: string | null;

    scanId: string | null;
    participant: ScanFound['participant'] | null;
    idempotencyKey: string | null;

    printJobId: number | null;
    printStatus: TerminalPrintJobOut | null;

    error: Errors | null;
}

const PAIRING_KEY = 'rs_terminal_pairing';

interface StoredPairing {
    request_id: number;
    secret: string;
    name: string;
    expires_at: string | null;
}

function readStoredPairing(): StoredPairing | null {
    try {
        const raw = localStorage.getItem(PAIRING_KEY);
        if (!raw) return null;
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed !== 'object' || parsed === null) return null;
        const stored = parsed as Partial<StoredPairing>;
        if (typeof stored.request_id !== 'number' || !Number.isSafeInteger(stored.request_id)) return null;
        if (typeof stored.secret !== 'string' || stored.secret.length < 32) return null;
        return {
            request_id: stored.request_id,
            secret: stored.secret,
            name: typeof stored.name === 'string' ? stored.name : '',
            expires_at: typeof stored.expires_at === 'string' ? stored.expires_at : null,
        };
    } catch {
        return null;
    }
}

function writeStoredPairing(stored: StoredPairing | null) {
    try {
        if (stored === null) localStorage.removeItem(PAIRING_KEY);
        else localStorage.setItem(PAIRING_KEY, JSON.stringify(stored));
    } catch {
        // localStorage недоступен — заявка живёт до перезагрузки страницы
    }
}

/** Секрет заявки: генерируется терминалом и в URL/логи не попадает. */
function createSecret(): string {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

const storedPairing = readStoredPairing();

const initialPairing: PairingState = storedPairing === null
    ? {status: 'idle', requestId: null, secret: null, name: '', expiresAt: null, message: null, error: null}
    : {
        status: 'pending',
        requestId: storedPairing.request_id,
        secret: storedPairing.secret,
        name: storedPairing.name,
        expiresAt: storedPairing.expires_at,
        message: null,
        error: null,
    };

const initialState: TerminalState = {
    connection: 'unknown',
    ping: null,
    pingFailures: 0,
    mounted: false,

    pairing: initialPairing,

    screen: 'idle',
    message: null,

    scanId: null,
    participant: null,
    idempotencyKey: null,

    printJobId: null,
    printStatus: null,

    error: null,
};


export const pingTerminal = createAsyncThunk<
    PingOut,
    void,
    { rejectValue: Errors }
>(
    'terminal/pingTerminal',
    async (_, {rejectWithValue, signal}) => {
        try {
            const response = await TerminalService.ping(signal)
            return response.data
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
)

export const scanCode = createAsyncThunk<
    ScanResult,
    string,
    { rejectValue: Errors }
>(
    'terminal/scanCode',
    async (raw, {rejectWithValue}) => {
        try {
            const response = await TerminalService.scan(raw)
            return response.data
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    },
    {
        condition: (_, {getState}) => {
            const {connection, ping, screen} = (getState() as {terminalReducer: TerminalState}).terminalReducer;
            return connection === 'online' && !!ping?.conference &&
                (screen === 'idle' || screen === 'success' || screen === 'error');
        },
    }
)

export const confirmRegistration = createAsyncThunk<
    ConfirmOut,
    { data: ConfirmIn, idempotencyKey: string },
    { rejectValue: Errors }
>(
    'terminal/confirmRegistration',
    async ({data, idempotencyKey}, {rejectWithValue}) => {
        try {
            const response = await TerminalService.confirm(data, idempotencyKey);
            return response.data
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
)

export const reportError = createAsyncThunk<
    ReportErrorOut,
    ReportErrorIn,
    { rejectValue: Errors }
>(
    'terminal/reportError',
    async (data, {rejectWithValue}) => {
        try {
            const response = await TerminalService.reportError(data)
            return response.data
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
)

export const fetchTerminalJob = createAsyncThunk<
    TerminalPrintJobOut,
    number,
    { rejectValue: Errors }
>(
    'terminal/fetchTerminalJob',
    async (id, {rejectWithValue}) => {
        try {
            const response = await TerminalService.getTerminalJob(id)
            return response.data
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
)

export const claimTerminalPairing = createAsyncThunk<
    {claim: TerminalPairingClaimOut; secret: string; name: string},
    {code: string; name: string},
    { rejectValue: Errors }
>(
    'terminal/claimPairing',
    async ({code, name}, {rejectWithValue}) => {
        try {
            const secret = createSecret();
            const response = await TerminalService.pairingClaim({
                code: code.trim(), name: name.trim(), secret,
            });
            return {claim: response.data, secret, name: name.trim()};
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
)

export const pollTerminalPairing = createAsyncThunk<
    TerminalPairingStatusOut,
    void,
    { rejectValue: Errors }
>(
    'terminal/pollPairing',
    async (_, {getState, rejectWithValue}) => {
        const {pairing} = (getState() as {terminalReducer: TerminalState}).terminalReducer;
        if (pairing.requestId === null || pairing.secret === null) {
            return rejectWithValue({
                errorType: 'unknownError', kind: 'business',
                message: 'Заявка на подключение не найдена', code: 'pairing_not_found',
            });
        }
        try {
            const response = await TerminalService.pairingStatus({
                request_id: pairing.requestId, secret: pairing.secret,
            });
            return response.data;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
)

export const terminalSlice = createSlice({
    name: 'terminal',
    initialState,
    reducers: {
        terminalMounted(state) {
            state.mounted = true;
        },
        terminalUnmounted(state) {
            state.mounted = false;
        },
        /** Вернуться к форме ввода кода: отклонённая/просроченная заявка или смена кода. */
        resetPairing(state) {
            state.pairing = {
                status: 'idle', requestId: null, secret: null, name: state.pairing.name,
                expiresAt: null, message: null, error: null,
            };
            writeStoredPairing(null);
        },
        /** Продолжить ожидание уже отправленной заявки после перезагрузки страницы. */
        resumePairing(state) {
            if (state.pairing.requestId !== null && state.pairing.secret !== null) {
                state.pairing.status = 'pending';
                state.pairing.error = null;
                state.pairing.message = null;
            }
        },
        resetToIdle(state) {
            state.screen = 'idle';
            state.message = null;
            state.scanId = null;
            state.participant = null;
            state.idempotencyKey = null;
            state.printJobId = null;
            state.printStatus = null;
            state.error = null;
        },
        clearError(state) {
            state.error = null;
        },
        showConfirmScreen(state, action: PayloadAction<ScanFound>) {
            state.screen = 'confirm';
            state.scanId = action.payload.scan_id;
            state.participant = action.payload.participant;
            state.idempotencyKey = crypto.randomUUID();
            state.message = null;
            state.error = null;
        },
        showResult(state, action: PayloadAction<{ screen: 'success' | 'error'; message: string }>) {
            state.screen = action.payload.screen;
            state.message = action.payload.message;
        },
        setOffline(state) {
            state.connection = 'offline';
            state.screen = 'idle';
            state.message = 'Нет связи с сервером. Обратитесь к стойке регистрации';
        },
        setTerminalDisabled(state) {
            state.connection = 'disabled';
            state.message = 'Терминал не работает, воспользуйтесь соседним';
        },
    },
    extraReducers: (builder) => {

        builder.addCase(pingTerminal.rejected, (state, action) => {
            if (action.meta.aborted) return;
            state.pingFailures += 1;
            const code = action.payload?.code;

            if (code === 'terminal_disabled') {
                state.connection = 'disabled';
                state.message = action.payload?.message ?? 'Терминал недоступен';
            } else if (code === 'invalid_device_token' || code === 'not_found') {
                // Токена нет или его отозвали: нужен экран подключения по коду, не «поломка»
                state.connection = 'unpaired';
                state.ping = null;
                state.message = null;
            } else if (state.pingFailures >= 2) {
                state.connection = 'offline';
            }
        })
        builder.addCase(pingTerminal.fulfilled, (state, action) => {
            state.connection = 'online'

            state.pingFailures = 0
            state.ping = action.payload
        })

        builder.addCase(claimTerminalPairing.pending, (state) => {
            state.pairing.status = 'claiming';
            state.pairing.error = null;
            state.pairing.message = null;
        })
        builder.addCase(claimTerminalPairing.rejected, (state, action) => {
            // Остаёмся на форме: показываем, что код не подошёл, и даём ввести другой
            state.pairing.status = 'idle';
            state.pairing.error = action.payload ?? null;
            state.pairing.message = action.payload?.message ?? 'Не удалось отправить заявку';
        })
        builder.addCase(claimTerminalPairing.fulfilled, (state, action) => {
            const {claim, secret, name} = action.payload;
            state.pairing = {
                status: 'pending',
                requestId: claim.request_id,
                secret,
                name,
                expiresAt: claim.expires_at,
                message: 'Заявка отправлена. Ожидайте подтверждения администратора.',
                error: null,
            };
            writeStoredPairing({
                request_id: claim.request_id,
                secret,
                name,
                expires_at: claim.expires_at,
            });
        })

        builder.addCase(pollTerminalPairing.fulfilled, (state, action) => {
            const {status, token, message} = action.payload;
            if (status === 'approved' || status === 'claimed') {
                if (token) {
                    // Токен сохраняет слушатель; здесь только экран
                    state.pairing.status = 'approved';
                    state.pairing.message = 'Терминал подключён';
                    state.pairing.error = null;
                    state.pairing.requestId = null;
                    state.pairing.secret = null;
                    state.connection = 'unknown';
                    writeStoredPairing(null);
                }
                return;
            }
            if (status === 'rejected') {
                state.pairing.status = 'rejected';
                state.pairing.message = message ?? 'Заявка отклонена администратором';
                state.pairing.requestId = null;
                state.pairing.secret = null;
                writeStoredPairing(null);
                return;
            }
            if (status === 'expired') {
                state.pairing.status = 'expired';
                state.pairing.message = message ?? 'Срок действия заявки истёк. Запросите новый код';
                state.pairing.requestId = null;
                state.pairing.secret = null;
                writeStoredPairing(null);
            }
        })
        builder.addCase(pollTerminalPairing.rejected, (state, action) => {
            if (action.meta.aborted) return;
            const code = action.payload?.code;
            if (code === 'pairing_not_found' || code === 'pairing_expired') {
                state.pairing.status = 'expired';
                state.pairing.message = code === 'pairing_expired'
                    ? 'Срок действия заявки истёк. Запросите новый код'
                    : 'Заявка больше не существует. Запросите новый код';
                state.pairing.requestId = null;
                state.pairing.secret = null;
                writeStoredPairing(null);
                return;
            }
            state.pairing.status = 'error';
            state.pairing.error = action.payload ?? null;
            state.pairing.message = action.payload?.message ?? 'Не удалось узнать статус заявки';
        })

        builder.addCase(scanCode.pending, (state) => {
            state.screen = 'scanning'
            state.scanId = null
            state.participant = null
            state.printJobId = null
            state.message = null
            state.error = null
        })
        builder.addCase(scanCode.rejected, (state, action) => {
            state.screen = 'error'
            state.error = action.payload ?? null
            state.message = action.payload?.message ?? 'Не удалось отсканировать код'
        })
        builder.addCase(scanCode.fulfilled, (state, action) => {
            const {result} = action.payload
            if (result === 'found') {
                state.screen = 'confirm'
                state.scanId = action.payload.scan_id
                state.participant = action.payload.participant
                state.idempotencyKey = crypto.randomUUID()
                state.message = null
            } else if (result === 'already_registered') {
                state.screen = 'error'
                state.message = action.payload.message
            } else if (result === 'not_found') {
                state.screen = 'error'
                state.message = action.payload.message
            }
        })

        builder.addCase(confirmRegistration.pending, (state) => {
            state.screen = 'printing'
            state.error = null
        })
        builder.addCase(confirmRegistration.rejected, (state, action) => {
            state.screen = 'error'
            state.error = action.payload ?? null
            state.message = action.payload?.message ?? 'Не удалось зарегистрировать'
        })
        builder.addCase(confirmRegistration.fulfilled, (state, action) => {
            const {result, message, print_job_id} = action.payload

            if (result === 'already_registered') {
                state.screen = 'error'
                state.message = message
                return
            }

            if (print_job_id) {
                state.screen = 'printing'
                state.printJobId = print_job_id
            } else {
                state.screen = 'success'
                state.message = message
            }
        })

        builder.addCase(reportError.rejected, (state, action) => {
            state.screen = 'error'
            state.error = action.payload ?? null
            state.message = action.payload?.message ?? 'Не удалось сообщить об ошибке'
        })
        builder.addCase(reportError.fulfilled, (state, action) => {
            state.screen = 'success'
            state.message = action.payload.message
        })

        builder.addCase(fetchTerminalJob.fulfilled, (state, action) => {
            const job = action.payload
            state.printStatus = job

            if (job.status === 'done') {
                state.screen = 'success'
                state.message = job.message
            } else if (job.status === 'error') {
                state.screen = 'error'
                state.message = job.message
            }
        })
    }
})

export const {
    resetToIdle,
    resetPairing,
    resumePairing,
    setOffline,
    setTerminalDisabled,
    showResult,
    showConfirmScreen,
    clearError,
    terminalMounted,
    terminalUnmounted
} = terminalSlice.actions

export const terminalReducer = terminalSlice.reducer;
