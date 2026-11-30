import {
    ConfirmFrame, ConnectionFrame, LoadingFrame, PairingStatusFrame, PrintingFrame, ScanFrame,
} from "~/modules/ScanModule";
import {useAppDispatch, useAppSelector} from "~/hooks/redux";
import {useEffect} from "react";
import {resumePairing, terminalMounted, terminalUnmounted} from "~/store/reducers/TerminalSlice";
import {SuccessFrame} from "~/modules/ScanModule/components/SuccessFrame";
import {ErrorFrame} from "~/modules/ScanModule/components/ErrorFrame";
import {OfflineFrame} from "~/modules/ScanModule/components/OfflineFrame";
import {DisabledFrame} from "~/modules/ScanModule/components/DisabledFrame";
import {useUsbScanner} from "~/modules/ScanModule/useUsbScanner";
import type {PingConference} from "~/models/api";

function formatConference(conference: PingConference): string {
    const from = conference.date_from.split('-').reverse().join('.');
    const to = conference.date_to.split('-').reverse().join('.');
    const dates = from === to ? from : `${from} — ${to}`;
    const time = conference.time_from && conference.time_to
        ? `, ${conference.time_from.slice(0, 5)}–${conference.time_to.slice(0, 5)}`
        : '';
    const venue = conference.venue ? ` · ${conference.venue}` : '';
    return `${dates}${time}${venue}`;
}

export const UserPanel = () => {
    const dispatch = useAppDispatch();
    const {connection, screen, ping, pairing} = useAppSelector(state => state.terminalReducer);
    useUsbScanner(connection === 'online' && !!ping?.conference &&
        (screen === 'idle' || screen === 'success' || screen === 'error'));
    useEffect(() => {
        dispatch(terminalMounted());
        if (pairing.requestId !== null) dispatch(resumePairing());
        return () => { dispatch(terminalUnmounted()); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [dispatch])

    const renderContent = () => {
        if (connection === 'offline') {
            return <OfflineFrame/>;
        }
        if (connection === 'disabled') {
            return <DisabledFrame/>;
        }
        if (['claiming', 'pending', 'rejected', 'expired', 'error'].includes(pairing.status)) {
            return <PairingStatusFrame/>;
        }
        if (pairing.status === 'approved') {
            // Токен получен, ждём первого ping с конференцией
            return <LoadingFrame/>;
        }
        if (connection === 'unpaired' ||
            (connection === 'online' && ping !== null && ping.conference === null)) {
            return <ConnectionFrame/>;
        }
        if (connection === 'unknown') {
            return <LoadingFrame/>;
        }

        switch (screen) {
            case 'idle':
                return <ScanFrame/>;
            case 'scanning':
                return <LoadingFrame/>;
            case 'confirm':
                return <ConfirmFrame/>;
            case 'printing':
                return <PrintingFrame/>;
            case 'success':
                return <SuccessFrame/>;
            case 'error':
                return <ErrorFrame/>;
            default:
                const exhaustiveCheck: never = screen;
                return null;
        }
    };

    const unbound = connection === 'unpaired' ||
        (connection === 'online' && ping !== null && ping.conference === null);
    const statusText = connection === 'offline' ? 'Нет связи'
        : connection === 'disabled' ? 'Отключён'
            : unbound ? 'Не подключён' : 'Онлайн';
    const statusOffline = connection === 'offline' || connection === 'disabled' || unbound;

    return (
        <div className="terminal_container">
            <header className="terminal_header">
                <div className="terminal_brand">
                    <svg width="60" height="60" viewBox="0 0 260 260" fill="none" xmlns="http://www.w3.org/2000/svg">
                        <path d="M259.705 102.617L216.501 86.8926L173.278 102.617L130.074 86.8926L86.8515 102.617L43.6474 86.8926L0.443359 102.617V157.576L43.6474 173.32L86.8515 157.576L130.074 173.32L173.278 157.576L216.501 173.32L259.705 157.576V102.617Z" fill="black"/>
                        <path d="M259.687 16.191H259.705L216.501 0.466797L173.278 16.191L130.074 0.466797L86.8515 16.191L43.6474 0.466797L0.443359 16.191V71.1695L43.6474 86.8937L86.8515 71.1695L130.074 86.8937L173.278 71.1695L216.501 86.8937L259.705 71.1695V16.191H259.687Z" fill="#28BE46"/>
                        <path d="M86.8527 16.191L43.6298 31.9341L0.425781 16.191L43.6298 0.466797L86.8527 16.191Z" fill="black"/>
                        <path d="M173.26 16.191L130.056 31.9341L86.8516 16.191L130.056 0.466797L173.26 16.191Z" fill="black"/>
                        <path d="M259.689 16.191L216.485 31.9341L173.262 16.191L216.485 0.466797L259.689 16.191Z" fill="black"/>
                        <path d="M0.425781 157.578L43.6298 141.854L86.8527 157.578L43.6298 173.321L0.425781 157.578Z" fill="#28BE46"/>
                        <path d="M173.281 157.578L216.485 141.854L259.708 157.578L216.485 173.321L173.281 157.578Z" fill="#28BE46"/>
                        <path d="M173.26 102.619L130.056 118.343L86.8516 102.619V157.579L130.056 173.322L173.26 157.579V102.619Z" fill="#28BE46"/>
                        <path d="M259.705 189.047L216.501 173.322L173.278 189.047L130.074 173.322L86.8515 189.047L43.6474 173.322L0.443359 189.047V244.006L43.6474 259.73L86.8515 244.006L130.074 259.73L173.278 244.006L216.501 259.73L259.705 244.006V189.047Z" fill="black"/>
                        <path d="M0.425781 244.004L43.6298 228.279L86.8527 244.004L43.6298 259.728L0.425781 244.004Z" fill="#28BE46"/>
                        <path d="M173.281 244.004L216.485 228.279L259.708 244.004L216.485 259.728L173.281 244.004Z" fill="#28BE46"/>
                        <path d="M173.26 189.045L130.056 204.769L86.8516 189.045V244.005L130.056 259.729L173.26 244.005V189.045Z" fill="#28BE46"/>
                    </svg>

                    <div className="terminal_brand_title">
                        <a style={{textDecoration: 'none', color: 'black'}} href='/'>Томский<br/>политехнический<br/>университет</a>
                    </div>
                </div>
                {ping?.conference && (
                    <div className="terminal_conference">
                        <span className="terminal_conference_title">{ping.conference.title}</span>
                        <span className="terminal_conference_meta">{formatConference(ping.conference)}</span>
                    </div>
                )}
                <div className="terminal_status">
                    <span className={`terminal_status_dot ${statusOffline ? 'terminal_status_dot--offline' : ''}`} />
                    {statusText}
                </div>
            </header>

            <main className="terminal_content">
                {renderContent()}
            </main>
        </div>
    )
}
