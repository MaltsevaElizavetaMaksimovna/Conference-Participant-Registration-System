import { createAsyncThunk, createSlice, type PayloadAction } from "@reduxjs/toolkit";
import ConferenceService from "~/services/ConferenceService";
import { parseError } from "~/utils/ParseError";
import type { Errors } from "~/models/Errors";
import type {
    ActiveConferenceOut,
    ConferenceIn,
    ConferenceOut,
    ConferenceShort,
    PageConferenceOut,
} from "~/models/api";
import { CURRENT_CONFERENCE_KEY } from "~/config/consts";
import { toShort } from "~/utils/toShort";

export type AsyncStatus = 'idle' | 'loading' | 'success' | 'error';


function readStoredConferenceId(): number | null {
    try {
        const raw = localStorage.getItem(CURRENT_CONFERENCE_KEY);
        if (!raw) return null;
        const id = Number(raw);
        return Number.isSafeInteger(id) && id > 0 ? id : null;
    } catch {
        return null;
    }
}

function storeConferenceId(id: number | null) {
    try {
        if (id === null) localStorage.removeItem(CURRENT_CONFERENCE_KEY);
        else localStorage.setItem(CURRENT_CONFERENCE_KEY, String(id));
    } catch {
    }
}


export interface ConferenceState {
    active: ActiveConferenceOut | null;
    activeStatus: AsyncStatus;
    activeError: Errors | null;

    staffList: ConferenceShort[];
    staffListStatus: AsyncStatus;
    staffListError: Errors | null;
    currentId: number | null;

    list: ConferenceOut[];
    listTotal: number;
    listStatus: AsyncStatus;
    listError: Errors | null;

    selected: ConferenceOut | null;
    selectedStatus: AsyncStatus;
    selectedError: Errors | null;

    createStatus: AsyncStatus;
    createError: Errors | null;

    updateStatus: AsyncStatus;
    updateError: Errors | null;

    activateStatus: AsyncStatus;
    activateError: Errors | null;
}


const initialState: ConferenceState = {
    active: null,
    activeStatus: 'idle',
    activeError: null,

    staffList: [],
    staffListStatus: 'idle',
    staffListError: null,
    currentId: readStoredConferenceId(),

    list: [],
    listTotal: 0,
    listStatus: 'idle',
    listError: null,

    selected: null,
    selectedStatus: 'idle',
    selectedError: null,

    createStatus: 'idle',
    createError: null,

    updateStatus: 'idle',
    updateError: null,

    activateStatus: 'idle',
    activateError: null,
}

export const fetchActiveConference = createAsyncThunk<
    ActiveConferenceOut | null,
    void,
    { rejectValue: Errors }
>(
    'conference/fetchActiveConference',
    async (_, { rejectWithValue }) => {
        try {
            const response = await ConferenceService.getActive()
            return response.data
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
)

export const fetchStaffConferences = createAsyncThunk<
    ConferenceShort[],
    void,
    { rejectValue: Errors }
>(
    'conference/fetchStaffConferences',
    async (_, { rejectWithValue, signal }) => {
        try {
            const response = await ConferenceService.staffList(signal);
            return response.data
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
)

export const deleteConference = createAsyncThunk<
    number, number, { rejectValue: Errors }
>(
    'conference/deleteConference',
    async (id, { rejectWithValue }) => {
        try {
            await ConferenceService.delete(id);
            return id;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const fetchConferences = createAsyncThunk<
    PageConferenceOut,
    { limit?: number, offset?: number },
    { rejectValue: Errors }
>(
    'conference/fetchConferences',
    async ({ limit, offset }, { rejectWithValue }) => {
        try {
            const response = await ConferenceService.list(limit, offset);
            return response.data
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
)

export const fetchConferenceByID = createAsyncThunk<
    ConferenceOut,
    number,
    { rejectValue: Errors }
>(
    'conference/fetchConferenceByID',
    async (id, { rejectWithValue }) => {
        try {
            const response = await ConferenceService.getById(id);
            return response.data
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
)

export const createConference = createAsyncThunk<
    ConferenceOut,
    ConferenceIn,
    { rejectValue: Errors }
>(
    'conference/createConference',
    async (data, { rejectWithValue }) => {
        try {
            const response = await ConferenceService.create(data);
            return response.data
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
)

export const updateConference = createAsyncThunk<
    ConferenceOut,
    { id: number, data: ConferenceIn },
    { rejectValue: Errors }
>(
    'conference/updateConference',
    async ({ id, data }, { rejectWithValue }) => {
        try {
            const response = await ConferenceService.update(id, data);
            return response.data
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
)

export const activateConference = createAsyncThunk<
    ConferenceOut,
    number,
    { rejectValue: Errors }
>(
    'conference/activateConference',
    async (id, { rejectWithValue }) => {
        try {
            const response = await ConferenceService.activate(id);
            return response.data
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
)

export const conferenceSlice = createSlice({
    name: 'conference',
    initialState,
    reducers: {
        clearActive(state) {
            state.active = null;
            state.activeStatus = 'idle';
            state.activeError = null;
        },
        clearSelected(state) {
            state.selected = null;
            state.selectedStatus = 'idle';
            state.selectedError = null;
        },
        clearErrors(state) {
            state.activeError = null;
            state.listError = null;
            state.selectedError = null;
            state.createError = null;
            state.updateError = null;
            state.activateError = null;
            state.staffListError = null;
        },
        selectConference(state, action: PayloadAction<number | null>) {
            state.currentId = action.payload;
            storeConferenceId(action.payload);
        },

    },
    extraReducers: builder => {
        builder.addCase(deleteConference.fulfilled, (state, action) => {
            state.list = state.list.filter(c => c.id !== action.payload);
            state.listTotal = Math.max(0, state.listTotal - 1);
            state.staffList = state.staffList.filter(c => c.id !== action.payload);
            if (state.active?.id === action.payload) {
                state.active = null;
                state.activeStatus = 'idle';
            }
            if (state.selected?.id === action.payload) {
                state.selected = null;
                state.selectedStatus = 'idle';
            }
            if (state.currentId === action.payload) {
                const next = state.staffList.find(c => c.is_active) ?? state.staffList[0];
                state.currentId = next?.id ?? null;
                storeConferenceId(state.currentId);
            }
        });

        builder.addCase(fetchStaffConferences.pending, (state) => {
            state.staffListStatus = 'loading'
            state.staffListError = null
        })
        builder.addCase(fetchStaffConferences.rejected, (state, action) => {
            state.staffListStatus = 'error'
            state.staffListError = action.payload ?? null;
        })
        builder.addCase(fetchStaffConferences.fulfilled, (state, action) => {
            state.staffListStatus = 'success'
            state.staffList = action.payload
            const available = new Set(action.payload.map(conference => conference.id));
            if (state.currentId !== null && available.has(state.currentId)) return;
            // Сохранённый выбор пропал (конференцию убрали) — берём активную или первую
            const next = action.payload.find(conference => conference.is_active) ?? action.payload[0];
            state.currentId = next?.id ?? null;
            storeConferenceId(state.currentId);
        })

        builder.addCase(fetchActiveConference.pending, (state, action) => {
            state.activeStatus = 'loading'
            state.activeError = null
        })
        builder.addCase(fetchActiveConference.rejected, (state, action) => {
            state.activeStatus = 'error'
            state.activeError = action.payload ?? null;
        })
        builder.addCase(fetchActiveConference.fulfilled, (state, action) => {
            state.activeStatus = 'success'
            state.active = action.payload;
        })

        builder.addCase(fetchConferences.pending, (state, action) => {
            state.listStatus = 'loading'
            state.listError = null
        })
        builder.addCase(fetchConferences.rejected, (state, action) => {
            state.listStatus = 'error'
            state.listError = action.payload ?? null;
        })
        builder.addCase(fetchConferences.fulfilled, (state, action) => {
            state.listStatus = 'success'
            state.list = action.payload.items
            state.listTotal = action.payload.total
        })

        builder.addCase(fetchConferenceByID.pending, (state, action) => {
            state.selectedStatus = 'loading'
            state.selectedError = null
        })
        builder.addCase(fetchConferenceByID.rejected, (state, action) => {
            state.selectedStatus = 'error'
            state.selectedError = action.payload ?? null;
        })
        builder.addCase(fetchConferenceByID.fulfilled, (state, action) => {
            state.selectedStatus = 'success'
            state.selected = action.payload
        })

        builder.addCase(createConference.pending, (state, action) => {
            state.createStatus = 'loading'
            state.createError = null
        })
        builder.addCase(createConference.rejected, (state, action) => {
            state.createStatus = 'error'
            state.createError = action.payload ?? null;
        })
        builder.addCase(createConference.fulfilled, (state, action) => {
            state.createStatus = 'success'
            state.list.unshift(action.payload)
            state.listTotal += 1
            state.staffList.unshift(toShort(action.payload))
        })

        builder.addCase(updateConference.pending, (state, action) => {
            state.updateStatus = 'loading'
            state.updateError = null
        })
        builder.addCase(updateConference.rejected, (state, action) => {
            state.updateStatus = 'error'
            state.updateError = action.payload ?? null;
        })
        builder.addCase(updateConference.fulfilled, (state, action) => {
            state.updateStatus = 'success'
            const updated = action.payload

            const idx = state.list.findIndex((c) => c.id === updated.id)
            if (idx !== -1) state.list[idx] = updated

            const shortIdx = state.staffList.findIndex((c) => c.id === updated.id)
            if (shortIdx !== -1) state.staffList[shortIdx] = toShort(updated)

            if (state.selected?.id === updated.id) {
                state.selected = updated
            }

            if (state.active?.id === updated.id) {
                state.active = {
                    id: updated.id,
                    date_to: updated.date_to,
                    title: updated.title,
                    badge_type: updated.badge_type,
                    date_from: updated.date_from,
                    time_from: updated.time_from ?? null,
                    time_to: updated.time_to ?? null,
                    venue: updated.venue ?? null,
                }
            }
        })

        builder.addCase(activateConference.pending, (state, action) => {
            state.activateStatus = 'loading'
            state.activateError = null
        })
        builder.addCase(activateConference.rejected, (state, action) => {
            state.activateStatus = 'error'
            state.activateError = action.payload ?? null;
        })
        builder.addCase(activateConference.fulfilled, (state, action) => {
            state.activateStatus = 'success'
            const activated = action.payload

            for (const conf of state.list) {
                conf.is_active = conf.id === activated.id;
            }
            for (const conf of state.staffList) {
                conf.is_active = conf.id === activated.id;
            }

            state.active = {
                id: activated.id,
                date_to: activated.date_to,
                title: activated.title,
                badge_type: activated.badge_type,
                date_from: activated.date_from,
                time_from: activated.time_from ?? null,
                time_to: activated.time_to ?? null,
                venue: activated.venue ?? null,
            }
            state.activeStatus = 'success'
        })

    }
})

export const { clearActive, clearSelected, clearErrors, selectConference } = conferenceSlice.actions
export const conferenceReducer = conferenceSlice.reducer
