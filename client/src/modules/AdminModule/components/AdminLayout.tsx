import { useEffect } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router';
import { useAppDispatch, useAppSelector } from '~/hooks/redux';
import { fetchStaffConferences, selectConference } from '~/store/reducers/ConferenceSlice';
import { canOpenSettings } from '~/utils/staffNavigation';

function conferenceMeta(isoDate: string, time: string | null, venue: string | null): string {
    const date = isoDate.split('-').reverse().join('.');
    const timePart = time ? `, ${time.slice(0, 5)}` : '';
    return `${date}${timePart}${venue ? ` · ${venue}` : ''}`;
}

export const AdminLayout = () => {
    const dispatch = useAppDispatch();
    const { pathname } = useLocation();
    
    const user = useAppSelector(state => state.authReducer.user);
    const { staffList, currentId, staffListStatus, staffListError } = useAppSelector(state => state.conferenceReducer);

    useEffect(() => {
        dispatch(fetchStaffConferences());
    }, [dispatch, user?.id]);

    const pages = [
        { path: '/admin', title: 'Участники', visible: user?.permissions.includes('participants.view') },
        { path: '/admin/import', title: 'Импорт данных', visible: user?.permissions.includes('imports.run') },
        { path: '/admin/settings', title: 'Настройки', visible: canOpenSettings(user) },
    ].filter(page => page.visible);

    if (!pages.length) {
        return (
            <main className="admin_main">
                <p>Нет доступных разделов панели.</p>
                <Link to="/login">Войти под другой учётной записью</Link>
            </main>
        );
    }

    const currentPath = pathname.replace(/\/$/, '');

    if (!pages.some(page => page.path === currentPath)) {
        return <Navigate to={pages[0].path} replace />;
    }

    const currentConference = staffList.find(c => c.id === currentId) ?? null;

    return (
        <div className="admin_layout">
            <aside className="admin_sidebar">
                <div className="admin_logo">ТПУ · Регистрация</div>
                {pages.map(page => (
                    <Link 
                        key={page.path} 
                        to={page.path}
                        className={`nav_item ${currentPath === page.path ? 'active' : ''}`}
                    >
                        {page.title}
                    </Link>
                ))}
            </aside>
            
            <div className="admin_workspace">
                <header className="admin_topbar">
                    <label className="admin_conference">
                        <span>Рабочая конференция</span>
                        <select
                            className="input admin_conference_select"
                            value={currentId ?? ''}
                            disabled={staffListStatus === 'loading' && staffList.length === 0}
                            onChange={event => dispatch(selectConference(
                                event.target.value ? Number(event.target.value) : null
                            ))}
                        >
                            {staffList.length === 0 && <option value="">Нет конференций</option>}
                            {staffList.map(conference => (
                                <option key={conference.id} value={conference.id}>
                                    {conference.title}{conference.is_active ? ' · активная' : ''}
                                </option>
                            ))}
                        </select>
                    </label>

                    {currentConference && (
                        <span className="admin_conference_meta">
                            {conferenceMeta(currentConference.date_from, currentConference.time_from, currentConference.venue)}
                        </span>
                    )}

                    {staffListStatus === 'loading' && staffList.length === 0 && (
                        <span className="admin_conference_meta">Загрузка…</span>
                    )}

                    {staffListError && (
                        <span role="alert" className="admin_conference_meta">
                            {staffListError.message}
                        </span>
                    )}
                </header>
                
                <Outlet />
            </div>
        </div>
    );
};