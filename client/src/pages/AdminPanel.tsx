import { useEffect, useState } from 'react';
import type { ChangeEvent } from 'react';
import { useNavigate } from "react-router";
import { useAppDispatch, useAppSelector } from '~/hooks/redux';
import { logout } from '~/store/reducers/AuthSlice';
import {
    fetchParticipants,
    fetchParticipantsStats,
    setFilters,
    selectParticipant,
    resetForConference,
} from '~/store/reducers/AdminSlice';
import { ParticipantCardModal } from "~/modules/AdminModule/components/modals/ParticipantCardModal";
import { AddParticipantModal } from "~/modules/AdminModule/components/modals/AddParticipantModal";
import { PanelPrinterSelect } from "~/modules/AdminModule/components/PanelPrinterSelect";
import { useAdminSSE } from '~/hooks/useAdminSSE';
import { participantFlagLabel } from '~/utils/participantLabels';

export const AdminPanel = () => {
    const dispatch = useAppDispatch();
    const navigate = useNavigate();

    const { user, loginError } = useAppSelector(state => state.authReducer);
    const { 
        participants, listStatus, listError, listTotal, 
        filters, stats, selectedId 
    } = useAppSelector(state => state.adminReducer);
    const conferenceId = useAppSelector(state => state.conferenceReducer.currentId);
    
    const [isAddModalOpen, setIsAddModalOpen] = useState(false);

    useEffect(() => {
        if (conferenceId === null) return;
        dispatch(resetForConference());
    }, [dispatch, conferenceId]);

    useEffect(() => {
        if (conferenceId === null) return;
        const request = dispatch(fetchParticipants(filters));
        return () => { request.abort(); };
    }, [dispatch, filters, conferenceId]);

    useEffect(() => {
        if (conferenceId === null) return;
        const request = dispatch(fetchParticipantsStats());
        return () => { request.abort(); };
    }, [dispatch, conferenceId]);

    useAdminSSE(conferenceId);

    const handleLogout = async () => {
        if (logout.fulfilled.match(await dispatch(logout()))) {
            navigate('/login');
        }
    };

    const handleSearch = (e: ChangeEvent<HTMLInputElement>) => {
        dispatch(setFilters({ q: e.target.value, offset: 0 }));
    };

    const handleFilterChange = (newFilter: typeof filters.filter) => {
        dispatch(setFilters({ filter: newFilter, offset: 0 }));
    };

    if (conferenceId === null) {
        return (
            <main className="admin_main">
                <p role="status">
                    Выберите рабочую конференцию в шапке панели: участники, счётчик и журнал
                    показываются только по ней.
                </p>
            </main>
        );
    }

    return (
        <>
            <main className="admin_main">
                <header className="admin_header">
                    <div className="admin_header_title">
                        <h1>Участники</h1>
                        <div className="admin_header_stats">
                            Зарегистрировано: {stats?.registered ?? "—"} из {stats?.total ?? "—"}
                        </div>
                    </div>
                    <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
                        <span style={{ fontSize: '14px', color: 'var(--tpu-gray-text)' }}>
                            {user?.full_name}
                        </span>
                        <button className="icon_btn" onClick={handleLogout}>Выйти</button>
                    </div>
                </header>

                {loginError && <p role="alert">{loginError.message}</p>}
                
                {user?.permissions.includes('stickers.print') && <PanelPrinterSelect />}

                <div className="search_row">
                    <input
                        className="input"
                        placeholder="Поиск по ФИО..."
                        value={filters.q}
                        onChange={handleSearch}
                    />
                    <button
                        className="btn btn_primary"
                        style={{ flex: 'none', padding: '0 24px' }}
                        disabled={!user?.permissions.includes("participants.add")}
                        onClick={() => setIsAddModalOpen(true)}
                    >
                        + Добавить вручную
                    </button>
                </div>

                <div className="search_row" style={{ marginBottom: '16px' }}>
                    {(['all', 'registered', 'not_registered', 'flagged'] as const).map(f => (
                        <button
                            key={f}
                            className={`btn ${filters.filter === f ? 'btn_primary' : 'btn_secondary'}`}
                            style={{ flex: 'none', padding: '8px 16px', fontSize: '14px' }}
                            onClick={() => handleFilterChange(f)}
                        >
                            {f === 'all' ? 'Все' :
                                f === 'registered' ? 'Зарегистрированы' :
                                    f === 'not_registered' ? 'Не пришли' : 'С пометками'}
                        </button>
                    ))}
                </div>

                <div className="table_wrapper">
                    <table className="table">
                        <thead>
                            <tr>
                                <th>ФИО</th>
                                <th>Организация</th>
                                <th>Статус</th>
                                <th>Пометки</th>
                            </tr>
                        </thead>
                        <tbody>
                            {listStatus === 'error' && (
                                <tr>
                                    <td colSpan={4} role="alert">
                                        {listError?.message ?? 'Не удалось загрузить список'}{' '}
                                        <button className="icon_btn" onClick={() => dispatch(fetchParticipants(filters))}>
                                            Повторить
                                        </button>
                                    </td>
                                </tr>
                            )}
                            
                            {listStatus === 'loading' && (
                                <tr>
                                    <td colSpan={4} style={{ textAlign: 'center' }}>Загрузка...</td>
                                </tr>
                            )}

                            {listStatus === 'success' && participants.length === 0 && (
                                <tr>
                                    <td colSpan={4} style={{ textAlign: 'center' }}>Ничего не найдено</td>
                                </tr>
                            )}

                            {listStatus === 'success' && participants.map(p => (
                                <tr
                                    key={p.id}
                                    onClick={() => dispatch(selectParticipant(p.id))}
                                    style={{ cursor: 'pointer' }}
                                    className="table_row_hover"
                                >
                                    <td>{p.full_name}</td>
                                    <td>{p.organization || '—'}</td>
                                    <td>
                                        <span className={`badge ${
                                            p.status === 'registered' ? 'badge_success' :
                                                p.status === 'registered_no_sticker' ? 'badge_warn' : 'badge_muted'
                                        }`}>
                                            {p.status === 'registered' ? 'Зарегистрирован' :
                                                p.status === 'registered_no_sticker' ? 'Без наклейки' : 'Не пришел'}
                                        </span>
                                    </td>
                                    <td>
                                        {p.flags.map(flag => (
                                            <span key={flag} className="badge badge_warn" style={{ marginRight: '4px', fontSize: '11px' }}>
                                                {participantFlagLabel(flag)}
                                            </span>
                                        ))}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                {listTotal > filters.limit && (
                    <nav aria-label="Страницы участников" className="search_row" style={{ justifyContent: 'center' }}>
                        <button 
                            className="btn btn_secondary" 
                            disabled={!filters.offset}
                            onClick={() => dispatch(setFilters({ offset: Math.max(0, filters.offset - filters.limit) }))}
                        >
                            Назад
                        </button>
                        <span>{filters.offset + 1}–{Math.min(filters.offset + filters.limit, listTotal)} из {listTotal}</span>
                        <button 
                            className="btn btn_secondary" 
                            disabled={filters.offset + filters.limit >= listTotal}
                            onClick={() => dispatch(setFilters({ offset: filters.offset + filters.limit }))}
                        >
                            Далее
                        </button>
                    </nav>
                )}
            </main>

            {selectedId !== null && <ParticipantCardModal key={selectedId} />}
            {isAddModalOpen && <AddParticipantModal onClose={() => setIsAddModalOpen(false)} />}
        </>
    );
};
