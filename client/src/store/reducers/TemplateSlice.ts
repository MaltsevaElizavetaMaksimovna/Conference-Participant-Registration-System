import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import type { AsyncStatus } from "~/store/reducers/ConferenceSlice";
import type { Errors } from "~/models/Errors";
import { parseError } from "~/utils/ParseError";
import { TemplateService } from "~/services/TemplateService";
import ConferenceService from "~/services/ConferenceService";
import type {
    TemplateOut, TemplateIn, TemplateFieldOut, OverflowItem,
    ConferenceOut, ResizeIn, TemplateTestPrintIn, PrintJobRefOut, TemplateSaveOut, PageTemplateOut,
} from "~/models/api";

interface TemplateState {
    templates: TemplateOut[];
    listStatus: AsyncStatus;
    listError: Errors | null;

    fields: TemplateFieldOut[];
    fieldsStatus: AsyncStatus;
    fieldsError: Errors | null;

    targets: ConferenceOut[];
    targetsStatus: AsyncStatus;

    selected: TemplateOut | null;

    actionStatus: AsyncStatus;
    actionError: Errors | null;
    notice: string | null;

    saveResult: TemplateSaveOut | null;

    overflow: OverflowItem[];
    overflowStatus: AsyncStatus;
    overflowError: Errors | null;

    testPrintJobId: number | null;
    testPrintStatus: AsyncStatus;
    testPrintError: Errors | null;
}

const initialState: TemplateState = {
    templates: [],
    listStatus: 'idle',
    listError: null,

    fields: [],
    fieldsStatus: 'idle',
    fieldsError: null,

    targets: [],
    targetsStatus: 'idle',

    selected: null,

    actionStatus: 'idle',
    actionError: null,
    notice: null,

    saveResult: null,

    overflow: [],
    overflowStatus: 'idle',
    overflowError: null,

    testPrintJobId: null,
    testPrintStatus: 'idle',
    testPrintError: null,
};


export const fetchTemplates = createAsyncThunk<
    TemplateOut[], number, { rejectValue: Errors }
>(
    'template/fetchTemplates',
    async (conferenceId, { rejectWithValue, signal }) => {
        try {
            const items: TemplateOut[] = [];
            const limit = 100;
            while (true) {
                const response = await TemplateService.list(conferenceId, signal, { limit, offset: items.length });
                const data = response.data as PageTemplateOut;
                items.push(...data.items);
                if (!data.items.length || items.length >= data.total) break;
            }
            return items;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const deleteTemplate = createAsyncThunk<
    number,
    { conferenceId: number; templateId: number },
    { rejectValue: Errors }
>(
    'template/delete',
    async ({ conferenceId, templateId }, { rejectWithValue }) => {
        try {
            await TemplateService.delete(conferenceId, templateId);
            return templateId;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const fetchTemplateFields = createAsyncThunk<
    TemplateFieldOut[], number, { rejectValue: Errors }
>(
    'template/fetchFields',
    async (conferenceId, { rejectWithValue, signal }) => {
        try {
            const response = await TemplateService.fields(conferenceId, signal);
            return response.data;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const fetchTargets = createAsyncThunk<
    ConferenceOut[], number, { rejectValue: Errors }
>(
    'template/fetchTargets',
    async (currentConferenceId, { rejectWithValue, signal }) => {
        try {
            const response = await ConferenceService.list(100, 0, signal);
            return response.data.items.filter(c => c.id !== currentConferenceId);
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const saveTemplate = createAsyncThunk<
    TemplateSaveOut,
    { conferenceId: number; template: TemplateOut | null; data: TemplateIn },
    { rejectValue: Errors }
>(
    'template/save',
    async ({ conferenceId, template, data }, { rejectWithValue }) => {
        try {
            if (template) {
                const response = await TemplateService.save(template, data);
                return response.data;
            } else {
                const response = await TemplateService.create(conferenceId, data);
                return { ...response.data, overflow: [] } as TemplateSaveOut;
            }
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const copyTemplate = createAsyncThunk<
    TemplateOut, { template: TemplateOut; targetId: number }, { rejectValue: Errors }
>(
    'template/copy',
    async ({ template, targetId }, { rejectWithValue }) => {
        try {
            const response = await TemplateService.copy(template, targetId);
            return response.data;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const resizeTemplate = createAsyncThunk<
    TemplateOut, { template: TemplateOut; size: ResizeIn }, { rejectValue: Errors }
>(
    'template/resize',
    async ({ template, size }, { rejectWithValue }) => {
        try {
            const response = await TemplateService.resize(template, size);
            return response.data;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const fetchOverflow = createAsyncThunk<
    OverflowItem[], TemplateOut, { rejectValue: Errors }
>(
    'template/fetchOverflow',
    async (template, { rejectWithValue, signal }) => {
        try {
            const response = await TemplateService.overflow(template, signal);
            return response.data.items;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const testPrintTemplate = createAsyncThunk<
    PrintJobRefOut, { template: TemplateOut; data: TemplateTestPrintIn }, { rejectValue: Errors }
>(
    'template/testPrint',
    async ({ template, data }, { rejectWithValue }) => {
        try {
            const response = await TemplateService.testPrint(template, data);
            return response.data;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const applyPhotocraft = createAsyncThunk<
    TemplateSaveOut, { template: TemplateOut; file: File }, { rejectValue: Errors }
>(
    'template/applyPhotocraft',
    async ({ template, file }, { rejectWithValue }) => {
        try {
            const response = await TemplateService.applyPhotocraft(template, file);
            return response.data;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const bindTemplate = createAsyncThunk<
    void,
    { conferenceId: number; templateId: number; kind: TemplateIn['kind']; isAssign: boolean },
    { rejectValue: Errors }
>(
    'template/bind',
    async ({ conferenceId, templateId, kind, isAssign }, { rejectWithValue }) => {
        try {
            const { data: conference } = await ConferenceService.getById(conferenceId);
            const { id, is_active, participants_total, created_at, ...input } = conference;

            const bindingKey = {
                front: 'front_template_id',
                back: 'back_template_id',
                changed: 'changed_template_id',
                changed_back: 'changed_back_template_id',
            }[kind] as keyof typeof input;

            await ConferenceService.update(conferenceId, { ...input, [bindingKey]: isAssign ? templateId : null });
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const templateSlice = createSlice({
    name: 'template',
    initialState,
    reducers: {
        selectTemplate(state, action) {
            state.selected = action.payload;
            state.actionError = null;
            state.notice = null;
            state.overflow = [];
        },
        clearSelected(state) {
            state.selected = null;
            state.actionError = null;
            state.notice = null;
            state.overflow = [];
        },
        clearTestPrint(state) {
            state.testPrintJobId = null;
            state.testPrintStatus = 'idle';
            state.testPrintError = null;
        }
    },
    extraReducers: (builder) => {
        builder.addCase(fetchTemplates.pending, (state) => {
            state.listStatus = 'loading'; state.listError = null;
        });
        builder.addCase(fetchTemplates.fulfilled, (state, action) => {
            state.listStatus = 'success'; state.templates = action.payload;
        });
        builder.addCase(fetchTemplates.rejected, (state, action) => {
            state.listStatus = 'error'; state.listError = action.payload ?? null;
        });

        builder.addCase(fetchTemplateFields.fulfilled, (state, action) => {
            state.fieldsStatus = 'success'; state.fields = action.payload;
        });

        builder.addCase(fetchTargets.fulfilled, (state, action) => {
            state.targetsStatus = 'success'; state.targets = action.payload;
        });

        builder.addCase(saveTemplate.pending, (state) => {
            state.actionStatus = 'loading'; state.actionError = null; state.notice = null;
        });
        builder.addCase(saveTemplate.fulfilled, (state, action) => {
            state.actionStatus = 'success';
            state.notice = 'Шаблон сохранён';
            state.saveResult = action.payload;

            const idx = state.templates.findIndex(t => t.id === action.payload.id);
            if (idx !== -1) state.templates[idx] = action.payload;
            else state.templates.push(action.payload);
            state.selected = action.payload;
        });
        builder.addCase(saveTemplate.rejected, (state, action) => {
            state.actionStatus = 'error'; state.actionError = action.payload ?? null;
        });

        builder.addCase(copyTemplate.pending, (state) => {
            state.actionStatus = 'loading'; state.actionError = null; state.notice = null;
        });
        builder.addCase(copyTemplate.fulfilled, (state) => {
            state.actionStatus = 'success';
            state.notice = 'Копия создана';
        });
        builder.addCase(copyTemplate.rejected, (state, action) => {
            state.actionStatus = 'error'; state.actionError = action.payload ?? null;
        });

        builder.addCase(resizeTemplate.pending, (state) => {
            state.actionStatus = 'loading'; state.actionError = null; state.notice = null;
        });
        builder.addCase(resizeTemplate.fulfilled, (state, action) => {
            state.actionStatus = 'success';
            state.notice = 'Размер изменён';
            const idx = state.templates.findIndex(t => t.id === action.payload.id);
            if (idx !== -1) state.templates[idx] = action.payload;
            if (state.selected?.id === action.payload.id) state.selected = action.payload;
        });
        builder.addCase(resizeTemplate.rejected, (state, action) => {
            state.actionStatus = 'error'; state.actionError = action.payload ?? null;
        });

        builder.addCase(bindTemplate.pending, (state) => {
            state.actionStatus = 'loading'; state.actionError = null; state.notice = null;
        });
        builder.addCase(bindTemplate.fulfilled, (state) => {
            state.actionStatus = 'success'; state.notice = 'Назначение обновлено';
        });
        builder.addCase(bindTemplate.rejected, (state, action) => {
            state.actionStatus = 'error'; state.actionError = action.payload ?? null;
        });

        builder.addCase(fetchOverflow.pending, (state) => {
            state.overflowStatus = 'loading'; state.overflowError = null;
        });
        builder.addCase(fetchOverflow.fulfilled, (state, action) => {
            state.overflowStatus = 'success'; state.overflow = action.payload;
        });
        builder.addCase(fetchOverflow.rejected, (state, action) => {
            state.overflowStatus = 'error'; state.overflowError = action.payload ?? null;
        });

        builder.addCase(testPrintTemplate.pending, (state) => {
            state.testPrintStatus = 'loading'; state.testPrintError = null;
        });
        builder.addCase(testPrintTemplate.fulfilled, (state, action) => {
            state.testPrintStatus = 'success'; state.testPrintJobId = action.payload.print_job_id;
        });
        builder.addCase(testPrintTemplate.rejected, (state, action) => {
            state.testPrintStatus = 'error'; state.testPrintError = action.payload ?? null;
        });

        builder.addCase(applyPhotocraft.pending, (state) => {
            state.actionStatus = 'loading'; state.actionError = null; state.notice = null;
        });
        builder.addCase(applyPhotocraft.fulfilled, (state, action) => {
            state.actionStatus = 'success';
            state.notice = 'Макет из PhotoCraft применён';
            state.saveResult = action.payload;
            const idx = state.templates.findIndex(t => t.id === action.payload.id);
            if (idx !== -1) state.templates[idx] = action.payload;
            state.selected = action.payload;
        });
        builder.addCase(applyPhotocraft.rejected, (state, action) => {
            state.actionStatus = 'error'; state.actionError = action.payload ?? null;
        });

        builder.addCase(deleteTemplate.pending, (state) => {
            state.actionStatus = 'loading';
            state.actionError = null;
        });
        builder.addCase(deleteTemplate.fulfilled, (state, action) => {
            state.actionStatus = 'success';
            state.notice = 'Шаблон удалён';
            state.templates = state.templates.filter(t => t.id !== action.payload);
            if (state.selected?.id === action.payload) {
                state.selected = null;
            }
        });
        builder.addCase(deleteTemplate.rejected, (state, action) => {
            state.actionStatus = 'error';
            state.actionError = action.payload ?? null;
        });
    }
});

export const { selectTemplate, clearSelected, clearTestPrint } = templateSlice.actions;
export const templateReducer = templateSlice.reducer;
