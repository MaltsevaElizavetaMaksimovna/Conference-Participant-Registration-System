import { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useAppDispatch, useAppSelector } from '~/hooks/redux';
import { fetchConferences, activateConference, selectConference, deleteConference } from '~/store/reducers/ConferenceSlice';
import {
    fetchTerminals,
    fetchPrinters,
    fetchUsers,
    fetchRoles,
    issueTerminalToken,
    blockUser,
    unblockUser,
    deleteRole,
    clearLastToken,
    fetchPairings,
    rejectPairing,
    issueConferenceCode,
    clearConferenceCode,
    deleteTerminal,
    deleteUser,
} from '~/store/reducers/SettingsSlice';
import type {
    ConferenceOut, PrinterAdminOut, RoleOut, TerminalOut, TerminalPairingAdminOut, UserOut,
} from '~/models/api';
import { CreateConferenceModal } from "~/modules/AdminModule/components/modals/CreateConferenceModal";
import { CreateTerminalModal } from "~/modules/AdminModule/components/modals/CreateTerminalModal";
import { CreatePrinterModal } from "~/modules/AdminModule/components/modals/CreatePrinterModal";
import { CreateUserModal } from "~/modules/AdminModule/components/modals/CreateUserModal";
import { RoleModal } from "~/modules/AdminModule/components/modals/RoleModal";
import { TerminalTokenModal } from "~/modules/AdminModule/components/modals/TerminalTokenModal";
import { PairingCodeModal } from "~/modules/AdminModule/components/modals/PairingCodeModal";
import { PairingApproveModal } from "~/modules/AdminModule/components/modals/PairingApproveModal";

import { settingsTabs, type SettingsTab } from '~/utils/staffNavigation';
import { TemplateEditor } from './templates/TemplateEditor';
import { PrinterSettings } from './PrinterSettings';
import { SignupSettingsDialog } from './SignupSettingsDialog';

const pairingStatusLabel: Record<TerminalPairingAdminOut['status'], string> = {
    pending: 'Ожидает',
    approved: 'Подтверждена',
    claimed: 'Подключена',
    rejected: 'Отклонена',
    expired: 'Просрочена',
};

function formatPairingDate(iso: string): string {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? iso : date.toLocaleString('ru-RU', {
        dateStyle: 'short', timeStyle: 'short',
    });
}

export const AdminSettings = () => {
    const dispatch = useAppDispatch();
    const user = useAppSelector(state => state.authReducer.user);
    const [searchParams] = useSearchParams();

    const templateId = searchParams.get('templates') ?? '';
    const templateConferenceId = user?.permissions.includes(settingsTabs.conferences) && /^[1-9]\d*$/.test(templateId)
        && Number.isSafeInteger(Number(templateId)) ? Number(templateId) : null;

    const visibleTabs = (Object.keys(settingsTabs) as SettingsTab[]).filter(tab =>
        user?.permissions.includes(settingsTabs[tab]));

    const [chosenTab, setActiveTab] = useState<SettingsTab>('conferences');
    const activeTab = visibleTabs.includes(chosenTab) ? chosenTab : visibleTabs[0];

    const { list: conferences } = useAppSelector(state => state.conferenceReducer);
    const currentId = useAppSelector(state => state.conferenceReducer.currentId);
    const {
        terminals, printers, users, roles, lastIssuedToken,
        pairings, pairingsStatus, pairingsError, conferenceCode, error: settingsError,
    } = useAppSelector(state => state.settingsReducer);

    const [conferenceModal, setConferenceModal] = useState<ConferenceOut | null>();
    const [signupConference, setSignupConference] = useState<ConferenceOut | null>(null);
    const [terminalModal, setTerminalModal] = useState<TerminalOut | null>();
    const [printerModal, setPrinterModal] = useState<PrinterAdminOut | null>();
    const [userModal, setUserModal] = useState<UserOut | null>();
    const [pairingModal, setPairingModal] = useState<TerminalPairingAdminOut | null>(null);
    const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);
    const [editingRole, setEditingRole] = useState<RoleOut | null>(null);

    useEffect(() => {
        if (templateConferenceId !== null) return;

        if (activeTab === 'conferences') {
            dispatch(fetchConferences({ limit: 100, offset: 0 }));
        }
        if (activeTab === 'terminals') {
            dispatch(fetchTerminals());
            dispatch(fetchPrinters());
        }
        if (activeTab === 'pairings') {
            dispatch(fetchPairings({ conferenceId: currentId }));
            dispatch(fetchTerminals());
            dispatch(fetchPrinters());
        }
        if (activeTab === 'users') {
            dispatch(fetchUsers());
            dispatch(fetchRoles());
        }
        if (activeTab === 'roles') {
            dispatch(fetchRoles());
        }
    }, [dispatch, activeTab, templateConferenceId, currentId]);

    const handleIssueConferenceCode = (id: number) => {
        if (window.confirm('Выдать новый код подключения терминалов? Предыдущий код перестанет работать.')) {
            void dispatch(issueConferenceCode(id));
        }
    };

    const handleRejectPairing = (pairing: TerminalPairingAdminOut) => {
        if (!window.confirm(`Отклонить заявку «${pairing.requested_name}»?`)) return;
        void dispatch(rejectPairing({
            pairingId: pairing.id, conferenceId: pairing.conference_id,
        }));
    };

    const handleActivateConference = (id: number) => {
        if (window.confirm('Сделать эту конференцию активной? Терминалы переключатся на неё.')) {
            dispatch(activateConference(id));
        }
    };

    const handleIssueToken = async (id: number) => {
        if (window.confirm('Выдать новый токен? Предыдущий перестанет работать.')) {
            try {
                await dispatch(issueTerminalToken(id)).unwrap();
            } catch (e) {
                alert('Ошибка при выдаче токена');
            }
        }
    };

    const handleToggleBlock = (id: number, isBlocked: boolean) => {
        const action = isBlocked ? 'разблокировать' : 'заблокировать';
        if (window.confirm(`Вы уверены, что хотите ${action} сотрудника?`)) {
            if (isBlocked) dispatch(unblockUser(id));
            else dispatch(blockUser(id));
        }
    };

    const handleDeleteRole = (id: number, name: string) => {
        if (window.confirm(`Вы уверены, что хотите удалить роль "${name}"?`)) {
            dispatch(deleteRole(id)).unwrap().catch(() => {
                alert('Не удалось удалить роль. Возможно, она назначена сотрудникам.');
            });
        }
    };

    const handleDeleteConference = (c: ConferenceOut) => {
        if (c.is_active) {
            alert('Нельзя удалить активную конференцию. Сначала сделайте активной другую.');
            return;
        }
        if (window.confirm(`Удалить конференцию "${c.title}"? Это действие нельзя отменить.`)) {
            dispatch(deleteConference(c.id)).unwrap().catch((err) => {
                alert(err?.message || 'Не удалось удалить конференцию. Возможно, к ней привязаны участники.');
            });
        }
    };

    const handleDeleteTerminal = (t: TerminalOut) => {
        if (t.enabled) {
            alert('Нельзя удалить включённый терминал. Сначала отключите его.');
            return;
        }
        if (window.confirm(`Удалить терминал "${t.name}"?`)) {
            dispatch(deleteTerminal(t.id)).unwrap().catch((err) => {
                alert(err?.message || 'Не удалось удалить терминал.');
            });
        }
    };



    const handleDeleteUser = (u: UserOut) => {
        if (u.id === user?.id) {
            alert('Нельзя удалить собственную учётную запись.');
            return;
        }
        if (window.confirm(`Удалить сотрудника "${u.full_name}" (${u.login})?`)) {
            dispatch(deleteUser(u.id)).unwrap().catch((err) => {
                alert(err?.message || 'Не удалось удалить сотрудника. Возможно, это последний администратор.');
            });
        }
    };

    const openRoleModal = (role: RoleOut | null = null) => {
        setEditingRole(role);
        setIsRoleModalOpen(true);
    };

    const closeTokenModal = () => {
        dispatch(clearLastToken());
    };

    if (templateConferenceId !== null) {
        return <TemplateEditor key={templateConferenceId} conferenceId={templateConferenceId} />;
    }

    return (
        <div className="admin_main admin_settings">
            <h1 className="admin_settings_title">Настройки системы</h1>

            {settingsError && <p role="alert" className="settings_error">{settingsError.message}</p>}

            <div className="settings_tabs">
                {visibleTabs.map(tab => (
                    <button
                        key={tab}
                        className={`btn ${activeTab === tab ? 'btn_primary' : 'btn_secondary'}`}
                        style={{ flex: 'none', padding: '8px 16px' }}
                        onClick={() => setActiveTab(tab)}
                    >
                        {tab === 'conferences' ? 'Конференции' :
                            tab === 'terminals' ? 'Терминалы и принтеры' :
                                tab === 'pairings' ? 'Подключение терминалов' :
                                    tab === 'users' ? 'Сотрудники' : 'Роли'}
                    </button>
                ))}
            </div>

            {activeTab === 'conferences' && (
                <div>
                    <div className="settings_tab_header">
                        <h2>Список конференций</h2>
                        <button className="btn btn_primary" onClick={() => setConferenceModal(null)}>
                            + Создать конференцию
                        </button>
                    </div>
                    <div className="table_wrapper">
                        <table className="table">
                            <thead>
                                <tr>
                                    <th>Название</th>
                                    <th>Даты</th>
                                    <th>Тип бейджа</th>
                                    <th>Статус</th>
                                    <th>Действия</th>
                                </tr>
                            </thead>
                            <tbody>
                                {conferences.map(c => (
                                    <tr key={c.id}>
                                        <td>
                                            {c.title}
                                            {c.venue && <div className="settings_table_sub">{c.venue}</div>}
                                        </td>
                                        <td>
                                            {c.date_from} — {c.date_to}
                                            {c.time_from && c.time_to && (
                                                <div className="settings_table_sub">
                                                    {c.time_from.slice(0, 5)}–{c.time_to.slice(0, 5)}
                                                </div>
                                            )}
                                        </td>
                                        <td>
                                            {c.badge_type === 'single' ? 'Односторонний' :
                                                c.badge_type === 'double' ? 'Двусторонний' : 'Без бейджа'}
                                        </td>
                                        <td>
                                            {c.id === currentId && <span className="badge badge_success">Рабочая</span>}
                                            {c.is_active && <span className="badge badge_muted">Активна</span>}
                                            {c.id !== currentId && !c.is_active && <span className="badge badge_muted">—</span>}
                                        </td>
                                        <td>
                                            <div className="actions_cell">
                                                {c.id !== currentId && (
                                                    <button className="icon_btn" onClick={() => dispatch(selectConference(c.id))}>
                                                        Сделать рабочей
                                                    </button>
                                                )}
                                                <button
                                                    className="icon_btn"
                                                    onClick={() => handleIssueConferenceCode(c.id)}
                                                    title={c.pairing_code_set
                                                        ? 'Код уже выпускался: новый отменит предыдущий'
                                                        : 'Терминалы подключаются по этому коду'}
                                                >
                                                    Код подключения
                                                </button>
                                                {!c.is_active && (
                                                    <button className="icon_btn icon_btn_primary" onClick={() => handleActivateConference(c.id)}>
                                                        Активировать
                                                    </button>
                                                )}
                                                <button className='icon_btn'>
                                                    <Link className="icon_btn_link" to={`?templates=${c.id}`}>Шаблоны</Link>
                                                </button>
                                                <button className="icon_btn" onClick={() => setSignupConference(c)}>
                                                    Онлайн-запись
                                                </button>
                                                <button className="icon_btn" onClick={() => setConferenceModal(c)}>Изменить</button>
                                                {!c.is_active && (
                                                    <button
                                                        className="icon_btn icon_btn_danger"
                                                        onClick={() => handleDeleteConference(c)}
                                                    >
                                                        Удалить
                                                    </button>
                                                )

                                                }
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                                {conferences.length === 0 && (
                                    <tr><td colSpan={5} className="table_empty">Конференций пока нет</td></tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {activeTab === 'terminals' && (
                <div>
                    <div className="settings_tab_header">
                        <h2>Терминалы и Принтеры</h2>
                        <div style={{ display: 'flex', gap: '8px' }}>
                            <button className="btn btn_secondary" onClick={() => setPrinterModal(null)}>
                                + Принтер
                            </button>
                            <button className="btn btn_primary" onClick={() => setTerminalModal(null)}>
                                + Терминал
                            </button>

                        </div>
                    </div>
                    <p className="settings_hint">
                        Терминалы подключаются по коду конференции, принтер выбирается или
                        создаётся при подтверждении заявки. Здесь можно изменить привязку и
                        калибровку принтера.
                    </p>

                    <div className="table_wrapper">
                        <table className="table">
                            <thead>
                                <tr>
                                    <th>Название терминала</th>
                                    <th>Конференция</th>
                                    <th>Принтер</th>
                                    <th>Статус</th>
                                    <th>Действия</th>
                                </tr>
                            </thead>
                            <tbody>
                                {terminals.map(t => {
                                    const printer = printers.find(p => p.id === t.printer_id);
                                    return (
                                        <tr key={t.id}>
                                            <td>{t.name}</td>
                                            <td>{t.conference_title ?? '—'}</td>
                                            <td>{printer ? printer.name : 'Не привязан'}</td>
                                            <td>
                                                {t.enabled
                                                    ? <span className="badge badge_success">Включен</span>
                                                    : <span className="badge badge_muted">Отключен</span>
                                                }
                                            </td>
                                            <td>
                                                <div className="actions_cell">
                                                    <button className="icon_btn" onClick={() => setTerminalModal(t)}>Изменить</button>
                                                    <button className="icon_btn icon_btn_primary" onClick={() => handleIssueToken(t.id)}>
                                                        Выдать токен
                                                    </button>
                                                    <button
                                                        className="icon_btn icon_btn_danger"
                                                        onClick={() => handleDeleteTerminal(t)}
                                                    >
                                                        Удалить
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                                {terminals.length === 0 && (
                                    <tr><td colSpan={5} className="table_empty">Терминалов пока нет</td></tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                    <PrinterSettings printers={printers} onEdit={setPrinterModal} />
                </div>
            )}

            {activeTab === 'pairings' && (
                <div>
                    <div className="settings_tab_header">
                        <h2>Заявки терминалов</h2>
                        <button className="btn btn_secondary" onClick={() => dispatch(fetchPairings({ conferenceId: currentId }))}>
                            Обновить
                        </button>
                    </div>
                    <p className="settings_hint">
                        Терминал вводит код подключения и имя, администратор подтверждает заявку
                        и выбирает принтер. Показаны заявки выбранной рабочей конференции.
                    </p>
                    {pairingsError && <p role="alert" className="settings_error">{pairingsError.message}</p>}
                    {pairingsStatus === 'loading' && pairings.length === 0 && <p>Загрузка...</p>}
                    <div className="table_wrapper">
                        <table className="table" aria-label="Заявки терминалов">
                            <thead>
                                <tr>
                                    <th>Терминал</th>
                                    <th>Конференция</th>
                                    <th>IP</th>
                                    <th>Создана</th>
                                    <th>Статус</th>
                                    <th>Действия</th>
                                </tr>
                            </thead>
                            <tbody>
                                {pairings.map(pairing => (
                                    <tr key={pairing.id}>
                                        <td>{pairing.requested_name}</td>
                                        <td>{pairing.conference_title}</td>
                                        <td>{pairing.ip ?? '—'}</td>
                                        <td>{formatPairingDate(pairing.created_at)}</td>
                                        <td>
                                            <span className={`badge ${pairing.status === 'pending' ? 'badge_warn' :
                                                pairing.status === 'rejected' || pairing.status === 'expired'
                                                    ? 'badge_muted' : 'badge_success'
                                                }`}>
                                                {pairingStatusLabel[pairing.status]}
                                            </span>
                                        </td>
                                        <td>
                                            <div className="actions_cell">
                                                {pairing.status === 'pending' && (
                                                    <>
                                                        <button className="icon_btn icon_btn_primary" onClick={() => setPairingModal(pairing)}>
                                                            Подтвердить
                                                        </button>
                                                        <button className="icon_btn icon_btn_danger" onClick={() => handleRejectPairing(pairing)}>
                                                            Отклонить
                                                        </button>
                                                    </>
                                                )}
                                                {pairing.status !== 'pending' && pairing.terminal_id !== null && (
                                                    <span className="settings_table_sub">Терминал №{pairing.terminal_id}</span>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                                {pairingsStatus === 'success' && pairings.length === 0 && (
                                    <tr>
                                        <td colSpan={6} className="table_empty">
                                            Заявок по этой конференции нет. Выдайте код в разделе «Конференции».
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {activeTab === 'users' && (
                <div>
                    <div className="settings_tab_header">
                        <h2>Сотрудники</h2>
                        <button className="btn btn_primary" onClick={() => setUserModal(null)}>
                            + Добавить сотрудника
                        </button>
                    </div>
                    <div className="table_wrapper">
                        <table className="table">
                            <thead>
                                <tr>
                                    <th>ФИО</th>
                                    <th>Логин</th>
                                    <th>Роль</th>
                                    <th>Статус</th>
                                    <th>Действия</th>
                                </tr>
                            </thead>
                            <tbody>
                                {users.map(u => (
                                    <tr key={u.id}>
                                        <td>{u.full_name}</td>
                                        <td>{u.login}</td>
                                        <td>{u.role.name}</td>
                                        <td>
                                            {u.is_blocked
                                                ? <span className="badge badge_muted">Заблокирован</span>
                                                : <span className="badge badge_success">Активен</span>
                                            }
                                        </td>
                                        <td>
                                            <div className="actions_cell">
                                                <button
                                                    className={`icon_btn ${u.is_blocked ? 'icon_btn_primary' : 'icon_btn_danger'}`}
                                                    onClick={() => handleToggleBlock(u.id, u.is_blocked)}
                                                >
                                                    {u.is_blocked ? 'Разблокировать' : 'Блокировать'}
                                                </button>
                                                <button className="icon_btn" onClick={() => setUserModal(u)}>Изменить</button>
                                                <button
                                                    className="icon_btn icon_btn_danger"
                                                    onClick={() => handleDeleteUser(u)}
                                                >
                                                    Удалить
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                                {users.length === 0 && (
                                    <tr><td colSpan={5} className="table_empty">Сотрудников пока нет</td></tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {activeTab === 'roles' && (
                <div>
                    <div className="settings_tab_header">
                        <h2>Роли и разрешения</h2>
                        <button className="btn btn_primary" onClick={() => openRoleModal(null)}>
                            + Создать роль
                        </button>
                    </div>
                    <div className="table_wrapper">
                        <table className="table">
                            <thead>
                                <tr>
                                    <th>Название роли</th>
                                    <th>Сотрудников</th>
                                    <th>Разрешения</th>
                                    <th>Действия</th>
                                </tr>
                            </thead>
                            <tbody>
                                {roles.map(r => (
                                    <tr key={r.id}>
                                        <td>{r.name}</td>
                                        <td>{r.users_count}</td>
                                        <td>{r.permissions.length} шт.</td>
                                        <td>
                                            <div className="actions_cell">
                                                <button className="icon_btn" onClick={() => openRoleModal(r)}>Изменить</button>
                                                <button className="icon_btn icon_btn_danger" onClick={() => handleDeleteRole(r.id, r.name)}>
                                                    Удалить
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                                {roles.length === 0 && (
                                    <tr><td colSpan={4} className="table_empty">Ролей пока нет</td></tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {conferenceModal !== undefined && (
                <CreateConferenceModal conference={conferenceModal ?? undefined} onClose={() => setConferenceModal(undefined)} />
            )}
            {signupConference && (
                <SignupSettingsDialog key={signupConference.id} conference={signupConference} onClose={() => setSignupConference(null)} />
            )}
            {terminalModal !== undefined && (
                <CreateTerminalModal terminal={terminalModal ?? undefined} onClose={() => setTerminalModal(undefined)} />
            )}
            {printerModal !== undefined && (
                <CreatePrinterModal printer={printerModal ?? undefined} onClose={() => setPrinterModal(undefined)} />
            )}
            {userModal !== undefined && (
                <CreateUserModal user={userModal ?? undefined} onClose={() => setUserModal(undefined)} />
            )}
            {isRoleModalOpen && <RoleModal role={editingRole} onClose={() => setIsRoleModalOpen(false)} />}
            {lastIssuedToken && <TerminalTokenModal token={lastIssuedToken} onClose={closeTokenModal} />}
            {pairingModal && (
                <PairingApproveModal
                    pairing={pairingModal}
                    printers={printers}
                    terminals={terminals}
                    onClose={() => setPairingModal(null)}
                />
            )}
            {conferenceCode && (
                <PairingCodeModal
                    code={conferenceCode.code}
                    title="Код подключения терминалов"
                    hint="Введите этот код на экране подключения терминала вместе с его именем. Заявку нужно подтвердить в разделе «Подключение терминалов»."
                    onClose={() => dispatch(clearConferenceCode())}
                />
            )}
        </div>
    );
};