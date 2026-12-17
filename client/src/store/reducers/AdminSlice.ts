import {createAsyncThunk, createSlice, isAnyOf, type PayloadAction} from "@reduxjs/toolkit";
import type {
    CheckDuplicatesIn,
    DuplicatesOut,
    PageParticipantShort, ParticipantCard,
    ParticipantCreatedOut, ParticipantCreateIn, ParticipantShort, ParticipantStats, ParticipantUpdateIn, PrinterOut,
    PrintJobOut,
    PrintJobRefOut,
    RegisterIn,
    RegisterOut
} from "~/models/api";
import type {AsyncStatus} from "~/store/reducers/ConferenceSlice";
import type {Errors} from "~/models/Errors";
import {type ParticipantListParams, ParticipantService} from "~/services/ParticipantService";
import {parseError} from "~/utils/ParseError";
import {DeskService} from "~/services/DeskService";

type ParticipantFilters = Required<ParticipantListParams>;

interface AdminThunkState {
    adminReducer: AdminState;
    conferenceReducer: {currentId: number | null};
}

function currentConferenceId(state: unknown): number | null {
    return (state as AdminThunkState).conferenceReducer.currentId;
}

export interface AdminState {
    participants: ParticipantShort[];
    listTotal: number;
    listRequestId: string | null;
    statsRequestId: string | null;
    cardRequestId: string | null;
    listStatus: AsyncStatus;
    listError: Errors | null;

    filters: ParticipantFilters;

    selected: ParticipantCard | null;
    selectedStatus: AsyncStatus;
    selectedError: Errors | null;
    selectedId: number | null;

    stats: ParticipantStats | null;

    printers: PrinterOut[];
    panelPrinterId: number | null;

    actionStatus: AsyncStatus;
    actionError: Errors | null;
    lastPrintJobId: number | null;
}

const initialFilters: ParticipantFilters = {
    q: '',
    filter: 'all',
    sort: 'name',
    limit: 50,
    offset: 0,
};

const initialState: AdminState = {
    participants: [],
    listTotal: 0,
    listRequestId: null,
    statsRequestId: null,
    selectedId: null,
    cardRequestId: null,
    listStatus: 'idle',
    listError: null,

    filters: initialFilters,

    selected: null,
    selectedStatus: 'idle',
    selectedError: null,

    stats: null,

    printers: [],
    panelPrinterId: null,

    actionStatus: 'idle',
    actionError: null,
    lastPrintJobId: null,
};

export const fetchParticipants = createAsyncThunk<
    PageParticipantShort,
    ParticipantListParams | void,
    { rejectValue: Errors }
>(
    'admin/fetchParticipants',
    async (params, {getState, rejectWithValue, signal}) => {
        const state = getState() as AdminThunkState;
        const conferenceId = state.conferenceReducer.currentId!;
        try {
            const {filters} = state.adminReducer;
            const response = await ParticipantService.list({...filters, ...params, conference_id: conferenceId}, signal);
            return response.data
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    },
    {
        condition: (_, {getState}) => currentConferenceId(getState()) !== null,
    }
)

export const fetchParticipantsStats = createAsyncThunk<
    ParticipantStats,
    void,
    { rejectValue: Errors }
>(
    'admin/fetchParticipantsStats',
    async (_, {getState, rejectWithValue, signal}) => {
        const conferenceId = currentConferenceId(getState())!;
        try {
            const response = await ParticipantService.stats(conferenceId, signal);
            return response.data
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    },
    {
        condition: (_, {getState}) => currentConferenceId(getState()) !== null,
    }
)

export const fetchParticipantById = createAsyncThunk<
    ParticipantCard,
    number,
    { rejectValue: Errors }
>(
    'admin/fetchParticipantById',
    async (id, {rejectWithValue}) => {
        try {
            return (await ParticipantService.getById(id)).data;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
)

export const createParticipant = createAsyncThunk<
    ParticipantCreatedOut,
    Omit<ParticipantCreateIn, 'conference_id'>,
    { rejectValue: Errors }
>(
    'admin/createParticipant',
    async (data, {getState, rejectWithValue}) => {
        const conferenceId = currentConferenceId(getState())!;
        try {
            const response = await ParticipantService.create({...data, conference_id: conferenceId});
            return response.data
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    },
    {
        condition: (_, {getState}) => currentConferenceId(getState()) !== null,
    }
)

export const updateParticipant = createAsyncThunk<
    ParticipantCard,
    { id: number, data: ParticipantUpdateIn },
    { rejectValue: Errors }
>(
    'admin/updateParticipant',
    async ({id, data}, {rejectWithValue}) => {
        try {
            const response = await ParticipantService.update(id, data);
            return response.data
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
)

export const uploadParticipantPhoto = createAsyncThunk<
    ParticipantCard,
    { id: number; file: File },
    { rejectValue: Errors }
>(
    'admin/uploadParticipantPhoto',
    async ({id, file}, {rejectWithValue}) => {
        try {
            const response = await ParticipantService.uploadPhoto(id, file);
            return response.data;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const checkDuplicates = createAsyncThunk<
    DuplicatesOut,
    Omit<CheckDuplicatesIn, 'conference_id'>,
    { rejectValue: Errors }
>(
    'admin/checkDuplicates',
    async (data, {getState, rejectWithValue}) => {
        const conferenceId = currentConferenceId(getState())!;
        try {
            const response = await ParticipantService.checkDuplicates({...data, conference_id: conferenceId});
            return response.data
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    },
    {
        condition: (_, {getState}) => currentConferenceId(getState()) !== null,
    }
)

export const registerParticipantFromDesk = createAsyncThunk<
    RegisterOut,
    { id: number, data: RegisterIn },
    { rejectValue: Errors }
>(
    'admin/registerParticipantFromDesk',
    async ({id, data}, {rejectWithValue}) => {
        try {
            const response = await DeskService.register(id, data);
            return response.data
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
)

export const reprintSticker = createAsyncThunk<
    PrintJobRefOut,
    number,
    { rejectValue: Errors }
>(
    'admin/reprintSticker',
    async (id, {rejectWithValue}) => {
        try {
            const response = await DeskService.reprint(id);
            return response.data
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
)

export const foreignCode = createAsyncThunk<
    PrintJobRefOut,
    number,
    { rejectValue: Errors }
>(
    'admin/foreignCode',
    async (id, {rejectWithValue}) => {
        try {
            const response = await DeskService.foreignCode(id);
            return response.data
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
)

export const getPrintJob = createAsyncThunk<
    PrintJobOut,
    number,
    { rejectValue: Errors }
>(
    'admin/getPrintJob',
    async (id, {rejectWithValue}) => {
        try {
            const response = await DeskService.getPrintJob(id);
            return response.data
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
)

export const fetchPrinters = createAsyncThunk<
    PrinterOut[],
    void,
    { rejectValue: Errors }
>(
    'admin/fetchPrinters',
    async (_, {rejectWithValue}) => {
        try {
            const response = await DeskService.listPrinters();
            return response.data
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
)


export const adminSlice = createSlice({
    name: 'admin',
    initialState,
    reducers: {
        setFilters(state, action: PayloadAction<Partial<ParticipantFilters>>) {
            state.filters = {...state.filters, ...action.payload};
            state.listRequestId = null;
            state.participants = [];
            state.listStatus = 'loading';
        },
        resetFilters(state) {
            state.filters = initialFilters;
        },
        resetForConference(state) {
            state.participants = [];
            state.listTotal = 0;
            state.listStatus = 'idle';
            state.listError = null;
            if (state.filters.offset !== 0) state.filters = {...state.filters, offset: 0};
            state.stats = null;
            state.selectedId = null;
            state.selected = null;
            state.selectedStatus = 'idle';
            state.selectedError = null;
        },
        selectParticipant(state, action: PayloadAction<number>) {
            state.selectedId = action.payload;
            state.selected = null;
            state.selectedStatus = 'loading';
            state.selectedError = null;
            state.actionError = null;
            state.cardRequestId = null;
        },
        clearSelected(state) {
            state.selectedId = null;
            state.cardRequestId = null;
            state.selected = null;
            state.selectedStatus = 'idle';
            state.selectedError = null;
        },
        clearActionError(state) {
            state.actionError = null;
        },
        updateParticipantFromSSE(state, action: PayloadAction<{
            id: number;
            status: ParticipantShort['status'];
            flags: ParticipantShort['flags']
        }>) {
            const {id, status, flags} = action.payload;
            const idx = state.participants.findIndex((p) => p.id === id);
            if (idx !== -1) {
                state.participants[idx].status = status;
                state.participants[idx].flags = flags;
            }
            if (state.selected?.id === id) {
                state.selected.status = status;
            }
        },
        updateStatsFromSSE(state, action: PayloadAction<ParticipantStats>) {
            state.statsRequestId = null;
            state.stats = action.payload;
        },
    },
    extraReducers: (builder) => {

        builder.addCase(fetchParticipants.pending, (state, action) => {
            state.listRequestId = action.meta.requestId;
            if (!state.participants.length) state.listStatus = 'loading'
            state.listError = null
        })
        builder.addCase(fetchParticipants.rejected, (state, action) => {
            if (state.listRequestId !== action.meta.requestId) return;
            state.listRequestId = null;
            state.listStatus = 'error'
            state.listError = action.payload ?? null;
        })
        builder.addCase(fetchParticipants.fulfilled, (state, action) => {
            if (state.listRequestId !== action.meta.requestId) return;
            state.listRequestId = null;
            state.listStatus = 'success'
            state.participants = action.payload.items;
            state.listTotal = action.payload.total;
        })

        builder.addCase(fetchParticipantsStats.pending, (state, action) => {
            state.statsRequestId = action.meta.requestId;
        })
        builder.addCase(fetchParticipantsStats.fulfilled, (state, action) => {
            if (state.statsRequestId !== action.meta.requestId) return;
            state.statsRequestId = null;
            state.stats = action.payload;
        })

        builder.addCase(fetchParticipantById.pending, (state, action) => {
            if (state.selectedId !== action.meta.arg) return;
            state.cardRequestId = action.meta.requestId;
            if (!state.selected) state.selectedStatus = 'loading'
            state.selectedError = null
        })
        builder.addCase(fetchParticipantById.rejected, (state, action) => {
            if (state.cardRequestId !== action.meta.requestId) return;
            state.cardRequestId = null;
            state.selectedStatus = 'error'
            state.selectedError = action.payload ?? null;
        })
        builder.addCase(fetchParticipantById.fulfilled, (state, action) => {
            if (state.cardRequestId !== action.meta.requestId) return;
            state.cardRequestId = null;
            state.selectedStatus = 'success'
            state.selected = action.payload;
        })

        builder.addCase(createParticipant.pending, (state) => {
            state.actionStatus = 'loading'
            state.actionError = null
        })
        builder.addCase(createParticipant.rejected, (state, action) => {
            state.actionStatus = 'error'
            state.actionError = action.payload ?? null;
        })
        builder.addCase(createParticipant.fulfilled, (state, action) => {
            state.actionStatus = 'success'
        })

        builder.addCase(updateParticipant.pending, (state) => {
            state.actionStatus = 'loading'
            state.actionError = null
        })
        builder.addCase(updateParticipant.rejected, (state, action) => {
            state.actionStatus = 'error'
            state.actionError = action.payload ?? null;
        })
        builder.addCase(updateParticipant.fulfilled, (state, action) => {
            state.actionStatus = 'success'

            const updated = action.payload;
            const idx = state.participants.findIndex((p) => p.id === updated.id);
            if (idx !== -1) {
                state.participants[idx] = {
                    id: updated.id,
                    flags: updated.flags.map(f => f.code),
                    status: updated.status,
                    organization: updated.organization,
                    full_name: `${updated.last_name} ${updated.first_name} ${updated.middle_name ?? ''}`
                }
            }

            if (state.selected?.id === updated.id) {
                state.selected = updated
            }
        })

        builder.addCase(uploadParticipantPhoto.pending, (state) => {
            state.actionStatus = 'loading';
            state.actionError = null;
        })
        builder.addCase(uploadParticipantPhoto.rejected, (state, action) => {
            state.actionStatus = 'error';
            state.actionError = action.payload ?? null;
        })
        builder.addCase(uploadParticipantPhoto.fulfilled, (state, action) => {
            state.actionStatus = 'success';
            const updated = action.payload;
            if (state.selected?.id === updated.id) {
                state.selected = updated;
            }
        })

        builder.addCase(registerParticipantFromDesk.pending, (state) => {
            state.actionStatus = 'loading'
            state.actionError = null
        })
        builder.addCase(registerParticipantFromDesk.rejected, (state, action) => {
            state.actionStatus = 'error'
            state.actionError = action.payload ?? null;
        })
        builder.addCase(registerParticipantFromDesk.fulfilled, (state, action) => {
            state.actionStatus = 'success'
            const {participant, print_job_id} = action.payload;
            state.lastPrintJobId = print_job_id

            const idx = state.participants.findIndex((p) => p.id === participant.id);

            if (idx !== -1) {
                state.participants[idx].status = participant.status;
                state.participants[idx].flags = participant.flags.map(f => f.code);
            }

            if (state.selected?.id === participant.id) {
                state.selected = participant;
            }
        })

        builder.addCase(reprintSticker.fulfilled, (state, action) => {
            state.lastPrintJobId = action.payload.print_job_id;
        });

        builder.addCase(foreignCode.fulfilled, (state, action) => {
            state.lastPrintJobId = action.payload.print_job_id;
        });

        builder.addCase(fetchPrinters.fulfilled, (state, action) => {
            state.printers = action.payload;
        });

        builder.addMatcher(isAnyOf(reprintSticker.pending, foreignCode.pending), state => {
            state.actionStatus = 'loading';
            state.actionError = null;
        });
        builder.addMatcher(isAnyOf(reprintSticker.fulfilled, foreignCode.fulfilled), state => {
            state.actionStatus = 'success';
        });
        builder.addMatcher(isAnyOf(reprintSticker.rejected, foreignCode.rejected), (state, action) => {
            state.actionStatus = 'error';
            state.actionError = action.payload ?? null;
        });

    }
})

export const {
    clearActionError,
    resetForConference,
    updateParticipantFromSSE,
    resetFilters,
    selectParticipant,
    updateStatsFromSSE,
    setFilters,
    clearSelected
} = adminSlice.actions

export const adminReducer = adminSlice.reducer
