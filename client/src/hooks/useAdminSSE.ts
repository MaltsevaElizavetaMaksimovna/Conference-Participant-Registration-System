import { useEffect, useRef } from 'react';
import { useAppDispatch, useAppSelector } from './redux';
import { 
    fetchParticipants, 
    fetchParticipantById, 
    updateStatsFromSSE,
} from '~/store/reducers/AdminSlice';
import { BASE_URL } from '~/api/config';

export function useAdminSSE(conferenceId: number | null) {
    const dispatch = useAppDispatch();
    const selectedId = useAppSelector(state => state.adminReducer.selectedId);
    
    const selectedIdRef = useRef(selectedId);
    useEffect(() => {
        selectedIdRef.current = selectedId;
    }, [selectedId]);

    useEffect(() => {
        if (conferenceId === null) return;

        const events = new EventSource(
            `${BASE_URL}/events/stream?conference_id=${conferenceId}`,
            { withCredentials: true }
        );

        let refreshTimer: number | undefined;
        let listDirty = false;
        let cardDirty = false;

        const refresh = () => {
            refreshTimer = undefined;
            if (listDirty) dispatch(fetchParticipants());
            
            if (cardDirty && selectedIdRef.current !== null) {
                dispatch(fetchParticipantById(selectedIdRef.current));
            }
            
            listDirty = false;
            cardDirty = false;
        };

        const scheduleRefresh = (id?: number) => {
            listDirty = true;
            if (id === undefined || id === selectedIdRef.current) {
                cardDirty = true;
            }
            if (refreshTimer === undefined) {
                refreshTimer = window.setTimeout(refresh, 150);
            }
        };

        events.onopen = () => {
            scheduleRefresh();
        };

        events.addEventListener('stats', (event) => {
            try {
                const data = JSON.parse(event.data);
                if (Number.isInteger(data.registered) && Number.isInteger(data.total)) {
                    dispatch(updateStatsFromSSE(data));
                }
            } catch { 
                scheduleRefresh(); 
            }
        });

        events.addEventListener('participant_updated', (event) => {
            try { 
                scheduleRefresh(JSON.parse(event.data).id); 
            } catch { 
                scheduleRefresh(); 
            }
        });

        return () => {
            events.close();
            window.clearTimeout(refreshTimer);
        };
    }, [dispatch, conferenceId]);
}